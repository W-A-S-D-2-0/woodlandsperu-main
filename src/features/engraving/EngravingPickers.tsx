import { useEffect, useId, useState, type ChangeEvent } from 'react'
import {
  engravingAligns,
  engravingFonts,
  engravingMotifs,
  engravingPositions,
  type EngravingAlign,
  type EngravingFont,
  type EngravingMotif as MotifValue,
  type EngravingPosition,
} from '../../content/engraving'
import { validateLogoFile } from '../corporate/logo-logic'
import { fontClass } from './EngravingBoard'
import { EngravingMotif } from './EngravingMotif'

/**
 * Controles de «Más opciones» del grabado (dónde va, letra, dibujo, alineación) y la subida del logo. Los usan
 * «Para ti» y «Para tu empresa». Las dos pestañas quedan montadas a la vez, así que cada una pasa su propio `name`
 * para que sus botones de opción no se mezclen.
 */

/** Botón de opción con esquinas suaves. */
export const optionClass = (on: boolean) =>
  `cursor-pointer rounded-lg border transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-carbon ${
    on ? 'border-carbon bg-carbon text-marfil' : 'border-linea bg-white text-carbon hover:border-carbon'
  }`

/** Dónde va el grabado: un dibujo de la tabla con un punto en cada lugar posible. */
const spot: Record<EngravingPosition, string> = {
  'top-left': 'top-[8%] left-[6%]',
  'top-right': 'top-[8%] right-[6%]',
  'bottom-left': 'bottom-[8%] left-[6%]',
  'bottom-right': 'bottom-[8%] right-[6%]',
  center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
}

export function PositionPicker({ name, value, onChange }: { name: string; value: EngravingPosition; onChange: (value: EngravingPosition) => void }) {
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
                <input type="radio" name={`${name}-position`} value={p.value} checked={on} onChange={() => onChange(p.value)} className="sr-only" />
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
export function FontPicker({ name, value, sample, onChange }: { name: string; value: EngravingFont; sample: string; onChange: (value: EngravingFont) => void }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Letra</legend>
      <div className="grid grid-cols-3 gap-2">
        {engravingFonts.map((f) => {
          const on = f.value === value
          return (
            <label key={f.value} className={`grid min-h-16 place-items-center gap-0.5 px-2 py-2 text-center ${optionClass(on)}`}>
              <input type="radio" name={`${name}-font`} value={f.value} checked={on} onChange={() => onChange(f.value)} className="sr-only" />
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

export function AlignPicker({ name, value, onChange }: { name: string; value: EngravingAlign; onChange: (value: EngravingAlign) => void }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Alinear las líneas entre sí</legend>
      <div className="flex flex-wrap gap-2">
        {engravingAligns.map((a) => {
          const on = a.value === value
          return (
            <label key={a.value} className={`flex min-h-12 items-center gap-2 px-4 text-sm font-semibold ${optionClass(on)}`}>
              <input type="radio" name={`${name}-align`} value={a.value} checked={on} onChange={() => onChange(a.value)} className="sr-only" />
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
export function MotifPicker({ name, value, onChange }: { name: string; value: MotifValue; onChange: (value: MotifValue) => void }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-semibold text-carbon">Dibujo</legend>
      <div className="grid grid-cols-4 gap-2">
        {engravingMotifs.map((m) => {
          const on = m.value === value
          return (
            <label key={m.value} className={`grid min-h-20 place-items-center gap-1.5 px-1 py-2.5 text-center ${optionClass(on)}`}>
              <input type="radio" name={`${name}-motif`} value={m.value} checked={on} onChange={() => onChange(m.value)} className="sr-only" />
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

export interface LogoFile {
  url: string
  name: string
}

/**
 * El logo que se sube para la vista previa. El archivo no sale del navegador (todavía no hay almacenamiento aprobado):
 * solo su nombre viaja al pedido, y el equipo pide el original al confirmarlo.
 */
export function useLogoFile() {
  const [logo, setLogo] = useState<LogoFile | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Libera la URL temporal del logo al cambiarlo o al salir.
  useEffect(() => () => {
    if (logo) URL.revokeObjectURL(logo.url)
  }, [logo])

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = validateLogoFile(file)
    setError(problem)
    if (!problem) setLogo({ url: URL.createObjectURL(file), name: file.name })
  }

  return { logo, error, onFile, clear: () => setLogo(null) }
}

/** Botón «Subir logo» con el nombre del archivo elegido y la opción de quitarlo. */
export function LogoUpload({ logo, error, onFile, onClear, label = 'Subir logo' }: { logo: LogoFile | null; error: string | null; onFile: (event: ChangeEvent<HTMLInputElement>) => void; onClear: () => void; label?: string }) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor={id}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-carbon px-4 text-xs font-semibold tracking-[0.14em] text-carbon uppercase transition-colors hover:bg-carbon hover:text-marfil has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-carbon"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
          </svg>
          {logo ? 'Cambiar logo' : label}
          <input id={id} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={onFile} className="sr-only" />
        </label>
        {logo && (
          <span className="flex min-w-0 items-center gap-2 text-sm text-carbon-600">
            <span className="max-w-48 truncate">{logo.name}</span>
            <button type="button" onClick={onClear} className="font-semibold text-madera-700 underline underline-offset-4 hover:text-carbon">
              Quitar
            </button>
          </span>
        )}
      </div>
      <p className="text-xs text-carbon-600">PNG, JPG, SVG o WebP, hasta 5 MB. Se ve solo en tu pantalla.</p>
      {error && (
        <p role="alert" className="text-sm font-semibold text-alerta">
          {error}
        </p>
      )}
    </div>
  )
}

/** El logo grabado en la vista previa: en gris y quemado sobre la madera. */
export function EngravedLogo({ logo, width, light = false, className = '' }: { logo: LogoFile; width: string; light?: boolean; className?: string }) {
  return (
    <img
      src={logo.url}
      alt=""
      className={`block max-h-[60cqw] object-contain ${light ? 'opacity-85 [filter:grayscale(1)_invert(1)_contrast(1.6)] mix-blend-screen' : 'opacity-75 mix-blend-multiply [filter:grayscale(1)_contrast(1.8)]'} ${className}`}
      style={{ width }}
    />
  )
}
