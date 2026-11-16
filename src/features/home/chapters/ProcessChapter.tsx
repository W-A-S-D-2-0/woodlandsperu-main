import type { CSSProperties } from 'react'
import { useScrollProgress } from '../../../hooks/useScrollProgress'
import { OPEN_CART_EVENT } from '../../orders/my-orders'
import { trackingSteps } from '../../orders/tracking-logic'

const from = (value: number, speed = 7) => ({ '--from': value, '--speed': speed }) as CSSProperties

/**
 * Capítulo 7 · Cómo sigue tu pedido. Una línea de tiempo vertical que se llena al cruzar la pantalla. El estado de
 * cada pedido ya no se consulta aquí: se ve en el carrito del menú («Mis pedidos»), que esta sección abre.
 */
export function ProcessChapter() {
  const ref = useScrollProgress<HTMLElement>('cross')
  const active = -1

  return (
    <section ref={ref} className="chapter grain bg-marfil py-24 sm:py-32" aria-labelledby="process-title">
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <div>
          {/* Textos del equipo (2026-11-16). */}
          <h2 id="process-title" className="title-script max-w-md text-4xl leading-tight sm:text-5xl">
            Tu pedido, paso a paso
          </h2>
          <p className="mt-4 max-w-md text-lg text-carbon-600">En Woodland queremos que disfrutes también el proceso de recibir tu compra.</p>
          <p className="mt-3 max-w-md text-lg text-carbon-600">
            Desde que confirmamos tu pedido hasta que llega a tus manos, podrás consultar su estado y seguir cada etapa desde el ícono de tu carrito, en la parte superior de la página.
          </p>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(OPEN_CART_EVENT))}
            className="mt-6 inline-flex min-h-12 items-center justify-center rounded-md border border-carbon px-6 text-xs font-semibold tracking-[0.18em] text-carbon uppercase transition-colors hover:bg-carbon hover:text-marfil"
          >
            Consulta el estado de tu pedido
          </button>

          <ol className="relative mt-12 grid gap-9 pl-9">
            <span aria-hidden="true" className="absolute top-2 bottom-2 left-[0.6rem] w-px bg-linea" />
            <span aria-hidden="true" className="fill-line absolute top-2 bottom-2 left-[0.6rem] w-px bg-linear-to-b from-brasa to-madera" />
            {trackingSteps.map((step, index) => {
              const isActive = index === active
              const isDone = active >= 0 && index < active
              return (
                <li key={step.title} className="step-in relative" style={from(0.1 + index * 0.1)} aria-current={isActive ? 'step' : undefined}>
                  <span
                    aria-hidden="true"
                    className={`absolute top-1 -left-9 h-5 w-5 rounded-full border-2 transition-colors duration-500 ${
                      isActive ? 'dot-pulse border-brasa bg-brasa' : isDone ? 'border-madera bg-madera' : 'border-madera bg-marfil'
                    }`}
                  />
                  <p className={`font-display text-2xl ${isActive ? 'text-nogal' : 'text-carbon'}`}>{step.title}</p>
                  <p className="mt-1 text-sm text-carbon-600">{step.body}</p>
                </li>
              )
            })}
          </ol>
        </div>

      </div>
    </section>
  )
}
