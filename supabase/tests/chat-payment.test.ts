import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { anon, as, createTestDb, service, user } from './support/test-db'

/** Pago por Yape desde el chat: la captura deja el pago por verificar y la administración lo aprueba o rechaza. Datos ficticios. */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
  await as(db, service, () => db.query(`select public.apply_inventory_movement($1, 'production_in', 100)`, [ids.variantStock]), { commit: true })
}, 60_000)

let counter = 0
const newOrder = async (quantity = 2, confirm = true) => {
  counter += 1
  const payload = {
    channel: 'web_chat',
    customer: { type: 'individual', full_name: 'Cliente chat', email: `chat${counter}@test.local`, phone: '987654321' },
    items: [{ variant_id: ids.variantStock, quantity }],
    shipping_address: 'Jr. Prueba 123, Tarapoto',
    customer_confirmed: true,
    confirm,
  }
  return as(db, service, async () => (await db.query<{ id: string }>('select public.create_direct_order($1) as id', [JSON.stringify(payload)])).rows[0]!.id, { commit: true })
}

const pay = (orderId: string, path: string | null = 'PED/captura.jpg') =>
  as(db, service, async () => (await db.query<{ r: Record<string, unknown> }>('select public.record_chat_payment($1, $2) as r', [orderId, path])).rows[0]!.r, { commit: true })

const order = async (id: string) =>
  (await as(db, service, () => db.query<Record<string, unknown>>('select * from public.orders where id = $1', [id]))).rows[0]!

const payWith = (orderId: string, provider: string, code: string) =>
  as(db, service, async () => (await db.query<{ r: Record<string, unknown> }>('select public.record_chat_payment($1, $2, null, $3, $4) as r', [orderId, 'PED/captura.jpg', code, provider])).rows[0]!.r, { commit: true })

const review = (orderId: string, approved: boolean, actor = user(ids.admin)) =>
  as(db, actor, async () => (await db.query<{ r: Record<string, unknown> }>('select public.review_chat_payment($1, $2) as r', [orderId, approved])).rows[0]!.r, { commit: true })

/** Conversación del chat con su pedido ya guardado (link_conversation_order). */
const conversationFor = async (orderId: string | null) => {
  counter += 1
  return as(
    db,
    service,
    async () => {
      const { rows } = await db.query<{ r: { conversation_id: string } }>('select public.record_conversation_message($1) as r', [
        JSON.stringify({ channel: 'web_chat', external_ref: `ref-pago-${counter}`, role: 'customer', body: 'hola' }),
      ])
      const id = rows[0]!.r.conversation_id
      if (orderId) await db.query('select public.link_conversation_order($1, $2)', [id, orderId])
      return id
    },
    { commit: true },
  )
}

describe('record_chat_payment', () => {
  it('guarda el número de operación y no deja usar la misma constancia en otro pedido', async () => {
    const first = await newOrder()
    const second = await newOrder()
    await payWith(first, 'plin', '90000001')
    const saved = (await as(db, service, () => db.query<Record<string, unknown>>('select provider, operation_code from public.order_payments where order_id = $1', [first]))).rows[0]
    expect(saved).toEqual({ provider: 'plin', operation_code: '90000001' })

    await expect(payWith(second, 'plin', '90000001')).rejects.toThrow(/ya se usó en otro pedido/)
    expect((await order(second)).payment_status).toBe('unpaid')
    // El mismo número en otro medio de pago (Yape) no es la misma constancia.
    await expect(payWith(second, 'yape', '90000001')).resolves.toMatchObject({ payment_status: 'pending' })
  })

  it('un depósito o transferencia queda como depósito, por verificar, y su operación no se repite en el mismo banco', async () => {
    const first = await newOrder()
    const second = await newOrder()
    await expect(payWith(first, 'bcp', '06094587')).resolves.toMatchObject({ payment_status: 'pending' })
    const saved = (await as(db, service, () => db.query<Record<string, unknown>>('select method, provider, operation_code from public.order_payments where order_id = $1', [first]))).rows[0]
    expect(saved).toEqual({ method: 'deposito', provider: 'bcp', operation_code: '06094587' })
    expect(String((await order(first)).internal_notes)).toMatch(/depósito o transferencia/)

    await expect(payWith(second, 'bcp', '06094587')).rejects.toThrow(/ya se usó en otro pedido/)
    await expect(payWith(second, 'bbva', '06094587')).resolves.toMatchObject({ payment_status: 'pending' })
  })

  it('la captura deja el pago por verificar: no lo marca pagado ni lo pasa a producción', async () => {
    const id = await newOrder()
    expect((await order(id)).status).toBe('confirmed')

    const result = await pay(id)
    expect(result).toMatchObject({ status: 'confirmed', payment_status: 'pending', already_paid: false })

    const o = await order(id)
    expect(o).toMatchObject({ status: 'confirmed', payment_status: 'pending' })
    expect(String(o.internal_notes)).toContain('verificar en la app')

    const rows = (await as(db, service, () => db.query<Record<string, unknown>>('select * from public.order_payments where order_id = $1', [id]))).rows
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ method: 'yape', proof_path: 'PED/captura.jpg' })
    expect(Number(rows[0]!.amount)).toBe(Number(o.total))
  })

  it('una segunda captura no duplica el pago', async () => {
    const id = await newOrder()
    await pay(id)
    expect(await pay(id)).toMatchObject({ already_paid: true, payment_status: 'pending' })
    const n = (await as(db, service, () => db.query<{ n: number }>('select count(*)::int as n from public.order_payments where order_id = $1', [id]))).rows[0]!.n
    expect(n).toBe(1)
  })

  it('solo vale para el pedido guardado en la conversación', async () => {
    const mine = await newOrder()
    const other = await newOrder()
    const conversation = await conversationFor(mine)
    const payFrom = (orderId: string, conversationId: string) =>
      as(db, service, async () => (await db.query<{ r: Record<string, unknown> }>('select public.record_chat_payment($1, $2, $3) as r', [orderId, 'PED/captura.jpg', conversationId])).rows[0]!.r, { commit: true })

    await expect(payFrom(other, conversation)).rejects.toThrow(/no es de esta conversación/)
    expect((await order(other)).payment_status).toBe('unpaid')
    await expect(payFrom(mine, conversation)).resolves.toMatchObject({ payment_status: 'pending' })
    // Sin pedido guardado, la conversación no puede pagar ninguno.
    await expect(payFrom(other, await conversationFor(null))).rejects.toThrow(/no es de esta conversación/)
  })

  it('un pedido cancelado no se puede pagar', async () => {
    const id = await newOrder()
    await as(db, service, () => db.query(`select public.cancel_order($1, 'prueba')`, [id]), { commit: true })
    await expect(pay(id)).rejects.toThrow(/cancelado/)
  })

  it('solo el backend puede registrar el pago o guardar el pedido de la conversación', async () => {
    const id = await newOrder()
    await expect(as(db, anon, () => db.query('select public.record_chat_payment($1, null)', [id]))).rejects.toThrow(/permission denied/)
    await expect(as(db, user(ids.admin), () => db.query('select public.record_chat_payment($1, null)', [id]))).rejects.toThrow(/permission denied/)
    const conversation = await conversationFor(null)
    await expect(as(db, anon, () => db.query('select public.link_conversation_order($1, $2)', [conversation, id]))).rejects.toThrow(/permission denied/)
    await expect(as(db, user(ids.admin), () => db.query('select public.link_conversation_order($1, $2)', [conversation, id]))).rejects.toThrow(/permission denied/)
  })
})

describe('review_chat_payment', () => {
  it('al aprobar, el pedido queda pagado y en producción', async () => {
    const id = await newOrder()
    await pay(id)
    expect(await review(id, true)).toMatchObject({ status: 'in_production', payment_status: 'paid' })
    expect(await order(id)).toMatchObject({ status: 'in_production', payment_status: 'paid' })
  })

  it('un pedido sin confirmar se confirma al aprobar el pago', async () => {
    const id = await newOrder(1, false)
    await pay(id)
    expect((await order(id)).status).toBe('pending_confirmation')
    expect(await review(id, true)).toMatchObject({ status: 'in_production', payment_status: 'paid' })
  })

  it('sin stock suficiente lo aprobado se fabrica a pedido y entra a producción', async () => {
    const id = await newOrder(500, false)
    await pay(id)
    expect(await review(id, true)).toMatchObject({ status: 'in_production', payment_status: 'paid' })
    const [item] = await as(db, service, async () => (await db.query<{ fulfillment_type: string }>('select fulfillment_type from public.order_items where order_id = $1', [id])).rows)
    expect(item!.fulfillment_type).toBe('made_to_order')
  })

  it('al rechazar, el pago queda fallido, el pedido no avanza y el cliente puede subir otra captura', async () => {
    const id = await newOrder()
    await pay(id)
    expect(await review(id, false)).toMatchObject({ status: 'confirmed', payment_status: 'failed' })
    expect(await pay(id, 'PED/otra.jpg')).toMatchObject({ payment_status: 'pending', already_paid: false })
  })

  it('solo hay algo que revisar si el pago está por verificar', async () => {
    const id = await newOrder()
    await expect(review(id, true)).rejects.toThrow(/no tiene un pago por verificar/)
  })

  it('no se aprueba el pago de un pedido que se canceló mientras se verificaba', async () => {
    const id = await newOrder()
    await pay(id)
    await as(db, service, () => db.query(`select public.cancel_order($1, 'prueba')`, [id]), { commit: true })
    await expect(review(id, true)).rejects.toThrow(/está cancelado/)
    expect((await order(id)).payment_status).toBe('pending')
  })

  it('solo la administración aprueba o rechaza', async () => {
    const id = await newOrder()
    await pay(id)
    await expect(review(id, true, user(ids.workshop))).rejects.toThrow()
    await expect(review(id, true, anon)).rejects.toThrow(/permission denied/)
    expect((await order(id)).payment_status).toBe('pending')
  })
})

describe('mark_order_paid', () => {
  const markPaid = (orderId: string, actor = user(ids.admin)) =>
    as(db, actor, async () => (await db.query<{ r: Record<string, unknown> }>('select public.mark_order_paid($1) as r', [orderId])).rows[0]!.r, { commit: true })

  it('una venta directa sin pagar queda pagada y el pedido no cambia de paso', async () => {
    const id = await newOrder()
    expect(await markPaid(id)).toMatchObject({ status: 'confirmed', payment_status: 'paid' })
    expect(await order(id)).toMatchObject({ status: 'confirmed', payment_status: 'paid' })
    await expect(markPaid(id)).rejects.toThrow(/no está pendiente de pago/)
  })

  it('un pago rechazado se puede marcar pagado; uno por verificar se revisa con su captura', async () => {
    const id = await newOrder()
    await pay(id)
    await expect(markPaid(id)).rejects.toThrow(/no está pendiente de pago/)
    await review(id, false)
    expect(await markPaid(id)).toMatchObject({ payment_status: 'paid' })
  })

  it('no se marca pagado un pedido cancelado ni lo hace el taller', async () => {
    const id = await newOrder()
    await expect(markPaid(id, user(ids.workshop))).rejects.toThrow()
    await expect(markPaid(id, anon)).rejects.toThrow(/permission denied/)
    await as(db, service, () => db.query(`select public.cancel_order($1, 'prueba')`, [id]), { commit: true })
    await expect(markPaid(id)).rejects.toThrow(/está cancelado/)
    expect((await order(id)).payment_status).toBe('unpaid')
  })
})

describe('order_payments', () => {
  it('el administrador la lee; el visitante no; no se edita', async () => {
    const id = await newOrder()
    await pay(id)
    const admin = await as(db, user(ids.admin), () => db.query('select * from public.order_payments where order_id = $1', [id]))
    expect(admin.rows).toHaveLength(1)
    await expect(as(db, anon, () => db.query('select * from public.order_payments'))).rejects.toThrow(/permission denied/)
    await expect(as(db, service, () => db.query('update public.order_payments set amount = 1'))).rejects.toThrow()
  })
})
