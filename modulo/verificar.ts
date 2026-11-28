import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { leer_paquete, validar, construir_payload, generar_evidencia, crear } from './tools/oc.ts'
import { ordenSchema } from '../src/types.ts'

const directory = await mkdtemp(join(tmpdir(),'reto03-modulo-'))
const ctx = {directory,sessionId:'prueba-modulo'}
const caso = 'sol-004'
function datos(raw:string) {
  const r = JSON.parse(raw)
  assert.equal(r.ok,true,r.error)
  return r.data
}
try {
  await cp('fixtures', join(directory,'fixtures'), {recursive:true})
  const paquete = datos(await leer_paquete.execute({caso},ctx))
  const control = datos(await validar.execute({caso,paquete},ctx))
  assert.deepEqual(control.confirmaciones.map((x:{codigo:string})=>x.codigo),['RC5'])
  const payload = ordenSchema.parse(datos(await construir_payload.execute({caso,paquete,derivados:control.derivados},ctx)))
  assert.equal(datos(await generar_evidencia.execute({caso},ctx)).sha256,payload.aprobador.evidencia_sha256)
  assert.equal(JSON.parse(await crear.execute({caso,payload,confirmado:true},ctx)).ok,false)
  const orden = datos(await crear.execute({caso,payload,confirmado:true},{...ctx,autorizado:caso}))
  assert.equal(orden.numero_oc,'4500000001')
  console.log('Módulo verificado: confirmación, evidencia y creación sin servidor web ni modelo.')
} finally {
  await rm(directory,{recursive:true,force:true})
}
