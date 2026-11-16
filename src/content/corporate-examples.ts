/**
 * Ejemplos de la línea corporativa (hoteles VIP y bares con tragos de autor).
 * Van sin precios: se piden por cantidad y el precio se da al saber cuántas piezas son.
 * Las fotos las entrega Woodland: mientras `examples` esté vacío, la web muestra espacios marcados como pendientes.
 * No inventar clientes, fotos ni cifras. Las de hoy (2026-11-16) son fotos de referencia hechas por Brigitte, sin logos
 * de marcas reales: se dejaron fuera dos que mostraban el logo de un hotel real.
 */
export interface CorporateExample {
  /** Foto real del trabajo (ruta en /public). */
  src: string
  alt: string
  /** Qué se ve: la pieza y cómo se personalizó. */
  label: string
}

export interface CorporateSegment {
  id: string
  title: string
  body: string
  examples: readonly CorporateExample[]
  cta: string
  /** Lo que se le pide a Teca al elegir este rubro. */
  chat: string
}

/** Cuántos espacios pendientes se muestran por rubro mientras no haya ejemplos. */
export const PENDING_SLOTS = 3

interface CorporateExamplesContent {
  eyebrow: string
  title: string
  note: string
  /** Aclara que las fotos son ideas, no trabajos entregados. */
  photosNote: string
  pendingLabel: string
  segments: readonly CorporateSegment[]
}

export const corporateExamples: CorporateExamplesContent = {
  // Pedido de Brigitte (audio del 2026-11-16): aún no hay clientes de esta línea, así que se presenta como «en proceso»
  // para que ningún hotel o bar crea que ya trabajamos con él. Sus fotos de ejemplo, sin logo, llegan aparte.
  eyebrow: 'Línea de negocio en proceso',
  title: 'Hoteles y bares con piezas hechas a su medida.',
  note: 'Cotización según cantidad: el precio se confirma cuando sabemos cuántas piezas necesitan.',
  photosNote: 'Fotos de referencia: ideas de lo que podemos hacer para tu negocio.',
  pendingLabel: 'Foto en camino',
  segments: [
    {
      id: 'hoteles',
      title: 'Hoteles VIP',
      body: 'Tablas y menaje en teca con el nombre o el logo del hotel para el servicio y la bienvenida.',
      examples: [
        { src: '/images/corporativo/hotel-amenities.webp', alt: 'Bandeja de teca con frascos de baño, toallas y una suculenta, con un texto y un logo de ejemplo grabados', label: 'Bandeja de amenities' },
        { src: '/images/corporativo/hotel-caja-spa.webp', alt: 'Caja de teca con divisiones, pantuflas, bata, vela y sales de baño, con el texto «Disconnect to reconnect» grabado', label: 'Caja de bienvenida spa' },
        { src: '/images/corporativo/hotel-desayuno.webp', alt: 'Bandeja de teca para desayuno con café, galleta, fruta, queso y un espacio para la cucharita', label: 'Bandeja de desayuno' },
      ],
      cta: 'Cotizar para mi hotel',
      chat: 'Quiero cotizar piezas para un hotel',
    },
    {
      id: 'bares',
      title: 'Bares con tragos de autor',
      body: 'Piezas personalizadas para presentar la carta y los tragos de autor del bar.',
      examples: [
        { src: '/images/corporativo/bar-cata-pisco.webp', alt: 'Tabla de teca para cata de pisco con tres copas, piqueos y una tarjeta, con el nombre de la cata grabado', label: 'Tabla de cata de pisco' },
        { src: '/images/corporativo/bar-coctel-de-autor.webp', alt: 'Tabla de teca con un cóctel, piqueos y una tarjeta con la descripción del trago, con un texto grabado', label: 'Tabla para cóctel de autor' },
        { src: '/images/corporativo/bar-coctel-con-inicial.webp', alt: 'Bandeja de teca facetada con un cóctel, naranja, chocolate y avellanas, con una inicial grabada', label: 'Bandeja con inicial grabada' },
      ],
      cta: 'Cotizar para mi bar',
      chat: 'Quiero cotizar piezas para un bar',
    },
  ],
}
