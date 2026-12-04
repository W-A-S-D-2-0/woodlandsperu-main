/**
 * Reglas del celular y el correo del cliente, las mismas en el formulario del chat y en el servidor.
 */

/** El celular con 9 dígitos (sin espacios ni guiones; acepta el +51 delante), o null si no los tiene. */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[\s().-]/g, '').replace(/^\+?51(?=\d{9}$)/, '')
  return /^\d{9}$/.test(digits) ? digits : null
}

// shortcut: lista corta de terminaciones conocidas; si un cliente real queda fuera, se suma aquí.
const KNOWN_ENDINGS = new Set([
  'com', 'net', 'org', 'edu', 'gob', 'gov', 'mil', 'info', 'biz', 'io', 'co', 'me', 'app', 'dev', 'tech', 'online', 'store', 'shop', 'site', 'email', 'live',
  'pe', 'ar', 'bo', 'br', 'cl', 'ec', 'mx', 'py', 'uy', 've', 'us', 'ca', 'es', 'uk', 'de', 'fr', 'it', 'pt', 'nl', 'ch', 'jp', 'cn', 'au',
])

/** ¿Es un correo con forma válida y una terminación conocida (.com, .pe, .net…)? «ana@gmail.comkksl» no lo es. */
export function isValidEmail(value: string): boolean {
  const match = value.trim().toLowerCase().match(/^[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+([a-z]{2,})$/)
  return !!match && KNOWN_ENDINGS.has(match[1]!)
}
