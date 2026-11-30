import type { MyOrder, MyOrdersResponse } from '../../../shared/api/chat'
import { MY_ORDERS_MAX_TOKENS } from '../../../shared/api/chat'
import type { OrderStatusResponse } from '../../../shared/api/contracts'

/**
 * Carrito («Mis pedidos»): los pedidos de este navegador, con sus productos, su total y sus estados. Sin React: se prueba solo.
 *
 * - Los pedidos hechos en el chat se recuerdan por el token de esa conversación (el mismo secreto que ya da acceso
 *   al chat); el servidor devuelve el pedido ligado a ella. El cliente no escribe código ni correo.
 * - Los pedidos que antes se buscaban con código y contacto siguen guardados y se muestran igual.
 * Todo vive en el almacenamiento del navegador; si está bloqueado, el carrito funciona solo durante la visita.
 */

const TOKENS_KEY = 'woodland-order-tokens'
const LOOKUPS_KEY = 'woodland-order-lookups'
const MAX_LOOKUPS = 20

/** Aviso para que el carrito se actualice cuando se agrega un pedido (desde el chat o la búsqueda). */
export const ORDERS_CHANGED_EVENT = 'woodland:orders-changed'
/** Aviso para abrir el carrito desde cualquier parte de la web. */
export const OPEN_CART_EVENT = 'woodland:open-cart'

export interface OrderLookup {
  code: string
  contact: string
}

type Store = Pick<Storage, 'getItem' | 'setItem'> | null

const memory = new Map<string, string>()

function browserStore(): Store {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function readList<T>(key: string, store: Store, valid: (item: unknown) => item is T): T[] {
  let raw: string | null = null
  try {
    raw = store ? store.getItem(key) : (memory.get(key) ?? null)
  } catch {
    raw = memory.get(key) ?? null
  }
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(valid) : []
  } catch {
    return []
  }
}

function writeList(key: string, list: unknown[], store: Store) {
  const raw = JSON.stringify(list)
  memory.set(key, raw)
  try {
    store?.setItem(key, raw)
  } catch {
    // Almacenamiento lleno o bloqueado: queda en memoria durante la visita.
  }
}

const isToken = (item: unknown): item is string => typeof item === 'string' && /^[A-Za-z0-9_-]{24,100}$/.test(item)
const isLookup = (item: unknown): item is OrderLookup =>
  typeof item === 'object' && item !== null && typeof (item as OrderLookup).code === 'string' && typeof (item as OrderLookup).contact === 'string'

export const loadOrderTokens = (store: Store = browserStore()) => readList(TOKENS_KEY, store, isToken)
export const loadOrderLookups = (store: Store = browserStore()) => readList(LOOKUPS_KEY, store, isLookup)

function notify() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT))
}

/** Recuerda la conversación del chat en la que se hizo un pedido. Se guardan las más recientes. */
export function rememberOrderToken(token: string, store: Store = browserStore()) {
  if (!isToken(token)) return
  const list = loadOrderTokens(store).filter((t) => t !== token)
  writeList(TOKENS_KEY, [token, ...list].slice(0, MY_ORDERS_MAX_TOKENS), store)
  notify()
}

/** Recuerda un pedido encontrado con su código y contacto, para mostrarlo en las próximas visitas. */
export function rememberOrderLookup(lookup: OrderLookup, store: Store = browserStore()) {
  const code = lookup.code.trim().toUpperCase()
  const list = loadOrderLookups(store).filter((l) => l.code.toUpperCase() !== code)
  writeList(LOOKUPS_KEY, [{ code, contact: lookup.contact.trim() }, ...list].slice(0, MAX_LOOKUPS), store)
  notify()
}

/** ¿Esta respuesta de Teca registra un pedido? Es la frase fija con que lo confirma («…PED-000123 quedó registrado por…»). */
export function isOrderCreatedMessage(body: string): boolean {
  return /\bPED-\d{6,}\b/.test(body) && body.includes('quedó registrado por')
}

export function fromStatusResponse(order: OrderStatusResponse): MyOrder {
  return { code: order.code, status: order.status, paymentStatus: order.paymentStatus, total: order.total, createdAt: order.createdAt, items: order.items.map((i) => ({ description: i.description, quantity: i.quantity })) }
}

/** Junta los pedidos de las dos fuentes sin repetir (gana el más reciente) y los ordena del más nuevo al más antiguo. */
export function mergeOrders(...lists: readonly MyOrder[][]): MyOrder[] {
  const byCode = new Map<string, MyOrder>()
  for (const order of lists.flat()) byCode.set(order.code, order)
  return [...byCode.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

type Fetcher = (path: string, body: unknown) => Promise<unknown>

/** Pide los pedidos de este navegador. Lo que falle (un pedido que ya no se encuentra, la red) simplemente no se muestra. */
export async function fetchMyOrders(post: Fetcher, store: Store = browserStore()): Promise<MyOrder[]> {
  const tokens = loadOrderTokens(store)
  const lookups = loadOrderLookups(store)
  const fromChat = tokens.length
    ? post('/api/chat/orders', { tokens })
        .then((r) => (r as MyOrdersResponse).orders ?? [])
        .catch(() => [] as MyOrder[])
    : Promise.resolve([] as MyOrder[])
  const fromLookups = Promise.all(
    lookups.map((l) =>
      post('/api/orders/status', l)
        .then((r) => [fromStatusResponse(r as OrderStatusResponse)])
        .catch(() => [] as MyOrder[]),
    ),
  )
  const [chat, found] = await Promise.all([fromChat, fromLookups])
  return mergeOrders(found.flat(), chat)
}

/** Cómo ve el cliente el estado del pedido. */
export const orderStatusText: Record<string, string> = {
  pending_confirmation: 'Por confirmar',
  confirmed: 'Confirmado',
  in_production: 'En producción',
  ready: 'Listo',
  shipped: 'En camino',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
}

/** Cómo ve el cliente el estado del pago. «pending» es una constancia que el equipo está verificando. */
export const paymentStatusText: Record<string, string> = {
  unpaid: 'Falta pagar',
  pending: 'Pago por verificar',
  paid: 'Pagado',
  failed: 'Pago no confirmado',
  refunded: 'Reembolsado',
  partially_refunded: 'Reembolso parcial',
  charged_back: 'Pago revertido',
}

export const statusText = (status: string) => orderStatusText[status] ?? 'En proceso'
export const paymentText = (status: string) => paymentStatusText[status] ?? 'Por confirmar'

/** Nombre del modelo en la descripción de un producto («Super Grill · XL · 40 × 30 cm» → «Super Grill»), para buscar su foto. */
export const modelOf = (description: string) => description.split(' · ')[0]!.trim()

export interface OrderGroup {
  label: 'Hoy' | 'Esta semana' | 'Anteriores'
  orders: MyOrder[]
}

/** Agrupa los pedidos (ya ordenados del más nuevo al más antiguo) en hoy, los últimos 7 días y anteriores, en hora local. */
export function groupOrders(orders: readonly MyOrder[], now = new Date()): OrderGroup[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const weekAgo = today - 6 * 86_400_000
  const groups: OrderGroup[] = [
    { label: 'Hoy', orders: [] },
    { label: 'Esta semana', orders: [] },
    { label: 'Anteriores', orders: [] },
  ]
  for (const order of orders) {
    const time = new Date(order.createdAt).getTime()
    groups[time >= today ? 0 : time >= weekAgo ? 1 : 2]!.orders.push(order)
  }
  return groups.filter((g) => g.orders.length > 0)
}
