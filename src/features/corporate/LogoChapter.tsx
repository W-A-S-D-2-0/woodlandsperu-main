import { useId, useRef, useState, type CSSProperties } from 'react'
import { engravingFonts, engravingMotifs, engravingPositions, naturalAlign, type EngravingFont, type EngravingMotif as MotifValue, type EngravingPosition } from '../../content/engraving'
import { homeContent, landingImages } from '../../content/home'
import { usePointerDepth } from '../../hooks/useScrollProgress'
import { openChat } from '../chat/open-chat'
import { alignClass, fontClass, motifHeight } from '../engraving/EngravingBoard'
import { EngravingMotif } from '../engraving/EngravingMotif'
import { EngravedLogo, FontPicker, LogoUpload, MotifPicker, PositionPicker, useLogoFile } from '../engraving/EngravingPickers'
import { cleanLine, engravingFontSize } from '../engraving/engraving-logic'
import { defaultCorporate, type CorporateValues } from './logo-logic'

/** Dónde queda el bloque grabado (logo, texto y dibujo) sobre la foto de la tabla. */
const placement: Record<EngravingPosition, CSSProperties> = {
  center: { inset: 0, justifyContent: 'center' },
  'top-left': { top: '10%', left: '7%' },
  'top-right': { top: '10%', right: '7%' },
  'bottom-left': { bottom: '10%', left: '7%' },
  'bottom-right': { bottom: '10%', right: '7%' },
}
const TEXT_MAX = 40

const inputClass =
  'min-h-12 w-full rounded-lg border border-linea bg-white px-4 text-base text-carbon placeholder:text-carbon-600/60 focus-visible:border-carbon'

function Labeled({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-carbon">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-xs text-carbon-600">{hint}</p>}
    </div>
  )
}

/**
 * Panel "Para tu empresa" del capítulo 4; lo envuelve PersonalizeChapter. La persona sube su logo y lo ve grabado sobre la tabla; la tabla
 * se inclina y brilla siguiendo el puntero (solo con ratón y sin "reducir movimiento"). El archivo
 * NO se envía todavía (requiere almacenamiento aprobado): solo viaja su nombre y lo que se escribió.
 */
export function LogoChapter() {
  const sectionRef = useRef<HTMLDivElement>(null)
  usePointerDepth(sectionRef)
  const [values, setValues] = useState<CorporateValues>(defaultCorporate)
  const { logo, error, onFile, clear } = useLogoFile()
  const [scale, setScale] = useState(45)
  // «Más opciones», como en «Para ti»: dónde va el grabado, la letra de un texto opcional y un dibujo.
  const [text, setText] = useState('')
  const [position, setPosition] = useState<EngravingPosition>('center')
  const [font, setFont] = useState<EngravingFont>('classic')
  const [motif, setMotif] = useState<MotifValue>('none')
  const [showMore, setShowMore] = useState(false)
  const boardImage = landingImages.engraveBoard
  const { audiences } = homeContent
  const [, restaurants, companies] = audiences.items

  const cleanText = cleanLine(text.trim(), TEXT_MAX).trim()
  const textSize = engravingFontSize(cleanText, font, 'line1', position === 'center' ? 70 : 45)
  const corner = position !== 'center'
  const label = <T extends string>(options: readonly { value: T; label: string }[], value: T) => options.find((o) => o.value === value)?.label ?? value
  const choicesSummary = [label(engravingPositions, position), `Letra ${label(engravingFonts, font).toLowerCase()}`, label(engravingMotifs, motif)].join(' · ')

  function order() {
    const quantity = Number.isFinite(values.quantity) && values.quantity >= 1 ? Math.trunc(values.quantity) : 10
    const details = [
      logo ? `archivo del logo: ${cleanLine(logo.name, 80)}` : null,
      cleanText && `texto: "${cleanText}"`,
      `posición: ${label(engravingPositions, position).toLowerCase()}`,
      cleanText && `letra: ${label(engravingFonts, font).toLowerCase()}`,
      motif !== 'none' && `dibujo: ${label(engravingMotifs, motif).toLowerCase()}`,
      values.size.trim() && `medida: ${values.size.trim()}`,
      values.when.trim() && `para: ${values.when.trim()}`,
    ].filter(Boolean)
    openChat(`Quiero hacer un pedido de ${quantity} tablas con el logo de mi empresa${details.length ? ` (${details.join('; ')})` : ''}`)
  }

  return (
    <div ref={sectionRef} className="chapter text-carbon">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
        {/* La tabla con el logo grabado: se inclina y brilla con el puntero. */}
        <div className="sticky top-16 z-20 -mx-5 bg-marfil/95 px-5 pt-2 pb-3 backdrop-blur-sm sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none [perspective:1100px]">
          <div className="rounded-lg bg-[radial-gradient(circle_at_50%_35%,var(--color-marfil),var(--color-beige)_75%)] p-4 shadow-[0_30px_60px_-40px_rgb(43_33_24/0.55)] ring-1 ring-linea sm:p-8">
          <div
            role="img"
            aria-label={logo ? `Vista previa de la tabla con tu logo (${logo.name})${cleanText ? ` y el texto «${cleanText}»` : ''}` : cleanText ? `Vista previa de la tabla con el texto «${cleanText}»` : 'Vista previa de la tabla, aún sin logo'}
            className="board tilt relative mx-auto aspect-[3/2] max-h-[34dvh] w-full overflow-hidden rounded-2xl lg:max-h-none"
            style={boardImage ? { backgroundImage: `url(${boardImage.src})`, backgroundSize: 'cover' } : undefined}
          >
            {/* El mismo tono de teca que en «Para ti». */}
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-ambar/40 mix-blend-multiply" />
            {logo || cleanText || motif !== 'none' ? (
              <div className={`absolute flex flex-col gap-[0.35em] ${alignClass[naturalAlign(position)]}`} style={placement[position]}>
                <EngravingMotif motif={motif} className="text-carbon/90 mix-blend-multiply" style={{ height: motifHeight(cleanText ? textSize : 4) }} />
                {logo && <EngravedLogo logo={logo} width={`${corner ? Math.round(scale * 0.6) : scale}cqw`} />}
                {cleanText && (
                  <span className={`block leading-tight whitespace-nowrap text-carbon/90 mix-blend-multiply ${fontClass[font]}`} style={{ fontSize: `${textSize}cqw` }}>
                    {cleanText}
                  </span>
                )}
              </div>
            ) : (
              <p className="absolute inset-0 grid place-items-center px-6 text-center font-display text-[clamp(1rem,5cqw,1.75rem)] text-carbon/75 mix-blend-multiply">
                Sube tu logo y míralo grabado
              </p>
            )}
            <span aria-hidden="true" className="sheen pointer-events-none absolute inset-0" />
          </div>
          </div>
          <p className="mt-3 hidden text-center text-xs text-carbon-600 lg:block">
            Vista de referencia. El grabado final lo confirma nuestro equipo con tu archivo original, que te pediremos al confirmar tu pedido.
          </p>
        </div>

        <div className="grid gap-6">
          <div>
            <p className="text-xs font-semibold tracking-[0.22em] text-madera-700 uppercase">Para empresas</p>
            <h2 id="logo-title" className="title-script mt-4 text-4xl leading-tight text-carbon sm:text-5xl">
              Tablas con el logo de tu empresa.
            </h2>
            <ul className="mt-5 grid gap-3 text-carbon-600">
              {[restaurants, companies].map((item) => (
                <li key={item?.title}>
                  <strong className="font-semibold text-carbon">{item?.title}.</strong> {item?.body}
                </li>
              ))}
            </ul>
          </div>

          <div className="grid gap-1.5">
            <p className="text-sm font-semibold text-carbon">Tu logo</p>
            <LogoUpload logo={logo} error={error} onFile={onFile} onClear={clear} />
          </div>
          {logo && (
            <Labeled label="Tamaño del logo en la vista previa">
              {(id) => <input id={id} type="range" min={20} max={70} value={scale} onChange={(e) => setScale(Number(e.target.value))} className="min-h-11 w-full accent-carbon" />}
            </Labeled>
          )}

          <Labeled label="Texto junto al logo (opcional)" hint="Un lema, el nombre del local o una fecha.">
            {(id) => <input id={id} className={inputClass} maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />}
          </Labeled>

          {/* Las mismas opciones que en «Para ti»: dónde va el grabado (logo incluido), la letra y un dibujo. */}
          <div>
            <button
              type="button"
              aria-expanded={showMore}
              aria-controls="logo-more"
              onClick={() => setShowMore((v) => !v)}
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-linea bg-white/80 px-4 py-3 text-left transition-colors hover:border-carbon"
            >
              <span className="grid min-w-0 gap-0.5">
                <span className="text-sm font-semibold text-carbon">Más opciones (opcional)</span>
                <span className="truncate text-xs text-carbon-600">{choicesSummary}</span>
              </span>
              <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-5 shrink-0 text-carbon transition-transform duration-300 ${showMore ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {showMore && (
              <div id="logo-more" className="mt-5 grid animate-rise gap-6">
                <PositionPicker name="logo" value={position} onChange={setPosition} />
                <FontPicker name="logo" value={font} sample={cleanText || 'Tu marca'} onChange={setFont} />
                <MotifPicker name="logo" value={motif} onChange={setMotif} />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Labeled label="Unidades">
              {(id) => (
                <input
                  id={id}
                  type="number"
                  min={1}
                  
                  inputMode="numeric"
                  className={inputClass}
                  value={values.quantity}
                  onChange={(e) => setValues((v) => ({ ...v, quantity: e.target.valueAsNumber }))}
                />
              )}
            </Labeled>
            <Labeled label="Medida aproximada (opcional)">
              {(id) => <input id={id} className={inputClass} maxLength={120} value={values.size} onChange={(e) => setValues((v) => ({ ...v, size: e.target.value }))} />}
            </Labeled>
          </div>
          <Labeled label="¿Para cuándo lo necesitas? (opcional)" hint="El plazo real te lo confirma el equipo.">
            {(id) => <input id={id} className={inputClass} maxLength={120} value={values.when} onChange={(e) => setValues((v) => ({ ...v, when: e.target.value }))} />}
          </Labeled>

          <div>
            <button
              type="button"
              onClick={order}
              className="inline-flex min-h-12 items-center justify-center rounded-md px-7 text-xs font-semibold tracking-[0.18em] uppercase transition-colors bg-carbon text-marfil hover:bg-nogal"
            >
              Hacer el pedido por el chat
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
