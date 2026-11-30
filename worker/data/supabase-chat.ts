import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { ChatMessage, ChatRole, ChatStatus } from '../../shared/api/chat'
import { readSupabaseConfig } from '../auth/supabase-auth'
import { ChatDataError, type ChatData, type ChatDataFactory } from './chat-data'

/** Bucket privado de las capturas de pago (lo crea la migración del pago por Yape). */
export const PROOF_BUCKET = 'payment-proofs'

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const

interface MessageRow {
  id: number
  role: ChatRole
  body: string
  created_at: string
  attachment_path?: string | null
}

/** Los errores lanzados a propósito por las funciones traen mensajes en español aptos para el cliente. */
function rethrow(error: { code?: string; message: string }): never {
  if (error.code === '54000') throw new ChatDataError('rate_limited', error.message)
  if (error.code === '22023' || error.code === 'P0002' || error.code === '23505') throw new ChatDataError('invalid_request', error.message)
  throw new Error(`chat: ${error.code ?? 'error'}`)
}

export const toChatMessage = (row: MessageRow): ChatMessage => ({
  id: row.id,
  role: row.role,
  body: row.body,
  createdAt: row.created_at,
  ...(row.attachment_path ? { attachment: true } : {}),
})

/** Conversaciones con la clave de servicio: las funciones de registro solo las acepta el backend. */
export const createSupabaseChatData: ChatDataFactory = (env) => {
  const config = readSupabaseConfig(env)
  const secretKey = env.SUPABASE_SECRET_KEY?.trim()
  if (!config || !secretKey) return null
  const db = (): SupabaseClient => createClient(config.url, secretKey, clientOptions)

  const provider: ChatData = {
    async record(input) {
      const { data, error } = await db().rpc('record_conversation_message', {
        p_request: {
          channel: input.channel,
          external_ref: input.ref,
          role: input.role,
          body: input.body,
          contact_name: input.contactName ?? null,
          contact_phone: input.contactPhone ?? null,
          external_id: input.externalId ?? null,
          attachment_path: input.attachmentPath ?? null,
        },
      })
      if (error) rethrow(error)
      const r = data as { conversation_id: string; message_id: number; status: ChatStatus; duplicate: boolean }
      return { conversationId: r.conversation_id, messageId: r.message_id, status: r.status, duplicate: r.duplicate }
    },

    async history(conversationId, limit) {
      const { data, error } = await db()
        .from('conversation_messages')
        .select('role, body')
        .eq('conversation_id', conversationId)
        .in('role', ['customer', 'assistant', 'staff'])
        .order('id', { ascending: false })
        .limit(limit)
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      return (data as { role: 'customer' | 'assistant' | 'staff'; body: string }[]).reverse()
    },

    async info(conversationId) {
      const { data, error } = await db()
        .from('conversations')
        .select('id, channel, status, quote_id, contact_phone')
        .eq('id', conversationId)
        .maybeSingle()
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      if (!data) return null
      return { id: data.id, channel: data.channel, status: data.status, quoteId: data.quote_id, contactPhone: data.contact_phone }
    },

    async handoff(conversationId, reason) {
      const { error } = await db().rpc('request_handoff', { p_conversation_id: conversationId, p_reason: reason })
      if (error) rethrow(error)
    },

    async linkQuote(conversationId, quoteId) {
      const { error } = await db().rpc('link_conversation_quote', { p_conversation_id: conversationId, p_quote_id: quoteId })
      if (error) rethrow(error)
    },

    async linkOrder(conversationId, orderId) {
      const { error } = await db().rpc('link_conversation_order', { p_conversation_id: conversationId, p_order_id: orderId })
      if (error) rethrow(error)
    },

    async findPaymentTarget(channel, ref) {
      // El pedido sale de conversations.order_id, que fija el backend al crearlo. Nunca del texto de los mensajes: el
      // asistente repite lo que escribe el cliente (texto a grabar, dirección) y ahí podría ir el código de otro pedido.
      const { data: conversation, error } = await db().from('conversations').select('id, order_id').eq('channel', channel).eq('external_ref', ref).maybeSingle()
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      if (!conversation?.order_id) return null
      const { data: order, error: orderError } = await db().from('orders').select('id, code, total, status, payment_status').eq('id', conversation.order_id).maybeSingle()
      if (orderError) throw new Error(`chat: ${orderError.code ?? 'error'}`)
      if (!order) return null
      return { conversationId: conversation.id, orderId: order.id, code: order.code, total: Number(order.total), status: order.status, paymentStatus: order.payment_status }
    },

    async ordersOf(channel, refs) {
      if (refs.length === 0) return []
      // Igual que el pago: el pedido sale de conversations.order_id (lo fija el backend), nunca del texto de los mensajes.
      const { data: conversations, error } = await db().from('conversations').select('order_id').eq('channel', channel).in('external_ref', [...refs]).not('order_id', 'is', null)
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      const ids = [...new Set((conversations as { order_id: string }[]).map((c) => c.order_id))]
      if (ids.length === 0) return []
      const { data: orders, error: orderError } = await db().from('orders').select('code, status, payment_status, total, created_at, items:order_items ( description, quantity, line_total, sort_order )').in('id', ids).order('created_at', { ascending: false })
      if (orderError) throw new Error(`chat: ${orderError.code ?? 'error'}`)
      return (orders as { code: string; status: string; payment_status: string; total: number | string; created_at: string; items: { description: string; quantity: number; line_total: number | string; sort_order: number }[] | null }[]).map((o) => ({
        code: o.code,
        status: o.status,
        paymentStatus: o.payment_status,
        total: Number(o.total),
        createdAt: o.created_at,
        items: [...(o.items ?? [])].sort((x, y) => x.sort_order - y.sort_order).map((i) => ({ description: i.description, quantity: i.quantity, lineTotal: Number(i.line_total) })),
      }))
    },

    async operationUsed(provider, code) {
      const { data, error } = await db().from('order_payments').select('id').eq('provider', provider).eq('operation_code', code).limit(1)
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      return (data as unknown[]).length > 0
    },

    async storeProof(image, folder) {
      const path = `${folder}/${Date.now()}.${image.ext}`
      const upload = await db().storage.from(PROOF_BUCKET).upload(path, image.bytes, { contentType: image.contentType, upsert: false })
      if (upload.error) throw new Error('chat: no se pudo guardar la captura')
      return path
    },

    async readAttachment({ messageId, channel, ref }) {
      const { data, error } = await db()
        .from('conversation_messages')
        .select('attachment_path, conversation:conversations!inner ( channel, external_ref )')
        .eq('id', messageId)
        .maybeSingle()
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      const row = data as { attachment_path: string | null; conversation: { channel: string; external_ref: string } } | null
      if (!row?.attachment_path || row.conversation.channel !== channel || row.conversation.external_ref !== ref) return null
      const file = await db().storage.from(PROOF_BUCKET).download(row.attachment_path)
      if (file.error || !file.data) return null
      return { bytes: new Uint8Array(await file.data.arrayBuffer()), contentType: file.data.type || 'image/jpeg' }
    },

    async bookAppointment({ ref, name, phone, startsAt }) {
      const { data, error } = await db().rpc('create_appointment', {
        p_request: { external_ref: ref, customer_name: name, contact_phone: phone, starts_at: startsAt },
      })
      if (error) rethrow(error)
      const r = data as { id: string; starts_at: string }
      return { id: r.id, startsAt: r.starts_at }
    },

    async takenAppointmentSlots(from, to) {
      const { data, error } = await db().rpc('taken_appointment_slots', { p_from: from, p_to: to })
      if (error) rethrow(error)
      return (data as string[] | null) ?? []
    },

    async recordPayment({ orderId, conversationId, proofPath, operation }) {
      const path = proofPath
      const { data, error } = await db().rpc('record_chat_payment', {
        p_order_id: orderId,
        p_proof_path: path,
        p_conversation_id: conversationId,
        ...(operation ? { p_provider: operation.provider, p_operation_code: operation.code } : {}),
      })
      if (error) rethrow(error)
      const r = data as { code: string; status: string; payment_status: string; already_paid: boolean }
      return { code: r.code, status: r.status, paymentStatus: r.payment_status, alreadyPaid: r.already_paid }
    },

    async messagesAfter(channel, ref, afterId) {
      const { data: conversation, error } = await db()
        .from('conversations')
        .select('id, status')
        .eq('channel', channel)
        .eq('external_ref', ref)
        .maybeSingle()
      if (error) throw new Error(`chat: ${error.code ?? 'error'}`)
      if (!conversation) return null
      const { data, error: messagesError } = await db()
        .from('conversation_messages')
        .select('id, role, body, created_at, attachment_path')
        .eq('conversation_id', conversation.id)
        .gt('id', afterId)
        .order('id')
        .limit(100)
      if (messagesError) throw new Error(`chat: ${messagesError.code ?? 'error'}`)
      return { status: conversation.status as ChatStatus, messages: (data as MessageRow[]).map(toChatMessage) }
    },
  }
  return provider
}
