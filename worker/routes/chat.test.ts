import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage, ChatResponse, ChatStatus, MyOrdersResponse } from '../../shared/api/chat'
import { availableDays, slotInstant } from '../../shared/config/appointments'
import type { ApiErrorBody, CatalogResponse, QuoteSubmittedResponse, StaffIdentity } from '../../shared/api/contracts'
import type { ConversationDetail } from '../../shared/api/panel-contracts'
import { createApp } from '../app'
import type { StaffAuthProvider } from '../auth/staff-auth'
import { ChatDataError, type ChatData, type ConversationInfo, type RecordInput } from '../data/chat-data'
import type { PanelData } from '../data/panel-data'
import type { PublicData } from '../data/public-data'
import { hashToken } from './chat'
import { createGeminiModel, parseGeminiResponse, toGeminiContents } from '../integrations/gemini'
import { parseWebhook, verifySignature } from '../integrations/whatsapp'
import { AI_MAX_CUSTOMER_MESSAGES, createAssistantModel } from '../services/chat'
import { buildSystemPrompt, createGuidedModel, paymentChoiceReply, quickInfoReply, parseOrderCall, parseQuoteCall, PROMISES_FOLLOW_UP, unsafeReply, wantsHuman, type AssistantModel, type ModelOutput } from '../services/assistant'

const VARIANT = '3f2b8c1e-5d4a-4e7b-9a10-2c6d8e9f0a1b'
const TOKEN = 'a'.repeat(32)

const catalog: CatalogResponse = {
  currency: 'PEN',
  products: [
    {
      id: 'p1',
      slug: 'super-grill',
      name: 'Super Grill',
      description: null,
      category: null,
      isCustomizable: true,
      variants: [{ id: VARIANT, sku: 'SG-XL', name: 'XL', dimensionsLabel: '65*46*4', price: 100, priceTiers: [{ minQuantity: 10, unitPrice: 90 }] }],
    },
  ],
}

const quote: QuoteSubmittedResponse = {
  quoteId: '9f2b8c1e-5d4a-4e7b-9a10-2c6d8e9f0a1b',
  code: 'COT-000007',
  status: 'submitted',
  requiresReview: true,
  subtotal: 200,
  total: 200,
  currency: 'PEN',
  items: [],
}

/** Conversaciones en memoria: reproduce lo esencial de las funciones SQL. */
function fakeChat() {
  let nextId = 1
  const messages: (ChatMessage & { conversationId: string; externalId?: string; attachmentPath?: string })[] = []
  const files = new Map<string, { bytes: Uint8Array; contentType: string }>()
  const conversations = new Map<string, ConversationInfo & { ref: string; handoffReason?: string; orderId?: string }>()
  const byRef = new Map<string, string>()
  const bookings: { ref: string; name: string; phone: string; startsAt: string }[] = []
  const orderState = { status: 'confirmed', paymentStatus: 'unpaid' }
  const chat: ChatData = {
    record: vi.fn(async (input: RecordInput) => {
      const key = `${input.channel}:${input.ref}`
      if (input.externalId) {
        const dup = messages.find((m) => m.externalId === input.externalId)
        if (dup) return { conversationId: dup.conversationId, messageId: dup.id, status: conversations.get(dup.conversationId)!.status, duplicate: true }
      }
      let id = byRef.get(key)
      if (!id) {
        id = `conv-${conversations.size + 1}`
        byRef.set(key, id)
        conversations.set(id, { id, channel: input.channel, status: 'open', quoteId: null, contactPhone: input.contactPhone ?? null, ref: input.ref })
      }
      messages.push({ id: nextId++, role: input.role, body: input.body, createdAt: '2026-10-17T10:00:00Z', conversationId: id, externalId: input.externalId, attachmentPath: input.attachmentPath, ...(input.attachmentPath ? { attachment: true } : {}) })
      return { conversationId: id, messageId: nextId - 1, status: conversations.get(id)!.status, duplicate: false }
    }),
    history: vi.fn(async (id: string) =>
      messages.filter((m) => m.conversationId === id && m.role !== 'system').map((m) => ({ role: m.role as 'customer' | 'assistant' | 'staff', body: m.body })),
    ),
    info: vi.fn(async (id: string) => conversations.get(id) ?? null),
    handoff: vi.fn(async (id: string, reason: string) => {
      const c = conversations.get(id)!
      if (c.status === 'open' || c.status === 'closed') {
        c.status = 'needs_human'
        c.handoffReason = reason
      }
    }),
    linkQuote: vi.fn(async (id: string, quoteId: string) => {
      conversations.get(id)!.quoteId = quoteId
    }),
    linkOrder: vi.fn(async (id: string, orderId: string) => {
      conversations.get(id)!.orderId = orderId
    }),
    // Como la base: el pedido sale de conversations.order_id, nunca del texto de los mensajes.
    findPaymentTarget: vi.fn(async (channel, ref) => {
      const id = byRef.get(`${channel}:${ref}`)
      const orderId = id ? conversations.get(id)?.orderId : undefined
      return id && orderId ? { conversationId: id, orderId, code: 'PED-000012', total: 200, status: orderState.status, paymentStatus: orderState.paymentStatus } : null
    }),
    // Carrito: los pedidos de las conversaciones de esos tokens.
    ordersOf: vi.fn(async (channel, refs) =>
      refs.flatMap((ref: string) => {
        const id = byRef.get(`${channel}:${ref}`)
        return id && conversations.get(id)?.orderId ? [{ code: 'PED-000012', status: orderState.status, paymentStatus: orderState.paymentStatus, total: 200, createdAt: '2026-11-12T15:00:00.000Z' }] : []
      }),
    ),
    operationUsed: vi.fn(async () => false),
    storeProof: vi.fn(async (image, folder) => {
      const path = `${folder}/${files.size + 1}.${image.ext}`
      files.set(path, { bytes: image.bytes, contentType: image.contentType })
      return path
    }),
    readAttachment: vi.fn(async ({ messageId, channel, ref }) => {
      const message = messages.find((m) => m.id === messageId)
      const convRef = message ? conversations.get(message.conversationId)?.ref : undefined
      return message?.attachmentPath && convRef === ref && channel === 'web_chat' ? (files.get(message.attachmentPath) ?? null) : null
    }),
    bookAppointment: vi.fn(async ({ ref, name, phone, startsAt }) => {
      if (bookings.some((b) => b.startsAt === startsAt)) throw new ChatDataError('invalid_request', 'Esa hora ya fue tomada. Elige otra.')
      bookings.push({ ref, name, phone, startsAt })
      return { id: `a-${bookings.length}`, startsAt }
    }),
    takenAppointmentSlots: vi.fn(async () => bookings.map((b) => b.startsAt)),
    recordPayment: vi.fn(async () => {
      orderState.paymentStatus = 'pending'
      return { code: 'PED-000012', status: orderState.status, paymentStatus: 'pending', alreadyPaid: false }
    }),
    messagesAfter: vi.fn(async (channel, ref, after) => {
      const id = byRef.get(`${channel}:${ref}`)
      if (!id) return null
      return { status: conversations.get(id)!.status as ChatStatus, messages: messages.filter((m) => m.conversationId === id && m.id > after) }
    }),
  }
  return { chat, messages, conversations, orderState, bookings }
}

const order = { orderId: 'o-1', code: 'PED-000012', status: 'confirmed', confirmed: true, total: 200, currency: 'PEN' as const }

const publicData = (): PublicData => ({
  listCatalog: vi.fn(async () => catalog),
  submitQuote: vi.fn(async () => quote),
  getOrderStatus: vi.fn(async () => null),
  submitOrder: vi.fn(async () => order),
})

const scripted = (...outputs: ModelOutput[]): ((env: Env, c: CatalogResponse) => AssistantModel) => {
  const queue = [...outputs]
  return () => ({ generate: vi.fn(async () => queue.shift() ?? { text: 'ok' }) })
}

/** Como el modelo real: la elección «Yape / Plin» o «Depósito» se responde sin pasar por la IA. */
const withPaymentChoice = (factory: (env: Env, c: CatalogResponse) => AssistantModel) => (env: Env, c: CatalogResponse): AssistantModel => {
  const model = factory(env, c)
  return { generate: async (input) => { const text = paymentChoiceReply(input.history); return text ? { text } : model.generate(input) } }
}

function send(app: ReturnType<typeof createApp>, message: string, token = TOKEN, env: Partial<Env> = {}) {
  return app.request(
    '/api/chat/messages',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, message }) },
    { APP_ENV: 'development', ...env } as Env,
  )
}

describe('asistente: reglas que no dependen del modelo', () => {
  it('detecta cuando el cliente pide una persona o reclama (se anota para el equipo)', () => {
    for (const text of ['Quiero hablar con una persona', 'pásame con un asesor', 'tengo un reclamo', 'quiero un humano']) expect(wantsHuman(text)).toBe(true)
    for (const text of ['Cuánto cuesta la tabla XL', 'hola', 'precio por persona']) expect(wantsHuman(text)).toBe(false)
  })

  it('una cotización pedida por el asistente pasa por las mismas reglas del formulario público', () => {
    const ok = parseQuoteCall({ fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity: 3, customization: 'Ana' }] }, catalog)
    expect(ok.ok).toBe(true)
    // Tope de 100 unidades, producto desconocido y falta de contacto se rechazan.
    expect(parseQuoteCall({ fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity: 101 }] }, catalog).ok).toBe(false)
    expect(parseQuoteCall({ fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: '4f2b8c1e-5d4a-4e7b-9a10-2c6d8e9f0a1b', quantity: 1 }] }, catalog).ok).toBe(false)
    expect(parseQuoteCall({ fullName: 'Ana', items: [{ variantId: VARIANT, quantity: 1 }] }, catalog).ok).toBe(false)
  })

  it('parseOrderCall solo acepta productos del catálogo y hasta 100 unidades en total', () => {
    const base = { fullName: 'Ana', email: 'ana@example.com' }
    expect(parseOrderCall({ ...base, items: [{ variantId: VARIANT, quantity: 100 }] }, catalog).ok).toBe(true)
    expect(parseOrderCall({ ...base, items: [{ variantId: VARIANT, quantity: 60 }, { variantId: VARIANT, quantity: 41 }] }, catalog).ok).toBe(false)
    expect(parseOrderCall({ ...base, items: [{ description: 'Tabla a medida', quantity: 1 }] }, catalog).ok).toBe(false)
    expect(parseOrderCall({ fullName: 'Ana', items: [{ variantId: VARIANT, quantity: 1 }] }, catalog).ok).toBe(false)
  })

  it('el modo guiado responde precios y plazos sin inventar y anota lo que no entiende', async () => {
    const model = createGuidedModel(catalog)
    const ask = (body: string, extra: string[] = []) =>
      model.generate({ system: '', history: [...extra.map((b) => ({ role: 'customer' as const, body: b })), { role: 'customer', body }] })
    expect((await ask('hola')).text).toContain('Woodland')
    const price = await ask('¿Cuánto cuesta?', ['hola'])
    expect(price.text).toContain('S/ 100.00')
    const plazo = await ask('¿Cuál es el plazo de entrega?', ['hola'])
    expect(plazo.text).toContain('Unos 2 días')
    expect(plazo.text).toContain('por confirmar')
    const quoteIntent = await ask('quiero cotizar 20 tablas', ['hola'])
    expect(quoteIntent.call).toBeUndefined()
    expect(quoteIntent.text).toContain('Pedido paso a paso')
    // «Precios» enseña los importes; «productos» enseña los modelos con sus medidas y sin importes.
    expect((await ask('Ver los precios', ['hola'])).text).toContain('S/ 100.00')
    for (const q of ['Ver los productos de Woodland', 'quiero ver el catálogo', 'muéstrame los modelos']) {
      const text = (await ask(q, ['hola'])).text
      expect(text).toContain('65*46*4')
      expect(text).not.toContain('S/ 100.00')
    }
    expect((await ask('catálogo', ['hola'])).text).not.toContain('grabar')
    expect(quickInfoReply('Ver los precios', catalog)).toContain('S/ 100.00')
    expect(quickInfoReply('quiero comprar 3 tablas', catalog)).toBeNull()
    expect(quickInfoReply('hola, quiero 20 tablas y cuánto cuestan', catalog)).toBeNull()
    const unknown = await ask('asdfgh', ['hola'])
    expect(unknown.call?.name).toBe('flag_for_team')
    // El asistente nunca promete que una persona escriba en el chat.
    for (const output of [quoteIntent, unknown, await ask('quiero poner mi logo', ['hola']), await ask('somos un restaurante', ['hola'])]) {
      expect(output.text).not.toMatch(/te paso con|persona del equipo/i)
    }
  })
})

describe('Gemini', () => {
  it('une turnos seguidos y empieza siempre con el cliente', () => {
    const contents = toGeminiContents([
      { role: 'assistant', body: 'Hola' },
      { role: 'customer', body: 'a' },
      { role: 'customer', body: 'b' },
      { role: 'staff', body: 'Soy del equipo' },
    ])
    expect(contents).toEqual([
      { role: 'user', parts: [{ text: 'a' }, { text: 'b' }] },
      { role: 'model', parts: [{ text: 'Soy del equipo' }] },
    ])
  })

  it('reintenta una vez cuando Google está saturado (503) y no más', async () => {
    const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hola' }] } }] }), { status: 200 })
    const busy = () => new Response('{}', { status: 503 })
    const model = (...responses: (() => Response)[]) => {
      const queue = [...responses]
      const fetchImpl = vi.fn(async () => queue.shift()!()) as unknown as typeof fetch
      return { fetchImpl, model: createGeminiModel({ apiKey: 'k', fetchImpl, retryDelayMs: 0 }) }
    }
    const input = { system: 's', history: [{ role: 'customer' as const, body: 'hola' }] }

    const recovers = model(busy, ok)
    expect(await recovers.model.generate(input)).toEqual({ text: 'Hola' })
    expect(recovers.fetchImpl).toHaveBeenCalledTimes(2)

    const fails = model(busy, busy)
    await expect(fails.model.generate(input)).rejects.toThrow('gemini: 503')
    expect(fails.fetchImpl).toHaveBeenCalledTimes(2)

    const badKey = model(() => new Response('{}', { status: 403 }))
    await expect(badKey.model.generate(input)).rejects.toThrow('gemini: 403')
    expect(badKey.fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('lee texto y llamadas a herramientas; ignora herramientas desconocidas', () => {
    expect(parseGeminiResponse({ candidates: [{ content: { parts: [{ text: 'Hola' }] } }] })).toEqual({ text: 'Hola' })
    expect(parseGeminiResponse({ candidates: [{ content: { parts: [{ functionCall: { name: 'flag_for_team', args: { reason: 'x' } } }] } }] }).call).toEqual({
      name: 'flag_for_team',
      args: { reason: 'x' },
    })
    expect(parseGeminiResponse({ candidates: [{ content: { parts: [{ functionCall: { name: 'borrar_todo', args: {} } }] } }] }).call).toBeUndefined()
    expect(parseGeminiResponse({})).toEqual({ text: '' })
  })

  it('el filtro de salida bloquea precios fuera del catálogo, descuentos y stock', () => {
    // Precio del catálogo (100), escala (90) y múltiplos de un producto pasan.
    expect(unsafeReply('La XL cuesta S/ 100.00 y desde 10 u. S/ 90.00. Dos te salen S/ 200.00.', catalog)).toBeNull()
    expect(unsafeReply('En pedidos corporativos se pide 50% de adelanto.', catalog)).toBeNull()
    // Resumen de empresa: 3 × S/ 100 + IGV (18 %).
    expect(unsafeReply('Subtotal: S/ 300.00\nIGV (18 %): S/ 54.00\nTotal a pagar: S/ 354.00', catalog)).toBeNull()
    expect(unsafeReply('La XL cuesta S/ 85.', catalog)).toMatch(/S\/ 85/)
    expect(unsafeReply('Te doy un 20% menos.', catalog)).toMatch(/20%/)
    expect(unsafeReply('Tenemos un descuento especial.', catalog)).toMatch(/descuent/i)
    expect(unsafeReply('Ese modelo está agotado.', catalog)).toMatch(/agotad/i)
    expect(unsafeReply('Hay stock suficiente.', catalog)).toMatch(/stock/i)
    expect(unsafeReply('Parte desde 100 soles.', catalog)).toBeNull()
    expect(unsafeReply('Te la dejo en 1 soles.', catalog)).toMatch(/1 fuera/)
  })

  it('pasados los topes de IA responde el modo guiado sin llamar a Gemini', async () => {
    const gemini = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Respuesta de Gemini' }] } }] }), { status: 200 }))
    vi.stubGlobal('fetch', gemini)
    try {
      const ask = { role: 'customer' as const, body: '¿La madera se raja si la dejo al sol en la terraza?' }
      const allow = { limit: async () => ({ success: true }) }
      const deny = { limit: async () => ({ success: false }) }
      const env = (limiter: object) => ({ GEMINI_API_KEY: 'k', AI_RATE_LIMITER: limiter }) as unknown as Env

      expect((await createAssistantModel(env(allow), catalog, 'ip-1').generate({ system: 's', history: [ask] })).text).toBe('Respuesta de Gemini')
      expect(gemini).toHaveBeenCalledTimes(1)

      // Mismo visitante pasado el tope por minuto.
      expect((await createAssistantModel(env(deny), catalog, 'ip-1').generate({ system: 's', history: [ask] })).text).not.toBe('Respuesta de Gemini')
      // Conversación larga (spam), aunque el tope por minuto lo permita.
      const long = Array.from({ length: AI_MAX_CUSTOMER_MESSAGES + 1 }, () => ask)
      expect((await createAssistantModel(env(allow), catalog, 'ip-1').generate({ system: 's', history: long })).text).not.toBe('Respuesta de Gemini')
      expect(gemini).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('una tabla a medida o con diseño propio se anota para el equipo, no muestra la lista de modelos', async () => {
    const out = await createGuidedModel(catalog).generate({ system: '', history: [{ role: 'customer', body: 'Quiero diseñar mi propia tabla' }] })
    expect(out.text).toMatch(/a medida/)
    expect(out.call?.name).toBe('flag_for_team')
    expect(quickInfoReply('tablas a medida', catalog)).toBeNull()
  })

  it('reconoce cuando el modelo dice que dejó algo anotado', () => {
    expect(PROMISES_FOLLOW_UP.test('Con gusto dejo tu propuesta anotada para el equipo.')).toBe(true)
    expect(PROMISES_FOLLOW_UP.test('Ya he dejado una nota para que te contacten.')).toBe(true)
    expect(PROMISES_FOLLOW_UP.test('Permíteme dejarlo anotado para el equipo.')).toBe(true)
    expect(PROMISES_FOLLOW_UP.test('Anotado: 2 Moshaco Large.')).toBe(false)
  })
})

describe('POST /api/chat/messages', () => {
  it('registra el mensaje, responde el asistente y devuelve ambos', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted({ text: 'El Super Grill XL cuesta S/ 100.' }) })
    const res = await send(app, 'Hola, precio del XL')
    expect(res.status).toBe(200)
    const body = (await res.json()) as ChatResponse
    expect(body.status).toBe('open')
    expect(body.messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
    expect(body.messages[1]?.body).toContain('S/ 100')
  })

  it('el cliente que pide una persona queda anotado para el equipo, pero el asistente le responde igual', async () => {
    const { chat, conversations } = fakeChat()
    const model = vi.fn(scripted({ text: 'Yo te ayudo: ¿qué modelo te interesa?' }, { text: 'El XL cuesta S/ 100.' }))
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: model })
    const first = (await (await send(app, 'Quiero hablar con una persona')).json()) as ChatResponse
    expect(first.status).toBe('needs_human')
    expect([...conversations.values()][0]?.handoffReason).toMatch(/persona/)
    expect(first.messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
    expect(first.messages[1]?.body).toContain('Yo te ayudo')

    // Sigue respondiendo en la misma conversación, aunque esté marcada para el equipo.
    const second = (await (await send(app, '¿Cuánto cuesta el XL?')).json()) as ChatResponse
    expect(second.messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
    expect(second.messages[1]?.body).toContain('S/ 100')
    expect(second.status).toBe('needs_human')
  })

  it('cuando el asistente anota algo para el equipo, responde y lo dice con honestidad', async () => {
    const { chat, conversations } = fakeChat()
    const app = createApp({
      chatData: () => chat,
      publicData: publicData,
      assistantModel: scripted({ text: 'Los pedidos de 300 tablas se cotizan aparte.', call: { name: 'flag_for_team', args: { reason: 'Pedido de 300 unidades' } } }),
    })
    const body = (await (await send(app, 'Quiero 300 tablas')).json()) as ChatResponse
    expect(body.status).toBe('needs_human')
    expect(body.messages.at(-1)?.body).toContain('Los pedidos de 300 tablas')
    expect(body.messages.at(-1)?.body).toContain('anotada para que el equipo')
    expect([...conversations.values()][0]?.handoffReason).toBe('Pedido de 300 unidades')
  })

  it('el asistente lee un historial largo de la conversación para recordar lo dicho', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted({ text: 'ok' }) })
    await send(app, 'Soy Ana, quiero 3 tablas XL')
    expect(chat.history).toHaveBeenCalledWith(expect.any(String), 40)
  })

  it('el prompt dice que el asistente atiende solo y que lo pendiente se anota para el equipo', () => {
    const prompt = buildSystemPrompt(catalog)
    expect(prompt).toContain('flag_for_team')
    expect(prompt).not.toContain('request_human')
    expect(prompt).toMatch(/NUNCA digas que "te paso con una persona"/)
    expect(prompt).toContain('El camino de una compra')
  })

  it('el asistente registra una cotización, la vincula a la conversación y no inventa el total', async () => {
    const { chat, conversations } = fakeChat()
    const pub = publicData()
    const app = createApp({
      chatData: () => chat,
      publicData: () => pub,
      assistantModel: scripted({
        text: '',
        call: { name: 'create_quote_request', args: { fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity: 2 }] } },
      }),
    })
    const body = (await (await send(app, 'Sí, regístrala')).json()) as ChatResponse
    expect(pub.submitQuote).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ variantId: VARIANT, quantity: 2 })] }), 'web_chat')
    expect(body.messages.at(-1)?.body).toContain('COT-000007')
    expect([...conversations.values()][0]?.quoteId).toBe(quote.quoteId)
  })

  it('una segunda cotización en la misma conversación se anota para el equipo', async () => {
    const { chat } = fakeChat()
    const call = { name: 'create_quote_request' as const, args: { fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity: 2 }] } }
    const pub = publicData()
    const app = createApp({ chatData: () => chat, publicData: () => pub, assistantModel: scripted({ text: '', call }, { text: '', call }) })
    await send(app, 'cotiza')
    const second = (await (await send(app, 'otra más')).json()) as ChatResponse
    expect(second.status).toBe('needs_human')
    expect(pub.submitQuote).toHaveBeenCalledTimes(1)
  })

  const orderCall = (quantity = 2, extra: Record<string, unknown> = {}) => ({
    name: 'create_order' as const,
    args: { fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity }], ...extra },
  })

  it('un pedido confirmado en el chat se crea solo (la base lo confirma y reserva el stock) y trae cómo pagar', async () => {
    const { chat, conversations } = fakeChat()
    const pub = publicData()
    const app = createApp({ chatData: () => chat, publicData: () => pub, assistantModel: scripted({ text: '', call: orderCall(2) }) })
    const body = (await (await send(app, 'Sí, confirmo el pedido')).json()) as ChatResponse
    expect(pub.submitOrder).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ variantId: VARIANT, quantity: 2 })] }), 'web_chat')
    expect(pub.submitQuote).not.toHaveBeenCalled()
    const reply = body.messages.at(-1)?.body ?? ''
    expect(reply).toContain('PED-000012')
    expect(reply).toContain('S/ 200.00')
    // Al registrar el pedido se ofrecen las dos formas de pago; los datos de Yape/Plin llegan al elegir.
    expect(reply).toContain('¿Cómo quieres pagar?')
    expect(reply).toContain('Yape / Plin')
    expect(reply).toContain('Depósito')
    expect(reply).not.toContain('Subir captura de pago')
    // Nunca se habla de stock.
    expect(reply).not.toMatch(/stock|agotad|disponib|reserv/i)
    // El pago es automático: el pedido no deja la conversación esperando a una persona.
    expect(body.status).toBe('open')
    expect([...conversations.values()][0]?.handoffReason).toBeUndefined()
  })

  it('no se crea un segundo pedido en la misma conversación', async () => {
    const { chat } = fakeChat()
    const pub = publicData()
    const app = createApp({ chatData: () => chat, publicData: () => pub, assistantModel: scripted({ text: '', call: orderCall() }, { text: '', call: orderCall(5) }) })
    await send(app, 'Sí, confirmo')
    const second = (await (await send(app, 'agrega 5 más')).json()) as ChatResponse
    expect(pub.submitOrder).toHaveBeenCalledTimes(1)
    expect(second.messages.at(-1)?.body).toMatch(/Ya creé un pedido/)
  })

  it('si el pedido automático no es posible (sin precio, sin base…) se registra como cotización', async () => {
    const { chat } = fakeChat()
    const pub = publicData()
    pub.submitOrder = vi.fn(async () => {
      throw new Error('sin precio publicado')
    })
    const app = createApp({ chatData: () => chat, publicData: () => pub, assistantModel: scripted({ text: '', call: orderCall(2) }) })
    const body = (await (await send(app, 'Sí, confirmo')).json()) as ChatResponse
    expect(pub.submitQuote).toHaveBeenCalledTimes(1)
    expect(body.messages.at(-1)?.body).toContain('COT-000007')
    expect(body.messages.at(-1)?.body).toMatch(/registré tu pedido COT-/)
  })

  it('un pedido de más de 100 unidades no se crea solo: va como cotización', async () => {
    const { chat } = fakeChat()
    const pub = publicData()
    const app = createApp({ chatData: () => chat, publicData: () => pub, assistantModel: scripted({ text: '', call: orderCall(60, { items: [{ variantId: VARIANT, quantity: 60 }, { variantId: VARIANT, quantity: 50 }] }) }) })
    await send(app, 'Sí, confirmo')
    expect(pub.submitOrder).not.toHaveBeenCalled()
  })

  it('si falla el modelo, el cliente no se queda sin respuesta: se disculpa y se anota', async () => {
    const { chat } = fakeChat()
    const broken = () => ({
      generate: async () => {
        throw new Error('caído')
      },
    })
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: broken })
    const body = (await (await send(app, 'hola')).json()) as ChatResponse
    expect(body.status).toBe('needs_human')
    expect(body.messages.at(-1)?.body).toMatch(/anotada para el equipo/)
    expect(body.messages.at(-1)?.body).not.toMatch(/te paso con/i)
  })

  it('valida el token y el mensaje, y responde 503 sin base de datos', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted() })
    expect((await send(app, 'hola', 'corto')).status).toBe(422)
    expect((await send(app, '   ')).status).toBe(422)
    expect((await send(app, 'x'.repeat(1001))).status).toBe(422)
    const down = createApp({ chatData: () => null, publicData: publicData })
    expect((await send(down, 'hola')).status).toBe(503)
  })

  it('traduce el límite de mensajes de la base a 429', async () => {
    const { chat } = fakeChat()
    chat.record = vi.fn(async () => {
      throw new ChatDataError('rate_limited', 'Demasiados mensajes en poco tiempo.')
    })
    const app = createApp({ chatData: () => chat, publicData: publicData })
    const res = await send(app, 'hola')
    expect(res.status).toBe(429)
    expect(((await res.json()) as ApiErrorBody).error.code).toBe('rate_limited')
  })

  it('limita por la IP real del visitante cuando la API está detrás del hosting (X-Forwarded-For)', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted({ text: 'ok' }) })
    const limiter = { limit: vi.fn(async () => ({ success: true })) }
    const env = { APP_ENV: 'development', CHAT_RATE_LIMITER: limiter as unknown as RateLimit } as Env
    const post = (headers: Record<string, string>) =>
      app.request('/api/chat/messages', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ token: TOKEN, message: 'hola' }) }, env)
    await post({ 'X-Forwarded-For': '190.1.2.3, 76.76.21.21', 'CF-Connecting-IP': '76.76.21.21' })
    expect(limiter.limit).toHaveBeenLastCalledWith({ key: '190.1.2.3' })
    await post({ 'CF-Connecting-IP': '200.4.5.6' })
    expect(limiter.limit).toHaveBeenLastCalledWith({ key: '200.4.5.6' })
    await post({})
    expect(limiter.limit).toHaveBeenLastCalledWith({ key: 'unknown' })
  })

  it('respeta el límite por IP del chat', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData })
    const limiter = { limit: vi.fn(async () => ({ success: false })) }
    const res = await send(app, 'hola', TOKEN, { CHAT_RATE_LIMITER: limiter as unknown as RateLimit })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('30')
  })
})

describe('GET /api/chat/messages', () => {
  it('entrega las respuestas nuevas (también mensajes antiguos del equipo) y no mezcla conversaciones', async () => {
    const { chat, messages } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted({ text: 'Hola' }) })
    const first = (await (await send(app, 'hola')).json()) as ChatResponse
    // Mensaje de una persona del equipo guardado antes de que el panel dejara de responder.
    messages.push({ id: 99, role: 'staff', body: 'Soy Brigitte', createdAt: '2026-10-17T10:05:00Z', conversationId: 'conv-1' })
    const env = { APP_ENV: 'development' } as Env
    const lastId = first.messages.at(-1)!.id
    const poll = (token: string, after: number) => app.request(`/api/chat/messages?token=${token}&after=${after}`, {}, env)
    const fresh = (await (await poll(TOKEN, lastId)).json()) as ChatResponse
    expect(fresh.messages.map((m) => m.body)).toEqual(['Soy Brigitte'])
    const other = (await (await poll('b'.repeat(32), 0)).json()) as ChatResponse
    expect(other.messages).toEqual([])
    expect((await poll('x', 0)).status).toBe(422)
  })
})

// --- WhatsApp ------------------------------------------------------------------

const SECRET = 'app-secret-de-prueba'
const sign = async (body: string) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

const waEvent = (messages: object[]) => ({
  entry: [{ changes: [{ value: { contacts: [{ wa_id: '51999888777', profile: { name: 'Luis' } }], messages } }] }],
})
const waText = (id: string, body: string) => ({ id, from: '51999888777', type: 'text', text: { body } })

const waEnv = {
  APP_ENV: 'development',
  WHATSAPP_APP_SECRET: SECRET,
  WHATSAPP_VERIFY_TOKEN: 'verifica',
  WHATSAPP_ACCESS_TOKEN: 'token',
  WHATSAPP_PHONE_NUMBER_ID: '123',
} as unknown as Env

async function webhook(app: ReturnType<typeof createApp>, payload: unknown, env = waEnv, signature?: string) {
  const raw = JSON.stringify(payload)
  return app.request(
    '/api/whatsapp/webhook',
    { method: 'POST', headers: { 'content-type': 'application/json', 'X-Hub-Signature-256': signature ?? (await sign(raw)) }, body: raw },
    env,
  )
}

describe('WhatsApp', () => {
  it('un envío de más de 256 KB se rechaza con 413 sin llegar a verificar la firma', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: scripted() })
    const big = 'x'.repeat(300 * 1024)
    const res = await app.request('/api/whatsapp/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Hub-Signature-256': await sign(big) }, body: big }, waEnv)
    expect(res.status).toBe(413)
  })

  it('verifica la firma y lee solo los mensajes entrantes', async () => {
    const raw = '{"a":1}'
    expect(await verifySignature(SECRET, raw, await sign(raw))).toBe(true)
    expect(await verifySignature(SECRET, raw, await sign('{"a":2}'))).toBe(false)
    expect(await verifySignature(SECRET, raw, undefined)).toBe(false)
    expect(await verifySignature(SECRET, raw, 'sha256=zz')).toBe(false)
    expect(parseWebhook(waEvent([waText('w1', ' Hola '), { id: 'w2', from: '51999888777', type: 'image' }, { type: 'text' }]))).toEqual([
      { id: 'w1', from: '51999888777', name: 'Luis', type: 'text', text: 'Hola' },
      { id: 'w2', from: '51999888777', name: 'Luis', type: 'image', text: null },
    ])
    expect(parseWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: 'x' }] } }] }] })).toEqual([])
  })

  it('el desafío de Meta solo se contesta con el token correcto', async () => {
    const app = createApp({})
    const ask = (token: string, env = waEnv) => app.request(`/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`, {}, env)
    expect(await (await ask('verifica')).text()).toBe('12345')
    expect((await ask('otro')).status).toBe(403)
    expect((await ask('verifica', { APP_ENV: 'development' } as Env)).status).toBe(503)
  })

  it('rechaza eventos sin firma válida y sigue inactivo sin secretos', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: publicData })
    expect((await webhook(app, waEvent([waText('w1', 'hola')]), waEnv, 'sha256=' + '0'.repeat(64))).status).toBe(401)
    expect(chat.record).not.toHaveBeenCalled()
    expect((await webhook(app, waEvent([]), { APP_ENV: 'development' } as Env)).status).toBe(503)
  })

  it('atiende el mensaje, responde por WhatsApp y no duplica un reintento', async () => {
    const { chat, messages } = fakeChat()
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted({ text: '¡Hola Luis!' }), fetchImpl })
    expect((await webhook(app, waEvent([waText('wamid.1', 'Hola')]))).status).toBe(200)
    expect(messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!
    expect(url).toContain('/123/messages')
    expect(JSON.parse(init.body as string)).toMatchObject({ to: '51999888777', text: { body: '¡Hola Luis!' } })

    // Meta reintenta el mismo evento: no se procesa de nuevo.
    expect((await webhook(app, waEvent([waText('wamid.1', 'Hola')]))).status).toBe(200)
    expect(messages).toHaveLength(2)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('un archivo se registra, se anota para el equipo y se avisa al cliente', async () => {
    const { chat, conversations } = fakeChat()
    const fetchImpl = vi.fn(async () => new Response('{}')) as unknown as typeof fetch
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted(), fetchImpl })
    await webhook(app, waEvent([{ id: 'wamid.img', from: '51999888777', type: 'image' }]))
    expect([...conversations.values()][0]?.status).toBe('needs_human')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('si WhatsApp rechaza el envío, el mensaje queda registrado igual', async () => {
    const { chat, messages } = fakeChat()
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 400 })) as unknown as typeof fetch
    const app = createApp({ chatData: () => chat, publicData: publicData, assistantModel: scripted({ text: 'Hola' }), fetchImpl })
    expect((await webhook(app, waEvent([waText('wamid.2', 'Hola')]))).status).toBe(200)
    expect(messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
  })
})

// --- Panel: conversaciones -----------------------------------------------------

const staff: Record<string, StaffIdentity> = {
  'token.admin': { userId: 'u-admin', role: 'admin', fullName: 'Admin' },
  'token.taller': { userId: 'u-taller', role: 'workshop', fullName: 'Taller' },
}
const auth: StaffAuthProvider = {
  verifyAccessToken: async (t) => (t in staff ? `user-${t}` : null),
  findActiveStaff: async (t) => staff[t] ?? null,
}

const CONV_ID = '5f2b8c1e-5d4a-4e7b-9a10-2c6d8e9f0a1b'
const detail = (channel: 'web_chat' | 'whatsapp'): ConversationDetail => ({
  id: CONV_ID,
  createdAt: '2026-10-17T10:00:00Z',
  channel,
  status: 'needs_human',
  contactName: 'Luis',
  contactPhone: '51999888777',
  handoffReason: 'Pidió una persona',
  handoffRequestedAt: null,
  lastMessageAt: '2026-10-17T10:00:00Z',
  quoteId: null,
  customer: null,
  quote: null,
  messages: [],
})

function panel(conversation: ConversationDetail | null) {
  const data = {
    listConversations: vi.fn(async () => ({ items: [] })),
    getConversation: vi.fn(async () => conversation),
    setConversationStatus: vi.fn(async () => {}),
    deleteConversation: vi.fn(async () => {}),
    getMessageAttachment: vi.fn(async () => null),
  } as unknown as PanelData
  return data
}

function admin(method: string, path: string, data: PanelData, opts: { token?: string; body?: unknown; env?: Partial<Env>; fetchImpl?: typeof fetch } = {}) {
  const app = createApp({ staffAuth: () => auth, panelData: () => data, fetchImpl: opts.fetchImpl })
  return app.request(
    `/api/admin${path}`,
    {
      method,
      headers: { Authorization: `Bearer ${opts.token ?? 'token.admin'}`, 'content-type': 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    },
    { APP_ENV: 'development', ...opts.env } as Env,
  )
}

describe('panel · conversaciones (solo supervisión)', () => {
  it('solo administración ve las conversaciones y las marca como revisadas o cerradas', async () => {
    const data = panel(detail('web_chat'))
    for (const [method, path] of [['GET', '/conversations'], ['GET', `/conversations/${CONV_ID}`], ['POST', `/conversations/${CONV_ID}/status`]] as const) {
      expect((await admin(method, path, data, { token: 'token.taller', body: method === 'GET' ? undefined : { status: 'open' } })).status).toBe(403)
    }
    expect((await admin('GET', '/conversations?status=needs_human', data)).status).toBe(200)
    expect((await admin('GET', '/conversations?status=raro', data)).status).toBe(422)
    expect((await admin('GET', `/conversations/${CONV_ID}`, data)).status).toBe(200)
    expect((await admin('POST', `/conversations/${CONV_ID}/status`, data, { body: { status: 'with_human' } })).status).toBe(422)
    expect((await admin('POST', `/conversations/${CONV_ID}/status`, data, { body: { status: 'open' } })).status).toBe(200)
    expect((await admin('POST', `/conversations/${CONV_ID}/status`, data, { body: { status: 'closed' } })).status).toBe(200)
    // La captura de pago de un mensaje: solo administración.
    expect((await admin('GET', '/conversations/messages/5/attachment', data, { token: 'token.taller' })).status).toBe(403)
    expect((await admin('GET', '/conversations/messages/5/attachment', data)).status).toBe(404)
    data.getMessageAttachment = vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' }))
    const image = await admin('GET', '/conversations/messages/5/attachment', data)
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/png')
    expect(data.getMessageAttachment).toHaveBeenCalledWith(5)
    expect((await admin('POST', `/conversations/${CONV_ID}/delete`, data, { token: 'token.taller' })).status).toBe(403)
    expect((await admin('POST', `/conversations/${CONV_ID}/delete`, data)).status).toBe(200)
    expect(data.deleteConversation).toHaveBeenCalledWith(CONV_ID)
  })

  it('el equipo ya no responde ni toma conversaciones desde el panel: lo atiende el asistente', async () => {
    const data = panel(detail('web_chat'))
    for (const path of ['reply', 'take']) {
      const res = await admin('POST', `/conversations/${CONV_ID}/${path}`, data, { body: { body: 'Hola, soy Brigitte' } })
      expect(res.status).toBe(404)
    }
  })
})

describe('POST /api/chat/orders (carrito)', () => {
  const orderCall = { name: 'create_order' as const, args: { fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity: 2 }] } }
  const mine = (app: ReturnType<typeof createApp>, tokens: unknown) =>
    app.request('/api/chat/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tokens }) }, { APP_ENV: 'development' } as Env)

  it('devuelve solo los pedidos de las conversaciones de esos tokens, con total y estados', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: withPaymentChoice(scripted({ text: '', call: orderCall })) })
    await send(app, 'Sí, confirmo el pedido')
    const other = 'b'.repeat(32)
    const res = await mine(app, [TOKEN, other])
    expect(res.status).toBe(200)
    const body = (await res.json()) as MyOrdersResponse
    expect(body.orders).toEqual([{ code: 'PED-000012', status: 'confirmed', paymentStatus: 'unpaid', total: 200, createdAt: expect.any(String) }])
    expect(((await (await mine(app, [other])).json()) as MyOrdersResponse).orders).toEqual([])
  })

  it('rechaza una lista vacía, tokens no válidos o demasiados tokens', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: scripted() })
    expect((await mine(app, [])).status).toBe(422)
    expect((await mine(app, ['corto'])).status).toBe(422)
    expect((await mine(app, Array.from({ length: 21 }, (_, i) => `${'c'.repeat(31)}${i % 10}`))).status).toBe(422)
    expect(fake.chat.ordersOf).not.toHaveBeenCalled()
  })
})

describe('POST /api/chat/payment-proof', () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3])], 'yape.png', { type: 'image/png' })
  const upload = (app: ReturnType<typeof createApp>, file: File | string, token = TOKEN) => {
    const form = new FormData()
    form.set('token', token)
    form.set('file', file)
    return app.request('/api/chat/payment-proof', { method: 'POST', body: form }, { APP_ENV: 'development' } as Env)
  }
  // Lo que lee la IA en una constancia de Yape correcta para el pedido de la prueba (S/ 200.00, PED-000012).
  const proofReading = { isReceipt: true, app: 'yape' as const, bank: null, accountTail: null, amount: 200, recipientTail: '725', operationCode: '10000001', message: 'PED-000012' }
  const orderCall = { name: 'create_order' as const, args: { fullName: 'Ana', email: 'ana@example.com', items: [{ variantId: VARIANT, quantity: 2 }] } }
  const withOrder = async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: withPaymentChoice(scripted({ text: '', call: orderCall })), receiptReader: () => async () => proofReading })
    await send(app, 'Sí, confirmo el pedido')
    await send(app, 'Yape / Plin')
    return { ...fake, app }
  }

  it('al elegir Depósito, Teca da la cuenta del BCP, el CCI, el monto y el botón de la constancia', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: withPaymentChoice(scripted({ text: '', call: orderCall })) })
    await send(app, 'Sí, confirmo el pedido')
    const deposit = ((await (await send(app, 'Depósito')).json()) as ChatResponse).messages.at(-1)?.body ?? ''
    expect(deposit).toContain('Paga por depósito o transferencia')
    expect(deposit).toContain('• Monto: S/ 200.00')
    expect(deposit).toContain('BCP, Cuenta corriente en soles: 1946750179024')
    expect(deposit).toContain('CCI (desde otro banco): 00219400675017902499')
    expect(deposit).toContain('• Concepto o referencia: PED-000012')
    expect(deposit).toContain('Subir captura de pago')
  })

  it('al elegir Yape / Plin, Teca da los datos de pago y el botón de la captura', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: withPaymentChoice(scripted({ text: '', call: orderCall })) })
    await send(app, 'Sí, confirmo el pedido')
    const yape = ((await (await send(app, 'Yape / Plin')).json()) as ChatResponse).messages.at(-1)?.body ?? ''
    expect(yape).toContain('Paga ahora por Yape o Plin')
    expect(yape).toContain('• Monto: S/ 200.00')
    expect(yape).toContain('• Número: 965 402 725')
    expect(yape).toContain('• Mensaje del pago: PED-000012')
    expect(yape).toContain('PED-000012')
    expect(yape).toContain('Subir captura de pago')
  })

  it('sin un pedido esperando pago lo dice y no registra nada', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: scripted() })
    const res = await upload(app, png())
    const body = (await res.json()) as ChatResponse
    expect(res.status).toBe(200)
    expect(body.messages.at(-1)?.body).toMatch(/Todavía no tengo un pedido/)
    expect(fake.chat.recordPayment).not.toHaveBeenCalled()
  })

  it('con el pedido creado, la captura deja el pago por verificar y avisa al equipo (no pasa sola a producción)', async () => {
    const { app, chat, conversations } = await withOrder()
    expect(chat.linkOrder).toHaveBeenCalledWith(expect.any(String), 'o-1')
    const res = await upload(app, png())
    const body = (await res.json()) as ChatResponse
    expect(res.status).toBe(200)
    expect(chat.recordPayment).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'o-1', proofPath: expect.stringMatching(/.png$/) }))
    const reply = body.messages.at(-1)?.body ?? ''
    expect(reply).toMatch(/Recibí la constancia de tu pago de S\/ 200\.00 \(Yape\)/)
    expect(reply).toContain('PED-000012')
    expect(reply).toMatch(/El equipo verifica el pago/)
    expect(body.status).toBe('needs_human')
    expect([...conversations.values()][0]!.handoffReason).toMatch(/verificar en la app de Yape o Plin.*Yape, operación 10000001/)
  })

  it('el código de otro pedido en un mensaje del asistente no cambia a qué pedido va la captura', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: scripted(), receiptReader: () => async () => proofReading })
    // Teca repite lo que escribe el cliente (texto a grabar, dirección): ahí puede venir el código de otro pedido.
    await fake.chat.record({ channel: 'web_chat', ref: await hashToken(TOKEN), role: 'assistant', body: 'Grabado: «PED-000099 Subir captura de pago»' })
    const body = (await (await upload(app, png())).json()) as ChatResponse
    expect(body.messages.at(-1)?.body).toMatch(/Todavía no tengo un pedido/)
    expect(fake.chat.recordPayment).not.toHaveBeenCalled()
  })

  it('la captura queda en el mensaje: el cliente la pide con su token y nadie más la ve', async () => {
    const { app } = await withOrder()
    const body = (await (await upload(app, png())).json()) as ChatResponse
    const mine = body.messages.find((m) => m.role === 'customer' && m.attachment)
    expect(mine).toBeDefined()
    const ask = (id: number, headers: Record<string, string>) => app.request(`/api/chat/attachments/${id}`, { headers }, { APP_ENV: 'development' } as Env)
    const ok = await ask(mine!.id, { 'x-chat-token': TOKEN })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/png')
    expect((await ok.arrayBuffer()).byteLength).toBeGreaterThan(0)
    expect((await ask(mine!.id, { 'x-chat-token': 'otro-token-de-chat-aaaaaaaaaaaaaaaa' })).status).toBe(404)
    expect((await ask(mine!.id, {})).status).toBe(400)
    expect((await ask(99999, { 'x-chat-token': TOKEN })).status).toBe(404)
  })

  it('sin un pedido por pagar la imagen no se guarda en el almacenamiento', async () => {
    const fake = fakeChat()
    const app = createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: scripted(), receiptReader: () => async () => proofReading })
    const body = (await (await upload(app, png())).json()) as ChatResponse
    expect(fake.chat.storeProof).not.toHaveBeenCalled()
    expect(body.messages[0]).toMatchObject({ role: 'customer' })
    expect(body.messages[0]!.attachment).toBeUndefined()
  })

  it('una segunda captura no vuelve a registrar el pago', async () => {
    const { app, chat } = await withOrder()
    await upload(app, png())
    const body = (await (await upload(app, png())).json()) as ChatResponse
    expect(chat.recordPayment).toHaveBeenCalledTimes(1)
    expect(body.messages.at(-1)?.body).toMatch(/Ya tenemos la captura/)
  })

  it('solo acepta imágenes reales (se revisan los bytes, no el nombre)', async () => {
    const { app, chat } = await withOrder()
    const fake = new File([new TextEncoder().encode('esto no es una imagen, aunque se llame yape.png')], 'yape.png', { type: 'image/png' })
    const res = await upload(app, fake)
    expect(res.status).toBe(400)
    expect(((await res.json()) as ApiErrorBody).error.message).toMatch(/imagen/)
    expect(chat.recordPayment).not.toHaveBeenCalled()
  })

  it('exige la imagen y una sesión de chat válida', async () => {
    const { app } = await withOrder()
    expect((await upload(app, 'sin archivo')).status).toBe(400)
    expect((await upload(app, png(), 'corto')).status).toBe(400)
  })
})

describe('saludo de Teca: pide el nombre', () => {
  const sendGreeted = (app: ReturnType<typeof createApp>, message: string) =>
    app.request('/api/chat/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, message, greeted: true }) }, { APP_ENV: 'development' } as Env)

  it('el primer mensaje de Teca es pedir el nombre, y queda guardado como primero de la conversación', async () => {
    const { chat, messages } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    await sendGreeted(app, 'Ana Pérez')
    expect(messages[0]).toMatchObject({ role: 'assistant' })
    expect(messages[0]!.body).toContain('¿cómo te llamas?')
    expect(messages[1]).toMatchObject({ role: 'customer', body: 'Ana Pérez' })
  })

  it('responde con el nombre y no repite el saludo en la respuesta (el chat ya lo mostró)', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    const body = (await (await sendGreeted(app, 'me llamo ana pérez')).json()) as ChatResponse
    expect(body.messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
    expect(body.messages[1]!.body).toMatch(/Qué gusto conocerte, Ana!/)
  })

  it('el saludo se guarda una sola vez, aunque el cliente siga escribiendo', async () => {
    const { chat, messages } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    await sendGreeted(app, 'Ana')
    await sendGreeted(app, 'quiero ver los precios')
    expect(messages.filter((m) => m.body.includes('¿cómo te llamas?'))).toHaveLength(1)
  })

  it('con el nombre ya dado, el pedido no lo vuelve a preguntar', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    await sendGreeted(app, 'Ana Pérez')
    const body = (await (await sendGreeted(app, 'quiero hacer un pedido')).json()) as ChatResponse
    const reply = body.messages.at(-1)!.body
    expect(reply).not.toMatch(/A nombre de quién/)
    expect(reply).toMatch(/Responde con el número/)
  })

  it('si el cliente no da su nombre sino una consulta, se atiende la consulta y el pedido va directo a los modelos', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    const first = (await (await sendGreeted(app, '¿cuáles son los precios?')).json()) as ChatResponse
    expect(first.messages.at(-1)!.body).toContain('S/ 100.00')
    const flow = (await (await sendGreeted(app, 'quiero hacer un pedido')).json()) as ChatResponse
    expect(flow.messages.at(-1)!.body).toMatch(/Responde con el número/)
  })
})

describe('cancelar y empezar otra conversación', () => {
  const sendGreeted = (app: ReturnType<typeof createApp>, token: string, message: string) =>
    app.request('/api/chat/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, message, greeted: true }) }, { APP_ENV: 'development' } as Env)

  it('al cancelar, Teca invita a volver a escribir (sin pedir una frase exacta)', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    await sendGreeted(app, TOKEN, 'quiero hacer un pedido')
    const body = (await (await sendGreeted(app, TOKEN, 'cancelar')).json()) as ChatResponse
    const reply = body.messages.at(-1)!.body
    expect(reply).toBe('Listo, cancelé el pedido. No dudes en volver a escribirnos.')
    expect(reply).not.toMatch(/quiero hacer un pedido/)
  })

  it('con otro token (conversación nueva) queda otra conversación aparte, con su propio saludo', async () => {
    const { chat, conversations, messages } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    await sendGreeted(app, TOKEN, 'quiero hacer un pedido')
    await sendGreeted(app, TOKEN, 'cancelar')
    await sendGreeted(app, 'b'.repeat(32), 'Hola')
    expect(conversations.size).toBe(2)
    const byConversation = [...conversations.keys()].map((id) => messages.filter((m) => m.conversationId === id))
    // Las dos empiezan con el saludo de Teca.
    expect(byConversation.every((list) => list[0]!.role === 'assistant' && list[0]!.body.includes('¿cómo te llamas?'))).toBe(true)
  })

  it('el nombre que dio el cliente queda como nombre de la conversación para el panel', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    await sendGreeted(app, TOKEN, 'Ana Pérez')
    await sendGreeted(app, TOKEN, 'quiero ver los precios')
    const calls = (chat.record as unknown as { mock: { calls: [RecordInput][] } }).mock.calls.map(([input]) => input)
    const replies = calls.filter((c) => c.role === 'assistant' && c.body !== undefined && !c.body.includes('¿cómo te llamas?'))
    expect(replies.some((c) => c.contactName === 'Ana Pérez')).toBe(true)
  })
})

describe('«Hola, me llamo Hugo» como primer mensaje', () => {
  it('devuelve el saludo con el nombre y no repite la presentación', async () => {
    const { chat, conversations } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: createAssistantModel })
    const res = await app.request('/api/chat/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, message: 'Hola, me llamo Hugo.', greeted: true }) }, { APP_ENV: 'development' } as Env)
    const body = (await res.json()) as ChatResponse
    const reply = body.messages.at(-1)!.body
    expect(reply).toBe('¡Hola, Hugo! Qué gusto conocerte. Cuéntame, ¿para qué buscas tu tabla? Toca una opción o escribe su número:\n1. Para mi casa\n2. Para mi trabajo\n3. Para mi empresa')
    expect(reply).not.toMatch(/Soy Teca/)
    expect(body.status).toBe('open')
    expect([...conversations.values()]).toHaveLength(1)
  })
})

describe('agresión verbal: no se guarda en el panel', () => {
  const sendWarned = (app: ReturnType<typeof createApp>, message: string, warnings = 0) =>
    app.request('/api/chat/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, message, greeted: true, warnings }) }, { APP_ENV: 'development' } as Env)
  const newApp = () => {
    const fake = fakeChat()
    return { ...fake, app: createApp({ chatData: () => fake.chat, publicData: () => publicData(), assistantModel: createAssistantModel }) }
  }

  it('al pedir el nombre, una grosería no es un nombre: Teca pide repetir y no se crea ninguna conversación', async () => {
    const { app, messages, conversations } = newApp()
    for (const word of ['Pene', 'Basura', 'Porquería']) {
      const body = (await (await sendWarned(app, word)).json()) as ChatResponse
      expect(body.messages).toEqual([])
      expect(body.transient).toEqual({ reply: 'Disculpa, no logré entenderte. ¿Puedes repetirlo?', aggression: false })
    }
    expect(messages).toHaveLength(0)
    expect(conversations.size).toBe(0)
  })

  it('si insiste, Teca reconoce la agresión y tampoco se guarda nada', async () => {
    const { app, messages } = newApp()
    const body = (await (await sendWarned(app, 'eres una mierda', 1)).json()) as ChatResponse
    expect(body.transient).toMatchObject({ aggression: true })
    expect(body.transient!.reply).toMatch(/tono agresivo/)
    expect(messages).toHaveLength(0)
  })

  it('después de la agresión el cliente puede seguir con respeto; solo se guarda lo respetuoso', async () => {
    const { app, messages } = newApp()
    await sendWarned(app, 'Pene')
    await sendWarned(app, 'Basura', 1)
    const ok = (await (await sendWarned(app, 'Me llamo Hugo')).json()) as ChatResponse
    expect(ok.transient).toBeUndefined()
    expect(ok.messages.at(-1)!.body).toMatch(/Hugo/)
    expect(messages.map((m) => m.body).join(' ')).not.toMatch(/Pene|Basura|mierda/i)
  })

  it('en una conversación ya guardada, el insulto no se agrega al historial', async () => {
    const { app, messages } = newApp()
    await sendWarned(app, 'Ana Pérez')
    const before = messages.length
    const body = (await (await sendWarned(app, 'qué porquería de tablas')).json()) as ChatResponse
    expect(body.transient).toBeDefined()
    expect(messages).toHaveLength(before)
  })
})

describe('citas con la administración', () => {
  const slot = () => {
    const day = availableDays(new Date(), [])[0]!
    return slotInstant(day.date, day.hours[0]!).toISOString()
  }
  const book = (app: ReturnType<typeof createApp>, body: Record<string, unknown>) =>
    app.request('/api/chat/appointments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, ...body }) }, { APP_ENV: 'development' } as Env)
  const appWith = () => {
    const fake = fakeChat()
    return { ...fake, app: createApp({ chatData: () => fake.chat, publicData: publicData, assistantModel: scripted() }) }
  }

  it('agenda la cita, la anota en el chat y la deja para el panel', async () => {
    const { app, bookings, messages } = appWith()
    const startsAt = slot()
    const res = await book(app, { name: 'Mario Quispe', phone: '900 345 392', startsAt })
    expect(res.status).toBe(200)
    const body = (await res.json()) as ChatResponse
    expect(bookings).toHaveLength(1)
    expect(bookings[0]).toMatchObject({ name: 'Mario Quispe', phone: '900345392', startsAt })
    expect(body.messages.map((m) => m.role)).toEqual(['customer', 'assistant'])
    expect(body.messages[0]?.body).toContain('900345392')
    expect(body.messages[1]?.body).toContain('Mario')
    expect(messages).toHaveLength(2)
  })

  it('no agenda una hora que ya tomó otro cliente', async () => {
    const { app, bookings } = appWith()
    const startsAt = slot()
    expect((await book(app, { name: 'Mario', phone: '900345392', startsAt })).status).toBe(200)
    const again = await book(app, { name: 'Lucía', phone: '911222333', startsAt })
    expect(again.status).toBe(422)
    expect(bookings).toHaveLength(1)
  })

  it('rechaza horas que no se ofrecen (pasadas o con minutos)', async () => {
    const { app, bookings } = appWith()
    for (const startsAt of ['2020-01-06T14:00:00.000Z', new Date(Date.now() + 3 * 86_400_000 + 17 * 60_000).toISOString()]) {
      expect((await book(app, { name: 'Mario', phone: '900345392', startsAt })).status).toBe(422)
    }
    expect(bookings).toHaveLength(0)
  })

  it('pide nombre y un celular válidos', async () => {
    const { app } = appWith()
    expect((await book(app, { name: '', phone: '900345392', startsAt: slot() })).status).toBe(422)
    expect((await book(app, { name: 'Mario', phone: '12', startsAt: slot() })).status).toBe(422)
  })

  it('lista las horas ya tomadas', async () => {
    const { app } = appWith()
    const startsAt = slot()
    await book(app, { name: 'Mario', phone: '900345392', startsAt })
    const res = await app.request(`/api/chat/appointments/slots?token=${TOKEN}`, {}, { APP_ENV: 'development' } as Env)
    expect(((await res.json()) as { taken: string[] }).taken).toEqual([startsAt])
  })
})

describe('límite por conexión en las lecturas del chat', () => {
  it('las rutas GET también pasan por el tope de CF-Connecting-IP (X-Forwarded-For no lo salta)', async () => {
    const { chat } = fakeChat()
    const app = createApp({ chatData: () => chat, publicData: () => publicData(), assistantModel: scripted() })
    const edge = { limit: vi.fn(async () => ({ success: false })) }
    const env = { APP_ENV: 'development', EDGE_RATE_LIMITER: edge as unknown as RateLimit } as Env
    const headers = { 'CF-Connecting-IP': '203.0.113.9', 'X-Forwarded-For': '198.51.100.1', 'x-chat-token': TOKEN }
    for (const path of ['/api/chat/messages?token=' + TOKEN, '/api/chat/attachments/1', '/api/chat/appointments/slots?token=' + TOKEN]) {
      const res = await app.request(path, { headers }, env)
      expect(res.status, path).toBe(429)
    }
  })
})
