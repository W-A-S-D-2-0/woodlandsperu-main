import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { as, createTestDb, service, user } from './support/test-db'

/** Eliminar un pedido desde el panel. Datos ficticios. */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
  await as(db, service, () => db.query(`select public.apply_inventory_movement($1, 'production_in', 20)`, [ids.variantStock]), { commit: true })
}, 60_000)

let counter = 0
/** Pedido confirmado (con stock apartado), con su captura de pago por verificar y su chat enlazado. */
const orderWithChat = async () => {
  counter += 1
  const payload = {
    channel: 'web_chat',
    customer: { type: 'individual', full_name: 'Cliente de prueba', email: `pedido${counter}@test.local` },
    items: [{ variant_id: ids.variantStock, quantity: 2 }],
    customer_confirmed: true,
    confirm: true,
  }
  return as(
    db,
    service,
    async () => {
      const orderId = (await db.query<{ id: string }>('select public.create_direct_order($1) as id', [JSON.stringify(payload)])).rows[0]!.id
      await db.query(`select public.record_chat_payment($1, 'PED/captura.jpg')`, [orderId])
      const conversationId = (
        await db.query<{ id: string }>(`insert into public.conversations (channel, external_ref, order_id) values ('web_chat', $1, $2) returning id`, [`ref-pedido-${counter}`, orderId])
      ).rows[0]!.id
      return { orderId, conversationId }
    },
    { commit: true },
  )
}

const del = (orderId: string, actor = user(ids.admin)) =>
  as(db, actor, async () => (await db.query<{ r: Record<string, unknown> }>('select public.delete_order($1) as r', [orderId])).rows[0]!.r, { commit: true })

const count = async (sql: string, param: string) => Number((await as(db, service, () => db.query<{ n: string }>(sql, [param]))).rows[0]!.n)

const reserved = async () =>
  (await as(db, service, () => db.query<{ reserved: number }>('select reserved from public.inventory_levels where variant_id = $1', [ids.variantStock]))).rows[0]!.reserved

describe('delete_order', () => {
  it('un pedido activo se cancela (vuelve el stock) y se elimina; el chat y el historial de inventario se quedan', async () => {
    const before = await reserved()
    const { orderId, conversationId } = await orderWithChat()
    expect(await reserved()).toBe(before + 2)

    expect(await del(orderId)).toMatchObject({ code: expect.stringMatching(/^PED-/) })

    expect(await count('select count(*) as n from public.orders where id = $1', orderId)).toBe(0)
    expect(await count('select count(*) as n from public.order_payments where order_id = $1', orderId)).toBe(0)
    expect(await count('select count(*) as n from public.conversations where id = $1 and order_id is null', conversationId)).toBe(1)
    expect(await count(`select count(*) as n from public.inventory_movements where reason like '%' || $1 || '%'`, 'Pedido eliminado desde el panel')).toBeGreaterThan(0)
    expect(await reserved()).toBe(before)
  })

  it('un pedido ya cancelado también se elimina', async () => {
    const { orderId } = await orderWithChat()
    await as(db, service, () => db.query(`select public.cancel_order($1, 'prueba')`, [orderId]), { commit: true })
    await del(orderId)
    expect(await count('select count(*) as n from public.orders where id = $1', orderId)).toBe(0)
  })

  it('un pedido con el pago confirmado no se elimina', async () => {
    const { orderId: paidId } = await orderWithChat()
    await as(db, service, () => db.exec(`select set_config('woodland.payment_update', 'on', true); update public.orders set payment_status = 'paid' where id = '${paidId}'`), { commit: true })
    await expect(del(paidId)).rejects.toThrow(/pago confirmado/)
    expect(await count('select count(*) as n from public.orders where id = $1', paidId)).toBe(1)
  })

  it('solo la administración elimina pedidos', async () => {
    const { orderId } = await orderWithChat()
    await expect(del(orderId, user(ids.workshop))).rejects.toThrow()
    expect(await count('select count(*) as n from public.orders where id = $1', orderId)).toBe(1)
  })
})
