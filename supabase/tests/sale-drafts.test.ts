import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { ids, seedFixtures } from './support/fixtures'
import { anon, as, createTestDb, user } from './support/test-db'

/** Borradores de venta: solo administración los ve y los cambia. Datos ficticios. */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await seedFixtures(db)
}, 60_000)

const insert = (actor = user(ids.admin)) =>
  as(db, actor, async () => (await db.query<{ id: string }>(`insert into public.sale_drafts (title, data) values ('Cliente de prueba', '{"lines":[]}') returning id`)).rows[0]!.id, { commit: true })

describe('sale_drafts', () => {
  it('administración crea, edita y borra; queda quién lo creó', async () => {
    const id = await insert()
    const { rows } = await as(db, user(ids.admin), () => db.query<{ created_by: string }>('select created_by from public.sale_drafts where id = $1', [id]))
    expect(rows[0]!.created_by).toBe(ids.admin)
    await as(db, user(ids.admin), () => db.query(`update public.sale_drafts set title = 'Otro' where id = $1`, [id]), { commit: true })
    await as(db, user(ids.admin), () => db.query('delete from public.sale_drafts where id = $1', [id]), { commit: true })
  })

  it('el taller no los ve ni los crea; el visitante tampoco', async () => {
    await insert()
    const seen = await as(db, user(ids.workshop), () => db.query('select * from public.sale_drafts'))
    expect(seen.rows).toHaveLength(0)
    await expect(insert(user(ids.workshop))).rejects.toThrow(/row-level security/)
    await expect(as(db, anon, () => db.query('select * from public.sale_drafts'))).rejects.toThrow(/permission denied/)
  })

  it('el formulario debe ser un objeto', async () => {
    await expect(
      as(db, user(ids.admin), () => db.query(`insert into public.sale_drafts (title, data) values ('X', '[]')`), { commit: true }),
    ).rejects.toThrow(/check constraint/)
  })
})
