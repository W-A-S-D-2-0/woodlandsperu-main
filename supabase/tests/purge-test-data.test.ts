import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { as, asOwner, createTestDb, service } from './support/test-db'

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
  // Escenario como el de la base real: carga inicial del Excel, ajustes de prueba, reserva, pago y chat.
  await as(
    db,
    service,
    async () => {
      const move = (type: string, quantity: number, reason: string | null, order: string | null = null) =>
        db.query(`select public.apply_inventory_movement($1, $2::public.inventory_movement_type, $3, $4, $5)`, [
          ids.variantStock,
          type,
          quantity,
          reason,
          order,
        ])
      await move('production_in', 3, 'Stock inicial (INVENTARIO.xlsx)')
      await move('adjustment_in', 97, 'Stock de prueba')
      await move('reservation', 2, null, ids.order)
      await db.query(`select public.update_inventory_settings($1, 30, null)`, [ids.variantStock])
    },
    { commit: true },
  )
  await db.exec(`
    insert into public.conversations (id, channel, external_ref, customer_id, order_id)
      values ('60000000-0000-4000-8000-000000000001', 'web_chat', 'prueba-1', '${ids.customer}', '${ids.order}');
    insert into public.conversation_messages (conversation_id, role, body)
      values ('60000000-0000-4000-8000-000000000001', 'customer', 'Hola');
    insert into public.order_payments (order_id, method, amount, proof_path, conversation_id)
      values ('${ids.order}', 'yape', 100, 'PED-000001/captura.png', '60000000-0000-4000-8000-000000000001');
  `)
}, 60_000)

const count = async (table: string) => (await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0]?.n

describe('limpieza de datos de prueba', () => {
  it('borra la operación de prueba y devuelve el stock a la carga inicial', async () => {
    await asOwner(db, async () => {
      await db.query('select app.purge_test_data()')

      for (const table of ['customers', 'orders', 'order_items', 'order_payments', 'quotes', 'conversations', 'conversation_messages', 'appointments', 'stock_alerts']) {
        expect(await count(table), table).toBe(0)
      }

      const level = (
        await db.query<{ on_hand: number; reserved: number; min_stock: number | null }>(
          'select on_hand, reserved, min_stock from public.inventory_levels where variant_id = $1',
          [ids.variantStock],
        )
      ).rows[0]
      expect(level).toEqual({ on_hand: 3, reserved: 0, min_stock: null })

      // El historial de inventario se conserva, sin enlaces a pedidos.
      const moves = (await db.query<{ movement_type: string; order_id: string | null }>(
        'select movement_type, order_id from public.inventory_movements where variant_id = $1 order by created_at, id',
        [ids.variantStock],
      )).rows
      expect(moves.map((m) => m.movement_type)).toEqual(['production_in', 'adjustment_in', 'reservation', 'reservation_release', 'adjustment_out'])
      expect(moves.every((m) => m.order_id === null)).toBe(true)

      // Los códigos vuelven a empezar y queda constancia en la auditoría.
      expect((await db.query<{ code: string }>(`insert into public.customers (customer_type, full_name, email) values ('individual', 'Nuevo', 'nuevo@test.local') returning id`)).rows).toHaveLength(1)
      const code = (await db.query<{ code: string }>(
        `insert into public.orders (customer_id, channel) select id, 'web' from public.customers limit 1 returning code`,
      )).rows[0]?.code
      expect(code).toBe('PED-000001')
      expect((await db.query(`select entity_type from public.audit_log where action = 'test_data_purged'`)).rows).toContainEqual({ entity_type: 'database' })
    })
  })

  it('la API no puede ejecutarla', async () => {
    await expect(as(db, service, () => db.query('select app.purge_test_data()'))).rejects.toThrow()
  })
})
