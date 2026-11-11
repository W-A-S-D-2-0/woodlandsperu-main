import type { LandingImage } from './home'

/**
 * Fotos de las plantaciones de teca y la siembra, entregadas por el equipo para «Nosotros» (2026-11-10).
 * Aparecen personas trabajando: confirmar con Woodland el permiso de uso de su imagen.
 */
export const aboutPhotos = {
  camino: {
    src: '/images/nosotros/camino-plantacion.webp',
    alt: 'Camino de tierra junto a una plantación de teca, con un trabajador cargando postes de madera',
    width: 1160,
    height: 522,
    focus: '40% 50%',
  },
  siembraManos: {
    src: '/images/nosotros/siembra-manos.webp',
    alt: 'Mujer de rodillas plantando un plantón de teca con las manos en la tierra',
    width: 860,
    height: 1147,
    focus: '50% 55%',
  },
  siembraLadera: {
    src: '/images/nosotros/siembra-ladera.webp',
    alt: 'Pareja sembrando plantones de teca en una ladera recién despejada',
    width: 522,
    height: 1160,
    focus: '50% 70%',
  },
  plantones: {
    src: '/images/nosotros/plantones-atardecer.webp',
    alt: 'Plantones de teca jóvenes al atardecer, con cerros y nubes al fondo',
    width: 1280,
    height: 960,
  },
  hilera: {
    src: '/images/nosotros/hilera-teca.webp',
    alt: 'Hilera de árboles de teca junto a un camino, bajo un cielo nublado',
    width: 576,
    height: 1280,
    focus: '50% 40%',
  },
  cielo: {
    src: '/images/nosotros/teca-cielo.webp',
    alt: 'Plantación de teca adulta a un lado de un camino de ripio, bajo nubes de tormenta',
    width: 1170,
    height: 860,
  },
  tecaJoven: {
    src: '/images/nosotros/teca-joven.webp',
    alt: 'Hileras de árboles de teca jóvenes con hojas grandes bajo el cielo azul',
    width: 1100,
    height: 930,
  },
} satisfies Record<string, LandingImage>
