import { z } from 'zod'

const texto = z.string().trim().min(1)
const fecha = z.iso.date()
const fechaCorreo = z.string().refine(value => Number.isFinite(Date.parse(value)), 'Fecha de correo inválida')
const moneda = z.enum(['COP', 'USD'])
const email = z.string().trim().regex(/^[^ @]+@[^ @]+[.][^ @]+$/u)
export const solicitudSchema = z.object({
  solicitud_id: texto, solicitante: texto, proveedor_nombre: texto, proveedor_nit: texto.optional(),
  descripcion: texto, centro_costo: texto, subarea: texto, cantidad: z.number().positive(),
  valor_unitario: z.number().nonnegative(), valor_total: z.number().positive(), moneda,
  indicador_iva: texto.optional(), condiciones_pago: texto.optional(), fecha_solicitud: fecha,
})
export const correoSchema = z.object({ id: texto, de: email, asunto: texto, fecha: fechaCorreo })
export const aprobacionSchema = z.object({ de: email, para: email, fecha: fechaCorreo, asunto: texto, cuerpo: texto })
export const paqueteSchema = z.object({
  correo: correoSchema.nullable(), solicitud: solicitudSchema.nullable(),
  cotizacion: z.object({ proveedor: texto, nit: texto.nullable(), total: z.number().nonnegative(), moneda,
    validez_hasta: fecha.nullable(), texto, referencia: texto }).nullable(),
  aprobacion: z.object({ de: email, fecha: fechaCorreo, aprobado: z.boolean(), texto }).nullable(),
  factura: z.object({ numero: texto, fecha, total: z.number().nonnegative() }).nullable(),
  faltantes: z.array(z.string()),
})
export const derivadoSchema = z.object({ indicador_iva: texto.optional(), condiciones_pago: texto.optional() })
export const ordenSchema = z.object({
  referencia: z.object({ solicitud_id: texto, correo_id: texto, cotizacion_ref: texto.nullable() }),
  sociedad: z.literal('1000'), organizacion_compras: z.literal('1000'),
  proveedor: z.object({ codigo_sap: texto, nit: texto, nombre: texto }),
  moneda, condiciones_pago: texto,
  aprobador: z.object({ email: email, fecha_aprobacion: fechaCorreo, evidencia_sha256: z.string().regex(/^[a-f0-9]{64}$/) }),
  posiciones: z.array(z.object({ numero: z.number().int().positive().multipleOf(10),
    descripcion: texto.max(40), cantidad: z.number().positive(), unidad: z.enum(['UN', 'H', 'MES']),
    precio_unitario: z.number().nonnegative(), centro_costo: texto, subarea: texto, indicador_iva: texto })).min(1),
  excepciones: z.array(z.object({ codigo: texto, detalle: texto, confirmado_por: texto.nullable() })),
})
export const proveedorSchema = z.object({ codigo_sap: texto, nit: texto, nombre: texto,
  condiciones_pago_default: texto, indicador_iva_default: texto, activo: z.boolean() })
export const centroSchema = z.object({ centro_costo: texto, subareas: z.array(texto),
  aprobadores: z.array(z.object({ email: email, tope: z.number().nonnegative() })) })
export const catalogoSchema = z.object({ codigo: texto })
export type OrdenCompra = z.infer<typeof ordenSchema>
export type Paquete = z.infer<typeof paqueteSchema>
export type Derivados = z.infer<typeof derivadoSchema>
export type Proveedor = z.infer<typeof proveedorSchema>
export type Centro = z.infer<typeof centroSchema>
export type Control = { codigo: string; detalle: string; accion: string }
