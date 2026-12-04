import { describe, expect, it } from 'vitest'
import { addressExists } from './address-lookup'

/** Nominatim simulado: responde un resultado si la consulta contiene alguna de las frases conocidas. */
const fakeNominatim = (known: string[], calls: string[] = []) =>
  (async (url: string | URL | Request) => {
    const q = new URL(String(url)).searchParams.get('q') ?? ''
    calls.push(q)
    return Response.json(known.some((k) => q.includes(k)) ? [{ place_id: 1 }] : [])
  }) as typeof fetch

describe('addressExists', () => {
  it('encuentra una dirección conocida y busca solo en Perú', async () => {
    let url = ''
    const fetchImpl = (async (u: string | URL | Request) => ((url = String(u)), Response.json([{ place_id: 1 }]))) as typeof fetch
    expect(await addressExists('Av. Ejemplo 123, Lima', fetchImpl)).toBe(true)
    expect(new URL(url).searchParams.get('countrycodes')).toBe('pe')
  })

  it('si no está con el número, prueba la calle y el distrito sin números', async () => {
    const calls: string[] = []
    expect(await addressExists('Av. Ejemplo 123, Lima', fakeNominatim(['Av. Ejemplo , Lima'], calls))).toBe(true)
    expect(calls).toEqual(['Av. Ejemplo 123, Lima', 'Av. Ejemplo , Lima'])
  })

  it('una dirección inventada no aparece', async () => {
    expect(await addressExists('Zzqx Plmk 999, Qwrtz', fakeNominatim([]))).toBe(false)
  })

  it('si el servicio falla, no se sabe (null) y el pedido no se frena', async () => {
    expect(await addressExists('Av. Ejemplo 123, Lima', (async () => new Response('', { status: 503 })) as typeof fetch)).toBeNull()
    expect(await addressExists('Av. Ejemplo 123, Lima', (async () => Promise.reject(new Error('sin red'))) as typeof fetch)).toBeNull()
  })
})
