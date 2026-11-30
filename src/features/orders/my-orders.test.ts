import { describe, expect, it, vi } from 'vitest'
import { fetchMyOrders, groupOrders, isOrderCreatedMessage, modelOf, loadOrderLookups, loadOrderTokens, mergeOrders, paymentText, rememberOrderLookup, rememberOrderToken, statusText } from './my-orders'

/** Almacenamiento falso del navegador. */
const fakeStore = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}
const TOKEN_A = 'a'.repeat(32)
const TOKEN_B = 'b'.repeat(32)
const order = (code: string, createdAt: string, extra = {}) => ({ code, status: 'confirmed', paymentStatus: 'unpaid', total: 100, createdAt, items: [], ...extra })

describe('carrito: lo que recuerda el navegador', () => {
  it('guarda la conversación del pedido sin repetirla, la más reciente primero', () => {
    const store = fakeStore()
    rememberOrderToken(TOKEN_A, store)
    rememberOrderToken(TOKEN_B, store)
    rememberOrderToken(TOKEN_A, store)
    expect(loadOrderTokens(store)).toEqual([TOKEN_A, TOKEN_B])
  })

  it('ignora un token con formato no válido', () => {
    const store = fakeStore()
    rememberOrderToken('corto', store)
    expect(loadOrderTokens(store)).toEqual([])
  })

  it('guarda el pedido buscado con su código en mayúsculas, sin duplicarlo', () => {
    const store = fakeStore()
    rememberOrderLookup({ code: 'ped-000012', contact: 'ana@example.com' }, store)
    rememberOrderLookup({ code: 'PED-000012', contact: '987654321' }, store)
    expect(loadOrderLookups(store)).toEqual([{ code: 'PED-000012', contact: '987654321' }])
  })

  it('reconoce la respuesta de Teca que registra un pedido', () => {
    expect(isOrderCreatedMessage('Listo, tu pedido PED-000012 quedó registrado por S/ 200.00.')).toBe(true)
    expect(isOrderCreatedMessage('Tu pedido PED-000012 ya figura como pagado.')).toBe(false)
  })
})

describe('carrito: pedidos', () => {
  it('junta los pedidos del chat y los buscados sin repetir, del más nuevo al más antiguo', () => {
    const merged = mergeOrders([order('PED-000001', '2026-11-01T00:00:00Z')], [order('PED-000002', '2026-11-10T00:00:00Z'), order('PED-000001', '2026-11-01T00:00:00Z', { status: 'ready' })])
    expect(merged.map((o) => o.code)).toEqual(['PED-000002', 'PED-000001'])
    expect(merged[1]!.status).toBe('ready')
  })

  it('pide los pedidos de los tokens y de las búsquedas; lo que falla no se muestra', async () => {
    const store = fakeStore()
    rememberOrderToken(TOKEN_A, store)
    rememberOrderLookup({ code: 'PED-000005', contact: 'ana@example.com' }, store)
    rememberOrderLookup({ code: 'PED-000009', contact: 'ana@example.com' }, store)
    const post = vi.fn(async (path: string, body: unknown) => {
      if (path === '/api/chat/orders') return { orders: [order('PED-000012', '2026-11-12T00:00:00Z')] }
      if ((body as { code: string }).code === 'PED-000009') throw new Error('404')
      return { ...order('PED-000005', '2026-11-05T00:00:00Z', { paymentStatus: 'paid' }), currency: 'PEN', deliveryEstimateNote: null, items: [] }
    })
    const orders = await fetchMyOrders(post, store)
    expect(post).toHaveBeenCalledWith('/api/chat/orders', { tokens: [TOKEN_A] })
    expect(orders).toEqual([order('PED-000012', '2026-11-12T00:00:00Z'), order('PED-000005', '2026-11-05T00:00:00Z', { paymentStatus: 'paid' })])
  })

  it('sin nada guardado no llama a la API', async () => {
    const post = vi.fn()
    expect(await fetchMyOrders(post, fakeStore())).toEqual([])
    expect(post).not.toHaveBeenCalled()
  })

  it('muestra los estados con palabras del cliente', () => {
    expect(statusText('in_production')).toBe('En producción')
    expect(paymentText('pending')).toBe('Pago por verificar')
    expect(paymentText('unpaid')).toBe('Falta pagar')
  })
})

describe('carrito: pedidos con sus productos', () => {
  it('agrupa en hoy, esta semana y anteriores (hora local)', () => {
    const now = new Date(2026, 10, 30, 18, 0)
    const at = (d: number, h = 10) => new Date(2026, 10, d, h).toISOString()
    const groups = groupOrders([order('A', at(30, 9)), order('B', at(28)), order('C', at(24, 1)), order('D', at(23, 23))], now)
    expect(groups.map((g) => [g.label, g.orders.map((o) => o.code)])).toEqual([
      ['Hoy', ['A']],
      ['Esta semana', ['B', 'C']],
      ['Anteriores', ['D']],
    ])
  })

  it('saca el modelo de la descripción para buscar su foto', () => {
    expect(modelOf('Super Grill · XL · 40 × 30 cm')).toBe('Super Grill')
    expect(modelOf('Ñañito')).toBe('Ñañito')
  })
})
