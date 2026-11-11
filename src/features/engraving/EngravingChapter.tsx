import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  engravingAligns,
  engravingContent,
  engravingFonts,
  engravingLimits,
  engravingMotifs,
  engravingPositions,
  engravingSizes,
  type EngravingAlign,
  type EngravingFont,
  type EngravingMotif as MotifValue,
  type EngravingPosition,
} from '../../content/engraving'
import { boardScale, boardShapeForSize, boardSize } from '../../content/board-shapes'
import { modelPhotos } from '../../content/model-photos'
import { useCatalog } from '../catalog/use-catalog'
import { openChat, SELECT_MODEL_EVENT, type SelectedModel } from '../chat/open-chat'
import { alignClass, blockClass, BoardSilhouette, fontClass, motifHeight, textPlacement, textShape } from './EngravingBoard'
import { EngravingMotif, motifLabel } from './EngravingMotif'
import {
  defaultEngraving,
  effectiveAlign,
  engravingSummary,
  engravingFontSize,
  hasEngravingText,
  normalizeEngraving,
  type EngravingValues,
} from './engraving-logic'

/** «65*46*4» → «65 × 46 × 4 cm». */
const sizeLabel = (dimensions: string) => `${dimensions.replaceAll('*', ' × ')} cm`

const inputClass =
  'min-h-12 w-full rounded-lg border border-linea bg-white px-4 text-base text-carbon placeholder:text-carbon-600/60 focus-visible:border-carbon'

/** Botón de opción con esquinas suaves. */
const optionClass = (on: boolean) =>
  `cursor-pointer rounded-lg border transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-carbon ${
    on ? 'border-carbon bg-carbon text-marfil' : 'border-linea bg-white text-carbon hover:border-carbon'
  }`

/** Encabezado de cada paso: número en un círculo cobre y título. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3" aria-label={title}>
      <h3 className="flex items-center gap-2.5 font-display text-xl text-carbon">
        <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-madera/15 text-sm text-madera-700">
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  )
}

function Labeled({ label, hint, count, children }: { label: string; hint?: string; count?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-carbon">
          {label}
        </label>
        {count && <span className="text-xs text-carbon-600 tabular-nums">{count}</span>}
      </div>
      {children(id)}
      {hint && <p className="text-xs text-carbon-600">{hint}</p>}
    </div>
  )
}

/** Dónde va el grabado: un dibujo de la tabla con un punto en cada lugar posible. */
const spot: Record<EngravingPosition, string> = {
  'top-left': 'top-[8%] left-[6%]',
  'top-right': 'top-[8%] right-[6%]',
  'bottom-left': 'bottom-[8%] left-[6%]',
  'bottom-right': 'bottom-[8%] right-[6%]',
  center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
}

function PositionPicker({ value, onChange }: { value: EngravingPosition; onChange: (value: EngravingPosition) => void }) {
  const chosen = engravingPositions.find((p) => p.value === value)?.label
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Dónde va el grabado</legend>
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative aspect-[3/2] w-52 max-w-full rounded-lg border border-madera/40 bg-arena shadow-[inset_0_2px_8px_rgb(43_33_24/0.18)]">
          {engravingPositions.map((p) => {
            const on = p.value === value
            return (
              <label key={p.value} className={`absolute ${spot[p.value]} grid size-10 cursor-pointer place-items-center has-[:focus-visible]:rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-carbon`} title={p.label}>
                <input type="radio" name="engrave-position" value={p.value} checked={on} onChange={() => onChange(p.value)} className="sr-only" />
                <span className="sr-only">{p.label}</span>
                <span
                  aria-hidden="true"
                  className={`grid size-7 place-items-center rounded-full border-2 transition-colors ${on ? 'border-carbon bg-carbon' : 'border-carbon/40 bg-marfil/80 hover:border-carbon'}`}
                >
                  {on && <span className="size-2 rounded-full bg-marfil" />}
                </span>
              </label>
            )
          })}
        </div>
        <p className="text-sm text-carbon-600">
          <span className="block font-semibold text-carbon">{chosen}</span>
          Toca un punto de la tabla.
        </p>
      </div>
    </fieldset>
  )
}

/** Letra: cada opción muestra el texto escrito en esa letra. */
function FontPicker({ value, sample, onChange }: { value: EngravingFont; sample: string; onChange: (value: EngravingFont) => void }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Letra</legend>
      <div className="grid grid-cols-3 gap-2">
        {engravingFonts.map((f) => {
          const on = f.value === value
          return (
            <label key={f.value} className={`grid min-h-16 place-items-center gap-0.5 px-2 py-2 text-center ${optionClass(on)}`}>
              <input type="radio" name="engrave-font" value={f.value} checked={on} onChange={() => onChange(f.value)} className="sr-only" />
              <span className={`block max-w-full truncate ${fontClass[f.value]} ${f.value === 'modern' ? 'text-sm' : 'text-2xl'}`}>{sample}</span>
              <span className={`text-[11px] font-semibold tracking-[0.16em] uppercase ${on ? 'text-marfil/80' : 'text-carbon-600'}`}>{f.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Alinear: tres íconos de líneas. */
function AlignIcon({ align }: { align: EngravingAlign }) {
  const start = (width: number) => (align === 'left' ? 4 : align === 'center' ? 12 - width / 2 : 20 - width)
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {[16, 10, 14].map((width, i) => (
        <line key={i} x1={start(width)} x2={start(width) + width} y1={7 + i * 5} y2={7 + i * 5} />
      ))}
    </svg>
  )
}

function AlignPicker({ value, onChange }: { value: EngravingAlign; onChange: (value: EngravingAlign) => void }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Alinear las líneas entre sí</legend>
      <div className="flex flex-wrap gap-2">
        {engravingAligns.map((a) => {
          const on = a.value === value
          return (
            <label key={a.value} className={`flex min-h-12 items-center gap-2 px-4 text-sm font-semibold ${optionClass(on)}`}>
              <input type="radio" name="engrave-align" value={a.value} checked={on} onChange={() => onChange(a.value)} className="sr-only" />
              <AlignIcon align={a.value} />
              {a.label}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Dibujo: se ven los propios dibujos. */
function MotifPicker({ value, onChange }: { value: MotifValue; onChange: (value: MotifValue) => void }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Dibujo</legend>
      <div className="grid grid-cols-4 gap-2">
        {engravingMotifs.map((m) => {
          const on = m.value === value
          return (
            <label key={m.value} className={`grid min-h-20 place-items-center gap-1.5 px-1 py-2.5 text-center ${optionClass(on)}`}>
              <input type="radio" name="engrave-motif" value={m.value} checked={on} onChange={() => onChange(m.value)} className="sr-only" />
              {m.value === 'none' ? (
                <span aria-hidden="true" className="grid h-8 place-items-center text-2xl leading-none">
                  —
                </span>
              ) : (
                <EngravingMotif motif={m.value} style={{ height: '2rem' }} />
              )}
              <span className="text-xs font-semibold">{m.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Una línea grabada: capa oscura (ya quemada) y capa de brasa (el frente que avanza). */
function EngravedLine({ text, font, size, runKey, animate, light = false }: { text: string; font: EngravingFont; size: number; runKey: string; animate: boolean; light?: boolean }) {
  const base = `${fontClass[font]} leading-tight whitespace-nowrap`
  return (
    <span key={runKey} className={`relative block ${animate ? 'burn-run' : ''}`} style={{ fontSize: `${size}cqw` }}>
      <span className={`burn block ${light ? 'text-marfil' : 'text-carbon/90 mix-blend-multiply'} ${base}`}>{text}</span>
      <span aria-hidden="true" className={`burn-heat absolute inset-0 block text-brasa [text-shadow:0_0_10px_var(--color-ambar)] ${base}`}>
        {text}
      </span>
    </span>
  )
}

/**
 * Panel "Para ti" del capítulo 4 · El grabado (pico de la página); lo envuelve PersonalizeChapter. Quien visita elige
 * su tabla, escribe lo que quiere grabar y lo ve quemarse sobre ella. Lo escrito, la posición y la letra viajan a la
 * cotización como personalización de la variante elegida: no hay que volver a escribirlo.
 */
export function EngravingChapter() {
  const { state: catalog } = useCatalog()
  const sectionRef = useRef<HTMLDivElement>(null)
  const [values, setValues] = useState<EngravingValues>(defaultEngraving)
  const [inView, setInView] = useState(false)
  const [productId, setProductId] = useState('')
  const [variantId, setVariantId] = useState('')
  // Lo que ya está grabado en la tabla: se actualiza cuando la persona deja de escribir, así el
  // quemado no se reinicia en cada tecla.
  const [burned, setBurned] = useState<EngravingValues | null>(null)
  const [runKey, setRunKey] = useState(0)
  // Cantidad que se eligió en el chat antes de venir a personalizar; sin ella se pide como siempre.
  const [quantity, setQuantity] = useState<number | null>(null)
  // Lo simple a la vista; la segunda línea y las demás opciones, solo si se piden.
  const [showLine2, setShowLine2] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [pickingBoard, setPickingBoard] = useState(false)

  const products = useMemo(() => (catalog.kind === 'ok' ? catalog.data.products : []), [catalog])
  // Sin elección todavía se muestra el primer modelo: la vista previa siempre tiene una tabla real.
  const product = products.find((p) => p.id === productId) ?? products.find((p) => p.variants.length > 0) ?? null
  const variant = product?.variants.find((v) => v.id === variantId) ?? product?.variants[0] ?? null

  // El chat trae el modelo y la cantidad ya elegidos: se reflejan en los selectores de esta sección.
  useEffect(() => {
    const onSelect = (event: Event) => {
      const pick = (event as CustomEvent<SelectedModel>).detail
      const found = products.find((p) => p.name === pick.product)
      if (!found) return
      setProductId(found.id)
      setVariantId(found.variants.find((v) => v.name === pick.variant)?.id ?? found.variants[0]?.id ?? '')
      setQuantity(pick.quantity)
    }
    window.addEventListener(SELECT_MODEL_EVENT, onSelect)
    return () => window.removeEventListener(SELECT_MODEL_EVENT, onSelect)
  }, [products])

  useEffect(() => {
    const element = sectionRef.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setInView(true)
          observer.disconnect()
        }
      },
      { threshold: 0.35 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const timer = setTimeout(
      () => {
        if (hasEngravingText(values)) {
          setBurned(normalizeEngraving(values))
          setRunKey((n) => n + 1)
        } else {
          setBurned(null)
        }
      },
      hasEngravingText(values) ? 600 : 0,
    )
    return () => clearTimeout(timer)
  }, [values])

  // La silueta y el tamaño de la tabla elegida: la más grande del catálogo se dibuja a lo ancho y las demás en proporción.
  const largest = Math.max(0, ...products.flatMap((p) => p.variants.map((v) => boardSize(v.dimensionsLabel)?.width ?? 0)))
  const shape = boardShapeForSize(product?.name, variant?.dimensionsLabel)
  const scale = boardScale(variant?.dimensionsLabel, largest)
  const writeShape = textShape(shape)

  const set = <K extends keyof EngravingValues>(key: K, value: EngravingValues[K]) => setValues((v) => ({ ...v, [key]: value }))
  // Al mover el grabado de lugar, la alineación vuelve a la de esa posición (se puede cambiar después).
  const setPosition = (position: EngravingValues['position']) => setValues((v) => ({ ...v, position, align: null }))
  const pickProduct = (id: string) => {
    setProductId(id)
    setVariantId(products.find((p) => p.id === id)?.variants[0]?.id ?? '')
  }
  const ready = hasEngravingText(values)
  const clean = burned
  // Lo que se dibuja: lo ya grabado o, mientras no hay texto, las opciones elegidas.
  const shown = clean ?? values
  const size1 = clean ? engravingFontSize(clean.line1, clean.font, 'line1', writeShape.room, clean.sizes, !!clean.line2) : 0
  const size2 = clean ? engravingFontSize(clean.line2, clean.font, 'line2', writeShape.room, clean.sizes, true) : 0
  const sample = values.line1.trim() || 'Andrea'
  // «Escribe lo que quieras grabar» + «y míralo nacer en la tabla.»: se parte en la última « y ».
  const cut = engravingContent.title.lastIndexOf(' y ')
  const titleStart = cut > 0 ? engravingContent.title.slice(0, cut) : engravingContent.title
  const titleEnd = cut > 0 ? engravingContent.title.slice(cut + 1) : ''
  // Resumen de lo ya elegido, para que se sepa qué hay dentro de «Más opciones» sin abrirlo.
  const choicesSummary = [
    engravingPositions.find((p) => p.value === values.position)?.label,
    `Letra ${engravingFonts.find((f) => f.value === values.font)?.label.toLowerCase()}`,
    engravingMotifs.find((m) => m.value === values.motif)?.label,
  ].join(' · ')

  function order() {
    if (!ready) return
    // El chat recibe el modelo y el grabado ya escritos: no hay que repetirlos.
    const what = variant && product ? `${product.name} · ${variant.name}` : 'una tabla grabada'
    if (quantity) openChat(`Quiero ${quantity} ${quantity === 1 ? 'unidad' : 'unidades'} de ${what}. ${engravingSummary(values)}`)
    else openChat(`Quiero pedir ${what}. ${engravingSummary(values)}`)
  }

  const cta = (
    <div className="grid gap-2">
      <button
        type="button"
        disabled={!ready}
        onClick={order}
        className="inline-flex min-h-14 w-full items-center justify-center rounded-md bg-carbon px-7 text-xs font-semibold tracking-[0.18em] text-marfil uppercase transition-colors hover:bg-nogal disabled:cursor-not-allowed disabled:opacity-40"
      >
        {engravingContent.cta}
      </button>
      {!ready && <p className="text-center text-xs text-carbon-600">Escribe lo que quieres grabar para continuar.</p>}
    </div>
  )

  return (
    <div ref={sectionRef} className="relative text-carbon">
      <div className="mx-auto grid w-full max-w-6xl items-start gap-12 px-5 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14 [&>*]:min-w-0">
        {/* min-w-0: en el celular ningún control ensancha la página. */}
        <div className="grid min-w-0 gap-7 [&>*]:min-w-0">
          <div>
            <p className="text-xs font-semibold tracking-[0.22em] text-madera-700 uppercase">{engravingContent.eyebrow}</p>
            <h2 id="engrave-title" className="mt-4 font-sans text-2xl leading-snug font-semibold tracking-[0.14em] text-carbon uppercase sm:text-3xl">
              {/* Misma letra que «Un nombre, una frase, una fecha» (sans en mayúsculas), al tamaño del título; el remate en manuscrita. */}
              {titleStart}
              {titleEnd && <span className="title-script mt-1 block text-4xl leading-tight tracking-normal text-madera-700 normal-case sm:text-5xl">{titleEnd}</span>}
            </h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-carbon-600">{engravingContent.body}</p>
          </div>

          {products.length > 0 && (
            <Step n={1} title="Elige tu tabla">
              {/* La tabla elegida en una sola tarjeta; las 8 tablas, en grande, solo al tocar «Cambiar tabla». */}
              {product && (
                <button
                  type="button"
                  aria-expanded={pickingBoard}
                  aria-controls="engrave-boards"
                  onClick={() => setPickingBoard((v) => !v)}
                  className="group flex w-full items-center gap-3 rounded-lg border border-linea bg-white/85 p-2.5 pr-3 text-left transition-colors hover:border-carbon sm:gap-4 sm:pr-4"
                >
                  <span className="block size-16 shrink-0 overflow-hidden rounded-md bg-beige sm:size-20">
                    {modelPhotos[product.slug] && (
                      <img src={modelPhotos[product.slug]!.bare?.src ?? modelPhotos[product.slug]!.src} alt="" className="h-full w-full object-cover" />
                    )}
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-display text-xl leading-tight text-carbon sm:text-2xl">{product.name}</span>
                    <span className="truncate text-sm text-carbon-600">{product.category?.name ?? 'Tabla de teca'}</span>
                  </span>
                  <span className="shrink-0 rounded-md border border-carbon px-3 py-2 text-xs font-semibold tracking-[0.12em] text-carbon uppercase transition-colors group-hover:bg-carbon group-hover:text-marfil sm:px-4">
                    {pickingBoard ? 'Cerrar' : (
                      <>
                        Cambiar<span className="hidden sm:inline"> tabla</span>
                      </>
                    )}
                  </span>
                </button>
              )}
              {pickingBoard && (
                <div id="engrave-boards" role="radiogroup" aria-label="Modelo de tabla" className="grid animate-rise grid-cols-2 gap-3 sm:grid-cols-4">
                  {products
                    .filter((p) => p.variants.length > 0)
                    .map((p) => {
                      const photo = modelPhotos[p.slug]
                      const on = p.id === product?.id
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => {
                            pickProduct(p.id)
                            setPickingBoard(false)
                          }}
                          className="group grid content-start gap-2 text-left"
                        >
                          <span className={`block aspect-square overflow-hidden rounded-lg bg-beige ring-offset-2 ring-offset-marfil ${on ? 'ring-2 ring-carbon' : 'ring-1 ring-linea group-hover:ring-carbon/50'}`}>
                            {photo && (
                              <img src={photo.bare?.src ?? photo.src} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 ease-suave group-hover:scale-105" />
                            )}
                          </span>
                          <span className={`text-sm leading-tight ${on ? 'font-semibold text-carbon' : 'text-carbon-600'}`}>{p.name}</span>
                        </button>
                      )
                    })}
                </div>
              )}
              {product && product.variants.length > 1 && (
                <fieldset className="flex flex-wrap items-center gap-2">
                  <legend className="sr-only">Tamaño</legend>
                  <span aria-hidden="true" className="mr-1 text-sm font-semibold text-carbon">Tamaño</span>
                  <div className="contents">
                    {product.variants.map((v) => {
                      const on = v.id === variant?.id
                      return (
                        <label key={v.id} title={v.dimensionsLabel ? sizeLabel(v.dimensionsLabel) : undefined} className={`flex min-h-10 items-center px-4 text-sm font-semibold ${optionClass(on)}`}>
                          <input type="radio" name="engrave-size" value={v.id} checked={on} onChange={() => setVariantId(v.id)} className="sr-only" />
                          {v.name}
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              )}
            </Step>
          )}

          <Step n={products.length > 0 ? 2 : 1} title="Escribe tu texto">
            <Labeled label="¿Qué grabamos?" count={`${values.line1.length}/${engravingLimits.line1}`}>
              {(id) => (
                <input
                  id={id}
                  className={inputClass}
                  maxLength={engravingLimits.line1}
                  placeholder={engravingContent.placeholder}
                  value={values.line1}
                  onChange={(e) => set('line1', e.target.value)}
                  autoComplete="off"
                />
              )}
            </Labeled>
            {/* La segunda línea solo aparece si la persona la pide: lo simple primero. */}
            {showLine2 ? (
              <Labeled label="Segunda línea (una fecha o una frase)" count={`${values.line2.length}/${engravingLimits.line2}`}>
                {(id) => <input id={id} className={inputClass} maxLength={engravingLimits.line2} value={values.line2} onChange={(e) => set('line2', e.target.value)} autoComplete="off" autoFocus />}
              </Labeled>
            ) : (
              <button type="button" onClick={() => setShowLine2(true)} className="justify-self-start text-sm font-semibold text-madera-700 underline underline-offset-4 hover:text-carbon">
                + Agregar una segunda línea
              </button>
            )}
            {showLine2 && values.line2.trim() !== '' && (
              <fieldset className="grid gap-2">
                <legend className="text-sm font-semibold text-carbon">Tamaño de las líneas</legend>
                <div className="flex flex-wrap gap-2">
                  {engravingSizes.map((s) => (
                    <label key={s.value} className={`flex min-h-10 items-center px-4 text-sm font-semibold ${optionClass(values.sizes === s.value)}`}>
                      <input type="radio" name="engrave-sizes" value={s.value} checked={values.sizes === s.value} onChange={() => set('sizes', s.value)} className="sr-only" />
                      {s.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </Step>

          {/* Lo demás ya viene elegido (esquina inferior derecha, letra clásica, sin dibujo): solo lo abre quien quiere cambiarlo. */}
          <div>
            <button
              type="button"
              aria-expanded={showMore}
              aria-controls="engrave-more"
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
              <div id="engrave-more" className="mt-5 grid animate-rise gap-6">
                <PositionPicker value={values.position} onChange={setPosition} />
                <FontPicker value={values.font} sample={sample} onChange={(v) => set('font', v)} />
                <MotifPicker value={values.motif} onChange={(v) => set('motif', v)} />
                {(values.line2.trim() !== '' || values.motif !== 'none') && (
                  <AlignPicker value={effectiveAlign(values, values.position)} onChange={(v) => set('align', v)} />
                )}
              </div>
            )}
          </div>

          {product && variant && quantity && (
            <p className="animate-chip-in rounded-lg border border-madera/50 bg-white px-4 py-2.5 text-sm text-carbon">
              Tu pedido: {quantity} {quantity === 1 ? 'tabla' : 'tablas'} · {product.name} · {variant.name}
            </p>
          )}

          {/* En el celular el botón va al final de los pasos; en la laptop, bajo la tabla. */}
          <div className="lg:hidden">{cta}</div>
        </div>

        {/* La tabla, protagonista sobre su «mesa»: se queda a la vista mientras se eligen las opciones. */}
        <div className="sticky top-16 z-20 order-first -mx-5 bg-marfil/95 px-5 pt-2 pb-3 backdrop-blur-sm sm:-mx-8 sm:px-8 lg:top-24 lg:order-last lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <div className="rounded-lg bg-[radial-gradient(circle_at_50%_35%,var(--color-marfil),var(--color-beige)_75%)] p-3 shadow-[0_30px_60px_-40px_rgb(43_33_24/0.55)] ring-1 ring-linea sm:p-8">
            <div className="mx-auto w-full max-w-[34dvh] sm:max-w-[44dvh] lg:max-w-none">
              <BoardSilhouette
                key={product?.id ?? 'generica'}
                shape={shape}
                scale={scale}
                className="animate-chip-in drop-shadow-[0_18px_22px_rgb(43_33_24/0.28)]"
                label={`Vista previa${product ? ` en la tabla ${product.name}${variant ? ` ${variant.name}` : ''}` : ''}: ${clean ? `${clean.line1}${clean.line2 ? `, ${clean.line2}` : ''}${clean.motif !== 'none' ? `, con ${motifLabel(clean.motif)}` : ''}` : 'aún sin texto'}`}
              >
                <div className={`absolute flex flex-col gap-[0.35em] ${blockClass(shown.position)} ${alignClass[effectiveAlign(shown, shown.position)]}`} style={textPlacement(shown.position, writeShape)}>
                  {clean ? (
                    <>
                      <EngravingMotif
                        key={`d-${runKey}`}
                        motif={clean.motif}
                        className={`burn burn-run ${shape.dark ? 'text-marfil' : 'text-carbon/90 mix-blend-multiply'}`}
                        style={{ height: motifHeight(Math.max(size1, clean.line2 ? size2 : 0)) }}
                      />
                      <EngravedLine text={clean.line1} font={clean.font} size={size1} runKey={`1-${runKey}`} animate light={shape.dark} />
                      {clean.line2 && <EngravedLine text={clean.line2} font={clean.font} size={size2} runKey={`2-${runKey}`} animate light={shape.dark} />}
                    </>
                  ) : (
                    <span
                      className={`block whitespace-nowrap ${shape.dark ? 'text-marfil/85' : 'text-carbon/80 mix-blend-multiply'} ${fontClass[values.font]} ${inView ? 'burn-run' : ''}`}
                      style={{ fontSize: `${engravingFontSize(engravingContent.placeholder, values.font, 'line1', writeShape.room)}cqw` }}
                    >
                      {engravingContent.placeholder}
                    </span>
                  )}
                </div>
              </BoardSilhouette>
            </div>
            {product && variant && (
              <p key={variant.id} className="mt-2 flex animate-chip-in sm:mt-4 flex-wrap items-baseline justify-center gap-x-3 text-center">
                <span className="font-display text-xl text-carbon sm:text-2xl">{product.name}</span>
                <span className="text-sm text-carbon-600">
                  {variant.name}
                  {variant.dimensionsLabel && ` · ${sizeLabel(variant.dimensionsLabel)}`}
                </span>
              </p>
            )}
          </div>
          <div className="mt-5 hidden lg:block">{cta}</div>
          <p className="mt-3 hidden text-center text-xs text-carbon-600 lg:block">{engravingContent.boardNote}</p>
        </div>
      </div>
    </div>
  )
}
