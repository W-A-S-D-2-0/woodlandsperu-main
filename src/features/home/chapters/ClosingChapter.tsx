import { ButtonLink } from '../../../components/ui/ButtonLink'
import { Container } from '../../../components/ui/Container'
import { homeContent } from '../../../content/home'
import { brand } from '../../../content/site'
import { openChat } from '../../chat/open-chat'

/**
 * Capítulo 8 · Cierre. Resuelve y se queda: repite el recorrido en una frase y hay una sola
 * acción principal: seguir por el chat. Solo la foto de fondo, sin anillos (pedido de Brigitte, 2026-11-10).
 */
export function ClosingChapter() {
  const { closing } = homeContent

  return (
    <section className="relative isolate flex min-h-[85dvh] items-center overflow-hidden bg-carbon py-24 text-beige" aria-labelledby="closing-title">
      {/* Foto de «The Woodland Experience» en lugar del fondo marrón; la sombra deja leer el texto. */}
      <img src="/images/experience/signature.webp" alt="" width={1312} height={1199} loading="lazy" decoding="async" className="absolute inset-0 -z-20 h-full w-full object-cover" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-carbon/65" />
      <Container className="relative z-10 grid justify-items-center gap-6 text-center">
        <p className="text-xs font-semibold tracking-[0.22em] text-beige/80 uppercase">{brand.tagline}</p>
        <h2 id="closing-title" className="title-script max-w-3xl text-5xl leading-[1.02] text-marfil sm:text-7xl">
          {/* Frase de Brigitte (2026-11-11). */}
          El nuevo lujo;
          <span className="text-shimmer block">de nuestras plantaciones a tu mesa.</span>
        </h2>
        <p className="max-w-xl text-lg leading-relaxed text-beige/85">{closing.body}</p>

        <div className="mt-2 flex flex-col items-center gap-4 sm:flex-row">
          <ButtonLink chat="Quiero hacer un pedido" variant="light" arrow>
            Hacer mi pedido
          </ButtonLink>
          <ButtonLink chat={closing.cta.chat} variant="ghost-light">
            {closing.cta.label}
          </ButtonLink>
        </div>
        <button type="button" onClick={() => openChat('Ver los productos')} className="text-sm text-beige/80 underline-offset-4 hover:text-marfil hover:underline">
          o mira los productos en el chat
        </button>
      </Container>
    </section>
  )
}
