import { useEffect, useRef, useState } from 'react'

/**
 * Video de la plantación (entregado por el equipo, 2026-11-11) a todo el ancho, en lugar de la foto de la teca joven.
 * Empieza sin sonido y solo mientras está en pantalla; un botón activa o quita el sonido. Con «reducir movimiento»
 * no arranca solo y muestra los controles del navegador.
 */
export function PlantationVideo() {
  const ref = useRef<HTMLVideoElement>(null)
  const [muted, setMuted] = useState(true)
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    const video = ref.current
    if (!video || reduced) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void video.play().catch(() => undefined)
        else video.pause()
      },
      { threshold: 0.25 },
    )
    observer.observe(video)
    return () => observer.disconnect()
  }, [reduced])

  const toggleSound = () => {
    const video = ref.current
    if (!video) return
    video.muted = !muted
    setMuted(!muted)
    if (video.paused) void video.play().catch(() => undefined)
  }

  return (
    <section className="relative isolate h-[60vh] min-h-80 overflow-hidden bg-nogal-800 sm:h-[75vh]" aria-label="Video de nuestra plantación de teca">
      <video
        ref={ref}
        src="/videos/plantacion.mp4"
        poster="/videos/plantacion-poster.webp"
        muted
        loop
        playsInline
        preload="none"
        controls={reduced}
        className="h-full w-full object-cover"
      />
      {!reduced && (
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={!muted}
          className="absolute bottom-5 left-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-carbon/70 px-4 text-xs font-semibold tracking-[0.14em] text-marfil uppercase backdrop-blur-sm transition-colors hover:bg-carbon sm:bottom-8 sm:left-8"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
            {muted ? <path d="m16 9.5 5 5m0-5-5 5" /> : <path d="M16 9a4.5 4.5 0 0 1 0 6m2.5-8.5a8 8 0 0 1 0 11" />}
          </svg>
          {muted ? 'Activar sonido' : 'Quitar sonido'}
        </button>
      )}
    </section>
  )
}
