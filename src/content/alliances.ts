/**
 * Alianzas de Woodland Perú. La lista de aliados la dio el equipo (2026-10-21). Las descripciones solo
 * dicen lo que la propia empresa publica en su sitio o lo que el equipo indicó; no hay cifras ni
 * testimonios. Quien no tiene descripción, logo o foto no los muestra: no se inventan.
 * Los logos se tomaron de los sitios oficiales de cada marca (ver docs/marca/ALIANZAS.md) y pertenecen a sus dueños:
 * confirmar con cada aliado que acepta mostrarlos.
 */

export interface Ally {
  name: string
  /** A qué se dedica o qué relación tiene con Woodland, en pocas palabras. */
  role?: string
  /** Logo oficial. `dark` = logo blanco, que necesita fondo oscuro. */
  logo?: { src: string; tone: 'light' | 'dark'; alt: string; /** Logo circular en un cuadrado: se recorta en círculo. */ round?: boolean }
  /** Foto de la persona, cuando el aliado es una persona (chef, embajador). */
  photo?: { src: string; alt: string }
  url?: string
  /** Perfil en una red social, para quien no tiene sitio web (personas, parrilleros). Se muestra como «Ver Instagram», «Ver Facebook» o «Ver YouTube». */
  profile?: { network: 'Instagram' | 'Facebook' | 'YouTube'; url: string }
}

export const alliancesContent = {
  eyebrow: 'Clientes',
  // Título y texto de Brigitte (2026-11-11).
  title: 'Woodland en buenas manos',
  intro:
    'Marcas y profesionales que reconocen el valor. Un orgullo acompañarlos y compartir nuestra pasión por la calidad, el diseño y la excelencia, y que han elegido Woodland para formar parte de sus experiencias y representar su identidad.',
  logosNote: 'Los logos pertenecen a sus respectivas marcas.',
  groups: [
    {
      title: 'Empresas aliadas',
      allies: [
        {
          name: 'Tambo',
          role: 'Cadena de tiendas de conveniencia',
          logo: { src: '/images/alianzas/tambo.webp', tone: 'light', alt: 'Logo de Tambo' },
          url: 'https://www.tambo.pe',
        },
        {
          name: 'Tramarsa',
          role: 'Operaciones marítimas y portuarias',
          logo: { src: '/images/alianzas/tramarsa.svg', tone: 'light', alt: 'Logo de Tramarsa' },
          url: 'https://www.tramarsa.com.pe',
        },
        {
          name: 'Redondos',
          role: 'Pollo, pavo, cerdo y productos preparados',
          logo: { src: '/images/alianzas/redondos.webp', tone: 'dark', alt: 'Logo de Redondos' },
          url: 'https://www.redondos.com.pe',
        },
        {
          name: 'Promune',
          role: 'Salud animal y prevención',
          logo: { src: '/images/alianzas/promune.webp', tone: 'light', alt: 'Logo de Promune' },
          url: 'https://www.promune.pe',
        },
        {
          name: 'Tisur',
          role: 'Terminal Internacional del Sur, puerto de Matarani',
          logo: { src: '/images/alianzas/tisur.webp', tone: 'dark', alt: 'Logo de Tisur' },
          url: 'https://tisur.com.pe',
        },
        {
          name: 'Alexim',
          role: 'Logística internacional de carga',
          logo: { src: '/images/alianzas/alexim.webp', tone: 'dark', alt: 'Logo de Alexim' },
          url: 'https://alexim.com',
        },
      ],
    },
    {
      title: 'Restaurantes y parrilleros',
      allies: [
        {
          name: 'Grillman Perú',
          role: 'Embajador de la marca Woodland',
          logo: { src: '/images/alianzas/grillman.webp', tone: 'light', round: true, alt: 'Logo de Grillman: cuchillo y trinche cruzados' },
          profile: { network: 'Facebook', url: 'https://www.facebook.com/grillmanperu/' },
        },
        {
          name: 'Giacomo Bocchio',
          role: 'Chef',
          photo: { src: '/images/alianzas/giacomo-bocchio.webp', alt: 'El chef Giacomo Bocchio con chaqueta de cocina' },
          profile: { network: 'Instagram', url: 'https://www.instagram.com/giacomo_bocchio' },
        },
        {
          name: 'Otorongo’s Grill',
          role: 'Parrillas de acero inoxidable, catering BBQ y talleres',
          logo: { src: '/images/alianzas/otorongos-grill.webp', tone: 'light', alt: 'Logo de Otorongo’s Grill' },
          url: 'https://otorongosgrill.com.pe',
        },
        {
          name: 'Rescoldo',
          role: 'Restaurante y catering parrillero',
          logo: { src: '/images/alianzas/rescoldo.webp', tone: 'light', alt: 'Logo de Rescoldo, El secreto del fuego' },
          url: 'https://rescoldo.com.pe',
        },
        {
          name: 'Pico Negro Smoked Barbecue',
          role: 'Restaurante de carnes ahumadas',
          logo: { src: '/images/alianzas/pico-negro.webp', tone: 'light', round: true, alt: 'Logo de Pico Negro Smoked Barbecue' },
          url: 'https://piconegrosmokedbarbecue.ola.click/products',
        },
        {
          name: 'El Quincho',
          role: 'Restaurante de carnes',
          logo: { src: '/images/alianzas/el-quincho.webp', tone: 'light', alt: 'Logo de El Quincho, Costumbres Argentinas' },
        },
        {
          name: 'Alemana Haus',
          role: 'Restaurante de charcutería',
          logo: { src: '/images/alianzas/alemana-haus.webp', tone: 'dark', alt: 'Logo de Salchichería Alemana Haus' },
          url: 'https://salchicheriahaus.mesa247.pe',
        },
      ],
    },
  ],
} as const satisfies {
  eyebrow: string
  title: string
  intro: string
  logosNote: string
  groups: readonly { title: string; allies: readonly Ally[] }[]
}
