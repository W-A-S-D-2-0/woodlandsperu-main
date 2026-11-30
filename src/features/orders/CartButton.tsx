import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { MyOrder } from '../../../shared/api/chat'
import { apiFetch } from '../../lib/api'
import { formatPrice } from '../catalog/catalog-format'
import { photoForModel } from '../chat/chat-logic'
import { openChat } from '../chat/open-chat'
import { fetchMyOrders, groupOrders, loadOrderLookups, loadOrderTokens, modelOf, OPEN_CART_EVENT, ORDERS_CHANGED_EVENT, paymentText, statusText } from './my-orders'

const post = (path: string, body: unknown) =>
  apiFetch<unknown>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

const hasSavedOrders = () => loadOrderTokens().length + loadOrderLookups().length > 0

/** Tono del estado del pago: verde si está pagado, ámbar si falta o se está verificando, rojo si no se confirmó. */
const paymentTone: Record<string, string> = {
  paid: 'bg-exito-claro text-exito',
  pending: 'bg-aviso-claro text-aviso',
  unpaid: 'bg-aviso-claro text-aviso',
  failed: 'bg-alerta-claro text-alerta',
}

/**
 * Carrito del menú: el icono (con el número de pedidos) y el panel «Mis pedidos». Cada pedido muestra sus productos con
 * foto, su total y sus estados (pedido y pago), agrupados en hoy, esta semana y anteriores.
 */
export function CartButton({ className = '' }: { className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [orders, setOrders] = useState<MyOrder[] | null>(null)
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (!hasSavedOrders()) {
      setOrders([])
      return
    }
    setLoading(true)
    try {
      setOrders(await fetchMyOrders(post))
    } finally {
      setLoading(false)
    }
  }, [])

  // El número del icono se carga al entrar a la web y cada vez que se agrega un pedido.
  useEffect(() => {
    void refresh()
    const onChange = () => void refresh()
    window.addEventListener(ORDERS_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(ORDERS_CHANGED_EVENT, onChange)
  }, [refresh])

  const open = useCallback(() => {
    dialog.current?.showModal()
    void refresh()
  }, [refresh])

  useEffect(() => {
    window.addEventListener(OPEN_CART_EVENT, open)
    return () => window.removeEventListener(OPEN_CART_EVENT, open)
  }, [open])

  const count = orders?.filter((o) => o.status !== 'cancelled' && o.status !== 'delivered').length ?? 0
  const close = () => dialog.current?.close()

  return (
    <>
      <button
        type="button"
        onClick={open}
        className={`relative inline-flex h-11 w-11 items-center justify-center rounded-full text-nogal transition-colors hover:bg-beige ${className}`}
        aria-label={count > 0 ? `Mis pedidos (${count} en curso)` : 'Mis pedidos'}
        title="Mis pedidos"
      >
        <CartIcon />
        {count > 0 && (
          <span aria-hidden="true" className="absolute top-1 right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-madera px-1 text-[11px] font-semibold text-marfil">
            {count}
          </span>
        )}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => {
          if (event.target === dialog.current) close()
        }}
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-marfil p-0 text-carbon backdrop:bg-carbon/45"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-linea px-6 py-4">
            <h2 id={titleId} className="flex items-center gap-2.5 font-display text-2xl text-nogal">
              <CartIcon />
              Mis pedidos
            </h2>
            <button type="button" onClick={close} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-carbon-600 hover:bg-beige" aria-label="Cerrar">
              <span aria-hidden="true" className="text-2xl leading-none">
                ×
              </span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            {orders === null || (loading && orders.length === 0) ? (
              <p role="status" className="text-sm text-carbon-600">
                Cargando tus pedidos…
              </p>
            ) : orders.length === 0 ? (
              <div className="grid gap-4">
                <p className="text-base text-carbon-600">Todavía no tienes pedidos en este dispositivo. Cuando hagas tu pedido con Teca, aparecerá aquí con su total y su estado.</p>
                <button
                  type="button"
                  onClick={() => {
                    close()
                    openChat('Quiero hacer un pedido')
                  }}
                  className="inline-flex min-h-12 w-fit items-center justify-center rounded-md bg-carbon px-6 text-xs font-semibold tracking-[0.18em] text-marfil uppercase transition-colors hover:bg-nogal"
                >
                  Hacer mi pedido
                </button>
              </div>
            ) : (
              <div className="grid gap-6" aria-busy={loading}>
                {groupOrders(orders).map((group) => (
                  <section key={group.label} aria-label={group.label}>
                    <h3 className="mb-2.5 text-[0.7rem] font-semibold tracking-[0.16em] text-carbon-600 uppercase">{group.label}</h3>
                    <ul className="grid gap-3">
                      {group.orders.map((order) => (
                        <OrderCard key={order.code} order={order} today={group.label === 'Hoy'} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>

        </div>
      </dialog>
    </>
  )
}

/** Un pedido: código y fecha, sus productos con foto y, abajo, el total con los estados del pedido y del pago. */
function OrderCard({ order, today }: { order: MyOrder; today: boolean }) {
  const date = new Date(order.createdAt)
  const when = today
    ? date.toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <li className="overflow-hidden rounded-2xl border border-linea bg-white">
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4">
        <p className="text-xs font-semibold tracking-[0.18em] text-madera-700 uppercase">{order.code}</p>
        <p className="text-xs text-carbon-600">{when}</p>
      </div>

      {order.items.length > 0 && (
        <ul className="grid gap-3 px-4 pt-3">
          {order.items.map((item, index) => {
            const model = modelOf(item.description)
            const details = item.description.slice(model.length).replace(/^\s*·\s*/, '')
            const photo = photoForModel(model)
            return (
              <li key={index} className="flex items-center gap-3">
                {photo ? (
                  <img src={photo.src} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                ) : (
                  <div aria-hidden="true" className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-beige font-display text-xl text-madera-700">
                    {model.charAt(0)}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-base leading-tight text-nogal">{model}</p>
                  <p className="mt-0.5 text-xs text-carbon-600">
                    {item.quantity} {item.quantity === 1 ? 'unidad' : 'unidades'}
                    {details && ` · ${details}`}
                  </p>
                </div>
                {item.lineTotal !== undefined && <p className="shrink-0 text-sm font-semibold text-carbon">{formatPrice(item.lineTotal)}</p>}
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-linea bg-marfil/60 px-4 py-3">
        <dl className="flex flex-wrap gap-2 text-xs font-semibold">
          <div className="rounded-full bg-beige px-3 py-1 text-carbon">
            <dt className="sr-only">Estado del pedido</dt>
            <dd>{statusText(order.status)}</dd>
          </div>
          <div className={`rounded-full px-3 py-1 ${paymentTone[order.paymentStatus] ?? 'bg-beige text-carbon'}`}>
            <dt className="sr-only">Estado del pago</dt>
            <dd>{paymentText(order.paymentStatus)}</dd>
          </div>
        </dl>
        <p className="text-right">
          <span className="block text-[0.65rem] font-semibold tracking-[0.14em] text-carbon-600 uppercase">Total</span>
          <span className="font-display text-xl text-nogal">{formatPrice(order.total)}</span>
        </p>
      </div>
    </li>
  )
}

function CartIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 3.5h2.2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1l1.8-6.8H6" />
      <circle cx="9.5" cy="20" r="1.3" />
      <circle cx="17" cy="20" r="1.3" />
    </svg>
  )
}
