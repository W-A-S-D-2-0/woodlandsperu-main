/**
 * Revisa si una dirección de entrega existe en Perú con Nominatim (OpenStreetMap): gratis y sin clave. Su política pide
 * identificarse y no pasar de 1 consulta por segundo; el chat hace una por pedido, a lo sumo dos.
 * https://operations.osmfoundation.org/policies/nominatim/
 */
const SEARCH = 'https://nominatim.openstreetmap.org/search'

async function search(query: string, fetchImpl: typeof fetch): Promise<boolean> {
  const url = `${SEARCH}?${new URLSearchParams({ q: query, countrycodes: 'pe', format: 'jsonv2', limit: '1' })}`
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'WoodlandPeru/1.0 (+https://woodlandpe.com)', 'Accept-Language': 'es' },
    signal: AbortSignal.timeout(4000),
  })
  if (!res.ok) throw new Error(`nominatim ${res.status}`)
  return ((await res.json()) as unknown[]).length > 0
}

/**
 * true si la dirección existe; false si no aparece; null si no se pudo revisar (sin conexión, saturado). Si no aparece
 * con el número, se busca la calle y el distrito sin números: OpenStreetMap no tiene la numeración de muchas calles.
 */
export async function addressExists(address: string, fetchImpl: typeof fetch = fetch): Promise<boolean | null> {
  try {
    if (await search(address, fetchImpl)) return true
    const withoutNumbers = address.replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim()
    return withoutNumbers !== address && withoutNumbers.length >= 4 ? await search(withoutNumbers, fetchImpl) : false
  } catch (err) {
    console.error(`[dirección] ${(err as Error).message}`)
    return null
  }
}
