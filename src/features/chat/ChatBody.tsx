import { useEffect, useState } from 'react'
import { brigitte } from '../../content/site'
import { EngravingBoard } from '../engraving/EngravingBoard'
import { positionLabel, whatsappUrl, type PreviewMarker, type WhatsappMarker } from '../engraving/preview-marker'
import { CHOICE_DEPOSIT, CHOICE_YAPE_PLIN, PROOF_BUTTON_LABEL } from '../../content/payment'
import { paymentStatusText } from '../orders/my-orders'
import { formatSizes, isPlainText, parseBody, parseOrderSummary, parsePaymentRequest, parseRich, photoForModel, splitFlowFooter, typedLength, type BodyBlock, type OrderSummary, type PaymentRequest } from './chat-logic'
import { useDragScroll } from './useDragScroll'

/** Texto que se escribe solo, letra a letra, en poco más de un segundo. El lector de pantalla recibe el texto completo desde el inicio. */
function Typed({ text }: { text: string }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const start = performance.now()
    let frame = 0
    const tick = () => {
      const n = typedLength(text.length, performance.now() - start)
      setShown(n)
      if (n < text.length) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [text])
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{text.slice(0, shown)}</span>
    </>
  )
}

/** Texto del asistente con orden: párrafos separados, rótulos en negrita y listas con viñetas o numeradas. */
function RichText({ text, typing = false }: { text: string; typing?: boolean }) {
  const blocks = parseRich(text)
  if (isPlainText(blocks)) return typing ? <Typed text={text} /> : <>{text}</>
  return (
    <div className="grid gap-2.5 whitespace-normal">
      {blocks.map((b, i) => {
        if (b.kind === 'ul')
          return (
            <ul key={i} className="grid gap-1.5">
              {b.items.map((item, j) => (
                <li key={j} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-madera-700" />
                  <span className="min-w-0">{item}</span>
                </li>
              ))}
            </ul>
          )
        if (b.kind === 'ol')
          return (
            <ol key={i} className="grid gap-1.5">
              {b.items.map((item) => (
                <li key={item.n} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-nogal text-[0.65rem] font-semibold text-marfil">
                    {item.n}
                  </span>
                  <span className="min-w-0">{item.text}</span>
                </li>
              ))}
            </ol>
          )
        return (
          <p key={i} className="grid gap-0.5">
            {b.lines.map((line, j) => (
              <span key={j}>
                {line.label && <strong className="font-semibold text-nogal">{line.label}{line.text ? ': ' : ':'}</strong>}
                {line.text}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}

type ProductBlock = Extract<BodyBlock, { kind: 'product' }>

/** Los modelos como tarjetas que se deslizan de lado: foto, colección, frase, medidas y un botón para pedirlo. */
function ProductCarousel({ items, onAsk, onSeeAll }: { items: ProductBlock[]; onAsk?: (message: string) => void; onSeeAll?: () => void }) {
  const { ref, handlers } = useDragScroll<HTMLDivElement>()
  return (
    <div className="grid gap-1.5">
    <div
      ref={ref}
      role="group"
      aria-label="Modelos de Woodland"
      {...handlers}
      className="-mx-1 flex cursor-grab snap-x snap-mandatory gap-2.5 overflow-x-auto px-1 pb-1.5 [scrollbar-width:none] active:cursor-grabbing [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => {
        const photo = photoForModel(item.name)
        return (
          <article key={item.name} className="flex w-[13.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-linea bg-marfil select-none">
            {photo ? <img src={photo.src} alt={photo.alt} loading="lazy" draggable={false} className="h-28 w-full object-cover" /> : <div className="h-28 bg-beige" />}
            <div className="flex flex-1 flex-col gap-1.5 p-3">
              <div>
                <h3 className="font-display text-base leading-tight text-nogal">{item.name}</h3>
                {item.collection && <p className="mt-0.5 text-[0.65rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">{item.collection}</p>}
              </div>
              {item.description && <p className="text-xs text-carbon-600">{item.description}</p>}
              <p className="text-xs text-carbon">
                <span className="font-semibold">Medidas:</span> {formatSizes(item.sizes)}
              </p>
              {onAsk && (
                <button type="button" className="mt-auto rounded-full bg-nogal px-3 py-1.5 text-xs font-semibold text-marfil transition-all duration-200 active:scale-95 hover:bg-madera-700" onClick={() => onAsk(`Quiero hacer un pedido de ${item.name}`)}>
                  Pedir este modelo
                </button>
              )}
            </div>
          </article>
        )
      })}
    </div>
    {onSeeAll && (
      <button type="button" className="justify-self-start rounded-full border border-madera/60 px-3.5 py-1.5 text-xs font-semibold text-nogal transition-all duration-200 active:scale-95 hover:bg-nogal hover:text-marfil" onClick={onSeeAll}>
        Ver todo en la web ↓
      </button>
    )}
    </div>
  )
}

/** La tabla con el nombre en cada posición recomendada, en un carrusel: se elige la que gusta con un toque. */
function PreviewCarousel({ marker, onAsk }: { marker: PreviewMarker; onAsk?: (message: string) => void }) {
  const { ref, handlers } = useDragScroll<HTMLDivElement>()
  // Una sola posición: es la tabla que el cliente ya diseñó en «Para ti». Se muestra grande y sin elegir otra.
  if (marker.positions.length === 1) {
    const position = marker.positions[0]!
    return (
      <figure className="animate-chip-in overflow-hidden rounded-xl border border-linea bg-marfil p-2">
        <EngravingBoard line1={marker.line1} line2={marker.line2} font={marker.font} position={position} model={marker.model} style={marker.style} />
        <figcaption className="flex items-center gap-1.5 px-1 pt-2 text-xs font-semibold text-nogal">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-madera" />
          Tu tabla{marker.model ? ` ${marker.model}` : ''} · {positionLabel(position)}
        </figcaption>
      </figure>
    )
  }
  return (
    <div
      ref={ref}
      role="group"
      aria-label="Vistas previas del grabado"
      {...handlers}
      className="-mx-1 flex cursor-grab snap-x snap-mandatory gap-2.5 overflow-x-auto px-1 pb-1.5 [scrollbar-width:none] active:cursor-grabbing [&::-webkit-scrollbar]:hidden"
    >
      {marker.positions.map((position) => (
        <article key={position} className="flex w-[14rem] shrink-0 snap-start flex-col gap-2 overflow-hidden rounded-xl border border-linea bg-marfil p-2 select-none">
          <EngravingBoard line1={marker.line1} line2={marker.line2} font={marker.font} position={position} model={marker.model} style={marker.style} />
          <p className="px-1 text-xs font-semibold text-nogal">{positionLabel(position)}</p>
          {onAsk && (
            <button type="button" className="rounded-full bg-nogal px-3 py-1.5 text-xs font-semibold text-marfil transition-all duration-200 active:scale-95 hover:bg-madera-700" onClick={() => onAsk(`Prefiero la posición ${positionLabel(position)}`)}>
              Quiero esta posición
            </button>
          )}
        </article>
      ))}
    </div>
  )
}

/** Abre el WhatsApp de Brigitte con el mensaje ya escrito. */
function WhatsappButton({ marker }: { marker: WhatsappMarker }) {
  return (
    <a
      href={whatsappUrl(brigitte.whatsapp, marker)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-10 items-center justify-center gap-2 justify-self-start rounded-full bg-selva px-4 py-2 text-xs font-semibold text-marfil shadow-sm transition-all duration-200 active:scale-95 hover:bg-nogal"
    >
      Escribirle a {brigitte.name} por WhatsApp
    </a>
  )
}

/**
 * Un mensaje del asistente. Si es una pregunta del pedido paso a paso, la frase «escribe cancelar» no se muestra:
 * en su lugar va el botón «Cancelar» (`onCancel`, solo en el último mensaje, que es el que está esperando respuesta).
 */
/**
 * El pedido de pago de Teca como tarjeta: check que se dibuja, el pedido registrado con «Falta pagar», los datos para pagar
 * y el botón para subir la captura. Todo sale del mensaje; el pedido se confirma cuando el equipo verifica el pago.
 */
function PaymentCard({ pay, onUpload }: { pay: PaymentRequest; onUpload?: () => void }) {
  return (
    <div className="grid animate-card-pop justify-items-center gap-2.5 rounded-2xl bg-beige/70 px-4 py-4 text-center whitespace-normal">
      <svg viewBox="0 0 48 48" className="size-12 text-selva" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="24" cy="24" r="21" pathLength={1} className="animate-draw" />
        <path d="m15 24.5 6 6 12-13" pathLength={1} className="animate-draw [animation-delay:450ms]" />
      </svg>
      <p className="font-display text-2xl leading-tight text-nogal">¡Pedido registrado!</p>
      <span className="rounded-full bg-ambar/30 px-3 py-1 text-xs font-semibold text-madera-700">
        {pay.code ? `${pay.code} · ` : ''}
        {paymentStatusText.unpaid}
      </span>
      <p className="text-xs font-semibold tracking-[0.08em] text-carbon-600 uppercase">{pay.method === 'deposit' ? 'Paga por depósito o transferencia' : 'Paga por Yape o Plin'}</p>
      <dl className="grid w-full gap-1.5 rounded-xl bg-white/80 px-3 py-2.5 text-left text-xs">
        {pay.rows.map((row, i) => (
          <div key={i} className="flex items-baseline justify-between gap-3">
            {row.label && <dt className="shrink-0 text-carbon-600">{row.label}</dt>}
            <dd className="text-right font-semibold break-words text-nogal">{row.value}</dd>
          </div>
        ))}
      </dl>
      {pay.note && <p className="text-xs leading-relaxed text-carbon-600">{pay.note}</p>}
      {onUpload && (
        <button
          type="button"
          className="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-selva px-5 text-sm font-semibold text-marfil shadow-sm transition-all duration-200 hover:bg-nogal active:scale-95"
          onClick={onUpload}
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
          </svg>
          {PROOF_BUTTON_LABEL}
        </button>
      )}
    </div>
  )
}

/** El resumen del pedido antes de pagar: las tablas con foto, el total destacado y a nombre de quién y dónde se entrega. */
function OrderSummaryCard({ summary, onAsk, onCancel, onAddMore }: { summary: OrderSummary; onAsk?: (message: string) => void; onCancel?: () => void; onAddMore?: () => void }) {
  // «Ana (Acme SAC · RUC …) · correo · celular»: el « · » de dentro del paréntesis no separa datos.
  const [first = '', ...contact] = summary.who.split(/ · (?![^(]*\))/)
  const company = first.match(/^(.+?) \((.+)\)$/)
  const name = company?.[1] ?? first
  const total = summary.totals.find((t) => t.label === 'Total a pagar')
  const breakdown = summary.totals.filter((t) => t !== total)
  return (
    <div className="grid gap-2.5 whitespace-normal">
      <article className="overflow-hidden rounded-2xl border border-linea bg-marfil">
        <h3 className="px-3.5 pt-3 text-[0.7rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">Tu pedido</h3>
        <ul className="grid gap-2 px-3.5 py-2.5">
          {summary.items.map((item, i) => {
            const [product = '', ...detail] = item.label.split(' · ')
            const photo = photoForModel(product)
            return (
              <li key={i} className="flex items-center gap-3">
                {photo ? <img src={photo.src} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg object-cover" /> : <span className="size-12 shrink-0 rounded-lg bg-beige" />}
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block font-medium text-nogal">
                    {item.quantity} × {product}
                  </span>
                  {detail.length > 0 && <span className="block text-xs text-carbon-600">{detail.join(' · ')}</span>}
                  {item.engraving && <span className="block text-xs text-madera-700">{item.engraving}</span>}
                </span>
                <span className="shrink-0 text-sm font-semibold whitespace-nowrap text-nogal">{item.price}</span>
              </li>
            )
          })}
        </ul>
        {breakdown.length > 0 && (
          <dl className="grid gap-0.5 border-t border-dashed border-linea px-3.5 py-2 text-xs text-carbon-600">
            {breakdown.map((t) => (
              <div key={t.label} className="flex justify-between">
                <dt>{t.label}</dt>
                <dd>{t.amount}</dd>
              </div>
            ))}
          </dl>
        )}
        {total && (
          <div className="flex items-baseline justify-between gap-3 bg-nogal px-3.5 py-2.5 text-marfil">
            <span className="text-[0.7rem] tracking-[0.08em] text-beige/80 uppercase">Total a pagar</span>
            <span className="font-display text-xl text-ambar">{total.amount}</span>
          </div>
        )}
        {summary.note && <p className="border-t border-linea bg-beige/50 px-3.5 py-2.5 text-xs text-carbon">{summary.note}</p>}
        <dl className="grid gap-2 border-t border-linea px-3.5 py-3 text-sm">
          <div>
            <dt className="text-[0.65rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">A nombre de</dt>
            <dd className="text-carbon">
              <span className="block font-medium">{name}</span>
              {company && <span className="block text-xs text-carbon-600">{company[2]}</span>}
              {contact.map((c) => (
                <span key={c} className="block text-xs break-all text-carbon-600">
                  {c}
                </span>
              ))}
            </dd>
          </div>
          <div>
            <dt className="text-[0.65rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">Entrega en</dt>
            <dd className="text-carbon">{summary.address}</dd>
          </div>
        </dl>
      </article>
      {summary.rest && <RichText text={summary.rest} />}
      {summary.paysNow && onCancel && onAsk && (
        <section aria-label="Forma de pago" className="grid gap-2">
          <p className="font-medium text-nogal">¿Cómo quieres pagar?</p>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: CHOICE_YAPE_PLIN, hint: 'Desde tu celular' },
              { value: CHOICE_DEPOSIT, hint: 'Transferencia bancaria' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => onAsk(option.value)}
                className="grid min-h-14 content-center rounded-xl bg-nogal px-3 py-2 text-left text-marfil transition-all duration-200 active:scale-95 hover:bg-madera-700"
              >
                <span className="text-sm font-semibold">{option.value}</span>
                <span className="text-[0.7rem] text-beige/80">{option.hint}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-carbon-600">Al elegir, registro tu pedido.</p>
        </section>
      )}
      {onCancel && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {summary.paysNow && onAsk && (
            <button type="button" onClick={onAddMore ?? (() => onAsk('Agregar otra tabla'))} className="min-h-9 rounded-full border border-linea bg-white px-3.5 text-xs font-semibold text-nogal transition-all duration-200 active:scale-95 hover:bg-beige">
              + Agregar otra tabla
            </button>
          )}
          <button type="button" onClick={onCancel} className="min-h-9 px-1 text-xs font-semibold text-madera-700 underline-offset-4 hover:underline">
            Cancelar pedido
          </button>
        </div>
      )}
    </div>
  )
}

export function ChatBody({ body, typing = false, onAsk, onSeeAll, onCancel, onUpload, onAddMore }: { body: string; typing?: boolean; onAsk?: (message: string) => void; onSeeAll?: () => void; onCancel?: () => void; onUpload?: () => void; onAddMore?: () => void }) {
  const { text, inFlow } = splitFlowFooter(body)
  const pay = parsePaymentRequest(text)
  if (pay) return <PaymentCard pay={pay} onUpload={onUpload} />
  const summary = parseOrderSummary(text)
  if (summary) return <OrderSummaryCard summary={summary} onAsk={onAsk} onCancel={inFlow ? onCancel : undefined} onAddMore={onAddMore} />
  return (
    <>
      <ChatContent body={text} typing={typing} onAsk={onAsk} onSeeAll={onSeeAll} />
      {inFlow && onCancel && (
        <button
          type="button"
          className="mt-2 inline-flex min-h-9 items-center rounded-full border border-madera-700/60 px-4 text-xs font-semibold text-madera-700 transition-all duration-200 active:scale-95 hover:bg-madera-700 hover:text-marfil"
          onClick={onCancel}
        >
          Cancelar
        </button>
      )}
    </>
  )
}

/** Texto de un mensaje del asistente: precios en tarjetas, líneas de pedido y total destacado. `typing` escribe el texto simple poco a poco. */
function ChatContent({ body, typing = false, onAsk, onSeeAll }: { body: string; typing?: boolean; onAsk?: (message: string) => void; onSeeAll?: () => void }) {
  const blocks = parseBody(body)
  if (blocks.every((b) => b.kind === 'text')) return <RichText text={body} typing={typing} />
  return (
    <div className="grid gap-1.5">
      {blocks.map((b, i) => {
        if (b.kind === 'product') {
          // Los modelos seguidos forman un solo carrusel: se dibuja al llegar el primero.
          if (blocks[i - 1]?.kind === 'product') return null
          const items: ProductBlock[] = []
          for (let j = i; blocks[j]?.kind === 'product'; j++) items.push(blocks[j] as ProductBlock)
          return <ProductCarousel key={i} items={items} onAsk={onAsk} onSeeAll={onSeeAll} />
        }
        if (b.kind === 'preview') return <PreviewCarousel key={i} marker={b} onAsk={onAsk} />
        if (b.kind === 'whatsapp')
          return (
            <div key={i} className="flex flex-wrap gap-2">
              <WhatsappButton marker={b} />
            </div>
          )
        if (b.kind === 'text') return <RichText key={i} text={b.text} />
        if (b.kind === 'price') {
          const photo = photoForModel(b.name)
          return (
            <div key={i} className="flex items-center gap-3 rounded-xl border border-linea bg-marfil p-1.5 pr-3">
              {photo && <img src={photo.src} alt={photo.alt} loading="lazy" className="size-14 shrink-0 rounded-lg object-cover" />}
              <div className="min-w-0 flex-1 leading-tight">
                <p className="font-medium text-nogal">{b.name}</p>
                <p className="mt-0.5 text-xs text-carbon-600">
                  desde <strong className="font-display text-base whitespace-nowrap text-madera-700">{b.price}</strong>
                </p>
              </div>
            </div>
          )
        }
        if (b.kind === 'line')
          return (
            <div key={i} className="flex items-baseline justify-between gap-3 border-b border-dashed border-linea pb-1">
              <span>{b.label}</span>
              <span className="font-semibold whitespace-nowrap text-nogal">{b.amount}</span>
            </div>
          )
        return (
          <div key={i} className="rounded-xl bg-nogal px-3.5 py-2.5 text-marfil">
            <p className="text-[0.7rem] tracking-[0.08em] text-beige/80 uppercase">{b.label ?? 'Total estimado'}</p>
            <p className="font-display text-xl text-ambar">{b.amount}</p>
            {b.note && <p className="mt-0.5 text-xs text-beige/90">{b.note}</p>}
          </div>
        )
      })}
    </div>
  )
}
