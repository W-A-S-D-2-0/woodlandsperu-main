import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { openChat } from '../../features/chat/open-chat'

type Variant = 'primary' | 'secondary' | 'ghost' | 'light' | 'ghost-light'

const base =
  'group inline-flex min-h-12 items-center rounded-md justify-center gap-2 px-7 text-xs font-semibold tracking-[0.18em] uppercase transition-[background-color,border-color,color] duration-300 ease-suave'

const variants: Record<Variant, string> = {
  primary: 'bg-carbon text-marfil hover:bg-nogal',
  secondary: 'border border-carbon text-carbon hover:bg-carbon hover:text-marfil',
  ghost: 'text-nogal underline-offset-4 hover:underline',
  // Para fondos oscuros (nogal): acento brasa.
  light: 'bg-marfil text-carbon hover:bg-beige',
  'ghost-light': 'border border-marfil/60 text-marfil hover:bg-marfil hover:text-carbon',
}

interface ButtonLinkProps {
  /** Destino interno. Con `chat`, en su lugar se abre el chat. */
  to?: string
  /** Abre el chat; si es texto, se envía como primer mensaje. */
  chat?: string | true
  children: ReactNode
  variant?: Variant
  /** Muestra una flecha que avanza ligeramente al pasar el cursor. */
  arrow?: boolean
  className?: string
}

/** Enlace interno con apariencia de botón. Para acciones (submit, onClick) usar un <button>. */
export function ButtonLink({ to, chat, children, variant = 'primary', arrow = false, className = '' }: ButtonLinkProps) {
  const classes = `${base} ${variants[variant]} ${className}`
  const content = (
    <>
      {children}
      {arrow && (
        <span aria-hidden="true" className="transition-transform duration-300 ease-suave group-hover:translate-x-1">
          →
        </span>
      )}
    </>
  )
  if (chat !== undefined) {
    return (
      <button type="button" onClick={() => openChat(chat === true ? undefined : chat)} className={classes}>
        {content}
      </button>
    )
  }
  return (
    <Link to={to ?? '/'} viewTransition className={classes}>
      {content}
    </Link>
  )
}
