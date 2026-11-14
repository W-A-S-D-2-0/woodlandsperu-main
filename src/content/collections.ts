/**
 * Nombre con el que la web muestra cada colección, por su `slug` en la base. Si una colección no está aquí se usa
 * el nombre de la base. «Piqueo y Servir» se muestra como «Experiencias para compartir» (pedido del equipo,
 * 2026-11-10); en la base y para Teca sigue llamándose «Colección Piqueo y Servir».
 */
const collectionLabels: Record<string, string> = {
  'piqueo-y-servir': 'Experiencias para compartir',
  'edicion-limitada': 'Exclusiva',
}

/** Nombre corto de la colección para los botones («Parrilla y Cocina», sin «Colección»). */
export function collectionLabel(slug: string, name: string): string {
  return collectionLabels[slug] ?? name.replace('Colección ', '')
}

/** Nombre completo para la etiqueta de cada tarjeta («Colección Experiencias para compartir»). */
export function collectionFullName(slug: string, name: string): string {
  const label = collectionLabels[slug]
  return label ? `Colección ${label}` : name
}

/**
 * Título grande del catálogo según la colección elegida (nombres que dio el equipo, 2026-11-11). Si una colección no
 * tiene título propio se usa su nombre completo.
 */
const collectionTitles: Record<string, string> = {
  'parrilla-y-cocina': 'Colección Woodland Signature / The Master Series',
  'piqueo-y-servir': 'Colección Encuentros / The Social Series',
  // Antes «Edición Limitada» (cambio del equipo, 2026-11-14); el slug de la base no cambia.
  'edicion-limitada': 'Colección Exclusiva / The Exclusive Series',
}

export function collectionTitle(slug: string, name: string): string {
  return collectionTitles[slug] ?? collectionFullName(slug, name)
}
