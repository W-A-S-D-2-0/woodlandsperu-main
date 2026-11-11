import { homeContent } from '../../../content/home'
import { modelPhotos } from '../../../content/model-photos'

/**
 * Portada · «Sostenibilidad hecha lujo» sobre la foto de Moshaco, la tabla más vendida de Woodland (catálogo
 * «The Woodland Experience»), con su texto de pieza insignia. Sin botones: el catálogo empieza justo debajo.
 */
export function HeroChapter() {
  const photo = modelPhotos.moshaco!
  const { hero } = homeContent
  const { flagship } = hero
  const [first = '', ...rest] = hero.title.split(' ')

  return (
    <section className="relative isolate flex min-h-[calc(100dvh-4rem)] items-end overflow-hidden bg-carbon text-marfil" aria-labelledby="hero-title">
      {/* En pantallas anchas la foto se ve entera (un poco más alejada) y una copia difuminada rellena los costados. */}
      <img src={photo.src} alt="" aria-hidden="true" className="absolute inset-0 -z-30 hidden h-full w-full scale-110 object-cover blur-2xl lg:block" />
      <img
        src={photo.src}
        alt={photo.alt}
        width={photo.width}
        height={photo.height}
        fetchPriority="high"
        className="absolute inset-0 -z-20 h-full w-full animate-unzoom object-cover object-[40%_60%] lg:object-contain lg:object-right"
      />
      {/* Sombra para que el texto se lea sobre la foto, sin tapar la tabla. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(34_32_28/0.85)_0%,rgb(34_32_28/0.62)_50%,transparent_80%),linear-gradient(0deg,rgb(34_32_28/0.7)_0%,transparent_45%)]" />

      <div className="mx-auto w-full max-w-6xl px-5 pt-24 pb-14 sm:px-8 sm:pb-20">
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
