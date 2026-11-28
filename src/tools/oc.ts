import { z } from 'zod'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { aprobacionSchema, catalogoSchema, centroSchema, correoSchema, derivadoSchema, ordenSchema, paqueteSchema, proveedorSchema, solicitudSchema, type Paquete, type Control, type Derivados } from '../types.ts'
import { bytes, leerTexto, sha256, type Archivos } from '../storage.ts'
import { SapSimulado } from '../sap/mock.ts'

export const casos = ['sol-001','sol-002','sol-003','sol-004','sol-005','sol-006'] as const
const casoSchema = z.enum(casos).describe('Identificador del expediente de compra')
const base = 'fixtures/reto-03'
export type Contexto = {
  directory: string; sessionId: string; archivos: Archivos
  autorizado?: string; posponer?: string
  exclusivo: <T>(tarea: () => Promise<T>) => Promise<T>
}
type Exito<T> = { ok: true; data: T }
type ErrorTool = { ok: false; error: string }
export type Resultado<T> = Exito<T> | ErrorTool
export function resultado<T>(texto: string): Resultado<T> { return JSON.parse(texto) }

function herramienta<S extends z.ZodRawShape, T>(
  description: string, args: S,
  ejecutar: (datos: z.output<z.ZodObject<S>>, ctx: Contexto) => Promise<T>,
) {
  return { description, args, async execute(datos: unknown, ctx: Contexto): Promise<string> {
    try {
      const data = await ejecutar(z.object(args).strict().parse(datos), ctx)
      return JSON.stringify({ ok: true, data })
    } catch (err) {
      const error = err instanceof z.ZodError
        ? 'Datos inválidos: ' + err.issues.map(i => i.path.join('.') || 'entrada').join(', ')
        : err instanceof SyntaxError ? 'JSON malformado. Solicita un archivo válido.'
        : err instanceof Error ? err.message : 'No se pudo procesar el expediente.'
      return JSON.stringify({ ok: false, error })
    }
  } }
}

async function json<S extends z.ZodType>(fs: Archivos, ruta: string, esquema: S) {
  const texto = await leerTexto(fs, ruta)
  return texto === null ? null : esquema.parse(JSON.parse(texto))
}
function linea(texto: string, patron: RegExp) { return texto.match(patron)?.[1]?.trim() ?? null }
function monto(texto: string) {
  const crudo = linea(texto, /^TOTAL(?: \([^\n]*\))?:\s*(?:COP|USD)\s*([\d.,]+)\s*$/im)
  if (!crudo) throw new Error('Falta un total válido en el documento; solicita el adjunto corregido.')
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(crudo)) return Number(crudo.replaceAll('.', '').replace(',', '.'))
  if (/^\d+(?:[.,]\d{1,2})?$/.test(crudo)) return Number(crudo.replace(',', '.'))
  throw new Error('Formato monetario ambiguo. Solicita un documento con total inequívoco.')
}
const carpeta = (caso: string) => base + '/solicitudes/' + caso

async function paqueteOficial(ctx: Contexto, caso: string): Promise<Paquete> {
  const fs = ctx.archivos
  const ruta = carpeta(caso)
  const [correo, solicitud, aprobacion, cot, fac] = await Promise.all([
    json(fs, ruta + '/correo.json', correoSchema),
    json(fs, ruta + '/solicitud.json', solicitudSchema),
    json(fs, ruta + '/aprobacion.json', aprobacionSchema),
    leerTexto(fs, ruta + '/cotizacion.txt'),
    leerTexto(fs, ruta + '/factura.txt'),
  ])
  const fechaCot = cot && linea(cot, /^Fecha:\s*(\d{4}-\d{2}-\d{2})/mi)
  const dias = cot && linea(cot, /^Validez de la oferta:\s*(\d+) días/mi)
  const validez = fechaCot && dias ? new Date(Date.parse(fechaCot) + Number(dias) * 86400000).toISOString().slice(0,10) : null
  return paqueteSchema.parse({
    correo, solicitud,
    cotizacion: cot === null ? null : {
      proveedor: linea(cot, /^Proveedor:\s*(.+)$/mi), nit: linea(cot, /^NIT:\s*(.+)$/mi),
      total: monto(cot), moneda: linea(cot, /^TOTAL(?: \([^\n]*\))?:\s*(COP|USD)\b/mi),
      validez_hasta: validez, texto: cot, referencia: linea(cot, /^COTIZACIÓN\s+(.+)$/mi),
    },
    aprobacion: aprobacion && { de: aprobacion.de, fecha: aprobacion.fecha,
      aprobado: /\baprobado\b/i.test(aprobacion.cuerpo) && !/\bno\s+(?:está\s+)?aprobado\b/i.test(aprobacion.cuerpo),
      texto: aprobacion.cuerpo },
    factura: fac === null ? null : { numero: linea(fac, /No\.\s*(.+)$/mi), fecha: linea(fac, /^Fecha de emisión:\s*(.+)$/mi), total: monto(fac) },
    faltantes: [!correo && 'correo.json', !solicitud && 'solicitud.json', !cot && 'cotizacion.txt', !aprobacion && 'aprobacion.json'].filter(Boolean),
  })
}

async function maestros(ctx: Contexto) {
  const [proveedores, centros, iva, pagos] = await Promise.all([
    json(ctx.archivos, base + '/maestros/proveedores.json', z.array(proveedorSchema)),
    json(ctx.archivos, base + '/maestros/centros-costo.json', z.array(centroSchema)),
    json(ctx.archivos, base + '/maestros/indicadores-iva.json', z.array(catalogoSchema)),
    json(ctx.archivos, base + '/maestros/condiciones-pago.json', z.array(catalogoSchema)),
  ])
  if (!proveedores || !centros || !iva || !pagos) throw new Error('Falta un maestro de referencia.')
  return { proveedores, centros, iva, pagos }
}
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g,'')
const nitBase = (s: string) => s.split('-')[0].replace(/\D/g,'')
export type Validacion = { apta: boolean; bloqueos: Control[]; confirmaciones: Control[]; derivados: Derivados; retroactiva: boolean }

export function evaluar(p: Paquete, m: Awaited<ReturnType<typeof maestros>>) {
  const bloqueos: Control[] = []
  const confirmaciones: Control[] = []
  const derivados: Derivados = {}
  const s = p.solicitud
  const a = p.aprobacion
  const c = p.cotizacion
  function control(lista: Control[], codigo: string, detalle: string, accion: string) { lista.push({ codigo, detalle, accion }) }
  if (!s || !p.correo) control(bloqueos, 'HU6', 'Paquete incompleto: ' + p.faltantes.join(', '), 'Solicitar el correo y la solicitud.')
  const prov = s && m.proveedores.find(x => s.proveedor_nit ? nitBase(x.nit) === nitBase(s.proveedor_nit) : normalizar(x.nombre) === normalizar(s.proveedor_nombre))
  const centro = m.centros.find(x => x.centro_costo === s?.centro_costo)
  const aprobador = centro?.aprobadores.find(x => x.email.toLowerCase() === a?.de.toLowerCase())
  const retroactiva = !!(p.factura && s && p.factura.fecha < s.fecha_solicitud)
  if (s) {
    if (!prov?.activo) control(bloqueos,'RC1', 'Proveedor inexistente o inactivo: ' + s.proveedor_nombre, 'Solicitar alta o activación al responsable del maestro.')
    if (!a?.aprobado || !aprobador) control(bloqueos,'RC2','Sin aprobación válida de un aprobador del centro ' + s.centro_costo, 'Solicitar aprobación de un líder autorizado para el centro y el monto.')
    if (aprobador && s.valor_total > aprobador.tope) control(bloqueos,'RC3', 'Monto ' + s.valor_total + ' supera tope ' + aprobador.tope, 'Escalar a un aprobador con tope suficiente.')
    if (!centro?.subareas.includes(s.subarea)) control(bloqueos,'RC4','Subárea no permitida para ' + s.centro_costo,'Corregir centro o subárea.')
    if (!c || c.moneda !== s.moneda || Math.abs(c.total - s.valor_total) > s.valor_total * 0.02) {
      const cotizado = c ? c.moneda + ' ' + c.total : 'ausente'
      control(confirmaciones,'RC5','Solicitud ' + s.moneda + ' ' + s.valor_total + ' · Cotización ' + cotizado,'Verificar discrepancia o ausencia; la OC conserva el monto solicitado.')
    }
    if (!s.indicador_iva && prov) {
      derivados.indicador_iva = prov.indicador_iva_default
      control(confirmaciones,'RC6','IVA derivado del proveedor: ' + derivados.indicador_iva,'Confirmar el indicador de IVA.')
    }
    if (!s.condiciones_pago && prov) derivados.condiciones_pago = prov.condiciones_pago_default
    if (prov && !m.iva.some(x => x.codigo === (s.indicador_iva ?? derivados.indicador_iva))) control(bloqueos,'RC6','Indicador IVA fuera del catálogo.','Corregir el código en la solicitud o el maestro.')
    if (prov && !m.pagos.some(x => x.codigo === (s.condiciones_pago ?? derivados.condiciones_pago))) control(bloqueos,'RC7','Condición de pago fuera del catálogo.','Corregir el código en la solicitud o el maestro.')
    if (retroactiva) control(confirmaciones,'RC8','Factura ' + p.factura?.fecha + ' anterior a solicitud ' + s.fecha_solicitud,'Confirmar y registrar la compra retroactiva.')
    if (a && a.fecha.slice(0,10) < s.fecha_solicitud) control(confirmaciones,'RC9','Aprobación anterior a la solicitud.','Verificar que la aprobación corresponde al expediente.')
    if (Math.abs(s.cantidad * s.valor_unitario - s.valor_total) > 1) control(bloqueos,'RC10','Cantidad por precio unitario difiere del total.','Solicitar corrección de los montos.')
  }
  const validacion: Validacion = { apta: bloqueos.length === 0, bloqueos, confirmaciones, derivados, retroactiva }
  return { validacion, prov }
}

async function cargarValidacion(ctx: Contexto, caso: string) {
  const [paquete, m] = await Promise.all([paqueteOficial(ctx,caso), maestros(ctx)])
  return { paquete, m, ...evaluar(paquete,m) }
}
async function evidencia(ctx: Contexto, caso: string, escribir: boolean) {
  const a = await json(ctx.archivos, carpeta(caso) + '/aprobacion.json', aprobacionSchema)
  if (!a) throw new Error('Falta aprobación. Solicítala al líder autorizado.')
  const texto = ['De: ' + a.de, 'Para: ' + a.para, 'Fecha: ' + a.fecha, 'Asunto: ' + a.asunto, '', a.cuerpo].join('\n')
  const hash = await sha256(texto)
  const ruta = 'out/' + caso + '/aprobacion.txt'
  const pdfRuta = 'out/' + caso + '/aprobacion.pdf'
  if (escribir) {
    const contenido = texto + '\n\nSHA-256: ' + hash + '\n'
    await ctx.archivos.escribir(ruta, bytes(contenido))
    const pdf = await PDFDocument.create()
    const fuente = await pdf.embedFont(StandardFonts.Helvetica)
    let p = pdf.addPage(), y = 780
    for (const linea of contenido.split('\n')) {
      const imprimible = Array.from(linea, char => { try { fuente.encodeText(char); return char } catch { return '?' } }).join('')
      for (const segmento of imprimible.match(/.{1,77}/g) ?? ['']) {
        if (y < 50) { p = pdf.addPage(); y = 780 }
        p.drawText(segmento, { x: 42, y, size: 10, font: fuente })
        y -= 15
      }
    }
    await ctx.archivos.escribir(pdfRuta, await pdf.save())
  }
  return { ruta, sha256: hash, pdf: pdfRuta }
}

type DatosValidados = Awaited<ReturnType<typeof cargarValidacion>>
async function payloadOficial(ctx: Contexto, caso: string, v: DatosValidados) {
  const { solicitud: s, correo: c, aprobacion: a, cotizacion: cot } = v.paquete
  if (!v.validacion.apta || !s || !c || !a || !v.prov) throw new Error('La solicitud tiene bloqueos. Corrige los controles antes de construir la OC.')
  const { codigo_sap, nit, nombre } = v.prov
  const e = await evidencia(ctx, caso, false)
  const d = v.validacion.derivados
  return ordenSchema.parse({
    referencia: { solicitud_id: s.solicitud_id, correo_id: c.id, cotizacion_ref: cot?.referencia ?? null },
    sociedad: '1000', organizacion_compras: '1000', proveedor: { codigo_sap,nit,nombre },
    moneda: s.moneda, condiciones_pago: s.condiciones_pago ?? d.condiciones_pago,
    aprobador: { email: a.de, fecha_aprobacion: a.fecha, evidencia_sha256: e.sha256 },
    posiciones: [{ numero: 10, descripcion: s.descripcion.slice(0,40), cantidad: s.cantidad,
      unidad: /\bhoras?\b/i.test(s.descripcion) ? 'H' : 'UN', precio_unitario: s.valor_unitario,
      centro_costo: s.centro_costo, subarea: s.subarea, indicador_iva: s.indicador_iva ?? d.indicador_iva }],
    excepciones: v.validacion.confirmaciones.map(x => ({ codigo:x.codigo, detalle:x.detalle, confirmado_por:null })),
  })
}

export const leer_paquete = herramienta('Lee los adjuntos normalizados de un expediente.', { caso: casoSchema }, async ({ caso },ctx) => paqueteOficial(ctx,caso))
export const validar = herramienta('Aplica los diez controles a los archivos oficiales del caso.', { caso: casoSchema, paquete: paqueteSchema.describe('Paquete devuelto por leer_paquete') }, async ({ caso },ctx) => (await cargarValidacion(ctx,caso)).validacion)
export const construir_payload = herramienta('Construye una vista previa SAP a partir del expediente oficial.', { caso: casoSchema, paquete: paqueteSchema.describe('Paquete leído'), derivados:derivadoSchema.describe('Valores derivados en validar') }, async ({ caso },ctx) => {
  const v = await cargarValidacion(ctx,caso)
  const orden = await payloadOficial(ctx,caso,v)
  const ruta = 'out/' + caso + '/trazabilidad.json'
  const fuentes = {
    'referencia.solicitud_id':'solicitud', 'referencia.correo_id':'correo','referencia.cotizacion_ref':'cotizacion',
    sociedad:'derivado · PRD', organizacion_compras:'derivado · PRD', proveedor:'maestro.proveedores',
    moneda:'solicitud', condiciones_pago:v.validacion.derivados.condiciones_pago ? 'maestro.proveedores' : 'solicitud',
    'aprobador.email':'aprobacion','aprobador.fecha_aprobacion':'aprobacion','aprobador.evidencia_sha256':'derivado de aprobacion',
    'posiciones.0.numero':'derivado','posiciones.0.descripcion':'solicitud · truncada a 40',
    'posiciones.0.cantidad':'solicitud','posiciones.0.unidad':'derivado de descripcion',
    'posiciones.0.precio_unitario':'solicitud','posiciones.0.centro_costo':'solicitud',
    'posiciones.0.subarea':'solicitud','posiciones.0.indicador_iva':v.validacion.derivados.indicador_iva ? 'maestro.proveedores' : 'solicitud',
    excepciones:'derivado de la matriz de controles',
  }
  await ctx.archivos.escribir(ruta,bytes(JSON.stringify(fuentes,null,2)))
  return { ...orden, trazabilidad:ruta }
})
export const generar_evidencia = herramienta('Genera evidencia de aprobación TXT y PDF con su hash.', { caso: casoSchema }, async ({ caso },ctx) => evidencia(ctx,caso,true))

function csv(valor: unknown) { return '"' + String(valor ?? '').replaceAll('"','""') + '"' }
async function auditar(ctx: Contexto, id: string, estado: string, validacion?: Validacion, numero?: string, error?: string) {
  const ruta = 'out/control.csv'
  const previo = await ctx.archivos.leer(ruta)
  const fila = [id,estado,numero,validacion?.retroactiva ?? false,
    validacion?.bloqueos.map(x => x.codigo + ' ' + x.detalle).join(' | ') || error,
    validacion?.confirmaciones.map(x => x.codigo + ' ' + x.detalle).join(' | '),new Date().toISOString()].map(csv).join(',')
  await ctx.archivos.anexar(ruta, (previo ? '' : 'solicitud_id,resultado,numero_oc,retroactiva,bloqueos,confirmaciones,ts\n') + fila + '\n')
}
export const crear = herramienta('Registra la OC si pasan los controles y existe confirmación cuando aplica.', {
  caso: casoSchema, payload: ordenSchema.nullable().describe('Payload oficial de la OC; null solo para reportar un intento bloqueado'),
  confirmado: z.boolean().optional().describe('Confirmación humana del turno siguiente, verificada por el servidor'),
}, async ({caso,payload,confirmado},ctx) => ctx.exclusivo(async () => {
  let v: DatosValidados
  try { v = await cargarValidacion(ctx,caso) }
  catch(err) { await auditar(ctx,caso,'error',undefined,undefined,'Paquete inválido'); throw err }
  const id = v.paquete.solicitud?.solicitud_id ?? caso
  if (!v.validacion.apta) {
    await auditar(ctx,id,'bloqueado',v.validacion)
    throw new Error(v.validacion.bloqueos.map(b => b.codigo + ': ' + b.detalle + ' ' + b.accion).join(' '))
  }
  if ((v.validacion.confirmaciones.length || ctx.posponer === caso) && (!confirmado || ctx.autorizado !== caso)) {
    await auditar(ctx,id,'pendiente',v.validacion)
    throw new Error('Pendiente de confirmación humana para ' + caso + '.')
  }
  const oficial = await payloadOficial(ctx,caso,v)
  if (!payload || JSON.stringify(oficial) !== JSON.stringify(payload)) {
    await auditar(ctx,id,'bloqueado',v.validacion,undefined,'Payload diferente de la fuente oficial')
    throw new Error('El payload no coincide con el expediente oficial.')
  }
  const sap = new SapSimulado(ctx.archivos,v.m.proveedores)
  const existente = await sap.buscarOrdenPorReferencia(id)
  const orden = { ...oficial, excepciones: oficial.excepciones.map(x => ({ ...x, confirmado_por: confirmado ? ctx.sessionId : null })) }
  const e = await evidencia(ctx,caso,true)
  const registro = existente ?? await sap.crearOrden(orden)
  const { numero_oc, fecha } = registro
  await auditar(ctx,id,existente ? 'idempotente' : 'creado',v.validacion,numero_oc)
  return { numero_oc,fecha,idempotente:!!existente,evidencia:e.ruta,pdf:e.pdf }
}))

export const registrarEvaluacion = (ctx:Contexto, caso:string, id:string, estado:string, v?:Validacion, error?:string) =>
  ctx.exclusivo(() => auditar(ctx,id || caso,estado,v,undefined,error))
