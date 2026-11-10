/**
 * Trabajos de grabado láser sobre teca. Fotos entregadas por el equipo (2026-10-17), vienen de las
 * publicaciones de Woodland. La etiqueta es el nombre que se lee grabado en cada tabla.
 * Permiso de las marcas: confirmado por el equipo (2026-10-17).
 */
export interface EngravedWork {
  src: string
  label: string
  alt: string
}

export const engravedWorks: readonly EngravedWork[] = [
  { src: '/images/trabajos/fuegos-y-mas.webp', label: 'Fuegos y más', alt: 'Tabla de teca con el logo «Fuegos y más» grabado' },
  { src: '/images/trabajos/el-quincho.webp', label: 'El Quincho', alt: 'Tabla de teca con asa de hierro y el logo «El Quincho» grabado' },
  { src: '/images/trabajos/alemana-haus.webp', label: 'Alemana Haus', alt: 'Tabla de teca con el logo «Salchichería Alemana Haus» grabado' },
  { src: '/images/trabajos/herencia.webp', label: 'Herencia', alt: 'Tabla de teca con el logo «Herencia, la parrilla de Chema» grabado' },
  { src: '/images/trabajos/la-vaca-y-sus-amigos.webp', label: 'La Vaca y sus amigos', alt: 'Tabla de teca oscura con el logo «La Vaca y sus amigos» grabado' },
  { src: '/images/trabajos/otorongos-grill.webp', label: "Otorongo's Grill", alt: "Tabla de teca con el logo «Otorongo's Grill» grabado" },
  { src: '/images/trabajos/ahumudo.webp', label: 'Ahumudo', alt: 'Tabla de teca con el logo «Ahumudo» grabado' },
  { src: '/images/trabajos/tambo.webp', label: 'Tambo', alt: 'Tabla de teca con el logo «Tambo» grabado y la etiqueta de Woodland atada con cabuya' },
  { src: '/images/trabajos/fpf.webp', label: 'FPF', alt: 'Tabla de teca con un escudo «FPF» grabado' },
  { src: '/images/trabajos/alexim.webp', label: 'Alexim', alt: 'Tabla de teca con el logo «Alexim» grabado' },
  { src: '/images/trabajos/el-quincho-angulo.webp', label: 'El Quincho', alt: 'Detalle en ángulo del grabado «El Quincho» sobre teca' },
]
