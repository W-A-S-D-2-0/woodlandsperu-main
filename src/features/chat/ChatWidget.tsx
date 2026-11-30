import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { CHAT_MESSAGE_MAX, type ChatMessage, type ChatResponse, type ChatStatus } from '../../../shared/api/chat'
import { chatGreeting } from '../../content/chat-greeting'
import { AuthedImage } from '../../components/ui/AuthedImage'
import { WhatsappButton } from '../../components/ui/WhatsappButton'
import { CHOICE_DEPOSIT, CHOICE_YAPE_PLIN, PAYMENT_CHOICE_LABEL, PROOF_BUTTON_LABEL } from '../../content/payment'
import { ApiError, apiFetch } from '../../lib/api'
import { chatImage, createChatToken, flowChips, isResumable, loadResumable, rememberResumable, lastMessageId, mergeMessages, messageTime, numberedOptions, type NumberedOption, optionChips, parseBody, parseDataRequest, parseOrderSummary, parsePaymentRequest, parseProductRows, predictChips, type ProductRow, splitFlowFooter, resolveNumberReply, startsNewConversation, statusNotice, trailingWarnings, transientMessages, withoutDataInstructions, withoutProductRows } from './chat-logic'
import { ChatBody } from './ChatBody'
import { ChatChips } from './ChatChips'
import { DataCard } from './DataCard'
import { OrderCard } from './OrderCard'
import { OPEN_CHAT_EVENT, ORDER_MODEL_EVENT, selectModel, type OrderModel } from './open-chat'
import { GUIDES, glideTo, guideValue, parseGuideValue, type GuideId } from './site-guide'
import { isOrderCreatedMessage, rememberOrderToken } from '../orders/my-orders'

const PROOF_MAX_BYTES = 5 * 1024 * 1024
const POLL_MS = 6000
const TEASER_DELAY_MS = 6000
const CATALOG_SELECTOR = '[aria-labelledby="catalog-pan-title"]'

function browserStorage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const GREETING: ChatMessage = {
  id: 0,
  role: 'assistant',
  body: chatGreeting,
  createdAt: '',
}

// Al empezar no hay botones: el cliente primero dice su nombre. Luego Teca pregunta para qué busca su tabla (1, 2 o 3)
// y cualquiera de las tres lleva de frente al catálogo (pedido del equipo, 2026-11-07).
const TO_CATALOG = guideValue('catalogo')
const START_OPTIONS: NumberedOption[] = [
  { n: '1', text: 'Para mi casa', value: TO_CATALOG },
  { n: '2', text: 'Para mi trabajo', value: TO_CATALOG },
  { n: '3', text: 'Para mi empresa', value: TO_CATALOG },
]
/** Las opciones de uso que Teca ofrece en sus mensajes llevan al catálogo. */
const withCatalogJump = (options: NumberedOption[]): NumberedOption[] =>
  options.map((o) => (START_OPTIONS.some((start) => start.text === o.text) ? { ...o, value: TO_CATALOG } : o))
const YES_NO = ['Sí', 'No']
const PAYMENT_CHOICES = [CHOICE_YAPE_PLIN, CHOICE_DEPOSIT]
const ADD_MORE_CHIP = { label: 'Agregar otra tabla', value: 'Agregar otra tabla' }

const bubble: Record<string, string> = {
  customer: 'ml-auto animate-msg-right rounded-br-md bg-nogal text-marfil shadow-sm',
  assistant: 'mr-auto animate-msg-left rounded-bl-md border border-linea/70 bg-white text-carbon shadow-sm',
  staff: 'mr-auto animate-msg-left rounded-bl-md border border-madera bg-white shadow-sm',
  system: 'mx-auto text-xs text-carbon-600',
}

/** Avatar de Teca: la marca de Woodland dentro de un círculo de nogal. */
function Avatar({ size = 'size-10', pulse = false }: { size?: string; pulse?: boolean }) {
  return (
    <span className={`relative inline-flex ${size} shrink-0 items-center justify-center rounded-full bg-nogal-800 ring-2 ring-brasa/70`}>
      <img src="/images/brand/logo-mark.png" alt="" className="size-[68%] object-contain" />
      <span className={`absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-nogal bg-selva ${pulse ? 'animate-halo' : ''}`} aria-hidden="true" />
    </span>
  )
}

function ClipIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m21 11-8.6 8.6a5 5 0 0 1-7.1-7.1l9-9a3.3 3.3 0 0 1 4.7 4.7l-9 9a1.7 1.7 0 0 1-2.4-2.4l8.3-8.3" />
    </svg>
  )
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1 py-1" aria-hidden="true">
      {[0, 160, 320].map((d) => (
        <span key={d} className="size-1.5 animate-dot rounded-full bg-madera" style={{ animationDelay: `${d}ms` }} />
      ))}
    </span>
  )
}

/**
 * Chat flotante con el asistente de Woodland. Cada carga de la página empieza una conversación nueva (el equipo conserva las
 * anteriores en el panel), salvo que haya quedado un pedido a medias: esa conversación se recupera para no perderlo.
 */
export function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  // Globo de bienvenida junto al botón: sale a los pocos segundos y, si se cierra, no vuelve en esta visita.
  const [teaser, setTeaser] = useState(false)
  const teaserDismissed = useRef(false)
  // Mensaje de Teca que se está escribiendo ahora (solo el recién llegado, nunca los recuperados).
  const [typingId, setTypingId] = useState<number | null>(null)
  const [away, setAway] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [status, setStatus] = useState<ChatStatus>('open')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  // Mensaje ya enviado a la espera de respuesta: se ve al instante en la conversación.
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Captura del pago en camino al servidor.
  const [uploading, setUploading] = useState(false)
  // Vista previa de la captura mientras se sube.
  const [preview, setPreview] = useState<string | null>(null)
  const tokenRef = useRef<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const lastIdRef = useRef(0)
  const sendingRef = useRef(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  // Sobre fondos oscuros el botón pasa a brasa; sobre claros se queda en nogal.
  const titleId = useId()

  // Solo en la portada: en las demás páginas el globo taparía lo que se está leyendo.
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // Teca llevando al cliente a una parte de la web: «going» mientras viaja, «arrived» al llegar.
  const [guiding, setGuiding] = useState<{ id: GuideId; phase: 'going' | 'arrived' } | null>(null)
  const guideTimer = useRef<number | undefined>(undefined)
  const glideCancel = useRef<(() => void) | null>(null)
  // Tabla elegida en el catálogo (una fila por medida): su tarjeta de pedido aparece al final de la conversación.
  const [orderDraft, setOrderDraft] = useState<ProductRow[] | null>(null)
  useEffect(() => {
    if (pathname !== '/') return
    const id = window.setTimeout(() => {
      if (!teaserDismissed.current) setTeaser(true)
    }, TEASER_DELAY_MS)
    return () => window.clearTimeout(id)
  }, [pathname])

  const dismissTeaser = () => {
    teaserDismissed.current = true
    setTeaser(false)
  }

  const token = () => (tokenRef.current ??= createChatToken())

  // Si el cliente salió de la página (o se le recargó) a mitad de un pedido, se recupera esa conversación.
  useEffect(() => {
    const saved = loadResumable(browserStorage())
    if (!saved) return
    let cancelled = false
    apiFetch<ChatResponse>(`/api/chat/messages?token=${encodeURIComponent(saved)}&after=0`)
      .then((res) => {
        // Si mientras tanto ya empezó a escribir, se queda con su conversación nueva.
        if (cancelled || tokenRef.current) return
        if (!isResumable(res.messages.at(-1))) return rememberResumable(null, browserStorage())
        tokenRef.current = saved
        setStatus(res.status)
        setMessages(res.messages)
      })
      .catch(() => {
        // Sin conexión: el dato queda guardado y se intenta en la próxima visita.
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Mientras el pedido está a medias se guarda la conversación; al terminar o cancelar se olvida.
  useEffect(() => {
    if (!tokenRef.current || messages.length === 0) return
    rememberResumable(isResumable(messages.at(-1)) ? tokenRef.current : null, browserStorage())
  }, [messages])

  const poll = useCallback(async (after: number) => {
    try {
      const res = await apiFetch<ChatResponse>(`/api/chat/messages?token=${encodeURIComponent(token())}&after=${after}`)
      if (sendingRef.current) return
      setStatus(res.status)
      if (res.messages.length > 0) setMessages((current) => mergeMessages(current, res.messages))
    } catch {
      // Sin conexión: se reintenta en el próximo ciclo.
    }
  }, [])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // Al abrir se recupera la conversación guardada; mientras está abierto se consultan las respuestas del equipo.
  useEffect(() => {
    if (!open) return
    const first = window.setTimeout(() => void poll(0), 0)
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void poll(lastIdRef.current)
    }, POLL_MS)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(id)
    }
  }, [open, poll])

  useEffect(() => {
    lastIdRef.current = lastMessageId(messages)
    // Al llegar un mensaje la conversación baja suave; al abrir el chat (o con «reducir movimiento») salta directo.
    const list = listRef.current
    const glide = !!list && list.scrollTop > 0 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    list?.scrollTo({ top: list.scrollHeight, behavior: glide ? 'smooth' : 'auto' })
  }, [messages, open, pending])

  async function submit(event?: FormEvent, preset?: string) {
    event?.preventDefault()
    // Escribir solo el número de una opción («2») equivale a tocarla.
    const message = preset === undefined ? resolveNumberReply(text.trim(), numbered) : preset.trim()
    if (!message || sending) return
    // Un número que corresponde a una opción que lleva a la web (por ejemplo, «1» → catálogo) no se envía: lleva allí.
    const dest = parseGuideValue(message)
    if (dest) {
      setText('')
      goTo(dest)
      return
    }
    // Tras cancelar o terminar una operación, «Hola» o un botón empiezan otra conversación (queda aparte en el panel).
    let shown = messages
    if (startsNewConversation(messages.at(-1), message, preset !== undefined)) {
      shown = []
      tokenRef.current = createChatToken()
      lastIdRef.current = 0
      setMessages([])
      setStatus('open')
      setTypingId(null)
    }
    // El campo se vacía y el mensaje aparece de inmediato; si falla, se devuelve al campo para reintentar.
    setText('')
    setPending(message)
    sendingRef.current = true
    setSending(true)
    setError(null)
    try {
      const res = await apiFetch<ChatResponse>('/api/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `greeted`: el saludo (que pide el nombre) ya se mostró; el servidor lo guarda como primer mensaje.
        body: JSON.stringify({ token: token(), message, greeted: true, warnings: trailingWarnings(shown) }),
      })
      if (res.transient) {
        // Agresión verbal: el servidor no guardó nada; el intercambio se muestra aquí y no queda en el panel.
        const exchange = transientMessages(shown, message, res.transient.reply)
        setMessages((current) => mergeMessages(current, exchange))
        setTypingId(exchange[1]!.id)
        return
      }
      setStatus(res.status)
      setMessages((current) => mergeMessages(current, res.messages))
      setTypingId(res.messages.filter((m) => m.role === 'assistant').at(-1)?.id ?? null)
      if (res.messages.some((m) => m.role === 'assistant' && isOrderCreatedMessage(m.body))) rememberOrderToken(token())
    } catch (err) {
      setText(message)
      setError(err instanceof ApiError && err.status !== 0 ? err.message : 'Uy, no pude enviar tu mensaje. Parece que se cortó la conexión.')
    } finally {
      setPending(null)
      sendingRef.current = false
      setSending(false)
    }
  }

  // Captura del pago: se sube al servidor, que deja el pedido pagado y responde en el chat.
  async function uploadProof(file: File) {
    if (uploading || sending) return
    if (!file.type.startsWith('image/')) {
      setError('Sube la captura como imagen (JPG, PNG o WebP).')
      return
    }
    if (file.size > PROOF_MAX_BYTES) {
      setError('La imagen es muy pesada (máximo 5 MB).')
      return
    }
    setError(null)
    setUploading(true)
    setPreview(URL.createObjectURL(file))
    sendingRef.current = true
    try {
      const form = new FormData()
      form.set('token', token())
      form.set('file', file)
      const res = await apiFetch<ChatResponse>('/api/chat/payment-proof', { method: 'POST', body: form })
      setStatus(res.status)
      setMessages((current) => mergeMessages(current, res.messages))
      setTypingId(res.messages.filter((m) => m.role === 'assistant').at(-1)?.id ?? null)
    } catch (err) {
      setError(err instanceof ApiError && err.status !== 0 ? err.message : 'No pude subir la captura. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      sendingRef.current = false
      setUploading(false)
      setPreview((url) => {
        if (url) URL.revokeObjectURL(url)
        return null
      })
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  // Desde cualquier botón de la web se abre el chat, a veces con el primer mensaje ya escrito.
  const onScroll = () => {
    const list = listRef.current
    if (list) setAway(list.scrollHeight - list.scrollTop - list.clientHeight > 120)
  }

  // «Ver todo en la web»: solo si la página actual tiene el capítulo del catálogo. Cierra el chat y baja hasta él.
  const catalogOnPage = typeof document !== 'undefined' && !!document.querySelector(CATALOG_SELECTOR)
  // «Agregar otra tabla»: el pedido sigue abierto (con lo elegido y los datos) y se elige la siguiente en el catálogo.
  const addMore = () => {
    void submit(undefined, 'Agregar otra tabla')
    goTo('catalogo')
  }
  const seeCatalog = () => {
    setOpen(false)
    document.querySelector(CATALOG_SELECTOR)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  // El chat se recoge, la página se desplaza hasta la sección y esta se ilumina; Teca queda al lado para volver.
  const goTo = (id: GuideId, afterArrive?: () => void) => {
    const guide = GUIDES[id]
    window.clearTimeout(guideTimer.current)
    setOpen(false)
    setGuiding({ id, phase: 'going' })
    if (pathname !== guide.path) void navigate(guide.path)
    const started = Date.now()
    const arrive = () => {
      const target = guide.selector ? document.querySelector<HTMLElement>(guide.selector) : null
      if (guide.selector && !target && Date.now() - started < 3000) {
        guideTimer.current = window.setTimeout(arrive, 120)
        return
      }
      if (guide.tab) document.getElementById(`personalize-tab-${guide.tab}`)?.click()
      afterArrive?.()
      if (target) {
        glideCancel.current?.()
        glideCancel.current = glideTo(target)
        target.classList.remove('animate-guide-glow')
        void target.offsetWidth
        target.classList.add('animate-guide-glow')
        window.setTimeout(() => target.classList.remove('animate-guide-glow'), 2600)
      } else if (!guide.selector) {
        glideCancel.current?.()
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
      guideTimer.current = window.setTimeout(() => setGuiding({ id, phase: 'arrived' }), 900)
    }
    guideTimer.current = window.setTimeout(arrive, 700)
  }
  useEffect(() => () => window.clearTimeout(guideTimer.current), [])

  // Con grabado, el pedido sigue en «Para ti»: el modelo y la cantidad llegan ya elegidos.
  const engraveIn = (row: ProductRow, quantity: number) => {
    setOrderDraft(null)
    goTo('grabado', () => selectModel({ product: row.product, variant: row.variant, quantity }))
  }

  const submitRef = useRef(submit)
  useEffect(() => {
    submitRef.current = submit
  })
  useEffect(() => {
    const onOpen = (event: Event) => {
      dismissTeaser()
      setOpen(true)
      const message = (event as CustomEvent<string | undefined>).detail
      if (message) void submitRef.current(undefined, message)
    }
    const onOrderModel = (event: Event) => {
      const models = (event as CustomEvent<OrderModel[]>).detail
      dismissTeaser()
      setGuiding(null)
      setOpen(true)
      setOrderDraft(models.map((model, i) => ({ n: i + 1, product: model.product, variant: model.variant, dimensions: model.dimensions, price: model.price })))
    }
    window.addEventListener(OPEN_CHAT_EVENT, onOpen)
    window.addEventListener(ORDER_MODEL_EVENT, onOrderModel)
    return () => {
      window.removeEventListener(OPEN_CHAT_EVENT, onOpen)
      window.removeEventListener(ORDER_MODEL_EVENT, onOrderModel)
    }
  }, [])

  // Atajos de respuesta: al comenzar, y «Sí/No» cuando el asistente pregunta eso.
  const last = messages.at(-1)
  const inFlow = !!last && last.body.includes('Pedido paso a paso')
  // Teca pidió el pago y espera la captura: el botón para subirla se destaca.
  const awaitingProof = !uploading && !!last && last.role !== 'customer' && last.body.includes(PROOF_BUTTON_LABEL)
  // Si el pedido de pago se ve como tarjeta, su botón ya está ahí: no se repite abajo.
  const proofInCard = awaitingProof && !!parsePaymentRequest(last.body)
  // La pregunta de los modelos se contesta en la tarjeta del pedido (modelo, cantidad y grabado), no con botones.
  // Si el cliente eligió en el catálogo, su tarjeta ya está abierta: no se repite la de la lista.
  const orderRows = !orderDraft && !pending && !uploading && inFlow && last && last.role !== 'customer' ? parseProductRows(last.body) : null
  // Los datos del pedido (celular, correo, dirección) se llenan en casillas, no en un solo mensaje.
  const dataRequest = !pending && !uploading && inFlow && last && last.role !== 'customer' ? parseDataRequest(last.body) : null
  // Opciones numeradas a la vista: las del inicio o las que Teca acaba de ofrecer (fuera del pedido paso a paso).
  const numbered = !last ? [] : last.role !== 'customer' && !inFlow && !orderRows ? withCatalogJump(numberedOptions(last.body)) : []
  // El resumen del pedido trae sus propios botones de pago: no se repiten abajo.
  const summaryButtons = !!last && last.role !== 'customer' && inFlow && !!parseOrderSummary(splitFlowFooter(last.body).text)?.paysNow
  const chips = pending || uploading || awaitingProof || orderRows || dataRequest || summaryButtons
    ? []
    : !last
      ? []
      : last.role !== 'customer' && last.body.includes(PAYMENT_CHOICE_LABEL)
        ? // En el resumen del pedido (paso a paso) también se puede sumar otra tabla.
          inFlow
          ? [...PAYMENT_CHOICES, ADD_MORE_CHIP]
          : PAYMENT_CHOICES
        : last.role !== 'customer' && inFlow && flowChips(last.body)
        ? flowChips(last.body)!
        : last.role !== 'customer' && last.body.includes('(sí/no)')
        ? YES_NO
        : numbered.length > 0
        ? optionChips(numbered)
        : last.role !== 'customer' && !inFlow
          ? predictChips(messages)
          : []
  const rowChips = pending || uploading || orderDraft ? [] : chips
  const notice = statusNotice(status)
  // El servidor guarda el saludo en la conversación: no se muestra dos veces.
  const shown = [GREETING, ...messages.filter((m) => m.body !== GREETING.body)]

  return (
    <div className="fixed right-4 bottom-4 z-40 sm:right-6 sm:bottom-6">
      {open && (
        <section
          role="dialog"
          aria-labelledby={titleId}
          className={`relative mb-3 flex ${expanded ? 'h-[calc(100dvh-6rem)] w-[min(48rem,calc(100vw-2rem))]' : 'h-[min(38rem,calc(100dvh-6rem))] w-[min(26rem,calc(100vw-2rem))]'} max-sm:h-[calc(100dvh-5.5rem)] animate-chat-open flex-col overflow-hidden rounded-3xl border border-linea bg-marfil shadow-2xl shadow-nogal/30`}
        >
          <header className="relative flex items-center gap-3 bg-nogal px-4 py-3.5 text-marfil">
            <Avatar size="size-11" pulse />
            <div className="relative min-w-0 flex-1">
              <h2 id={titleId} className="font-display text-lg leading-tight !text-marfil">
                Teca
              </h2>
              <p className="text-xs text-beige/85">El asistente de Woodland Perú · te respondo al instante</p>
            </div>
            <button
              type="button"
              aria-label={expanded ? 'Reducir el chat' : 'Expandir el chat'}
              aria-pressed={expanded}
              className="relative inline-flex size-11 items-center justify-center rounded-full transition-colors hover:bg-marfil/15 max-sm:hidden"
              onClick={() => setExpanded((v) => !v)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {expanded ? <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
              </svg>
            </button>
            <button type="button" aria-label="Cerrar el chat" className="relative inline-flex size-11 items-center justify-center rounded-full text-xl transition-colors hover:bg-marfil/15" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>
          {/* Quien prefiere hablar con una persona tiene el WhatsApp de Woodland a mano, sin salir del chat. */}
          <div className="flex items-center justify-between gap-3 border-b border-linea bg-beige/60 px-4 py-2">
            <p className="text-xs text-carbon-600">¿Prefieres hablar con una persona?</p>
            <WhatsappButton label="Quiero hablar con un asesor" className="animate-nudge inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-selva px-3.5 text-xs font-semibold text-marfil transition-colors hover:bg-nogal" />
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
          <ol ref={listRef} className="grid flex-1 content-start gap-2.5 overflow-y-auto bg-[radial-gradient(circle_at_top,var(--color-beige)_0%,var(--color-marfil)_70%)] p-4" aria-live="polite" aria-label="Conversación" onScroll={onScroll}>
            {/* Con la tabla ya elegida en el catálogo, la pregunta de los modelos sobra: la reemplaza su tarjeta. */}
            {shown.filter((m) => !(orderDraft && m.id === last?.id && parseProductRows(m.body))).map((m) => (
              <li key={m.id} className={`${m.role !== 'customer' && (parseBody(m.body).some((b) => b.kind !== 'text') || parsePaymentRequest(m.body)) ? 'w-full max-w-full' : 'max-w-[85%]'} rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${bubble[m.role] ?? bubble.system}`}>
                {m.role === 'staff' && <span className="mb-0.5 block text-[0.7rem] font-semibold tracking-[0.08em] text-madera-700 uppercase">Equipo Woodland</span>}
                {m.role === 'customer' ? m.body : <ChatBody body={parseProductRows(m.body) ? withoutProductRows(m.body) : m.id === last?.id && dataRequest ? withoutDataInstructions(m.body) : m.body} typing={m.id === typingId} onAsk={(message) => void submit(undefined, message)} onSeeAll={catalogOnPage ? seeCatalog : undefined} onCancel={m.id === last?.id && !pending && !uploading && !dataRequest ? () => void submit(undefined, 'cancelar') : undefined} onUpload={m.id === last?.id && awaitingProof ? () => fileRef.current?.click() : undefined} onAddMore={addMore} />}
                {m.id === last?.id && orderRows && <OrderCard rows={orderRows} onSubmit={(message) => void submit(undefined, message)} onEngrave={engraveIn} />}
                {m.id === last?.id && dataRequest && <DataCard withName={dataRequest.withName} onSubmit={(message) => void submit(undefined, message)} onCancel={() => void submit(undefined, 'cancelar')} />}
                {m.attachment && (
                  <div className="mt-2">
                    <AuthedImage cacheKey={`${tokenRef.current}:${m.id}`} alt="Captura de tu pago" load={() => chatImage(m.id, token())} />
                  </div>
                )}
                {messageTime(m.createdAt) && <time dateTime={m.createdAt} className={`mt-1 block text-[0.65rem] ${m.role === 'customer' ? 'text-beige/70' : 'text-carbon-600'}`}>{messageTime(m.createdAt)}</time>}
              </li>
            ))}
            {orderDraft && !pending && !uploading && (
              <li className={`w-full max-w-full rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${bubble.assistant}`}>
                Elegiste la tabla <strong className="font-semibold text-nogal">{orderDraft[0]!.product}</strong>. {orderDraft.length > 1 ? 'Elige la medida, cuántas tablas quieres' : 'Dime cuántas tablas quieres'} y si la prefieres con grabado.
                <OrderCard
                  key={orderDraft.map((r) => `${r.product}-${r.variant}`).join('|')}
                  rows={orderDraft}
                  onSubmit={(message) => {
                    setOrderDraft(null)
                    void submit(undefined, message)
                  }}
                  onEngrave={engraveIn}
                />
              </li>
            )}
            {uploading && (
              <>
                <li className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${bubble.customer}`}>
                  📎 Subiendo tu captura…
                  {preview && <img src={preview} alt="Tu captura" className="mt-2 max-h-40 max-w-full rounded-xl object-contain" />}
                </li>
                <li className={`rounded-2xl px-3.5 py-2 ${bubble.assistant}`} aria-label="Teca está revisando tu pago">
                  <TypingDots />
                </li>
              </>
            )}
            {pending && (
              <>
                <li className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${bubble.customer}`}>{pending}</li>
                <li className={`rounded-2xl px-3.5 py-2 ${bubble.assistant}`} aria-label="Teca está escribiendo">
                  <TypingDots />
                </li>
              </>
            )}
          </ol>
            {away && (
              <button
                type="button"
                aria-label="Ir al último mensaje"
                className="absolute right-4 bottom-3 z-10 inline-flex size-9 animate-chip-in items-center justify-center rounded-full border border-linea bg-white text-nogal shadow-lg transition-transform hover:scale-110"
                onClick={() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })}
              >
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 5v14M6 13l6 6 6-6" />
                </svg>
              </button>
            )}

          </div>

          {rowChips.length > 0 && <ChatChips options={rowChips} onPick={(q) => {
            const dest = parseGuideValue(q)
            if (dest) goTo(dest)
            else void submit(undefined, q)
          }} />}

          {awaitingProof && !proofInCard && (
            <div className="animate-chip-in border-t border-linea px-3 pt-3">
              <button
                type="button"
                className="flex w-full items-center justify-center gap-2 rounded-full bg-brasa px-4 py-2.5 text-sm font-semibold text-nogal-800 shadow-sm transition-colors hover:bg-ambar"
                onClick={() => fileRef.current?.click()}
              >
                <ClipIcon />
                {PROOF_BUTTON_LABEL}
              </button>
            </div>
          )}

          {notice && <p className="border-t border-linea bg-madera/10 px-4 py-2 text-xs">{notice}</p>}
          {error && (
            <div role="alert" className="flex animate-chip-in items-center justify-between gap-3 border-t border-madera-700/40 bg-madera-700/10 px-4 py-2 text-xs">
              <span>{error}</span>
              <button type="button" disabled={sending || !text.trim()} className="shrink-0 rounded-full bg-nogal px-3 py-1.5 font-semibold text-marfil transition-all duration-200 active:scale-95 hover:bg-madera-700 disabled:opacity-40" onClick={() => void submit()}>
                Reintentar
              </button>
            </div>
          )}

          <form onSubmit={(e) => void submit(e)} className="flex items-end gap-2 border-t border-linea p-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void uploadProof(file)
              }}
            />
            <button
              type="button"
              aria-label={PROOF_BUTTON_LABEL}
              title={PROOF_BUTTON_LABEL}
              disabled={uploading || sending}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-linea bg-white text-nogal transition-all duration-200 hover:scale-105 hover:bg-beige active:scale-95 disabled:scale-100 disabled:opacity-40"
              onClick={() => fileRef.current?.click()}
            >
              <ClipIcon />
            </button>
            <label className="grid flex-1">
              <span className="sr-only">Tu mensaje</span>
              <textarea
                ref={inputRef}
                className="max-h-28 min-h-11 w-full resize-none rounded-2xl border border-linea bg-white px-3.5 py-2.5 text-sm transition-shadow focus-visible:border-madera focus-visible:shadow-[0_0_0_3px_rgb(181_112_58/0.18)]"
                rows={1}
                maxLength={CHAT_MESSAGE_MAX}
                placeholder={awaitingProof ? '📎 Sube aquí tu captura' : 'Escríbele a Teca…'}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) void submit(e)
                }}
              />
            </label>
            <button
              type="submit"
              aria-label="Enviar mensaje"
              disabled={sending || !text.trim()}
              className="group inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-nogal text-marfil transition-all duration-200 hover:scale-105 hover:bg-madera-700 active:scale-95 disabled:scale-100 disabled:opacity-40"
            >
              <svg viewBox="0 0 24 24" className="size-5 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          </form>
        </section>
      )}

      {guiding && !open && (
        <div role="status" className="relative mb-3 ml-auto flex w-fit max-w-[18rem] animate-guide-pop items-start gap-2.5 rounded-2xl rounded-br-md border border-linea bg-white py-2.5 pr-2 pl-2.5 text-sm text-nogal shadow-lg">
          <Avatar size="size-8" pulse={guiding.phase === 'going'} />
          <div className="min-w-0 flex-1">
            <p>{guiding.phase === 'going' ? GUIDES[guiding.id].going : GUIDES[guiding.id].arrived}</p>
            {guiding.phase === 'going' ? (
              <span aria-hidden="true" className="mt-1.5 block h-1 w-24 overflow-hidden rounded-full bg-beige">
                <span className="block h-full w-1/2 animate-[dot_1.2s_ease-in-out_infinite] rounded-full bg-madera" />
              </span>
            ) : (
              <button type="button" className="mt-1.5 text-xs font-semibold text-madera-700 underline underline-offset-2" onClick={() => { setGuiding(null); setOpen(true) }}>
                Volver al chat
              </button>
            )}
          </div>
          <button type="button" aria-label="Cerrar el mensaje" className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-carbon-600 hover:bg-beige" onClick={() => setGuiding(null)}>
            ×
          </button>
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={() => {
          dismissTeaser()
          setOpen((v) => !v)
        }}
        className={`ml-auto flex min-h-12 items-center gap-2.5 rounded-full py-1.5 pr-5 pl-1.5 text-sm font-semibold shadow-lg transition-all duration-500 hover:-translate-y-0.5 hover:shadow-xl active:translate-y-0 ${open ? '' : 'animate-halo'} ${
          'bg-nogal text-marfil ring-2 ring-madera/70 hover:bg-nogal-800'
        }`}
      >
        <Avatar size="size-9" />
        {/* Una sola burbuja: la invitación va en el mismo botón, no en un globo aparte que tape la página. */}
        {open ? 'Cerrar chat' : isResumable(last) ? 'Retoma tu pedido' : teaser && pathname === '/' && !guiding ? '¿Te ayudo a elegir tu tabla?' : 'Habla con Teca'}
      </button>
    </div>
  )
}
