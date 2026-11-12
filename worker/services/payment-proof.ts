import type { ChatMessage, ChatStatus } from '../../shared/api/chat'
import type { ChatChannel, ChatData, PaymentProvider, PaymentTarget, ProofImage } from '../data/chat-data'
import type { ReceiptReader } from '../integrations/receipt-reader'
import { bankAccounts, bankAccountTails, PROOF_BUTTON_LABEL, yapePlin } from '../../src/content/payment'
import { judgeReceipt, type ReceiptReading, type ReceiptVerdict } from './payment-receipt'

/** Tamaño máximo de la captura. Una captura de pantalla de celular pesa mucho menos. */
export const PROOF_MAX_BYTES = 5 * 1024 * 1024

/** Reconoce JPEG, PNG y WebP por sus primeros bytes (el tipo que declara el navegador no se toma por cierto). */
export function sniffImage(bytes: Uint8Array): Pick<ProofImage, 'contentType' | 'ext'> | null {
  if (bytes.length < 12) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { contentType: 'image/jpeg', ext: 'jpg' }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { contentType: 'image/png', ext: 'png' }
  const tag = (from: number) => String.fromCharCode(...bytes.slice(from, from + 4))
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') return { contentType: 'image/webp', ext: 'webp' }
  return null
}

const money = (value: number) => `S/ ${value.toFixed(2)}`
const now = () => new Date().toISOString()

/** Qué le dice Teca al cliente cuando la captura no sirve para el pedido. Siempre lleva el código y el botón para reintentar. */
function rejectionText(verdict: Exclude<ReceiptVerdict, 'ok'>, target: PaymentTarget, reading: ReceiptReading): string {
  const retry = `Toca «${PROOF_BUTTON_LABEL}» (el clip junto al mensaje) para subir la captura correcta de tu pedido ${target.code}.`
  switch (verdict) {
    case 'not_receipt':
      return `No pude reconocer esa imagen como una constancia de pago. Sube la captura que te muestra la app de Yape, Plin o tu banco después de pagar, con el monto y el número de operación.

${retry}`
    case 'unreadable':
      return `Reconocí tu constancia, pero no pude leer el monto. Sube una captura completa y nítida.

${retry}`
    case 'wrong_amount':
      return `La captura muestra ${money(reading.amount ?? 0)}, pero tu pedido ${target.code} es de ${money(target.total)}. Revisa el monto y vuelve a subir la captura correcta. Si pagaste otro monto, ya avisé al equipo para que lo revise.

${retry}`
    case 'no_operation':
      return `Reconocí tu constancia, pero no pude leer el número de operación. Sube una captura completa, donde se vea el número de operación.

${retry}`
    case 'wrong_message':
      return `En tu constancia el mensaje del pago no tiene el número de tu pedido (${target.code}), y así no puedo confirmarla sola. Ya avisé al equipo para que la revise; no necesitas pagar de nuevo. Si tienes otra captura donde el mensaje diga ${target.code}, súbela.

${retry}`
    case 'wrong_recipient':
      return reading.app === 'bank'
        ? `La transferencia de la captura no parece ir a la cuenta de Woodland (${bankAccounts.map((a) => `${a.bank} ${a.number}`).join(', ')}). Revisa la cuenta de destino y vuelve a subir la captura correcta. Ya avisé al equipo para que lo revise.

${retry}`
        : `El pago de la captura no parece ir al número de Woodland (${yapePlin.number?.trim() ?? ''}). Revisa el destino y vuelve a subir la captura correcta. Ya avisé al equipo para que lo revise.

${retry}`
  }
}

/** Lo que se le anota al equipo cuando la captura no coincide con el pedido. */
const HANDOFF_REASON = {
  wrong_amount: (target: PaymentTarget, reading: ReceiptReading) => `monto ${money(reading.amount ?? 0)} en vez de ${money(target.total)}`,
  wrong_recipient: (_target: PaymentTarget, reading: ReceiptReading) => (reading.app === 'bank' ? `cuenta de destino terminada en ${reading.accountTail ?? '?'}, distinta a la de Woodland` : 'destino distinto al número de Woodland'),
  wrong_message: (target: PaymentTarget, reading: ReceiptReading) => `el mensaje del pago (${reading.message ?? 'vacío'}) no nombra el pedido ${target.code}`,
}

/** Cómo se muestra el medio de pago al cliente y al equipo. */
export function methodLabel(provider: PaymentProvider): string {
  const banks: Record<string, string> = { bcp: 'BCP', interbank: 'Interbank', bbva: 'BBVA', scotiabank: 'Scotiabank' }
  if (provider === 'yape') return 'Yape'
  if (provider === 'plin') return 'Plin'
  return banks[provider] ? `depósito o transferencia desde ${banks[provider]}` : 'depósito o transferencia bancaria'
}

export interface ProofResult {
  status: ChatStatus
  messages: ChatMessage[]
}

/**
 * Procesa la captura del pago que sube el cliente: la guarda, deja el pago por verificar en el panel,
 * y le responde en el chat. No depende de la IA. Nunca promete algo que no pasó: si no hay un pedido esperando
 * pago, lo dice.
 */
export async function handlePaymentProof(
  /** `read`: lector de capturas (IA). Sin él, o si no logra leer la imagen, el pago no se acepta: se pide reintentar. */
  services: { chat: ChatData; read: ReceiptReader | null },
  input: { channel: ChatChannel; ref: string; image: ProofImage },
): Promise<ProofResult> {
  const { chat } = services
  // La imagen se guarda solo si hay un pedido esperando pago: sin ese pedido (o con el pago ya recibido) cualquiera podría llenar el
  // almacenamiento con imágenes. Cuando se guarda, queda en el mensaje: el cliente la ve en su chat y la administración en Conversaciones.
  const target = await chat.findPaymentTarget(input.channel, input.ref)
  const payable = target !== null && target.paymentStatus !== 'paid' && target.paymentStatus !== 'pending'
  const proofPath = payable ? await chat.storeProof(input.image, `chat/${input.ref.slice(0, 16)}`) : null
  const sent = await chat.record({ channel: input.channel, ref: input.ref, role: 'customer', body: '📎 Subí la captura de mi pago.', ...(proofPath ? { attachmentPath: proofPath } : {}) })
  const result: ProofResult = {
    status: sent.status,
    messages: [{ id: sent.messageId, role: 'customer', body: '📎 Subí la captura de mi pago.', createdAt: now(), ...(proofPath ? { attachment: true } : {}) }],
  }
  const reply = async (body: string) => {
    const saved = await chat.record({ channel: input.channel, ref: input.ref, role: 'assistant', body })
    result.messages.push({ id: saved.messageId, role: 'assistant', body, createdAt: now() })
  }

  if (!target) {
    await reply('Todavía no tengo un pedido tuyo pendiente de pago. Cuando hagas tu pedido aquí en el chat, te paso los datos de pago (Yape, Plin o depósito) y ahí subes la captura. Escribe «quiero hacer un pedido» para empezar.')
    return result
  }
  if (target.paymentStatus === 'paid') {
    await reply(`Tu pedido ${target.code} ya figura como pagado. ¡Gracias! Te avisamos cuando esté listo.`)
    return result
  }
  if (target.paymentStatus === 'pending') {
    await reply(`Ya tenemos la captura del pago de tu pedido ${target.code}. El equipo está verificando el pago y te confirma por aquí; no necesitas pagar de nuevo.`)
    return result
  }

  // El pago solo se acepta si la captura es una constancia (Yape, Plin o depósito/transferencia) que pasa todas las revisiones: monto exacto,
  // número del pedido en el mensaje del pago y número de operación sin usar. Si no se puede revisar, no se acepta.
  const reading = services.read ? await services.read(input.image) : null
  if (!reading) {
    await reply(`No pude revisar tu captura en este momento. Inténtalo de nuevo en un minuto; si el problema sigue, el equipo te ayuda con tu pedido ${target.code}.\n\nToca «${PROOF_BUTTON_LABEL}» (el clip junto al mensaje) para subirla otra vez.`)
    return result
  }
  const verdict = judgeReceipt(reading, { total: target.total, businessNumber: yapePlin.number, orderCode: target.code, accountTails: bankAccountTails() })
  if (verdict !== 'ok') {
    await reply(rejectionText(verdict, target, reading))
    // Si la constancia es de un pago real pero no coincide, el equipo lo ve en el panel.
    if (verdict === 'wrong_amount' || verdict === 'wrong_recipient' || verdict === 'wrong_message') {
      await chat.handoff(target.conversationId, `Captura de pago del pedido ${target.code} no coincide: ${HANDOFF_REASON[verdict](target, reading)}.`)
      result.status = 'needs_human'
    }
    return result
  }
  // La misma constancia no sirve para dos pedidos.
  const operation = { provider: (reading.app === 'bank' ? reading.bank ?? 'banco' : reading.app) as PaymentProvider, code: reading.operationCode! }
  const how = methodLabel(operation.provider)
  const where = reading.app === 'bank' ? 'la cuenta del banco' : 'la app de Yape o Plin'
  if (await chat.operationUsed(operation.provider, operation.code)) {
    await reply(`Esa constancia de pago ya se usó en otro pedido. Sube la captura del pago de tu pedido ${target.code}.\n\nToca «${PROOF_BUTTON_LABEL}» (el clip junto al mensaje) para intentarlo de nuevo.`)
    await chat.handoff(target.conversationId, `Pedido ${target.code}: la captura repite un número de operación ya usado (${operation.provider} ${operation.code}).`)
    result.status = 'needs_human'
    return result
  }

  try {
    // La captura no prueba que el dinero llegó (puede estar editada): el pago queda por verificar y la administración lo
    // aprueba en el panel después de revisar la app de Yape o Plin, o la cuenta del banco. Recién entonces el pedido pasa a producción.
    const saved = await chat.recordPayment({ orderId: target.orderId, conversationId: target.conversationId, proofPath: proofPath!, operation })
    await reply(`¡Gracias! Recibí la constancia de tu pago de ${money(target.total)} (${how}) para el pedido ${saved.code}. El equipo verifica el pago en ${where} y te confirma por aquí; apenas se confirme, tu pedido pasa a producción.`)
    await chat.handoff(target.conversationId, `Pedido ${saved.code}: verificar en ${where} el pago de ${money(target.total)} (${how}, operación ${operation.code}) y aprobarlo o rechazarlo en el panel.`)
    result.status = 'needs_human'
  } catch (err) {
    console.error(`[pago] ${(err as Error).message}`)
    await reply('Recibí tu captura, pero tuve un problema para registrar el pago en este momento. Ya dejé el aviso al equipo para que lo revise; no necesitas pagar de nuevo.')
    await chat.handoff(target.conversationId, `No se pudo registrar el pago del pedido ${target.code}: revisar la captura.`)
    result.status = 'needs_human'
  }
  return result
}
