import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { MyOrder } from '../../../shared/api/chat'
import type { OrderStatusResponse } from '../../../shared/api/contracts'
import { ApiError, apiFetch } from '../../lib/api'
import { formatPrice } from '../catalog/catalog-format'
import { openChat } from '../chat/open-chat'
import { fetchMyOrders, loadOrderLookups, loadOrderTokens, OPEN_CART_EVENT, ORDERS_CHANGED_EVENT, paymentText, rememberOrderLookup, statusText } from './my-orders'
import { validateTracking, type TrackingFormErrors } from './tracking-logic'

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
 * Carrito del menú: el icono (con el número de pedidos) y el panel «Mis pedidos». Cada pedido muestra solo su código,
 * su total y sus estados (pedido y pago). Reemplaza a la antigua sección «Consulta tu pedido».
 */
export function CartButton({ className = '' }: { className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [orders, setOrders] = useState<MyOrder[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [searching, setSearching] = useState(false)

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
    setSearching(false)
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
              <ul className="grid gap-3" aria-busy={loading}>
                {orders.map((order) => (
                  <li key={order.code} className="rounded-xl border border-linea bg-white p-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-xs font-semibold tracking-[0.18em] text-madera-700 uppercase">{order.code}</p>
                      <p className="text-xs text-carbon-600">{new Date(order.createdAt).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    </div>
                    <p className="mt-2 font-display text-2xl text-nogal">{formatPrice(order.total)}</p>
                    <dl className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                      <div className="rounded-full bg-beige px-3 py-1 text-carbon">
                        <dt className="sr-only">Estado del pedido</dt>
                        <dd>{statusText(order.status)}</dd>
                      </div>
                      <div className={`rounded-full px-3 py-1 ${paymentTone[order.paymentStatus] ?? 'bg-beige text-carbon'}`}>
                        <dt className="sr-only">Estado del pago</dt>
                        <dd>{paymentText(order.paymentStatus)}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Pedido hecho desde otro celular: se busca con el código y queda guardado aquí. */}
          <div className="border-t border-linea px-6 py-4">
            {searching ? (
              <OrderSearch
                onFound={() => {
                  setSearching(false)
                  void refresh()
                }}
                onCancel={() => setSearching(false)}
              />
            ) : (
              <button type="button" onClick={() => setSearching(true)} className="text-sm font-medium text-madera-700 underline-offset-4 hover:underline">
                ¿No ves tu pedido? Búscalo con tu código
              </button>
            )}
          </div>
        </div>
      </dialog>
    </>
  )
}

const inputClass =
  'min-h-11 w-full rounded-lg border border-linea bg-white px-3 text-base text-carbon placeholder:text-carbon-600/70 focus-visible:border-nogal'

/** La consulta de siempre (código + correo o teléfono). Si encuentra el pedido, lo agrega al carrito. */
function OrderSearch({ onFound, onCancel }: { onFound: () => void; onCancel: () => void }) {
  const codeId = useId()
  const contactId = useId()
  const [code, setCode] = useState('')
  const [contact, setContact] = useState('')
  const [errors, setErrors] = useState<TrackingFormErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setMessage(null)
    const result = validateTracking(code, contact)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    setErrors({})
    setPending(true)
    try {
      await apiFetch<OrderStatusResponse>('/api/orders/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result.body) })
      rememberOrderLookup(result.body)
      onFound()
    } catch (error) {
      setMessage(
        error instanceof ApiError && error.status !== 0 && error.status < 500 ? error.message : 'No pudimos buscar tu pedido. Revisa tu conexión e inténtalo de nuevo.',
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-3" noValidate>
      <p className="text-sm text-carbon-600">Escribe el código de tu pedido y el correo o teléfono con el que lo hiciste.</p>
      <div className="grid gap-1.5 text-sm">
        <label htmlFor={codeId} className="font-medium">
          Código del pedido
        </label>
        <input id={codeId} className={inputClass} placeholder="PED-000123" autoComplete="off" aria-invalid={!!errors.code} value={code} onChange={(e) => setCode(e.target.value)} />
        {errors.code && <p className="text-xs font-medium text-madera-700">{errors.code}</p>}
      </div>
      <div className="grid gap-1.5 text-sm">
        <label htmlFor={contactId} className="font-medium">
          Correo o teléfono
        </label>
        <input id={contactId} className={inputClass} autoComplete="off" aria-invalid={!!errors.contact} value={contact} onChange={(e) => setContact(e.target.value)} />
        {errors.contact && <p className="text-xs font-medium text-madera-700">{errors.contact}</p>}
      </div>
      {message && (
        <p role="alert" className="rounded-lg border border-madera-700 bg-madera-700/10 px-4 py-3 text-sm">
          {message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-carbon px-6 text-xs font-semibold tracking-[0.18em] text-marfil uppercase transition-colors hover:bg-nogal disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? 'Buscando…' : 'Buscar pedido'}
        </button>
        <button type="button" onClick={onCancel} className="text-sm text-carbon-600 hover:text-nogal">
          Cancelar
        </button>
      </div>
    </form>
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
