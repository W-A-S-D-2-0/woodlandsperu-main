import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { as, createTestDb, service, user } from './support/test-db'

/** IGV: siempre en compras de empresa; en las de una persona, solo si lo pide. Datos ficticios. */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
}, 60_000)

const person = (email: string) => ({ type: 'individual', full_name: 'Ana Pérez', email })
const company = (email: string) => ({
  type: 'business',
  full_name: 'Ana Pérez',
  company_name: 'Restaurante de prueba SAC',
  document_type: 'RUC',
  document_number: '20601234565',
  email,
})

interface Totals {
  subtotal: string
  discount_total: string
  shipping_total?: string
  igv_rate: string
  igv_total: string
  total: string
}

const directOrder = async (request: Record<string, unknown>) => {
  const id = (
    await as(db, user(ids.admin), () => db.query<{ id: string }>('select public.create_direct_order($1) as id', [JSON.stringify(request)]), {
      commit: true,
    })
  ).rows[0]!.id
  return (
    await as(db, service, () =>
      db.query<Totals>('select subtotal, discount_total, shipping_total, igv_rate, igv_total, total from public.orders where id = $1', [id]),
    )
  ).rows[0]!
}

const quote = async (request: Record<string, unknown>) => {
  const summary = (
    await as(db, service, () => db.query<{ r: { quote_id: string } }>('select public.submit_quote_request($1) as r', [JSON.stringify(request)]), {
      commit: true,
    })
  ).rows[0]!.r
  return summary.quote_id
}

const quoteTotals = async (id: string) =>
  (await as(db, service, () => db.query<Totals>('select subtotal, discount_total, igv_rate, igv_total, total from public.quotes where id = $1', [id])))
    .rows[0]!

const item = { variant_id: ids.variantStock, quantity: 2 }

describe('IGV en cotizaciones y pedidos', () => {
  it('una persona compra sin IGV salvo que lo pida', async () => {
    const plain = await directOrder({ customer: person('sin-igv@test.local'), items: [item] })
    expect(Number(plain.igv_rate)).toBe(0)
    expect(Number(plain.igv_total)).toBe(0)
    expect(Number(plain.total)).toBe(Number(plain.subtotal))

    const withIgv = await directOrder({ customer: person('con-igv@test.local'), items: [item], with_igv: true, discount_total: 10 })
    const base = Number(withIgv.subtotal) - 10
    expect(Number(withIgv.igv_rate)).toBe(0.18)
    expect(Number(withIgv.igv_total)).toBeCloseTo(Math.round(base * 18) / 100, 2)
    expect(Number(withIgv.total)).toBeCloseTo(base + Number(withIgv.igv_total), 2)
  })

  it('una empresa lleva IGV aunque no lo pida', async () => {
    const order = await directOrder({ customer: company('empresa-igv@test.local'), items: [item], with_igv: false })
    expect(Number(order.igv_rate)).toBe(0.18)
    expect(Number(order.total)).toBeCloseTo(Number(order.subtotal) + Number(order.igv_total), 2)

    const id = await quote({ channel: 'web_chat', customer: company('empresa-igv@test.local'), items: [item] })
    const totals = await quoteTotals(id)
    expect(Number(totals.igv_rate)).toBe(0.18)
    expect(Number(totals.igv_total)).toBeGreaterThan(0)
  })

  it('el pedido que nace de una cotización hereda su IGV, y la cotización cerrada ya no cambia', async () => {
    const id = await quote({ channel: 'web_chat', customer: person('cotiza-igv@test.local'), items: [item], with_igv: true })
    const orderId = await as(
      db,
      user(ids.admin),
      async () => {
        await db.query('select public.send_quote($1)', [id])
        await db.query('select public.accept_quote($1)', [id])
        return (await db.query<{ id: string }>('select public.convert_quote_to_order($1) as id', [id])).rows[0]!.id
      },
      { commit: true },
    )
    const order = (await as(db, service, () => db.query<Totals>('select igv_rate, igv_total, total from public.orders where id = $1', [orderId])))
      .rows[0]!
    const totals = await quoteTotals(id)
    expect(Number(order.igv_rate)).toBe(0.18)
    expect(Number(order.total)).toBe(Number(totals.total))

    await expect(as(db, service, () => db.query('update public.quotes set igv_rate = 0 where id = $1', [id]))).rejects.toThrow(/IGV/)
  })

  it('los pedidos que ya existían no cambian de total', async () => {
    const rows = (
      await as(db, service, () => db.query<{ n: number }>('select count(*)::int as n from public.orders where igv_rate = 0 and total <> subtotal - discount_total + shipping_total'))
    ).rows[0]!
    expect(rows.n).toBe(0)
  })
})
