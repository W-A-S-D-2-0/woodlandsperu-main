import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { as, createTestDb, service, user } from './support/test-db'

/** El RUC de una empresa que ya era cliente se guarda en su compra siguiente, sin pisar uno ya registrado. Datos ficticios. */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
}, 60_000)

const business = (email: string, ruc: string) => ({
  type: 'business',
  full_name: 'Ana Pérez',
  company_name: 'Restaurante de prueba SAC',
  document_type: 'RUC',
  document_number: ruc,
  email,
})

const customer = async (email: string) =>
  (
    await as(db, service, () =>
      db.query<{ document_type: string | null; document_number: string | null; company_name: string | null }>(
        'select document_type, document_number, company_name from public.customers where lower(email) = $1',
        [email],
      ),
    )
  ).rows[0]

describe('documento del cliente en las compras', () => {
  it('la venta directa completa el RUC de un cliente que ya existía sin documento', async () => {
    await as(
      db,
      user(ids.admin),
      () =>
        db.query('select public.create_direct_order($1)', [
          JSON.stringify({ customer: business('cliente@test.local', '20123456789'), items: [{ variant_id: ids.variantStock, quantity: 1 }] }),
        ]),
      { commit: true },
    )
    expect(await customer('cliente@test.local')).toEqual({ document_type: 'RUC', document_number: '20123456789', company_name: 'Restaurante de prueba SAC' })
  })

  it('una solicitud del chat no sobrescribe un documento ya registrado', async () => {
    await as(
      db,
      service,
      () =>
        db.query('select public.submit_quote_request($1)', [
          JSON.stringify({ channel: 'web_chat', customer: business('cliente@test.local', '20999999999'), items: [{ variant_id: ids.variantStock, quantity: 1 }] }),
        ]),
      { commit: true },
    )
    expect((await customer('cliente@test.local'))?.document_number).toBe('20123456789')
  })

  it('un cliente nuevo nace con su RUC', async () => {
    await as(
      db,
      service,
      () =>
        db.query('select public.submit_quote_request($1)', [
          JSON.stringify({ channel: 'web_chat', customer: business('nueva@test.local', '20555555555'), items: [{ variant_id: ids.variantStock, quantity: 1 }] }),
        ]),
      { commit: true },
    )
    expect((await customer('nueva@test.local'))?.document_number).toBe('20555555555')
  })
})
