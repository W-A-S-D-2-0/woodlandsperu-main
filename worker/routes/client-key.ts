import type { Context, MiddlewareHandler } from 'hono'
import type { AppBindings } from '../types'
import { fail } from './http'

/**
 * Clave para los límites de uso por visitante. Detrás del hosting (Vercel reenvía /api al Worker) la
 * conexión llega desde el proxy, así que CF-Connecting-IP sería la misma para todos; el hosting indica
 * la IP real en X-Forwarded-For (primer valor). Sin proxy se usa CF-Connecting-IP.
 * Es una barrera contra abuso, no de seguridad: la base y RLS siguen siendo la defensa real.
 * Ojo: X-Forwarded-For lo puede inventar quien llama directo al Worker; por eso las escrituras pasan además por `edgeLimit`.
 */
export function clientKey(c: Context<AppBindings>): string {
  const forwarded = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim()
  return forwarded || c.req.header('CF-Connecting-IP') || 'unknown'
}

/**
 * Tope por conexión real (CF-Connecting-IP, que pone Cloudflare y el cliente no puede cambiar) para las rutas que
 * escriben o llaman a la IA. Así, rotar X-Forwarded-For llamando directo a workers.dev no salta el límite.
 * ponytail: tope único y alto porque detrás de Vercel todos comparten sus IP; si se cierra workers.dev (o Vercel
 * manda un secreto compartido), el límite por visitante basta y esto sobra.
 */
export const edgeLimit: MiddlewareHandler<AppBindings> = async (c, next) => {
  const limiter = c.env.EDGE_RATE_LIMITER as RateLimit | undefined
  const ip = c.req.header('CF-Connecting-IP')
  if (limiter && ip && !(await limiter.limit({ key: ip })).success) {
    c.header('Retry-After', '60')
    return fail(c, 429, 'rate_limited', 'Demasiadas solicitudes. Intenta nuevamente en un minuto.')
  }
  await next()
}
