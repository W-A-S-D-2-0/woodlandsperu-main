/**
 * Apodo y descripción de cada modelo, tal como aparecen en el catálogo «The Woodland Experience» (PDF entregado por
 * Woodland el 2026-11-06). Se muestran en la ficha del modelo que se abre al tocar su foto. Medidas y precios NO van
 * aquí: vienen del catálogo real (API).
 */
export interface ModelStory {
  /** Apodo del modelo, en letra manuscrita («Seductor, Don Juan»). */
  nickname: string
  description: string
}

export const modelStories: Record<string, ModelStory> = {
  moshaco: {
    nickname: 'Seductor, Don Juan',
    description: 'La joya de la corona de nuestra Colección Parrilla y Cocina.',
  },
  'ya-vuelta': {
    nickname: 'Expresión Amazónica',
    description: 'Hechas con una fusión perfecta de maderas, colores y texturas.',
  },
  'sacha-paleta': {
    nickname: 'Parecido a una paleta',
    description: 'Sacha Paleta, The Forest Paddle. Ergonomía, arte y resistencia en una sola pieza.',
  },
  pishcota: {
    nickname: 'Muchacha inquieta',
    description:
      'La fusión perfecta entre una tabla de parrilla y una pieza para servir. Ideal para acompañarte en almuerzos, cenas y parrillas, desde la preparación hasta la mesa.',
  },
  nuiti: {
    nickname: 'Amor',
    description: 'Elegancia y funcionalidad en una sola pieza. Una tabla diseñada para transformar cada encuentro en una experiencia especial.',
  },
  // Texto del equipo (2026-11-14); el apodo es la línea manuscrita de su ficha.
  'butcher-chunky-pro': {
    nickname: 'Edición especial hecha a pedido',
    description:
      'Una pieza de carácter excepcional, creada para los amantes del buen fuego y el arte de la cocina. Su formato exclusivo, robusto y la nobleza de la teca se combinan en un diseño imponente, donde cada veta cuenta una historia. Elaborada artesanalmente y disponible exclusivamente por encargo.',
  },
  'bosques-amazonicos': {
    nickname: 'Nuestra selva',
    description: 'Tabla de presentación delicada y minimalista.',
  },
  huambrilla: {
    nickname: 'Niña pequeña',
    description: 'Tabla diseñada para la presentación de piqueos, quesos y embutidos.',
  },
  nanito: {
    nickname: 'Niño pequeño',
    description: 'Tabla versátil para el servicio individual.',
  },
}

/** Nombre de cada medida como lo escribe el catálogo de Woodland (la base guarda «Medium»). */
export function sizeName(variant: string): string {
  return ({ Medium: 'Mediano', Circular: 'Circunferencia' } as Record<string, string>)[variant] ?? variant
}
