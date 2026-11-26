/**
 * Validación de las solicitudes públicas (/api/quotes y /api/orders/status).
 * Espeja las restricciones de la base de datos para responder 422 con un mensaje claro
 * antes de llegar a ella. La base sigue siendo la barrera final.
 */
import { z } from 'zod'

/** Tope por línea en la web pública: por encima se cotiza directo por WhatsApp (decisión de Woodland). */
export const WEB_ORDER_MAX_UNITS = 100

const text = (max: number) => z.string().trim().max(max)
const optionalText = (max: number) =>
  text(max)
    .transform((value) => (value === '' ? undefined : value))
    .optional()

/** Teléfono sin espacios, paréntesis ni guiones; mismo formato que `customers.phone`. */
const phoneSchema = z
  .string()
  .transform((value) => value.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+?[0-9]{7,15}$/, 'Teléfono no válido.'))

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Correo no válido.')

/**
 * RUC peruano: 11 dígitos, empieza en 10, 15, 16, 17 o 20 y cierra con su dígito verificador (módulo 11 de SUNAT).
 * Así un dígito mal tipeado se detecta antes de guardarlo.
 */
export function isValidRuc(value: string): boolean {
  if (!/^(10|15|16|17|20)\d{9}$/.test(value)) return false
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const sum = weights.reduce((acc, w, i) => acc + w * Number(value[i]), 0)
  const check = (11 - (sum % 11)) % 10
  return check === Number(value[10])
}

export const customerSchema = z
  .object({
    type: z.enum(['individual', 'business']),
    fullName: text(160).min(1, 'Indica tu nombre.'),
    companyName: optionalText(200),
    documentType: z.enum(['DNI', 'RUC', 'CE', 'PASAPORTE']).optional(),
    documentNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9A-Z]{6,15}$/, 'Número de documento no válido.')
      .optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .refine((c) => c.email !== undefined || c.phone !== undefined, {
    message: 'Indica un correo o un teléfono de contacto.',
    path: ['email'],
  })
  .refine((c) => c.type !== 'business' || c.companyName !== undefined, {
    message: 'Indica el nombre de la empresa.',
    path: ['companyName'],
  })
  .refine((c) => (c.documentType === undefined) === (c.documentNumber === undefined), {
    message: 'Indica el tipo y el número de documento juntos.',
    path: ['documentNumber'],
  })
  // Una empresa compra siempre con su RUC (para la factura).
  .refine((c) => c.type !== 'business' || c.documentType === 'RUC', {
    message: 'Indica el RUC de la empresa.',
    path: ['documentNumber'],
  })
  .refine((c) => c.documentType !== 'RUC' || c.documentNumber === undefined || isValidRuc(c.documentNumber), {
    message: 'El RUC no es válido: son 11 dígitos y empieza en 10 o 20.',
    path: ['documentNumber'],
  })

const quoteItemSchema = z
  .object({
    variantId: z.uuid().optional(),
    description: optionalText(300),
    quantity: z.number().int().min(1).max(WEB_ORDER_MAX_UNITS, `Desde ${WEB_ORDER_MAX_UNITS + 1} unidades cotizamos directo por WhatsApp.`),
    customDimensions: optionalText(120),
    customization: optionalText(1000),
  })
  .refine((item) => item.variantId !== undefined || item.description !== undefined, {
    message: 'Un producto a medida necesita una descripción.',
    path: ['description'],
  })

/** POST /api/quotes. Los precios nunca vienen del cliente. */
export const quoteRequestSchema = z.object({
  /** Generado por el cliente; hace seguro reintentar el envío. */
  requestId: z.uuid(),
  customer: customerSchema,
  message: optionalText(2000),
  /** Dirección de entrega (pedidos del chat). */
  shippingAddress: optionalText(300),
  /** Una persona que pide la compra con IGV. Una empresa lo lleva siempre. */
  withIgv: z.boolean().optional(),
  items: z.array(quoteItemSchema).min(1, 'Agrega al menos un producto.').max(50),
})

/** POST /api/orders/status */
export const orderStatusRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^PED-[0-9]{6,}$/, 'Código de pedido no válido.'),
  /** Correo o teléfono con el que se hizo el pedido. */
  contact: z.string().trim().min(5).max(254),
})

export type QuoteRequestInput = z.infer<typeof quoteRequestSchema>
export type OrderStatusRequestInput = z.infer<typeof orderStatusRequestSchema>
