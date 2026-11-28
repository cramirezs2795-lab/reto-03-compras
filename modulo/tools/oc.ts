import { archivosLocales } from '../../src/archivos-locales.ts'
import { serializar } from '../../src/storage.ts'
import * as oc from '../../src/tools/oc.ts'

type ContextoAnfitrion = Pick<oc.Contexto, 'directory' | 'sessionId' | 'autorizado' | 'posponer'>
const exclusivo = serializar()

function exportar(herramienta: { description:string; args:object; execute: (datos:unknown,ctx:oc.Contexto)=>Promise<string> }) {
  return {
    description: herramienta.description,
    args: herramienta.args,
    async execute(datos:unknown, ctx:ContextoAnfitrion):Promise<string> {
      return herramienta.execute(datos, { ...ctx, archivos:archivosLocales(ctx.directory), exclusivo })
    },
  }
}

export const leer_paquete = exportar(oc.leer_paquete)
export const validar = exportar(oc.validar)
export const construir_payload = exportar(oc.construir_payload)
export const generar_evidencia = exportar(oc.generar_evidencia)
export const crear = exportar(oc.crear)
