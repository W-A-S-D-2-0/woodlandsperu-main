import { useState } from 'react'
import { Lightbox } from '../../components/ui/Lightbox'
import { corporateExamples, PENDING_SLOTS, type CorporateSegment } from '../../content/corporate-examples'
import { openChat } from '../chat/open-chat'

function PendingSlot({ label }: { label: string }) {
  return (
    <li className="grid aspect-square place-items-center rounded-lg border border-dashed border-linea bg-beige/40 p-4 text-center">
      <span className="text-sm font-semibold text-carbon-600">{label}</span>
    </li>
  )
}

function Segment({ segment }: { segment: CorporateSegment }) {
  const { pendingLabel } = corporateExamples
  const hasExamples = segment.examples.length > 0
  // Sin textos sobre las fotos (pedido del equipo, 2026-11-16): se tocan para verlas en grande.
  const [open, setOpen] = useState<number | null>(null)

  return (
    <div className="grid gap-5">
      <div>
        <h3 className="text-2xl text-carbon sm:text-3xl">{segment.title}</h3>
        <p className="mt-2 max-w-md text-carbon-600">{segment.body}</p>
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3" aria-label={`Ejemplos: ${segment.title}`}>
        {hasExamples
          ? segment.examples.map((example, index) => (
              <li key={example.src} className="overflow-hidden rounded-lg bg-beige/50">
                <button type="button" onClick={() => setOpen(index)} aria-label={`Ver en grande: ${example.label}`}className="group block w-full cursor-zoom-in">
                  <img src={example.src} alt={example.alt} width={960} height={960} loading="lazy" decoding="async" className="aspect-square w-full object-cover transition-transform duration-500 ease-suave group-hover:scale-105" />
                </button>
              </li>
            ))
          : Array.from({ length: PENDING_SLOTS }, (_, i) => <PendingSlot key={i} label={pendingLabel} />)}
      </ul>
      {open !== null && <Lightbox images={segment.examples.map(({ src, alt }) => ({ src, alt }))} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
      <div>
        <button
          type="button"
          onClick={() => openChat(segment.chat)}
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-carbon px-6 text-sm font-semibold text-carbon transition-colors hover:bg-carbon hover:text-marfil"
        >
          {segment.cta}
        </button>
      </div>
    </div>
  )
}

/** Ejemplos de la línea corporativa (hoteles y bares), sin precios: se cotiza según la cantidad. */
export function CorporateExamples() {
  const { eyebrow, title, note, photosNote, segments } = corporateExamples

  return (
    <div className="mx-auto mt-20 w-full max-w-6xl px-5 text-carbon sm:mt-28 sm:px-8">
      <p className="text-xs font-semibold tracking-[0.22em] text-madera-700 uppercase">{eyebrow}</p>
      <h2 className="title-script mt-4 max-w-2xl text-4xl text-carbon sm:text-5xl">{title}</h2>
      <p className="mt-4 max-w-xl text-carbon-600">{note}</p>
      <p className="mt-2 max-w-xl text-xs text-carbon-600/80">{photosNote}</p>
      <div className="mt-10 grid gap-14 lg:grid-cols-2 lg:gap-12">
        {segments.map((segment) => (
          <Segment key={segment.id} segment={segment} />
        ))}
      </div>
    </div>
  )
}
