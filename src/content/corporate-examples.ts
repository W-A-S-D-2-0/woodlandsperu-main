/**
 * Ejemplos de la línea corporativa (hoteles VIP y bares con tragos de autor).
 * Van sin precios: se piden por cantidad y el precio se da al saber cuántas piezas son.
 * Las fotos y los casos reales los entrega Woodland: mientras `examples` esté vacío, la web
 * muestra espacios marcados como pendientes. No inventar clientes, fotos ni cifras.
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
  pendingLabel: string
  segments: readonly CorporateSegment[]
}

export const corporateExamples: CorporateExamplesContent = {
  eyebrow: 'Línea corporativa',
  title: 'Hoteles y bares con piezas hechas a su medida.',
  note: 'Cotización según cantidad: el precio se confirma cuando sabemos cuántas piezas necesitan.',
  pendingLabel: 'Ejemplo pendiente',
  segments: [
    {
      id: 'hoteles',
      title: 'Hoteles VIP',
      body: 'Tablas y menaje en teca con el nombre o el logo del hotel para el servicio y la bienvenida.',
      examples: [],
      cta: 'Cotizar para mi hotel',
      chat: 'Quiero cotizar piezas para un hotel',
    },
    {
      id: 'bares',
      title: 'Bares con tragos de autor',
      body: 'Piezas personalizadas para presentar la carta y los tragos de autor del bar.',
      examples: [],
      cta: 'Cotizar para mi bar',
      chat: 'Quiero cotizar piezas para un bar',
    },
  ],
}
