import { corporateExamples, PENDING_SLOTS, type CorporateSegment } from '../../content/corporate-examples'
import { openChat } from '../chat/open-chat'

function PendingSlot({ label }: { label: string }) {
  return (
    <li className="grid aspect-[3/4] place-items-center rounded-lg border border-dashed border-linea bg-beige/40 p-4 text-center">
      <span className="text-sm font-semibold text-carbon-600">{label}</span>
    </li>
  )
}

function Segment({ segment }: { segment: CorporateSegment }) {
  const { pendingLabel } = corporateExamples
  const hasExamples = segment.examples.length > 0

  return (
    <div className="grid gap-5">
      <div>
        <h3 className="text-2xl text-carbon sm:text-3xl">{segment.title}</h3>
        <p className="mt-2 max-w-md text-carbon-600">{segment.body}</p>
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3" aria-label={`Ejemplos: ${segment.title}`}>
        {hasExamples
          ? segment.examples.map((example) => (
              <li key={example.src} className="relative overflow-hidden rounded-lg bg-beige/50">
                <img src={example.src} alt={example.alt} width={960} height={1280} loading="lazy" decoding="async" className="aspect-[3/4] w-full object-cover" />
                <p className="absolute inset-x-0 bottom-0 bg-linear-to-t from-nogal-800/90 to-transparent px-4 pt-10 pb-3 text-sm font-semibold text-marfil">{example.label}</p>
              </li>
            ))
          : Array.from({ length: PENDING_SLOTS }, (_, i) => <PendingSlot key={i} label={pendingLabel} />)}
      </ul>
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
  const { eyebrow, title, note, segments } = corporateExamples

  return (
    <div className="mx-auto mt-20 w-full max-w-6xl px-5 text-carbon sm:mt-28 sm:px-8">
      <p className="text-xs font-semibold tracking-[0.22em] text-madera-700 uppercase">{eyebrow}</p>
      <h2 className="title-script mt-4 max-w-2xl text-4xl text-carbon sm:text-5xl">{title}</h2>
      <p className="mt-4 max-w-xl text-carbon-600">{note}</p>
      <div className="mt-10 grid gap-14 lg:grid-cols-2 lg:gap-12">
        {segments.map((segment) => (
          <Segment key={segment.id} segment={segment} />
        ))}
      </div>
    </div>
  )
}
