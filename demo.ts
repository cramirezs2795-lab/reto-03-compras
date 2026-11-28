import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { archivosLocales } from './src/archivos-locales.ts'
import { bytes, leerTexto, memoria, serializar, sha256 } from './src/storage.ts'
import { casos, leer_paquete, validar, construir_payload, generar_evidencia, crear, resultado, type Contexto, type Validacion } from './src/tools/oc.ts'
import { ordenSchema, type Paquete } from './src/types.ts'

const directory = process.cwd()
await rm('out', { recursive: true, force: true })
const archivos = archivosLocales(directory)
const ctx: Contexto = { directory, archivos, sessionId:'demo', exclusivo:serializar() }
const esperados = [[],['RC1'],['RC2'],['RC5'],['RC8'],['RC6']]
function ok<T>(texto: string) {
  const r = resultado<T>(texto)
  if (!r.ok) throw new Error(r.error)
  return r.data
}
for (const [i, caso] of casos.entries()) {
  const paquete = ok<Paquete>(await leer_paquete.execute({caso},ctx))
  const v = ok<Validacion>(await validar.execute({caso,paquete},ctx))
  assert.deepEqual([...v.bloqueos,...v.confirmaciones].map(x=>x.codigo),esperados[i])
  assert.equal(v.retroactiva,caso==='sol-005')
  if (caso==='sol-006') assert.deepEqual(v.derivados,{indicador_iva:'C1',condiciones_pago:'Z030'})
  if (!v.apta) {
    assert.equal(resultado(await crear.execute({caso,payload:null,confirmado:true},{...ctx,autorizado:caso})).ok,false)
    console.log(caso,{...v,motivo:v.bloqueos[0].detalle})
    continue
  }
  const datos = ok(await construir_payload.execute({caso,paquete,derivados:v.derivados},ctx))
  const payload = ordenSchema.parse(datos)
  const e = ok<{ruta:string;sha256:string;pdf:string}>(await generar_evidencia.execute({caso},ctx))
  assert.equal(payload.aprobador.evidencia_sha256,e.sha256)
  const txt = await leerTexto(archivos,e.ruta)
  assert.equal(await sha256(txt!.split('\n\nSHA-256: ')[0]),e.sha256)
  assert.match((await leerTexto(archivos,e.pdf))!,/^%PDF-/)
  if (v.confirmaciones.length) {
    assert.equal(resultado(await crear.execute({caso,payload},ctx)).ok,false)
    assert.equal(resultado(await crear.execute({caso,payload,confirmado:true},ctx)).ok,false)
    assert.equal(resultado(await crear.execute({caso,payload,confirmado:true},{...ctx,autorizado:'sol-001'})).ok,false)
  }
  const creado = ok<{numero_oc:string;idempotente:boolean}>(await crear.execute({caso,payload,confirmado:true},{...ctx,autorizado:caso}))
  assert.equal(creado.idempotente,false)
  if (caso==='sol-001') {
    const repetido = ok<{numero_oc:string;idempotente:boolean}>(await crear.execute({caso,payload},ctx))
    assert.equal(repetido.idempotente,true)
    assert.equal(repetido.numero_oc,creado.numero_oc)
    const alterado = {...payload, posiciones:payload.posiciones.map(p=>({...p,precio_unitario:1}))}
    assert.equal(resultado(await crear.execute({caso,payload:alterado},ctx)).ok,false)
  }
  if (caso==='sol-004') assert.equal(payload.posiciones[0].precio_unitario,250000)
  assert.ok(await archivos.leer('out/'+caso+'/trazabilidad.json'))
  console.log(caso,{...v,...creado})
}
const ordenes = (await leerTexto(archivos,'out/sap/ordenes.jsonl'))!.trim().split('\n').map(linea=>JSON.parse(linea))
assert.deepEqual(ordenes.map(x=>x.numero_oc),['4500000001','4500000002','4500000003','4500000004'])
assert.match((await leerTexto(archivos,'out/control.csv'))!,/"SOL-2026-005","creado","4500000003","true"/)

const raiz = 'fixtures/reto-03/'
const prefijo = raiz + 'solicitudes/sol-001/'
const originales: Record<string,string> = {}
for (const archivo of ['correo.json','solicitud.json','cotizacion.txt','aprobacion.json']) originales[prefijo+archivo] = (await leerTexto(archivos,prefijo+archivo))!
for (const archivo of ['proveedores','centros-costo','indicadores-iva','condiciones-pago']) originales[raiz+'maestros/'+archivo+'.json'] = (await leerTexto(archivos,raiz+'maestros/'+archivo+'.json'))!
const mutable = memoria(originales)
const alterno = {...ctx,archivos:mutable}
const solicitudBase = JSON.parse(originales[prefijo+'solicitud.json'])
await mutable.escribir(prefijo+'solicitud.json',bytes(JSON.stringify({...solicitudBase,subarea:'Fuera',cantidad:1,valor_total:60_000_000})))
let p = ok<Paquete>(await leer_paquete.execute({caso:'sol-001'},alterno))
let v = ok<Validacion>(await validar.execute({caso:'sol-001',paquete:p},alterno))
assert.ok(['RC3','RC4','RC10'].every(rc=>v.bloqueos.some(b=>b.codigo===rc)))
await mutable.escribir(prefijo+'solicitud.json',bytes(originales[prefijo+'solicitud.json']))
await mutable.escribir(prefijo+'aprobacion.json',bytes(originales[prefijo+'aprobacion.json'].replace('2026-08-21','2026-08-19')))
p = ok<Paquete>(await leer_paquete.execute({caso:'sol-001'},alterno))
v = ok<Validacion>(await validar.execute({caso:'sol-001',paquete:p},alterno))
assert.ok(v.confirmaciones.some(c=>c.codigo==='RC9'))
const incompleto = {...ctx, archivos:memoria({[prefijo+'solicitud.json']:originales[prefijo+'solicitud.json']})}
assert.ok(ok<Paquete>(await leer_paquete.execute({caso:'sol-001'},incompleto)).faltantes.includes('correo.json'))
await mutable.escribir(prefijo+'solicitud.json',bytes('{'))
assert.equal(resultado(await leer_paquete.execute({caso:'sol-001'},alterno)).ok,false)
await mutable.escribir(prefijo+'solicitud.json',bytes(JSON.stringify({...solicitudBase,valor_total:'incorrecto'})))
assert.equal(resultado(await leer_paquete.execute({caso:'sol-001'},alterno)).ok,false)
assert.equal(resultado(await leer_paquete.execute({caso:'../sol-001'},ctx)).ok,false)
console.log('OK · seis expedientes, RC1–RC10, idempotencia, guardas de confirmación, cambios de payload y errores. Sin modelo.')
