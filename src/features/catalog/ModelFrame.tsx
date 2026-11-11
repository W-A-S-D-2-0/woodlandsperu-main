import { useEffect, useRef, useState } from 'react'
import type { CatalogProduct } from '../../../shared/api/contracts'
import { modelPhotos } from '../../content/model-photos'
import { modelStories, sizeName } from '../../content/model-stories'
import { startOrder } from '../chat/open-chat'
import { dimensionsText, formatPrice, toOrderModel } from './catalog-format'

/** Rombo escalonado, el adorno andino que acompaña a cada modelo en «The Woodland Experience». */
const ORNAMENT = ['....X....', '...XXX...', '..XX.XX..', '.XX.X.XX.', 'XX.XXX.XX', '.XX.X.XX.', '..XX.XX..', '...XXX...', '....X....']

function Ornament() {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" className="size-9 text-carbon" fill="currentColor">
      {ORNAMENT.flatMap((row, y) => [...row].map((cell, x) => (cell === 'X' ? <rect key={`${x}-${y}`} x={x * 4} y={y * 4} width="4" height="4" /> : null)))}
    </svg>
  )
}

/**
 * Ficha de un modelo, al tocar su foto en el catálogo (pedido del equipo, 2026-11-10): la foto servida y la tabla sola,
 * el apodo y la descripción del catálogo de Woodland, y cada medida con su precio. Se cierra con la ×, con Esc o
 * tocando fuera, sin salir de la página. Medidas y precios vienen de la API.
 */
export function ModelFrame({ product, onClose }: { product: CatalogProduct; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const photo = modelPhotos[product.slug]
  const story = modelStories[product.slug]
  const [bare, setBare] = useState(false)
  const image = bare && photo?.bare ? { src: photo.bare.src, alt: `Pieza original: tabla ${product.name} sola, sin comida` } : photo ? { src: photo.src, alt: photo.alt } : null
  const many = product.variants.length > 1
  const titleId = `model-frame-${product.slug}`

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    // La página de fondo no se desplaza mientras la ficha está abierta.
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [])

  const order = () => {
    ref.current?.close()
    startOrder(product.variants.map((variant) => toOrderModel(product, variant)))
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) ref.current?.close()
      }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[min(60rem,calc(100vw-2rem))] max-w-none animate-chip-in overflow-y-auto bg-white p-0 text-carbon shadow-2xl backdrop:bg-carbon/70"
    >
      <button
        type="button"
        aria-label="Cerrar la ficha"
        onClick={() => ref.current?.close()}
        className="absolute top-2 right-2 z-10 inline-flex size-11 items-center justify-center rounded-full bg-white/85 text-2xl leading-none text-carbon transition-colors hover:bg-beige"
      >
        ×
      </button>

      <div className="grid md:grid-cols-2">
        {/* Foto: «Como se verá» (servida) o «Pieza original» (la tabla sola). */}
        <div className="bg-beige/40">
          {image && <img key={image.src} src={image.src} alt={image.alt} className="aspect-[16/10] w-full animate-chip-in object-cover md:aspect-square" />}
          {photo?.bare && (
            <div role="group" aria-label="Foto" className="flex justify-center gap-2 p-3">
              {[
                { label: 'Como se verá', value: false },
                { label: 'Pieza original', value: true },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={bare === option.value}
                  onClick={() => setBare(option.value)}
                  className={`min-h-10 border px-4 text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors ${bare === option.value ? 'border-carbon bg-carbon text-marfil' : 'border-carbon/30 hover:border-carbon'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Ficha, como en el catálogo de Woodland: adorno, nombre, apodo, descripción y medidas. */}
        <div className="flex flex-col items-center justify-center px-6 py-8 text-center sm:px-10 md:py-10">
          <Ornament />
          <h3 id={titleId} className="mt-5 font-sans text-3xl font-light tracking-[0.12em] text-carbon sm:text-4xl">
            {product.name}
          </h3>
          <span aria-hidden="true" className="mt-3 h-px w-40 bg-madera/50" />
          {story && <p className="title-script mt-2 text-4xl text-carbon">{story.nickname}</p>}
          <p className="mt-5 max-w-sm text-sm leading-relaxed tracking-[0.08em] text-carbon-600">{story?.description ?? product.description}</p>

          <ul className="mt-7 grid w-full max-w-sm gap-3 border-t border-linea pt-6 text-sm tracking-[0.08em]">
            {product.variants.map((variant) => (
              <li key={variant.id} className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className="text-carbon-600">
                  {many && <span className="font-semibold text-carbon">{sizeName(variant.name)}: </span>}
                  {dimensionsText(variant.dimensionsLabel)}
                </span>
                <span className="font-semibold">{formatPrice(variant.price)}</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={order}
            className="mt-8 inline-flex min-h-12 items-center justify-center bg-carbon px-8 text-xs font-semibold tracking-[0.18em] text-marfil uppercase transition-colors hover:bg-nogal"
          >
            Pedir esta tabla
          </button>
        </div>
      </div>
    </dialog>
  )
}
