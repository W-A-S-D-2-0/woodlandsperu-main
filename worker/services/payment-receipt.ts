/**
 * Lectura de la captura de pago. Una constancia de Yape o de Plin (desde la app de Yape o desde un banco, como la de
 * Interbank) muestra el monto, la fecha, el número de operación y, parcialmente, el celular de destino. Una constancia de
 * depósito o transferencia bancaria (BCP, Interbank, BBVA…) muestra el monto, el número de operación y, parcialmente, la
 * cuenta de destino («**** 9024»). Aquí se
 * decide si la captura sirve para el pedido; la lectura de la imagen la hace la IA (ver integrations/receipt-reader).
 */

export interface ReceiptReading {
  /** ¿Es una constancia de pago de Yape, de Plin o de un depósito o transferencia bancaria? */
  isReceipt: boolean
  /** `bank`: depósito o transferencia a una cuenta (no a un celular). */
  app: 'yape' | 'plin' | 'bank' | 'other'
  /** Banco desde donde se hizo el depósito o la transferencia; null si no es bancaria o no se reconoce. */
  bank: BankKey | null
  /** Últimas 4 cifras visibles de la cuenta de destino (depósitos y transferencias). */
  accountTail: string | null
  amount: number | null
  /** Últimos dígitos visibles del celular de destino («938» en «*** *** 938»). */
  recipientTail: string | null
  operationCode: string | null
  /** Mensaje o concepto que escribió el pagador junto al pago. */
  message: string | null
}

/** Bancos que se reconocen en las constancias. El número de operación se guarda junto con el banco: cada banco numera aparte. */
export const BANK_KEYS = ['bcp', 'interbank', 'bbva', 'scotiabank', 'banco'] as const
export type BankKey = (typeof BANK_KEYS)[number]

export type ReceiptVerdict = 'ok' | 'not_receipt' | 'unreadable' | 'wrong_amount' | 'wrong_recipient' | 'no_operation' | 'wrong_message'

/** Lee el JSON que devuelve la IA; null si no se puede entender. */
export function parseReceiptReading(text: string): ReceiptReading | null {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) return null
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(json) as Record<string, unknown>
  } catch {
    return null
  }
  const app = raw.app === 'yape' || raw.app === 'plin' || raw.app === 'bank' ? raw.app : 'other'
  const bankName = typeof raw.bank === 'string' ? raw.bank.toLowerCase().replace(/[^a-z]/g, '') : ''
  const bank: BankKey | null = app !== 'bank' ? null : ((BANK_KEYS as readonly string[]).includes(bankName) ? (bankName as BankKey) : 'banco')
  const accountTail = typeof raw.account_tail === 'string' ? raw.account_tail.replace(/D/g, '').slice(-4) : ''
  const amount = typeof raw.amount === 'number' ? raw.amount : typeof raw.amount === 'string' ? Number(raw.amount.replace(/[^\d.]/g, '')) : NaN
  const tail = typeof raw.recipient_tail === 'string' ? raw.recipient_tail.replace(/\D/g, '').slice(-3) : ''
  const code = typeof raw.operation_code === 'string' ? raw.operation_code.replace(/\s+/g, '').slice(0, 40) : ''
  return {
    isReceipt: raw.is_receipt === true && app !== 'other',
    app,
    bank,
    accountTail: app === 'bank' && accountTail.length === 4 ? accountTail : null,
    amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null,
    recipientTail: tail.length === 3 ? tail : null,
    operationCode: code || null,
    message: typeof raw.message === 'string' && raw.message.trim() ? raw.message.trim().slice(0, 200) : null,
  }
}

/** ¿El mensaje del pago nombra el pedido? Acepta «PED-000123», «ped000123» o solo «000123». */
export function mentionsOrder(message: string | null, orderCode: string): boolean {
  if (!message) return false
  const compact = message.toLowerCase().replace(/[^a-z0-9]/g, '')
  const digits = orderCode.replace(/\D/g, '')
  return digits.length >= 4 && compact.includes(digits)
}

/**
 * ¿La captura corresponde al pedido? Debe ser una constancia con el monto exacto del pedido y un número de operación
 * legible (así no se reutiliza).
 * - Yape o Plin: el número del pedido debe ir en el mensaje del pago y, si se alcanza a leer el destino, debe terminar en
 *   las mismas 3 cifras que el celular del negocio.
 * - Depósito o transferencia: si se alcanza a leer la cuenta de destino, debe terminar como una cuenta (o CCI) de
 *   Woodland. El concepto no se exige: muchas constancias bancarias (como la del BCP) no lo muestran.
 */
export function judgeReceipt(
  reading: ReceiptReading,
  expected: { total: number; businessNumber: string | null; orderCode: string; accountTails?: readonly string[] },
): ReceiptVerdict {
  if (!reading.isReceipt) return 'not_receipt'
  if (reading.amount === null) return 'unreadable'
  if (Math.abs(reading.amount - expected.total) > 0.009) return 'wrong_amount'
  if (reading.app === 'bank') {
    const tails = expected.accountTails ?? []
    if (tails.length === 0) return 'not_receipt'
    if (reading.accountTail && !tails.includes(reading.accountTail)) return 'wrong_recipient'
    if (!reading.operationCode) return 'no_operation'
    return 'ok'
  }
  const businessTail = expected.businessNumber?.replace(/\D/g, '').slice(-3)
  if (reading.recipientTail && businessTail && reading.recipientTail !== businessTail) return 'wrong_recipient'
  if (!mentionsOrder(reading.message, expected.orderCode)) return 'wrong_message'
  if (!reading.operationCode) return 'no_operation'
  return 'ok'
}
