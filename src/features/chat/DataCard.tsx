import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { AddressCheckResponse } from '../../../shared/api/chat'
import { apiFetch } from '../../lib/api'
import { checkCustomerForm, customerFormMessage, type CustomerFormValues } from './chat-logic'

type Field = keyof CustomerFormValues

const FIELDS: { key: Field; label: string; type: string; inputMode?: 'tel' | 'email'; autoComplete: string; placeholder: string }[] = [
  { key: 'name', label: 'Nombre completo', type: 'text', autoComplete: 'name', placeholder: 'Ej.: Ana Pérez' },
  { key: 'phone', label: 'Celular', type: 'tel', inputMode: 'tel', autoComplete: 'tel', placeholder: 'Ej.: 987654321' },
  { key: 'email', label: 'Correo', type: 'email', inputMode: 'email', autoComplete: 'email', placeholder: 'Ej.: ana@correo.com' },
  { key: 'address', label: 'Dirección de entrega', type: 'text', autoComplete: 'street-address', placeholder: 'Ej.: Jr. Lima 123, Lima' },
]

/** Los datos ya enviados, en la misma tarjeta donde se llenaron (sin repetirlos como mensaje del cliente). */
export function DataSummary({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="mt-3 grid gap-2 rounded-2xl border border-linea bg-marfil p-3 whitespace-normal" aria-label="Tus datos para el pedido">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-0.5">
          <dt className="text-[0.7rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">{row.label}</dt>
          <dd className="break-words text-carbon">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Los datos del pedido en casillas, una por dato, dentro del chat. Enter pasa a la casilla siguiente (no envía a medias) y
 * al final se manda un solo mensaje con un dato por línea, que el pedido paso a paso lee sin confundir nombre y dirección.
 */
export function DataCard({ withName, onSubmit, onCancel }: { withName: boolean; onSubmit: (message: string) => void; onCancel: () => void }) {
  const fields = FIELDS.filter((f) => withName || f.key !== 'name')
  const [values, setValues] = useState<CustomerFormValues>({ name: '', phone: '', email: '', address: '' })
  const [tried, setTried] = useState(false)
  const [checking, setChecking] = useState(false)
  // Dirección que OpenStreetMap no encontró. Si el cliente la deja igual y vuelve a tocar «Continuar», pasa: puede estar bien.
  const [notFound, setNotFound] = useState<string | null>(null)
  const refs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  const errors = checkCustomerForm(values, withName)
  const address = values.address.trim()
  if (!errors.address && notFound === address) errors.address = 'No encontramos esa dirección. Revisa la calle, el número y el distrito; si está bien, toca «Continuar» otra vez.'

  async function submit(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    const first = fields.find((f) => errors[f.key] && !(f.key === 'address' && notFound === address))
    if (first) return refs.current[first.key]?.focus()
    if (notFound !== address) {
      setChecking(true)
      // Si no se pudo revisar (sin conexión, servicio caído), el pedido sigue: no se pierde una venta por eso.
      const found = await apiFetch<AddressCheckResponse>('/api/chat/address-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address }),
      }).then((r) => r.found, () => null)
      setChecking(false)
      if (found === false) {
        setNotFound(address)
        return refs.current.address?.focus()
      }
    }
    onSubmit(customerFormMessage(values, withName))
  }

  /** Enter en una casilla lleva a la siguiente; en la última, envía. */
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key !== 'Enter') return
    const next = fields[index + 1]
    if (!next) return
    event.preventDefault()
    refs.current[next.key]?.focus()
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="mt-3 grid gap-3 rounded-2xl border border-linea bg-marfil p-3 whitespace-normal" aria-label="Tus datos para el pedido">
      {fields.map((f, index) => {
        const error = tried ? errors[f.key] : undefined
        const id = `pedido-${f.key}`
        return (
          <div key={f.key} className="grid gap-1">
            <label htmlFor={id} className="text-[0.7rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">
              {f.label}
            </label>
            <input
              id={id}
              ref={(el) => {
                refs.current[f.key] = el
              }}
              type={f.type}
              inputMode={f.inputMode}
              autoComplete={f.autoComplete}
              enterKeyHint={index === fields.length - 1 ? 'send' : 'next'}
              placeholder={f.placeholder}
              maxLength={f.key === 'address' ? 300 : f.key === 'email' ? 254 : 160}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
              className={`min-h-11 w-full rounded-xl border bg-white px-3 text-base text-carbon focus-visible:border-madera sm:text-sm ${error ? 'border-ambar' : 'border-linea'}`}
              value={values[f.key]}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              onKeyDown={(e) => onKeyDown(e, index)}
            />
            {error && (
              <p id={`${id}-error`} className="text-xs text-madera-700">
                {error}
              </p>
            )}
          </div>
        )
      })}
      <button
        type="submit"
        disabled={checking}
        className="min-h-11 rounded-full bg-nogal px-5 text-sm font-semibold text-marfil transition-all duration-200 active:scale-95 hover:bg-madera-700 disabled:opacity-60"
      >
        {checking ? 'Revisando tu dirección…' : 'Continuar con mi pedido'}
      </button>
      <button type="button" onClick={onCancel} className="min-h-9 justify-self-center px-3 text-xs font-semibold text-madera-700 underline-offset-4 hover:underline">
        Cancelar pedido
      </button>
    </form>
  )
}
