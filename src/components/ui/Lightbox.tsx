import { useEffect, useRef } from 'react'

export interface LightboxImage {
  src: string
  alt: string
  caption?: string
}

interface LightboxProps {
  images: LightboxImage[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}

/**
 * Visor de fotos en grande, sobre la página (pedido del equipo, 2026-11-07): se cierra con la ×, con Esc o tocando fuera
 * de la foto, sin salir de la página. Si hay varias fotos, se pasa con las flechas (en pantalla o del teclado).
 * Usa <dialog> nativo para que el foco quede dentro mientras está abierto y vuelva a su sitio al cerrar.
 */
export function Lightbox({ images, index, onIndex, onClose }: LightboxProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const image = images[index]
  const many = images.length > 1
  const go = (step: number) => onIndex((index + step + images.length) % images.length)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // La página de fondo no se desplaza mientras se mira la foto.
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [])

  if (!image) return null

  return (
    <dialog
      ref={ref}
      aria-label={image.caption ?? image.alt}
      onClose={onClose}
      onClick={(event) => {
        // Un toque fuera de la foto y de los botones cierra el visor.
        if (event.target === event.currentTarget || (event.target as HTMLElement).dataset.backdrop !== undefined) ref.current?.close()
      }}
      onKeyDown={(event) => {
        if (!many) return
        if (event.key === 'ArrowRight') go(1)
        if (event.key === 'ArrowLeft') go(-1)
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none animate-chip-in bg-carbon/92 p-0 text-marfil backdrop:bg-transparent"
    >
      <div data-backdrop className="flex h-full w-full flex-col items-center justify-center gap-3 px-4 py-14 sm:px-16">
        <img key={image.src} src={image.src} alt={image.alt} className="max-h-[78dvh] max-w-full animate-chip-in rounded-sm object-contain shadow-2xl" />
        <p data-backdrop className="max-w-xl text-center text-sm text-marfil/85">
          {image.caption}
          {many && (
            <span className="ml-2 text-marfil/60">
              {index + 1} / {images.length}
            </span>
          )}
        </p>
      </div>

      <button
        type="button"
        aria-label="Cerrar la foto"
        autoFocus
        onClick={() => ref.current?.close()}
        className="absolute top-3 right-3 inline-flex size-12 items-center justify-center rounded-full bg-marfil/10 text-3xl leading-none transition-colors hover:bg-marfil/25"
      >
        ×
      </button>
      {many && (
        <>
          <button type="button" aria-label="Foto anterior" onClick={() => go(-1)} className="absolute top-1/2 left-2 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-marfil/10 transition-colors hover:bg-marfil/25 sm:left-4">
            <Arrow dir="left" />
          </button>
          <button type="button" aria-label="Foto siguiente" onClick={() => go(1)} className="absolute top-1/2 right-2 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-marfil/10 transition-colors hover:bg-marfil/25 sm:right-4">
            <Arrow dir="right" />
          </button>
        </>
      )}
    </dialog>
  )
}

function Arrow({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={dir === 'left' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
    </svg>
  )
}

/** Botón de lupa para abrir el visor desde una foto. */
export function ZoomButton({ label, onClick, className = '' }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title="Ver en grande"
      onClick={onClick}
      className={`inline-flex size-10 items-center justify-center rounded-full bg-marfil/90 text-carbon shadow-md transition-transform hover:scale-110 ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="7" />
        <path d="M21 21l-4.3-4.3M11 8v6M8 11h6" />
      </svg>
    </button>
  )
}
