import type { CSSProperties, ReactNode } from 'react'
import type { LandingImage } from '../../content/home'
import { useScrollProgress } from '../../hooks/useScrollProgress'
import { Embers } from '../ui/Embers'

interface PageIntroProps {
  /** Rótulo pequeño sobre el título. Clientes y Nosotros ya no lo usan (pedido del equipo, 2026-11-11). */
  eyebrow?: string
  title: string
  children?: ReactNode
  /** Foto de fondo (con parallax al bajar). Sin foto, superficie cálida con brasas, igual que la portada. */
  image?: LandingImage
}

/** Encabezado estándar de las páginas públicas internas. */
export function PageIntro({ eyebrow, title, children, image }: PageIntroProps) {
  const ref = useScrollProgress<HTMLElement>('leave')

  return (
    <section ref={ref} className={`chapter relative isolate overflow-hidden text-beige ${image ? 'bg-carbon py-24 sm:py-36' : 'surface-warm grain py-16 sm:py-24'}`}>
      {image ? (
        <>
          {/* La foto baja más despacio que la página al hacer scroll, y entra con un leve acercamiento. */}
          <div aria-hidden="true" className="parallax-photo absolute inset-0 -z-20" style={{ '--shift': '-140px', '--zoom': '1.25' } as CSSProperties}>
            <img src={image.src} alt="" width={image.width} height={image.height} fetchPriority="high" style={{ objectPosition: image.focus }} className="h-full w-full animate-unzoom object-cover" />
          </div>
          {/* Sombra suave solo detrás del texto (sin velo marrón), igual que la portada de Inicio. */}
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(0_0_0/0.6)_0%,rgb(0_0_0/0.3)_35%,transparent_55%),linear-gradient(0deg,rgb(0_0_0/0.45)_0%,transparent_35%)]" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgb(0_0_0/0.5)_0%,transparent_75%)] sm:hidden" />
        </>
      ) : (
        <Embers />
      )}
      {/* Texto pegado a la izquierda, con el mismo margen que la portada de Inicio. */}
      <div className="relative w-full px-5 sm:px-10 lg:px-14">
        {eyebrow && <p className="mb-4 animate-rise text-xs font-semibold tracking-[0.22em] text-ambar uppercase">{eyebrow}</p>}
        <h1 className="title-script max-w-3xl animate-settle text-5xl leading-[1.02] text-marfil [animation-delay:60ms] sm:text-7xl">{title}</h1>
        {children && <div className="mt-6 max-w-2xl animate-rise text-base leading-relaxed text-beige/85 [animation-delay:180ms]">{children}</div>}
        <span aria-hidden="true" className="mt-8 block h-px w-24 bg-linear-to-r from-brasa to-transparent" />
      </div>
    </section>
  )
}
