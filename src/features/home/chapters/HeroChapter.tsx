import { homeContent } from '../../../content/home'
import { modelPhotos } from '../../../content/model-photos'

/**
 * Portada · «Sostenibilidad hecha lujo» sobre la foto de Moshaco, la tabla más vendida de Woodland (catálogo
 * «The Woodland Experience»), con su texto de pieza insignia, pegado a la izquierda. Sin botones: el catálogo empieza justo debajo.
 */
export function HeroChapter() {
  const photo = modelPhotos.moshaco!
  const { hero } = homeContent
  const { flagship } = hero
  const [first = '', ...rest] = hero.title.split(' ')

  return (
    <section className="relative isolate flex min-h-[calc(100dvh-4rem)] items-end overflow-hidden bg-carbon text-marfil" aria-labelledby="hero-title">
      {/* Foto apaisada entregada por el equipo (2026-11-11): llena la portada entera, sin relleno difuminado. */}
      <img
        src="/images/experience/moshaco-portada.webp"
        alt={photo.alt}
        width={1774}
        height={887}
        fetchPriority="high"
        className="absolute inset-0 -z-20 h-full w-full animate-unzoom object-cover object-[58%_60%]"
      />
      {/* Sombra suave solo detrás del texto, para que se lea sin oscurecer la foto. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(0_0_0/0.6)_0%,rgb(0_0_0/0.3)_35%,transparent_55%),linear-gradient(0deg,rgb(0_0_0/0.45)_0%,transparent_35%)]" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgb(0_0_0/0.5)_0%,transparent_75%)] sm:hidden" />

      <div className="w-full px-5 pt-24 pb-14 sm:px-10 sm:pb-20 lg:px-14">
        <h1 id="hero-title" className="title-script animate-settle text-5xl leading-[0.98] text-marfil sm:text-7xl">
          <span className="block">{first}</span>
          <span className="block">{rest.join(' ')}</span>
        </h1>

        {/* Moshaco, la tabla de la foto. */}
        <p className="mt-12 animate-rise text-xs font-semibold tracking-[0.28em] text-ambar uppercase [animation-delay:120ms] sm:mt-16">
          {flagship.name} <span aria-hidden="true" className="mx-1.5 text-marfil/50">|</span> {flagship.label}
        </p>
        <div className="mt-3 grid max-w-xl animate-rise gap-3 text-sm leading-relaxed text-marfil/85 [animation-delay:180ms] sm:text-base">
          {flagship.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>

        <p className="title-script mt-10 animate-rise text-3xl text-ambar [animation-delay:260ms] sm:mt-14 sm:text-4xl">{hero.closingLine}</p>
      </div>
    </section>
  )
}
