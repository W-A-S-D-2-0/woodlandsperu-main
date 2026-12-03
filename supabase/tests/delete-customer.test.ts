import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { anon, as, createTestDb, service, user } from './support/test-db'

/** Eliminar un cliente desde el panel. Datos ficticios. */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
  await as(db, service, () => db.query(`select public.apply_inventory_movement($1, 'production_in', 20)`, [ids.variantStock]), { commit: true })
}, 60_000)

let counter = 0
/** Pedido confirmado (con stock apartado) de un cliente nuevo, con su chat y su captura de pago. */
const customerWithOrder = async () => {
  counter += 1
  const payload = {
    channel: 'web_chat',
    customer: { type: 'individual', full_name: 'Cliente de prueba', email: `borrar${counter}@test.local` },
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
      const { rows } = await db.query<{ customer_id: string }>('select customer_id from public.orders where id = $1', [orderId])
      const customerId = rows[0]!.customer_id
      await db.query(`insert into public.conversations (channel, external_ref, customer_id) values ('web_chat', $1, $2)`, [`ref-borrar-${counter}`, customerId])
      return { orderId, customerId }
    },
    { commit: true },
  )
}

const del = (customerId: string, actor = user(ids.admin)) =>
  as(db, actor, async () => (await db.query<{ r: Record<string, unknown> }>('select public.delete_customer($1) as r', [customerId])).rows[0]!.r, { commit: true })

const count = async (sql: string, param: string) =>
  Number((await as(db, service, () => db.query<{ n: string }>(sql, [param]))).rows[0]!.n)

const reserved = async () =>
  (await as(db, service, () => db.query<{ reserved: number }>('select reserved from public.inventory_levels where variant_id = $1', [ids.variantStock]))).rows[0]!.reserved

describe('delete_customer', () => {
  it('con un pedido sin cancelar no se elimina', async () => {
    const { customerId } = await customerWithOrder()
    await expect(del(customerId)).rejects.toThrow(/pedidos sin cancelar \(PED-/)
    expect(await count('select count(*) as n from public.customers where id = $1', customerId)).toBe(1)
  })

  it('con sus pedidos cancelados se elimina todo y el inventario conserva su historia', async () => {
    const before = await reserved()
    const { orderId, customerId } = await customerWithOrder()
    await as(db, service, () => db.query(`select public.cancel_order($1, 'prueba')`, [orderId]), { commit: true })
    const movements = await count('select count(*) as n from public.inventory_movements where variant_id = $1', ids.variantStock)

    expect(await del(customerId)).toMatchObject({ orders: 1, conversations: 1 })
    expect(await count('select count(*) as n from public.customers where id = $1', customerId)).toBe(0)
    expect(await count('select count(*) as n from public.orders where id = $1', orderId)).toBe(0)
    expect(await count('select count(*) as n from public.conversations where customer_id = $1', customerId)).toBe(0)
    expect(await count('select count(*) as n from public.inventory_movements where variant_id = $1', ids.variantStock)).toBe(movements)
    expect(await reserved()).toBe(before)
  })

  it('pagos y movimientos siguen siendo de solo inserción fuera de esta función', async () => {
    await expect(as(db, service, () => db.query('update public.inventory_movements set order_id = null'))).rejects.toThrow(/solo inserción/)
    await expect(as(db, service, () => db.query('delete from public.order_payments'))).rejects.toThrow(/solo inserción/)
  })

  it('solo la administración elimina clientes', async () => {
    const { orderId, customerId } = await customerWithOrder()
    await as(db, service, () => db.query(`select public.cancel_order($1, 'prueba')`, [orderId]), { commit: true })
    await expect(del(customerId, user(ids.workshop))).rejects.toThrow()
    await expect(del(customerId, anon)).rejects.toThrow(/permission denied/)
    expect(await count('select count(*) as n from public.customers where id = $1', customerId)).toBe(1)
  })
})
