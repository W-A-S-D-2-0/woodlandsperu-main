import type { CatalogProduct, CatalogResponse, CatalogVariant } from '../../shared/api/contracts'
import { isValidRuc, WEB_ORDER_MAX_UNITS } from '../../shared/api/public-schemas'
import { lineTotal, resolveUnitPrice } from '../../src/features/catalog/pricing'
import { CANCELLED_TEXT, GREETING_ASK } from '../../src/content/chat-greeting'
import { detectPaymentChoice, paymentChoiceText, paymentConfigured } from '../../src/content/payment'
import type { HistoryMessage, ModelOutput } from './assistant'
import { looksLikeName, parseCustomerData } from './customer-data'
import { isValidEmail, normalizePhone } from '../../src/features/chat/contact-rules'

export { looksLikeName }
import { engravingFonts, engravingPositions, motifDescriptions, type EngravingFont, type EngravingPosition } from '../../src/content/engraving'
import { styleDetails, styleFromSummary, type EngravingStyle } from '../../src/features/engraving/engraving-logic'
import { buildPreviewMarker } from '../../src/features/engraving/preview-marker'
import { chosenPosition, engravingPreviewText, looksLikeEngravingDoubt, positionPhrase } from './engraving-help'

/**
 * Flujo de pedido/cotización SIN IA, paso a paso. Es lo que garantiza que el chat nunca falle: si la IA está
 * saturada o sin clave, el cliente igual puede armar su pedido. No guarda estado aparte: el estado se
 * reconstruye repasando la conversación (cada pregunta del flujo lleva una frase fija, ver TAGS), así que
 * funciona igual en la web y en cualquier otro canal.
 */

/** Cierra cada pregunta del flujo: así se reconoce, en el historial, que el flujo sigue en marcha. */
const FOOTER = '(Pedido paso a paso · escribe «cancelar» para salir)'

type Step = 'done' | 'data' | 'name' | 'email' | 'phone' | 'address' | 'company' | 'ruc' | 'product' | 'qty' | 'engrave' | 'preview' | 'confirm' | 'big'

const TAGS: Record<Exclude<Step, 'big' | 'done'>, string> = {
  preview: '«continuar»',
  data: 'tus datos',
  name: '¿A nombre de quién',
  email: 'tu correo',
  phone: 'tu celular',
  address: 'tu dirección',
  company: '¿Cómo se llama tu empresa',
  ruc: 'el RUC de tu empresa',
  product: 'Responde con el número o el nombre',
  qty: '¿Cuántas unidades',
  engrave: '¿Quieres grabado',
  confirm: '¿Confirmas',
}

/**
 * Lo que se pide al concretar el pedido, después de elegir las tablas. El nombre se pide aquí, junto con el
 * contacto, si no lo dio antes (en el saludo): así el cliente elige primero y se identifica al final.
 */
function dataRequest(f: Flow): string {
  const withName = !f.name
  const bullets = [withName ? '• Tu nombre completo' : null, '• Tu celular', '• Tu correo', '• Tu dirección de entrega (calle, número, distrito y ciudad)'].filter(Boolean).join('\n')
  const example = `${withName ? 'Ana Pérez, ' : ''}987654321, ana@correo.com, Jr. Lima 123, Tarapoto`
  return `Ya casi. Para registrar tu pedido necesito estos datos:\n\n${bullets}\n\nEnvíamelos en un solo mensaje.\n\nEjemplo:\n${example}`
}

/** Seguir con el pedido después de ver cómo queda el grabado. */
const CONTINUE = /^(continuar|continua|seguir|sigue|sigamos|listo|ok|okay|dale|si|esta bien|asi esta bien|perfecto)\b/

/** El cliente quiere sumar otra tabla al resumen que ya vio. */
const ADD_MORE = /agreg|anad|otra tabla|otro producto|otra mas|otro mas|una mas|mas productos/
/** Una empresa se reconoce desde el primer mensaje; si no se nombra, el pedido es de una persona. */
const BUSINESS = /empresa|negocio|restaurante|hotel|corporativ|\bruc\b|cafeteria/

const CUSTOM = /a medida|medida propia|otra medida|diseno propio|diseno especial|personalizad[ao] aparte|no esta en|ninguno de/
const CUSTOM_LABEL = 'Pieza a medida o diseño propio'


interface Entry {
  product: CatalogProduct
  variant: CatalogVariant
}
interface Line extends Entry {
  qty?: number
  /** undefined = aún no se preguntó; null = sin grabado. */
  engraving?: string | null
  /** Dónde va el grabado, si lo eligió en la vista previa («esquina inferior derecha»); si no, lo define el equipo. */
  position?: string
}
/** El grabado tal como el cliente lo diseñó en «Para ti»: texto, letra, posición y estilo (tamaños, alineación, dibujo). */
interface Design {
  line1: string
  line2: string
  font: EngravingFont
  position: EngravingPosition
  style: EngravingStyle
}

interface Flow {
  lines: Line[]
  cur: (Partial<Line> & { filter?: string }) | null
  moreDone: boolean
  type?: 'individual' | 'business'
  company?: string
  /** RUC de la empresa (11 dígitos, validado): va en el cliente y en la factura. */
  ruc?: string
  name?: string
  email?: string
  phone?: string
  address?: string
  confirmed?: boolean
  /** Grabado recién escrito: se le muestra la tabla y se espera que siga («continuar») o elija otra posición. */
  preview?: { text: string; model: string }
  /** Pedido corporativo con logo: el archivo lo coordina el equipo, así que siempre queda como cotización. */
  logo?: string
  /** Lo que el primer mensaje ya dijo (cantidad, grabado y, desde «Para ti», el diseño) y se aplica al elegir el modelo. */
  prefill?: { qty?: number; engraving?: string | null; design?: Design }
  /** Tabla diseñada en «Para ti»: se muestra tal cual en la respuesta y el pedido sigue sin elegir posición. */
  designed?: Design & { model: string }
  big?: { label: string; qty: number }
}

const money = (value: number) => `S/ ${value.toFixed(2)}`
const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

const YES = /^(s[ií]|sip|claro|ok|okay|dale|listo|confirmo|confirmado|correcto|de acuerdo|va|por supuesto|otro|agrega)\b/
const NO = /^(no|nop|nel|ninguno|ninguna|nada|sin|ya no|solo eso|eso es todo|es todo|gracias)\b/
const yes = (text: string) => YES.test(normalize(text))
const no = (text: string) => NO.test(normalize(text))

const WORDS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15, veinte: 20 }

function parseQty(text: string): number | null {
  const n = normalize(text)
  const digits = n.match(/\d{1,6}/)
  if (digits) return Number(digits[0])
  const word = n.split(/\W+/).find((w) => w in WORDS)
  return word ? WORDS[word]! : null
}

// --- Qué pregunta toca ---------------------------------------------------------

function nextStep(f: Flow): Step {
  // Una tabla con modelo, cantidad y grabado resueltos (también los que ya venían dichos) pasa al pedido.
  const c0 = f.cur
  if (!f.moreDone && c0?.variant && c0.qty !== undefined && c0.engraving !== undefined) {
    f.lines.push(c0 as Line)
    f.cur = null
    f.moreDone = true
  }
  // La vista previa del grabado va sola: no se mezcla con la petición de datos. Si falta la cantidad, esa se pregunta antes.
  if (f.preview && (!f.cur || f.cur.qty !== undefined)) return 'preview'
  // Primero se elige la tabla (modelo, cantidad, grabado); el nombre y el contacto se piden juntos al final.
  if (f.type === 'business' && !f.company) return 'company'
  if (f.type === 'business' && !f.ruc) return 'ruc'
  if (!f.moreDone) {
    const c = f.cur
    if (!c?.variant) return 'product'
    if (c.qty === undefined) return 'qty'
    return 'engrave'
  }
  if (!f.email && !f.phone && !f.address) return 'data'
  if (!f.name) return 'name'
  if (!f.email) return 'email'
  if (!f.phone) return 'phone'
  if (!f.address) return 'address'
  if (f.big) return 'big'
  return f.confirmed ? 'done' : 'confirm'
}

function listFor(f: Flow, catalog: CatalogResponse): Entry[] {
  const products = f.cur?.filter ? catalog.products.filter((p) => p.id === f.cur?.filter) : catalog.products
  return products.flatMap((product) => product.variants.map((variant) => ({ product, variant }))).slice(0, 30)
}

function entryLabel({ product, variant }: Entry): string {
  const extra = variant.dimensionsLabel ? ` · ${variant.dimensionsLabel}` : ''
  return `${product.name} · ${variant.name}${extra}`
}

/** IGV del Perú (18 %). Una empresa compra siempre con IGV: el mismo cálculo que hace la base de datos. */
const IGV_RATE = 0.18

function totalText(total: number, withIgv: boolean): string {
  if (!withIgv) return `Total a pagar: ${money(total)}`
  const igv = Math.round(total * IGV_RATE * 100) / 100
  return `Subtotal: ${money(total)}\nIGV (18 %): ${money(igv)}\nTotal a pagar: ${money(total + igv)}`
}

function summary(f: Flow): { text: string; allPriced: boolean; units: number } {
  let total = 0
  let allPriced = true
  let units = 0
  const lines = f.lines.map((l) => {
    const unit = resolveUnitPrice(l.variant, l.qty!)
    const sum = lineTotal(unit, l.qty!)
    units += l.qty!
    if (sum === null || f.logo) allPriced = false
    else total += sum
    const price = sum === null ? 'precio por confirmar' : money(sum)
    return `• ${l.qty} × ${entryLabel(l)} — ${price}${l.engraving ? ` (grabado: «${l.engraving}»${l.position ? ` · ${l.position}` : ''})` : ''}`
  })
  const who = [f.name, f.company ? `(${f.company}${f.ruc ? ` · RUC ${f.ruc}` : ''})` : null, f.email, f.phone].filter(Boolean).join(' · ')
  const tail = f.logo
    ? 'Como lleva el logo de tu empresa, lo registro y el equipo coordina el logo contigo y confirma el precio final.'
    : allPriced
    ? totalText(total, f.type === 'business')
    : 'Hay productos sin precio publicado: lo registro y el equipo confirma el precio final.'
  return { text: `Este es tu pedido:\n\n${lines.join('\n')}\n\n${tail}\n\nA nombre de: ${who}\nEntrega en: ${f.address}`, allPriced, units }
}

/** ¿Este pedido se paga en el chat? Con precio completo, sin logo y con los datos de Yape/Plin cargados. */
function paysAtConfirm(f: Flow): boolean {
  const s = summary(f)
  return paymentConfigured() && s.allPriced && !f.logo && s.units <= WEB_ORDER_MAX_UNITS
}

function question(step: Step, f: Flow, catalog: CatalogResponse): string {
  switch (step) {
    case 'product': {
      const list = listFor(f, catalog)
      const head = f.cur?.filter ? 'Estas son las medidas disponibles:' : 'Estos son nuestros modelos:'
      const rows = list.map((e, i) => `${i + 1}. ${entryLabel(e)} — ${e.variant.price === null ? 'precio por confirmar' : money(e.variant.price)}`)
      return `${head}\n\n${rows.join('\n')}\n\n¿Cuál quieres? ${TAGS.product}.\nSi buscas otra medida o un diseño propio, escríbelo.`
    }
    case 'qty':
      return `${TAGS.qty} quieres de ${entryLabel(f.cur as Entry)}?\n\nPuedes pedir hasta ${WEB_ORDER_MAX_UNITS} por pedido.`
    case 'engrave':
      return `${TAGS.engrave} en esta tabla?\n\n• Escribe el nombre o la frase que quieres grabar (normalmente va en una esquina)\n• O responde «no» si la prefieres lisa`
    case 'preview':
      return engravingPreviewText(f.preview!.text, f.preview!.model)
    case 'company':
      return `${TAGS.company}?`
    case 'ruc':
      return `Para la factura necesito ${TAGS.ruc}.

Son 11 dígitos.
Ejemplo: 20601234565`
    case 'data':
      return dataRequest(f)
    case 'name':
      return `${TAGS.name} registro el pedido?\n\nEscribe tu nombre completo.`
    case 'email':
      return `Me falta ${TAGS.email}.\n\nEscríbelo para enviarte la confirmación.\nEjemplo: nombre@correo.com`
    case 'phone':
      return `Me falta ${TAGS.phone}.\n\nEs el número con el que te contactamos para la entrega.\nEjemplo: 987654321`
    case 'address':
      return `Me falta ${TAGS.address} de entrega.\n\nIncluye:\n• Calle y número\n• Distrito\n• Ciudad\n\nEjemplo: Jr. Lima 123, Tarapoto`
    case 'confirm': {
      const text = summary(f).text
      // Con el pedido ya con precio, elegir cómo pagar es confirmarlo: un solo paso.
      if (paysAtConfirm(f)) return `${text}\n\n${paymentChoiceText()}\nAl elegir, registro tu pedido. ¿Falta algo? Escribe «agregar otra tabla».`
      return `${text}\n\n${TAGS.confirm} el pedido?\nResponde «sí» o «no», o escribe «agregar otra tabla».`
    }
    case 'big':
    case 'done':
      return ''
  }
}

// --- Qué se entendió de la respuesta -------------------------------------------

/** null = respuesta válida (el flujo ya se actualizó); texto = por qué no se entendió. */
function apply(step: Step, raw: string, f: Flow, catalog: CatalogResponse): string | null {
  const text = raw.trim()
  switch (step) {
    case 'product': {
      const match = matchEntry(headOf(text), listFor(f, catalog), !f.cur?.filter)
      if (match.kind === 'none' && CUSTOM.test(normalize(text))) {
        f.big = { label: CUSTOM_LABEL, qty: 0 }
        f.moreDone = true
        f.cur = null
        return null
      }
      if (match.kind === 'none') return 'Mmm, no encontré ese modelo. ¿Me lo escribes de nuevo?'
      if (match.kind === 'filter') f.cur = { filter: match.product.id }
      else {
        // La tarjeta del pedido manda modelo, cantidad y grabado juntos: lo dicho no se vuelve a preguntar.
        const said = parsePrefill(text)
        f.prefill = { ...f.prefill, ...(said.qty ? { qty: said.qty } : {}), ...(said.engraving !== undefined ? { engraving: said.engraving } : {}) }
        f.cur = withPrefill(match.entry, f)
      }
      return null
    }
    case 'qty': {
      const qty = parseQty(text)
      if (qty === null || qty < 1) return `Escribe cuántas unidades quieres (de 1 a ${WEB_ORDER_MAX_UNITS}).`
      if (qty > WEB_ORDER_MAX_UNITS) {
        f.big = { label: entryLabel(f.cur as Entry), qty }
        f.moreDone = true
        return null
      }
      f.cur!.qty = qty
      return null
    }
    case 'engrave': {
      // Una duda («no me gusta», «cómo se ve», «mejor en el centro») no es el texto a grabar: la atiende Teca con imágenes.
      if (looksLikeEngravingDoubt(text)) return 'Antes de seguir con tu pedido, vamos con tu duda del grabado.'
      if (no(text)) f.cur!.engraving = null
      else if (yes(text) && normalize(text).length < 12) return 'Escribe el texto exacto que quieres grabar, o responde «no».'
      else f.cur!.engraving = text.replace(/^["«“]|["»”]$/g, '').slice(0, 200)
      // Con el grabado resuelto la tabla pasa sola al pedido (ver nextStep); si quiere otra, lo dice al ver el resumen.
      if (f.cur!.engraving) f.preview = { text: f.cur!.engraving, model: f.cur!.product!.name }
      return null
    }
    case 'preview': {
      // Lo que sigue a la vista previa: continuar, una duda (la atiende Teca con imágenes) o ya los datos del pedido.
      if (looksLikeEngravingDoubt(text)) return 'Antes de seguir con tu pedido, vamos con tu duda del grabado.'
      f.preview = undefined
      if (CONTINUE.test(normalize(text))) return null
      return apply(nextStep(f), raw, f, catalog)
    }
    case 'company':
      if (text.length < 2) return 'Escribe el nombre de tu empresa.'
      f.company = text.slice(0, 200)
      return null
    case 'ruc': {
      const ruc = text.replace(/[\s.-]/g, '').match(/\d{11}/)?.[0]
      if (!ruc) return 'El RUC tiene 11 dígitos. ¿Me lo escribes de nuevo?'
      if (!isValidRuc(ruc)) return 'Ese RUC no parece válido. Revísalo y escríbelo de nuevo, por favor.'
      f.ruc = ruc
      return null
    }
    case 'data': {
      // Una duda del grabado («no me gusta cómo quedaría») no son datos de contacto: la atiende Teca con imágenes.
      if (f.lines.some((l) => l.engraving) && looksLikeEngravingDoubt(text)) return 'Antes de seguir con tu pedido, vamos con tu duda del grabado.'
      // El nombre se lee aquí solo si aún no lo dio (en el saludo); lo demás es celular, correo y dirección.
      const { name, email, phone, address } = parseCustomerData(text, { withName: !f.name })
      Object.assign(f, { ...(name && !f.name ? { name } : {}), ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(address ? { address } : {}) })
      return name || email || phone || address ? null : `No pude leer tus datos. Envíame en un solo mensaje ${f.name ? '' : 'tu nombre, '}tu celular, tu correo y tu dirección de entrega.`
    }
    case 'name': {
      const name = text.replace(/^(me llamo|mi nombre es|soy|nombre:?)\s+/i, '').trim()
      if (name.length < 2 || /@|\d{5,}/.test(name) || !/\p{L}/u.test(name)) return '¿Me dices tu nombre, por favor?'
      f.name = name.slice(0, 160)
      return null
    }
    case 'email': {
      const email = text.match(/[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+/)?.[0]
      if (!email || !isValidEmail(email)) return 'No vi un correo válido (por ejemplo, nombre@gmail.com).'
      f.email = email.slice(0, 254)
      return null
    }
    case 'phone': {
      const found = text.match(/\+?\d[\d\s().-]{5,}\d/)?.[0]
      const phone = found ? normalizePhone(found) : null
      if (!phone) return 'El celular tiene 9 dígitos (por ejemplo, 987654321). ¿Me lo escribes de nuevo?'
      f.phone = phone
      return null
    }
    case 'address': {
      const address = text.replace(/^(mi direcci[oó]n es|direcci[oó]n:?|vivo en)\s+/i, '').trim()
      if (address.length < 6 || !/\p{L}/u.test(address)) return 'Escribe tu dirección de entrega completa (calle, número, distrito y ciudad).'
      f.address = address.slice(0, 300)
      return null
    }
    case 'confirm':
      if (f.lines.some((l) => l.engraving) && looksLikeEngravingDoubt(text)) return 'Antes de confirmar, vamos con tu duda del grabado.'
      // Más tablas: se vuelve a la lista de modelos y luego al resumen con todo junto.
      if (ADD_MORE.test(normalize(text))) {
        f.moreDone = false
        f.cur = {}
        return null
      }
      // Elegir cómo pagar (Yape/Plin o depósito) es confirmar el pedido.
      const choice = paysAtConfirm(f) ? detectPaymentChoice(text) : null
      if (choice) {
        f.confirmed = true
        return null
      }
      if (!yes(text)) return no(text) ? 'cancel' : paysAtConfirm(f) ? 'Elige cómo pagar o escribe «no» para cancelar.' : 'Responde «sí» para confirmar o «no» para cancelar.'
      f.confirmed = true
      return null
    case 'big':
    case 'done':
      return null
  }
}

function matchEntry(text: string, list: Entry[], allowFilter: boolean): { kind: 'ok'; entry: Entry } | { kind: 'filter'; product: CatalogProduct } | { kind: 'none' } {
  const byNumber = text.match(/^\s*(?:el |la |n[uú]mero |#)?(\d{1,2})\s*[.)]?\s*$/)
  if (byNumber) {
    const entry = list[Number(byNumber[1]) - 1]
    return entry ? { kind: 'ok', entry } : { kind: 'none' }
  }
  const n = normalize(text)
  const products = [...new Map(list.map((e) => [e.product.id, e.product])).values()].filter((p) => hasWord(n, p.name))
  const pool = products.length === 1 ? list.filter((e) => e.product.id === products[0]!.id) : list
  const named = pool.filter((e) => hasWord(n, e.variant.name))
  if (named.length === 1) return { kind: 'ok', entry: named[0]! }
  if (products.length === 1) {
    if (pool.length === 1) return { kind: 'ok', entry: pool[0]! }
    if (allowFilter) return { kind: 'filter', product: products[0]! }
  }
  return { kind: 'none' }
}

// --- Entrada del flujo ----------------------------------------------------------

const START = /cotiz|comprar|\bcompra\b|pedido|pedir|ordenar|encargar|reservar|necesito|deseo|me interesa|quiero (una?|unas|unos|\d|hacer|mandar|hacerme)/
const NOT_START = /estado|seguimiento|consultar|donde esta|como va/

export const startsFlow = (text: string) => {
  const n = normalize(text)
  return START.test(n) && !NOT_START.test(n)
}

const isFlowQuestion = (body: string) => body.includes(FOOTER)

function withPrefill(entry: Entry, f: Flow): Line & { filter?: string } {
  const { qty, engraving, design } = f.prefill ?? {}
  f.prefill = undefined
  // Diseñado en «Para ti»: ya eligió letra y posición, así que se muestra su tabla y no se le ofrecen otras posiciones.
  if (engraving && design) {
    f.designed = { ...design, model: entry.product.name }
    // El equipo recibe en el pedido todo lo que eligió: posición, letra y estilo.
    const font = `letra ${engravingFonts.find((x) => x.value === design.font)!.label.toLowerCase()}`
    const position = [engravingPositions.find((p) => p.value === design.position)!.label.toLowerCase(), font, ...styleDetails(design.style, !!design.line2)].join(' · ')
    return { ...entry, ...(qty ? { qty } : {}), engraving, position }
  }
  // Un grabado que ya viene dicho también muestra cómo queda la tabla, igual que si lo hubiera escrito en el chat.
  if (engraving) f.preview = { text: engraving, model: entry.product.name }
  return { ...entry, ...(qty ? { qty } : {}), ...(engraving !== undefined ? { engraving } : {}) }
}

/** Lo que el mensaje dice del modelo, sin el texto a grabar (que podría nombrar otro modelo). */
const headOf = (text: string) => text.replace(/Grabado:.*$/s, '')

/** Cantidad y grabado que un mensaje ya dice: «2 unidades… Grabado: «Ana»» o «… Sin grabado». */
function parsePrefill(text: string): NonNullable<Flow['prefill']> {
  const n = normalize(headOf(text))
  // La cantidad solo se toma si viene dicha como tal: las medidas del modelo también tienen números.
  const qty = Number((n.match(/(\d{1,3})\s*(?:unidades|unidad|tablas|tabla|piezas|u)\b/) ?? n.match(/\bquiero (\d{1,3})\b/))?.[1])
  const engraving = text.match(/Grabado:\s*(.+?)(?:\s·\s*Posici|$)/)?.[1]?.replace(/["«»“”]/g, '').trim().slice(0, 200)
  const design = engraving ? parseDesign(text) : undefined
  return { qty: qty >= 1 && qty <= WEB_ORDER_MAX_UNITS ? qty : undefined, engraving: engraving || (/\bsin grabado\b/.test(n) ? null : undefined), ...(design ? { design } : {}) }
}

/**
 * El diseño que manda «Para ti»: «Grabado: "Ana" / "2026" · Posición: Centro · Letra: Cursiva». Null si el mensaje no trae
 * la posición y la letra (por ejemplo, un grabado escrito a mano en el chat).
 */
function parseDesign(text: string): Design | null {
  const lines = [...(text.match(/Grabado:\s*(.+?)(?:\s·\s*Posici|$)/)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!.trim())
  const position = engravingPositions.find((p) => normalize(text).includes(`posicion: ${normalize(p.label)}`))?.value
  const font = engravingFonts.find((x) => normalize(text).includes(`letra: ${normalize(x.label)}`))?.value
  if (!lines[0] || !position || !font) return null
  return { line1: lines[0], line2: lines[1] ?? '', font, position, style: styleFromSummary(text) }
}

/** El nombre que dio el cliente cuando Teca se lo preguntó en el saludo, si lo dio. */
export function nameFromGreeting(history: readonly HistoryMessage[]): string | undefined {
  for (let i = 1; i < history.length; i++) {
    if (history[i - 1]!.role === 'assistant' && history[i - 1]!.body.includes(GREETING_ASK) && history[i]!.role === 'customer') {
      return looksLikeName(history[i]!.body) ?? undefined
    }
  }
  return undefined
}

function newFlow(first: string, catalog: CatalogResponse, name?: string): Flow {
  // No se pregunta si es persona o empresa: se deduce del primer mensaje (y del logo), si no, es una persona.
  const flow: Flow = { lines: [], cur: null, moreDone: false, type: BUSINESS.test(normalize(first)) || /\blogo\b/.test(normalize(first)) ? 'business' : 'individual', ...(name ? { name } : {}) }
  if (CUSTOM.test(normalize(first))) {
    flow.big = { label: CUSTOM_LABEL, qty: 0 }
    flow.moreDone = true
    return flow
  }
  if (/\blogo\b/.test(normalize(first))) flow.logo = first.trim().slice(0, 300)
  // Lo que el primer mensaje ya dice (modelo, cantidad, grabado) no se vuelve a preguntar.
  flow.prefill = parsePrefill(first)
  const match = matchEntry(headOf(first), listFor(flow, catalog), true)
  if (match.kind === 'ok') flow.cur = withPrefill(match.entry, flow)
  else if (match.kind === 'filter') flow.cur = { filter: match.product.id }
  return flow
}

/**
 * Responde dentro del flujo de pedido, o devuelve null si la conversación no está en él. Con `allowStart`
 * también lo inicia cuando el último mensaje es una intención de pedir o cotizar. `info` contesta preguntas
 * sueltas (precios, plazos…) sin perder el paso en curso.
 */
export function guidedFlowReply(history: readonly HistoryMessage[], catalog: CatalogResponse, options: { allowStart: boolean; info: (text: string) => string | null }): ModelOutput | null {
  if (!catalog.products.some((p) => p.variants.length > 0)) return null
  const greetedName = nameFromGreeting(history)
  let flow: Flow | null = null
  let candidate: Flow | null = null
  let lastError: string | null = null
  let cancelled = false
  /** Del último mensaje del cliente: la posición del grabado que tocó en la vista previa. */
  let positioned: { text: string; where: string } | null = null
  const last = history.length - 1
  for (const m of history) {
    if (m.role === 'assistant') {
      if (isFlowQuestion(m.body)) {
        if (!flow && candidate) flow = candidate
      } else flow = null
      candidate = null
      continue
    }
    if (m.role !== 'customer') continue
    lastError = null
    cancelled = false
    positioned = null
    if (flow) {
      if (/cancel|empez\w* de nuevo|olvid/.test(normalize(m.body))) {
        flow = null
        cancelled = true
        continue
      }
      // Tocó una posición en la vista previa del grabado: queda anotada en esa tabla y el pedido sigue donde estaba.
      const where = chosenPosition(m.body)
      const target = where ? [flow.cur, ...flow.lines.toReversed()].find((l) => l?.engraving) : null
      if (where && target) {
        target.position = where.label.toLowerCase()
        positioned = { text: target.engraving!, where: positionPhrase(where.value) }
        flow.preview = undefined
        continue
      }
      const step = nextStep(flow)
      const problem = apply(step, m.body, flow, catalog)
      if (problem === 'cancel') {
        flow = null
        cancelled = true
      } else lastError = problem
    } else if (startsFlow(m.body)) {
      candidate = newFlow(m.body, catalog, greetedName)
    }
  }
  if (cancelled) return { text: CANCELLED_TEXT }
  const lastMessage = history[last]
  if (lastMessage?.role !== 'customer') return null
  // El flujo arranca solo si se permite; si ya estaba en marcha, continúa siempre.
  // La tabla diseñada en «Para ti» se muestra solo en la respuesta al mensaje que la trajo.
  let designed: Flow['designed'] = undefined
  if (!flow) {
    if (!options.allowStart || !candidate) return null
    flow = candidate
    designed = flow.designed
  }

  const step = nextStep(flow)
  if (step === 'big') {
    const big = flow.big!
    const lines = [...flow.lines.map((l) => `${l.qty} × ${entryLabel(l)}`), big.qty > 0 ? `${big.qty} × ${big.label}` : big.label].join('; ')
    const who = [flow.name, flow.company, flow.ruc ? `RUC ${flow.ruc}` : null, flow.email, flow.phone, flow.address].filter(Boolean).join(' · ')
    return {
      text: big.qty > 0 ? `Los pedidos de más de ${WEB_ORDER_MAX_UNITS} unidades los cotiza directamente el equipo. Ya tengo tu nombre y contacto.` : 'Las piezas a medida las prepara directamente el equipo. Ya tengo tu nombre y contacto.',
      call: { name: 'flag_for_team', args: { reason: `${big.qty > 0 ? 'Pedido grande' : 'Pieza a medida'} por chat: ${lines}. Contacto: ${who}.` } },
    }
  }
  if (step === 'done') {
    const s = summary(flow)
    const args = {
      customerType: flow.type,
      fullName: flow.name,
      companyName: flow.company,
      ruc: flow.ruc,
      email: flow.email,
      phone: flow.phone,
      shippingAddress: flow.address,
      message: [`Dirección de entrega: ${flow.address}`, flow.logo ? `Pedido con logo: ${flow.logo}` : null].filter(Boolean).join(' · '),
      items: flow.lines.map((l) => ({ variantId: l.variant.id, quantity: l.qty, customization: l.engraving ? `${l.engraving}${l.position ? ` · ${l.position}` : ''}` : undefined })),
    }
    return { text: '', call: { name: s.allPriced && !flow.logo && s.units <= WEB_ORDER_MAX_UNITS ? 'create_order' : 'create_quote_request', args } }
  }
  const prompt = `${question(step, flow, catalog)}
${FOOTER}`
  if (lastError) {
    const info = options.info(history[last]!.body)
    // Una duda sobre la vista previa se atiende sola, sin repetir las imágenes ni pedir datos.
    if (step === 'preview') return { text: `${info ?? lastError}\n\nSi ya quedó como quieres, escribe «continuar».\n${FOOTER}` }
    return { text: `${info ?? lastError}\n\n${prompt}` }
  }
  if (positioned) return { text: `Perfecto, dejamos «${positioned.text}» en ${positioned.where}.\n\n${prompt}` }
  if (designed) return { text: `${designedText(designed)}\n\n${prompt}` }
  return { text: prompt }
}

/** Cómo quedará la tabla que el cliente diseñó en «Para ti», con su imagen. */
function designedText(d: NonNullable<Flow['designed']>): string {
  const font = engravingFonts.find((x) => x.value === d.font)!.label.toLowerCase()
  const motif = d.style.motif !== 'none' ? ` y ${motifDescriptions[d.style.motif]}` : ''
  return `Así quedará tu tabla: «${d.line1}»${d.line2 ? ` y «${d.line2}»` : ''} en ${positionPhrase(d.position)}, con letra ${font}${motif}.\n${buildPreviewMarker({ line1: d.line1, line2: d.line2, font: d.font, positions: [d.position], model: d.model, style: d.style })}`
}

/** El nombre aparece como palabra completa: «L» no debe coincidir con la «l» de «tablas». */
function hasWord(normalizedText: string, name: string): boolean {
  const escaped = normalize(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(normalizedText)
}
