import { useEffect } from 'react'

/** Tiempo mínimo de la intro (para que el sello alcance a dibujarse) y máximo (para no hacer esperar de más). */
const MIN_MS = 2200
const MAX_MS = 5000
const EXIT_MS = 1100
const SEEN_KEY = 'woodland-intro'

/** ¿Ya cargó la foto de la portada? En otras páginas no hay portada que esperar. */
function heroReady(): boolean {
  const hero = document.querySelector<HTMLImageElement>('section[aria-labelledby="hero-title"] img')
  if (!hero) return window.location.pathname !== '/'
  return hero.complete && hero.naturalWidth > 0
}

/**
 * Cierra la intro del sello que dibuja index.html (#intro) apenas abre la página. Espera a que la foto de la portada
 * haya cargado (entre 2,2 y 5 s desde que empezó la carga), abre la pantalla en círculo desde el sello y la quita.
 * No pinta nada: si la intro no se mostró (ya vista en esta sesión o «reducir movimiento»), no hace nada.
 */
export function IntroSplash() {
  useEffect(() => {
    const root = document.documentElement
    const intro = document.getElementById('intro')
    if (!intro || !root.classList.contains('intro-on')) {
      intro?.remove()
      return
    }

    let timer = 0
    const close = () => {
      intro.classList.add('intro-out')
      try {
        sessionStorage.setItem(SEEN_KEY, '1')
      } catch {
        // Sin almacenamiento la intro vuelve a salir en la próxima carga; no es un problema.
      }
      timer = window.setTimeout(() => {
        root.classList.remove('intro-on')
        intro.remove()
      }, EXIT_MS)
    }
    const check = () => {
      const elapsed = performance.now()
      if (elapsed >= MAX_MS || (elapsed >= MIN_MS && heroReady())) close()
      else timer = window.setTimeout(check, 120)
    }
    check()
    return () => window.clearTimeout(timer)
  }, [])

  return null
}
