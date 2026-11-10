import { useEffect, useState } from 'react'
import { CorporateExamples } from '../corporate/CorporateExamples'
import { LogoChapter } from '../corporate/LogoChapter'
import { EngravedWorksStrip } from './EngravedWorksStrip'
import { EngravingChapter } from './EngravingChapter'

type Mode = 'personal' | 'company'

/** Enlace corto a la pestaña de empresas (la ruta /corporativo redirige aquí). */
export const COMPANY_HASH = '#corporativo'

const tabs: readonly { id: Mode; label: string; hint: string }[] = [
  { id: 'personal', label: 'Para ti', hint: 'Un nombre, una frase, una fecha' },
  { id: 'company', label: 'Para tu empresa', hint: 'Tu logo grabado en la teca' },
]

/**
 * Capítulo 4 · Personaliza tu tabla. Una «mesa de taller» clara donde la tabla es la protagonista, con dos
 * pestañas: grabar un nombre o una frase (personas) o subir un logo (empresas). Ambos paneles quedan montados
 * para no perder lo escrito al cambiar de pestaña. Debajo, los trabajos reales en una banda oscura.
 */
export function PersonalizeChapter() {
  const [mode, setMode] = useState<Mode>(() => (window.location.hash === COMPANY_HASH ? 'company' : 'personal'))

  // /corporativo llega aquí con el hash: se abre la pestaña de empresas y se baja hasta la sección.
  useEffect(() => {
    if (window.location.hash !== COMPANY_HASH) return
    const timer = setTimeout(() => document.getElementById(COMPANY_HASH.slice(1))?.scrollIntoView(), 300)
    return () => clearTimeout(timer)
  }, [])

  return (
    <>
      <section id={COMPANY_HASH.slice(1)} className="relative scroll-mt-16 bg-marfil py-20 text-carbon sm:py-28" aria-label="Personaliza tu tabla">
        <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
          {/* Pestañas con el estilo de la marca: título manuscrito y una línea cobre bajo la elegida. */}
          <div role="tablist" aria-label="Tipo de personalización" className="flex justify-center gap-8 border-b border-linea sm:gap-16">
            {tabs.map((tab) => {
              const on = mode === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`personalize-tab-${tab.id}`}
                  aria-selected={on}
                  aria-controls={`personalize-panel-${tab.id}`}
                  onClick={() => setMode(tab.id)}
                  className={`group relative grid justify-items-center gap-1 px-2 pb-5 transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:origin-center after:bg-madera after:transition-transform after:duration-500 after:ease-suave ${
                    on ? 'text-carbon after:scale-x-100' : 'text-carbon-600/70 after:scale-x-0 hover:text-carbon'
                  }`}
                >
                  <span className="font-display text-2xl leading-none sm:text-3xl">{tab.label}</span>
                  <span className="text-[11px] font-semibold tracking-[0.2em] uppercase sm:text-xs">{tab.hint}</span>
                </button>
              )
            })}
          </div>
        </div>

        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tabpanel"
            id={`personalize-panel-${tab.id}`}
            aria-labelledby={`personalize-tab-${tab.id}`}
            hidden={mode !== tab.id}
            className="mt-12 animate-rise sm:mt-16"
          >
            {tab.id === 'personal' ? (
              <EngravingChapter />
            ) : (
              <>
                <LogoChapter />
                <CorporateExamples />
              </>
            )}
          </div>
        ))}
      </section>

      {/* Trabajos grabados sobre beige, como el pie de página: filo cobre arriba y el sello de la marca, tenue, de fondo. */}
      <section className="relative isolate overflow-hidden bg-beige py-20 text-carbon sm:py-24" aria-label="Trabajos grabados">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-madera to-transparent" />
        <img
          src="/images/brand/logo-mark.png"
          alt=""
          width={230}
          height={215}
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 -right-20 -z-10 w-72 opacity-[0.1] select-none sm:-top-10 sm:-right-10 sm:w-[26rem]"
        />
        <EngravedWorksStrip />
      </section>
    </>
  )
}
