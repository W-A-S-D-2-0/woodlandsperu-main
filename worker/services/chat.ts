import type { ChatMessage, ChatStatus } from '../../shared/api/chat'
import type { CatalogResponse } from '../../shared/api/contracts'
import { chatGreeting } from '../../src/content/chat-greeting'
import { createGeminiModel } from '../integrations/gemini'
import type { ChatChannel, ChatData } from '../data/chat-data'
import type { PublicData } from '../data/public-data'
import { abuseReply, isAbusive } from './abuse'
import { customerName } from './engraving-help'
import { nameFromGreeting } from './guided-flow'
import { alliesReply, engravingFirst, greetingNameReply, guidedFlowFirst, createGuidedModel, historyHasOrder, paymentChoiceReply, quickInfoReply, PROMISES_FOLLOW_UP, runAssistant, SAFE_REPLY, smallTalkReply, unsafeReply, wantsHuman, type AssistantModel } from './assistant'

/** Cuántos mensajes previos ve el asistente: lo bastante para recordar nombre, productos y grabado de toda la charla. */
const HISTORY_LIMIT = 40
/**
 * Conversación larga de cualquier cosa (spam): pasado este número de mensajes del cliente ya no se consulta a la IA y
 * responde el modo guiado, que es gratis. Un pedido normal no llega (además, pedir y pagar no usan la IA).
 * ponytail: cuenta dentro de los últimos HISTORY_LIMIT mensajes; un spam muy largo podría volver a la IA.
 */
export const AI_MAX_CUSTOMER_MESSAGES = 20

/** Crea el modelo del turno. Sin clave de IA se usa el modo guiado. `limitKey`: quién escribe, para el tope de IA por visitante. */
export type AssistantModelFactory = (env: Env, catalog: CatalogResponse, limitKey?: string) => AssistantModel

/** Gemini si hay clave; si falla (red, cuota) o se pasó un tope de IA, ese turno se responde en modo guiado. */
export const createAssistantModel: AssistantModelFactory = (env, catalog, limitKey) => {
  const guided = createGuidedModel(catalog)
  const apiKey = env.GEMINI_API_KEY?.trim()
  if (!apiKey) return guided
  const gemini = createGeminiModel({ apiKey, model: env.GEMINI_MODEL })
  return {
    async generate(input) {
      // Pedir o cotizar va por el flujo guiado: es instantáneo, no depende de la IA y no se cruza con ella.
      const flow = guidedFlowFirst(input.history, catalog)
      if (flow) return flow
      // «Yape / Plin» o «Depósito» tras registrar el pedido.
      const payChoice = paymentChoiceReply(input.history)
      if (payChoice) return { text: payChoice }
      // Respuesta al «¿cómo te llamas?» del saludo (va antes que la charla corta: un «Hola» ahí vuelve a pedir el nombre).
      const welcome = greetingNameReply(input.history)
      if (welcome) return { text: welcome }
      // Saludos y agradecimientos: respuesta inmediata, sin gastar una consulta a la IA.
      const talk = smallTalkReply(input.history.findLast((m) => m.role === 'customer')?.body ?? '')
      if (talk) return { text: talk }
      // Dudas de personalización: imágenes de la tabla con el nombre en otras posiciones y WhatsApp de Brigitte.
      const engraving = engravingFirst(input.history, catalog)
      if (engraving) return { text: engraving }
      // Los aliados salen de la misma lista que la web: respuesta inmediata y sin que la IA invente nada.
      const allies = alliesReply(input.history.findLast((m) => m.role === 'customer')?.body ?? '')
      if (allies) return { text: allies }
      // Consultas simples (precios, productos, plazos): respuesta inmediata, sin esperar a la IA.
      const quick = quickInfoReply(input.history.findLast((m) => m.role === 'customer')?.body ?? '', catalog)
      if (quick) return { text: quick }
      // Topes de IA, por conversación y por visitante (AI_RATE_LIMITER): pasados, responde el modo guiado en vez de cortar el chat.
      if (input.history.filter((m) => m.role === 'customer').length > AI_MAX_CUSTOMER_MESSAGES) return guided.generate(input)
      const limiter = env.AI_RATE_LIMITER as RateLimit | undefined
      if (limiter && limitKey && !(await limiter.limit({ key: limitKey })).success) return guided.generate(input)
      try {
        const output = await gemini.generate(input)
        // En pedidos y cotizaciones el texto del modelo no llega al cliente (la respuesta la arma el código).
        if (output.call?.name === 'create_order' || output.call?.name === 'create_quote_request') return output
        const issue = unsafeReply(output.text, catalog)
        // Dijo «lo dejo anotado» sin anotarlo: se anota de verdad, si no el equipo nunca lo ve.
        if (!issue && !output.call && PROMISES_FOLLOW_UP.test(output.text)) {
          const asked = input.history.findLast((m) => m.role === 'customer')?.body.slice(0, 200) ?? ''
          return { ...output, call: { name: 'flag_for_team', args: { reason: `Teca dijo que lo dejaba anotado: «${asked}»` } } }
        }
        if (!issue) return output
        console.warn(`[assistant] filtro: ${issue}`)
        return { text: SAFE_REPLY, call: { name: 'flag_for_team', args: { reason: `Teca iba a responder algo sin respaldo (${issue}). Revisar la consulta.` } } }
      } catch (err) {
        console.error(`[assistant] ${(err as Error).message}; se usa el modo guiado`)
        return guided.generate(input)
      }
    },
  }
}

export interface ChatServices {
  env: Env
  chat: ChatData
  publicData: PublicData
  modelFor: AssistantModelFactory
}

export interface CustomerMessage {
  channel: ChatChannel
  ref: string
  text: string
  contactName?: string
  contactPhone?: string
  externalId?: string
  /** El chat web ya mostró el saludo de Teca (que pide el nombre). */
  greeted?: boolean
  /** Quién escribe, para el tope de IA por visitante (la IP en la web). Sin él se usa `ref`. */
  limitKey?: string
  /** Mensajes agresivos seguidos que el cliente ya mandó (lo lleva el chat web; WhatsApp no lo envía). */
  warnings?: number
}

export interface TurnResult {
  conversationId: string
  status: ChatStatus
  /** El mensaje del cliente y las respuestas nuevas, en orden. */
  messages: ChatMessage[]
  /** Textos que el asistente respondió en este turno (para enviarlos por WhatsApp). */
  assistantReplies: string[]
  duplicate: boolean
  /** Agresión verbal: nada se guardó y esta es la respuesta para mostrar. */
  transient?: { reply: string; aggression: boolean }
}

const now = () => new Date().toISOString()

/**
 * Procesa un mensaje del cliente: lo registra y el asistente responde siempre. Si el cliente pide una
 * persona, presenta un reclamo o el asistente no puede resolver algo, la conversación se anota para
 * seguimiento del equipo ("needs_human") pero el asistente sigue atendiendo: el equipo no chatea con
 * el cliente desde el panel.
 */
export async function handleCustomerMessage(services: ChatServices, message: CustomerMessage): Promise<TurnResult> {
  const { chat, publicData } = services
  // Groserías e insultos: ni el mensaje ni la respuesta se guardan, así el equipo no los ve en el panel.
  if (isAbusive(message.text)) {
    const aggression = (message.warnings ?? 0) >= 1
    const reply = abuseReply(message.warnings ?? 0)
    return { conversationId: '', status: 'open', messages: [], assistantReplies: [reply], duplicate: false, transient: { reply, aggression } }
  }
  // El saludo que vio el cliente (donde Teca pide su nombre) se guarda primero, para que la respuesta se entienda en contexto.
  if (message.greeted && (await chat.messagesAfter(message.channel, message.ref, 0)) === null) {
    await chat.record({ channel: message.channel, ref: message.ref, role: 'assistant', body: chatGreeting })
  }
  const recorded = await chat.record({
    channel: message.channel,
    ref: message.ref,
    role: 'customer',
    body: message.text,
    contactName: message.contactName,
    contactPhone: message.contactPhone,
    externalId: message.externalId,
  })

  const result: TurnResult = {
    conversationId: recorded.conversationId,
    status: recorded.status,
    messages: [{ id: recorded.messageId, role: 'customer', body: message.text, createdAt: now() }],
    assistantReplies: [],
    duplicate: recorded.duplicate,
  }
  // Reintento del proveedor: ya se respondió la primera vez.
  if (recorded.duplicate) return result

  // El nombre que dio el cliente identifica la conversación en el panel.
  let contactName: string | undefined
  const reply = async (body: string) => {
    const saved = await chat.record({ channel: message.channel, ref: message.ref, role: 'assistant', body, contactName })
    result.messages.push({ id: saved.messageId, role: 'assistant', body, createdAt: now() })
    result.assistantReplies.push(body)
  }
  const handoff = async (reason: string) => {
    await chat.handoff(recorded.conversationId, reason)
    result.status = 'needs_human'
  }
  // Pedir una persona o reclamar se anota siempre, aunque el modelo no lo haga; el asistente igual responde.
  if (wantsHuman(message.text)) await handoff('El cliente pidió una persona o presentó un reclamo.')

  try {
    const [catalog, history, info] = await Promise.all([
      publicData.listCatalog(),
      chat.history(recorded.conversationId, HISTORY_LIMIT),
      chat.info(recorded.conversationId),
    ])
    contactName = nameFromGreeting(history) ?? customerName(history)
    const turn = await runAssistant({
      model: services.modelFor(services.env, catalog, message.limitKey ?? message.ref),
      catalog,
      history,
      hasQuote: info?.quoteId != null,
      hasOrder: historyHasOrder(history),
      submitQuote: (request) =>
        publicData.submitQuote(request, message.channel),
      submitOrder: (request) => publicData.submitOrder(request, message.channel),
    })
    await reply(turn.reply)
    if (turn.quote) await chat.linkQuote(recorded.conversationId, turn.quote.quoteId)
    if (turn.order) await chat.linkOrder(recorded.conversationId, turn.order.orderId)
    if (turn.handoffReason && result.status !== 'needs_human') await handoff(turn.handoffReason)
  } catch (err) {
    // Nunca dejar al cliente sin respuesta: se disculpa, se anota para el equipo y puede reintentar.
    console.error(`[chat] ${(err as Error).message}`)
    await reply('Tuve un problema para responderte en este momento. Dejé tu consulta anotada para el equipo; intenta escribirme de nuevo en un momento o escribe «quiero hacer un pedido».')
    if (result.status !== 'needs_human') await handoff('Falló el asistente al responder.')
  }
  return result
}
