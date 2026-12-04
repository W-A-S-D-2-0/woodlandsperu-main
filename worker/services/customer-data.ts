import { isValidEmail, normalizePhone } from '../../src/features/chat/contact-rules'

/** Los datos de quien compra, leídos de un solo mensaje. */
export interface CustomerData {
  name?: string
  email?: string
  phone?: string
  address?: string
}

const LABELED_LINE = /^\s*(nombre(?: completo)?|celular|tel[eé]fono|correo|e-?mail|direcci[oó]n(?: de entrega)?)\s*:\s*(.*?)\s*$/i

/**
 * Datos en líneas con etiqueta, una por dato («Celular: 987654321», «Dirección: Jr. Lima 123, Tarapoto»): es lo que
 * envía el formulario del chat web. Cada dato sale de su propia línea, así la dirección nunca se mezcla con el nombre.
 * Null si el mensaje no tiene al menos dos líneas así (entonces se lee como texto libre).
 */
function parseLabeledLines(raw: string): CustomerData | null {
  const found = raw
    .split(/\r?\n/)
    .map((line) => line.match(LABELED_LINE))
    .filter((m): m is RegExpMatchArray => !!m && m[2] !== '')
  if (found.length < 2) return null
  const out: CustomerData = {}
  for (const [, label = '', value = ''] of found) {
    const tag = label.toLowerCase()
    if (tag.startsWith('nombre')) {
      if (/\p{L}/u.test(value)) out.name = value.slice(0, 160)
    } else if (/^(celular|tel)/.test(tag)) {
      const phone = normalizePhone(value)
      if (phone) out.phone = phone
    } else if (/^(correo|e-?mail)/.test(tag)) {
      if (isValidEmail(value)) out.email = value.slice(0, 254)
    } else if (value.length >= 6 && /\p{L}/u.test(value)) {
      out.address = value.slice(0, 300)
    }
  }
  return out
}

/**
 * Lee los datos del cliente de un solo mensaje: «Ana Pérez, ana@correo.com, 987654321, Jr. Lima 123, Tarapoto».
 * Acepta también líneas con etiqueta («Nombre: …»). Lo que no encuentra queda sin llenar y el flujo lo pide aparte.
 */
export function parseCustomerData(raw: string, options: { withName?: boolean } = {}): CustomerData {
  const withName = options.withName ?? true
  const labeled = parseLabeledLines(raw)
  if (labeled) return labeled
  let rest = raw
  const email = rest.match(/[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+/)?.[0]
  if (email) rest = rest.replace(email, ' ')
  const mobile = rest.match(/(?:\+?51[\s-]?)?9\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/)?.[0]
  const phone = mobile ?? rest.match(/\+?\d[\d\s()-]{5,}\d/)?.[0]
  if (phone) rest = rest.replace(phone, ' ')
  const digits = phone ? normalizePhone(phone) : null

  const out: CustomerData = {}
  if (email && isValidEmail(email)) out.email = email.slice(0, 254)
  if (digits) out.phone = digits

  const label = /^(nombre completo|nombre|direcci[oó]n|dir|correo|e-?mail|celular|tel[eé]fono|tel|cel)\s*:?\s*/i
  const segments = rest
    .split(/[\n,;|]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  const addressParts: string[] = []
  for (const [index, segment] of segments.entries()) {
    const tag = segment.match(label)?.[1]?.toLowerCase() ?? ''
    const value = segment.replace(label, '').trim()
    if (!value) continue
    if (/^nombre/.test(tag)) out.name = value.slice(0, 160)
    else if (/^dir/.test(tag)) addressParts.push(value)
    else if (withName && index === 0 && !out.name && !tag && /\p{L}/u.test(value) && !/\d/.test(value)) out.name = value.replace(/^(me llamo|mi nombre es|soy)\s+/i, '').slice(0, 160)
    else if (value.length > 1 && !/^(correo|celular|tel[eé]fono)$/i.test(value)) addressParts.push(value)
  }
  const address = addressParts.join(', ')
  if (address.length >= 6 && /\p{L}/u.test(address)) out.address = address.slice(0, 300)
  return out
}

const NOT_A_NAME = /\?|\d|@|\b(cancel\w*|salir|olvid\w*|nuevo|hola|buenas|buenos|precio|precios|plazo|plazos|grab\w*|pedido|pedir|cotiz\w*|producto|productos|catalogo|modelo|modelos|tabla|tablas|ayuda|quiero|necesito|como|cuanto|cuesta|donde|cuando|que|cual|gracias|ok|si|no|empresa|persona|favor)\b/

/** El nombre que escribió el cliente («Ana», «me llamo Ana Pérez»), o null si el mensaje es otra cosa (una pregunta, un pedido…). */
export function looksLikeName(text: string): string | null {
  const t = text
    .trim()
    // «Hola, me llamo Hugo»: se quita el saludo del inicio y luego «me llamo» / «soy».
    .replace(/^[¡¿]?(?:(?:hola|holi|holis|buenas(?: tardes| noches| d[ií]as)?|buenos d[ií]as|hey|hi)[\s,.!:;-]*)+/i, '')
    .replace(/^(me llamo|mi nombre es|soy|nombre:?)\s+/i, '')
    .replace(/[.!¡]+$/g, '')
    .trim()
  if (!t || t.length > 50 || t.split(/\s+/).length > 4) return null
  if (!/^[\p{L}][\p{L}'’ .-]*$/u.test(t)) return null
  if (NOT_A_NAME.test(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) return null
  return t.slice(0, 160)
}
