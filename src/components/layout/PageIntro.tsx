import type { CSSProperties, ReactNode } from 'react'
import type { LandingImage } from '../../content/home'
import { useScrollProgress } from '../../hooks/useScrollProgress'
import { Container } from '../ui/Container'
import { Embers } from '../ui/Embers'

interface PageIntroProps {
  eyebrow: string
  title: string
  children?: ReactNode
  /** Foto de fondo (con parallax al bajar). Sin foto, superficie cálida con brasas, igual que la portada. */
  image?: LandingImage
}

/** Encabezado estándar de las páginas públicas internas. */
export function PageIntro({ eyebrow, title, children, image }: PageIntroProps) {
  const ref = useScrollProgress<HTMLElement>('leave')

  return (
    <section ref={ref} className={`chapter relative isolate overflow-hidden text-beige ${image ? 'bg-nogal-800 py-24 sm:py-36' : 'surface-warm grain py-16 sm:py-24'}`}>
      {image ? (
        <>
          {/* La foto baja más despacio que la página al hacer scroll, y entra con un leve acercamiento. */}
          <div aria-hidden="true" className="parallax-photo absolute inset-0 -z-20" style={{ '--shift': '-140px', '--zoom': '1.25' } as CSSProperties}>
            <img src={image.src} alt="" width={image.width} height={image.height} fetchPriority="high" style={{ objectPosition: image.focus }} className="h-full w-full animate-unzoom object-cover" />
          </div>
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-nogal-800/90 via-nogal-800/60 to-nogal-800/25" />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 h-1/3 bg-linear-to-t from-nogal-800/70 to-transparent" />
        </>
      ) : (
        <Embers />
      )}
      <Container className="relative">
        <p className="animate-rise text-xs font-semibold tracking-[0.22em] text-ambar uppercase">{eyebrow}</p>
        <h1 className="title-script mt-4 max-w-3xl animate-settle text-5xl leading-[1.02] text-marfil [animation-delay:60ms] sm:text-7xl">{title}</h1>
        {children && <div className="mt-6 max-w-2xl animate-rise text-lg leading-relaxed text-beige/85 [animation-delay:180ms]">{children}</div>}
        <span aria-hidden="true" className="mt-8 block h-px w-24 bg-linear-to-r from-brasa to-transparent" />
      </Container>
    </section>
  )
}
