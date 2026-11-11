import { homeContent } from '../../../content/home'
import { modelPhotos } from '../../../content/model-photos'

/**
 * Portada · «Sostenibilidad hecha lujo» sobre la foto de Moshaco, la tabla más vendida de Woodland (catálogo
 * «The Woodland Experience»). Sin botones: el catálogo empieza justo debajo.
 */
export function HeroChapter() {
  const photo = modelPhotos.moshaco!
  const { hero } = homeContent
  const [first = '', ...rest] = hero.title.split(' ')

  return (
    <section className="relative isolate flex min-h-[calc(100dvh-4rem)] items-end overflow-hidden bg-carbon text-marfil" aria-labelledby="hero-title">
      <img
        src={photo.src}
        alt={photo.alt}
        width={photo.width}
        height={photo.height}
        fetchPriority="high"
        className="absolute inset-0 -z-20 h-full w-full animate-unzoom object-cover object-[40%_60%]"
      />
      {/* Sombra para que el texto se lea sobre la foto, sin tapar la tabla. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(34_32_28/0.82)_0%,rgb(34_32_28/0.45)_45%,transparent_75%),linear-gradient(0deg,rgb(34_32_28/0.7)_0%,transparent_45%)]" />

      <div className="mx-auto w-full max-w-6xl px-5 pt-24 pb-14 sm:px-8 sm:pb-20">
        <p className="animate-rise text-xs font-semibold tracking-[0.28em] text-ambar uppercase">{hero.eyebrow}</p>
        <h1 id="hero-title" className="title-script mt-4 animate-settle text-5xl leading-[0.98] text-marfil [animation-delay:60ms] sm:text-7xl">
          <span className="block">{first}</span>
          <span className="block text-ambar">{rest.join(' ')}</span>
        </h1>
        <p className="mt-5 max-w-lg animate-rise text-base leading-relaxed text-marfil/85 [animation-delay:140ms] sm:text-lg">{hero.body}</p>

        {/* Moshaco, la tabla de la foto. */}
        <p className="mt-8 animate-rise text-sm text-marfil/85 [animation-delay:200ms] sm:text-base">
          Nuestro modelo más reconocido: <span className="title-script text-2xl text-marfil/90 sm:text-[1.75rem]">Moshaco, Seductor Don Juan.</span>
        </p>
      </div>
    </section>
  )
}
