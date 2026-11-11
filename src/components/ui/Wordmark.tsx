import { Link } from 'react-router'
import { brand } from '../../content/site'

interface WordmarkProps {
  to?: string
}

/**
 * Logotipo original de Woodland Perú (entregado por el equipo, 2026-11-11): el sello de anillos y, al lado, el texto
 * «WoodLand Peru · Sostenibilidad hecha lujo», recortados tal cual del logo oficial para que quepan en una fila.
 */
export function Wordmark({ to = '/' }: WordmarkProps) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5" aria-label={`${brand.name}, ir al inicio`}>
      <img src="/images/brand/logo-sello.png" alt="" width={239} height={240} className="h-10 w-auto" />
      <img src="/images/brand/logo-texto.png" alt="" width={738} height={127} className="h-7 w-auto" />
    </Link>
  )
}
