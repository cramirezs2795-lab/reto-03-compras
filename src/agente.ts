import { z } from 'zod'
import { construir_payload, casos, crear, generar_evidencia, leer_paquete, registrarEvaluacion, resultado, validar, type Contexto, type Resultado, type Validacion } from './tools/oc.ts'
import { ordenSchema, type OrdenCompra, type Paquete } from './types.ts'
import { bytes, leerTexto, serializar, type Archivos } from './storage.ts'
import type { AdaptadorLLM, HerramientaModelo, MensajeModelo } from './llm/adapter.ts'

type Caso = typeof casos[number]
type Llamada = { nombre: string; argumentos: unknown; resultado: unknown }
type OrdenCreada = { numero_oc:string; fecha:string; idempotente:boolean; evidencia:string; pdf:string }
type Turno = {
  reply:string; toolCalls:Llamada[]; needsConfirmation:boolean; caso?:Caso
  validacion?:Validacion; payload?:OrdenCompra; orden?:OrdenCreada; modo:'ia'|'reglas'; error?:boolean
}
type Sesion = {
  archivos:Archivos; exclusivo:Contexto['exclusivo']; historial:{message:string;respuesta:Turno}[]
  pendiente?:{caso:Caso;payload:OrdenCompra;validacion:Validacion}
  tokens:number; actividad:number; llamadas:number
}
const entrada = z.object({ sessionId:z.uuid(), message:z.string().trim().min(1).max(500), modo:z.enum(['ia','reglas']).default('ia') })
const seleccion = z.object({ caso:z.enum(casos), solo_vista:z.boolean() })
const toolModelo: HerramientaModelo = {
  nombre:'examinar_expediente', descripcion:'Examina el expediente que la persona identificó literalmente.',
  parametros:z.toJSONSchema(seleccion),
}
const moneda = (cantidad:number, codigo:string) => codigo+' '+new Intl.NumberFormat('es-CO').format(cantidad)
const confirma = /^(?:sí[,. ]+)?(?:confirmo(?: la (?:creación|orden))?|sí|si|confirmar)[.! ]*$/iu
const cancela = /^(?:cancelo|cancelar|no confirmo|rechazo)[.! ]*$/iu
const vistaPrevia = /(?:no la crees|sin crear|vista previa|hasta que (?:yo )?confirme|no crear|solo revisar)/iu

export function servicio({crearArchivos, modelo, maxIteraciones=8, maxTokens=40000, maxLlamadas=80}: {
  crearArchivos:(id:string)=>Archivos; modelo:AdaptadorLLM; maxIteraciones?:number; maxTokens?:number; maxLlamadas?:number
}) {
  const sesiones = new Map<string,Sesion>()
  const acceso = serializar()
  let consumo = 0
  let ventana = Date.now()
  async function sesion(id:string) {
    const ahora = Date.now()
    for (const [k,v] of sesiones) if (ahora-v.actividad>45*60000) sesiones.delete(k)
    if (!sesiones.has(id)) {
      if (sesiones.size>=120) throw new Error('Hay demasiadas sesiones activas. Reintenta más tarde.')
      sesiones.set(id,{archivos:crearArchivos(id),historial:[],exclusivo:serializar(),tokens:0,actividad:ahora,llamadas:0})
    }
    const s = sesiones.get(id)!
    const persistido = await leerTexto(s.archivos,'out/sesiones/'+id+'.json')
    if (persistido) {
      const datos = JSON.parse(persistido) as Pick<Sesion,'pendiente'|'historial'|'tokens'|'llamadas'>
      Object.assign(s,datos,{pendiente:datos.pendiente})
    }
    return s
  }
  async function modeloSeguro(s:Sesion,m:MensajeModelo[],herramientas:HerramientaModelo[]) {
    if (Date.now()-ventana>=3600000) { ventana=Date.now(); consumo=0 }
    if (s.tokens>=maxTokens || s.llamadas>=12 || consumo>=maxLlamadas) throw new Error('Se alcanzó el límite de uso del modelo. Puedes continuar con el modo de reglas.')
    consumo++
    s.llamadas++
    const r = await modelo.enviar(m,herramientas,maxTokens-s.tokens)
    s.tokens += r.tokens
    return r
  }
  async function chat(raw:unknown):Promise<Turno> {
    const {sessionId,message,modo} = entrada.parse(raw)
    return acceso(async () => {
      const s = await sesion(sessionId)
      s.actividad=Date.now()
      const ctx:Contexto = {directory:'.',sessionId,archivos:s.archivos,exclusivo:s.exclusivo}
      const toolCalls:Llamada[] = []
      const base = {toolCalls,modo}
      async function registrar(nombre:string,argumentos:unknown,resumen:unknown) {
        const item = {nombre,argumentos,resultado:resumen}
        toolCalls.push(item)
        await s.archivos.anexar('out/log.jsonl',JSON.stringify({ts:new Date().toISOString(),sessionId,...item})+'\n')
      }
      async function llamar<T>(nombre:string,tool:{execute(a:unknown,c:Contexto):Promise<string>},args:unknown, contexto=ctx):Promise<Resultado<T>> {
        const r = resultado<T>(await tool.execute(args,contexto))
        const a = args as Record<string,unknown>
        await registrar(nombre,{caso:a.caso,...('paquete' in a?{paquete:'expediente de la herramienta anterior'}:{}),
          ...('derivados' in a?{derivados:a.derivados}:{}),...('confirmado' in a?{confirmado:a.confirmado}:{}),
          ...('payload' in a?{payload:a.payload?'vista previa validada':null}:{})}, r)
        return r
      }
      function hecho(orden:OrdenCreada) {
        return (orden.idempotente?'La orden ya existía: ':'Orden creada: ')+orden.numero_oc+'. Evidencia: '+orden.evidencia
      }
      async function ejecutar():Promise<Turno> {
        const p=s.pendiente
        if (confirma.test(message) || cancela.test(message)) {
          if (!p) return {...base,reply:'Esta sesión no tiene una orden pendiente de confirmación.',needsConfirmation:false}
          if (cancela.test(message)) {
            s.pendiente=undefined
            return {...base,reply:'Confirmación cancelada. No se creó una orden nueva.',needsConfirmation:false}
          }
          const c=await llamar<OrdenCreada>('oc_crear',crear,{caso:p.caso,payload:p.payload,confirmado:true},{...ctx,autorizado:p.caso})
          if (!c.ok) return {...base,reply:c.error,needsConfirmation:true,error:true}
          s.pendiente=undefined
          return {...base,reply:hecho(c.data),needsConfirmation:false,...p,orden:c.data}
        }
        const ids=[...new Set(message.toLowerCase().match(/\bsol-00[1-6]\b/g) ?? [])]
        const candidato=z.enum(casos).safeParse(ids.length===1?ids[0]:null)
        if (!candidato.success) return {...base,reply:'Indica un único expediente entre sol-001 y sol-006.'+(p?' Tienes una confirmación pendiente.':''),needsConfirmation:!!p}
        let caso=candidato.data
        let soloVista=vistaPrevia.test(message)
        let conversacion:MensajeModelo[]|undefined
        if (modo==='ia') {
          conversacion=[{tipo:'usuario',texto:message}]
          const r=await modeloSeguro(s,conversacion,[toolModelo])
          const llamada=r.llamadas[0]
          const a=seleccion.safeParse(llamada?.args)
          if (r.llamadas.length!==1 || llamada?.nombre!==toolModelo.nombre || !a.success || a.data.caso!==caso) {
            await registrar(toolModelo.nombre,llamada?.args ?? {},{ok:false,error:'Selección inválida del modelo'})
            return {...base,reply:'El modelo no seleccionó el expediente indicado. Reintenta o usa el modo de reglas.',needsConfirmation:!!p,error:true}
          }
          caso=a.data.caso
          soloVista ||= a.data.solo_vista
          conversacion.push({tipo:'modelo',original:r.original})
          await registrar(toolModelo.nombre,{caso,solo_vista:soloVista},{ok:true,data:{caso}})
        }
        s.pendiente=undefined
        const lectura=await llamar<Paquete>('oc_leer_paquete',leer_paquete,{caso})
        if (!lectura.ok) {
          await registrarEvaluacion(ctx,caso,caso,'error',undefined,lectura.error)
          return {...base,caso,reply:lectura.error+' Solicita los adjuntos corregidos.',needsConfirmation:false,error:true}
        }
        const paquete=lectura.data
        const control=await llamar<Validacion>('oc_validar',validar,{caso,paquete})
        if (!control.ok) {
          await registrarEvaluacion(ctx,caso,paquete.solicitud?.solicitud_id ?? caso,'error',undefined,control.error)
          return {...base,caso,reply:control.error,needsConfirmation:false,error:true}
        }
        const v=control.data
        const datos={...base,caso,validacion:v}
        let turno:Turno
        if (!v.apta) {
          await registrarEvaluacion(ctx,caso,paquete.solicitud?.solicitud_id ?? caso,'bloqueado',v)
          turno={...datos,reply:v.bloqueos.map(x=>x.codigo+' · '+x.detalle+'. '+x.accion).join('\n'),needsConfirmation:false}
        } else {
          const borrador=await llamar('oc_construir_payload',construir_payload,{caso,paquete,derivados:v.derivados})
          if (!borrador.ok) {
            await registrarEvaluacion(ctx,caso,paquete.solicitud?.solicitud_id ?? caso,'error',v,borrador.error)
            return {...datos,reply:borrador.error,needsConfirmation:false,error:true}
          }
          const payload=ordenSchema.parse(borrador.data)
          const evidencia=await llamar('oc_generar_evidencia',generar_evidencia,{caso})
          if (!evidencia.ok) {
            await registrarEvaluacion(ctx,caso,payload.referencia.solicitud_id,'error',v,evidencia.error)
            return {...datos,payload,reply:evidencia.error,needsConfirmation:false,error:true}
          }
          if (v.confirmaciones.length || soloVista) {
            await registrarEvaluacion(ctx,caso,payload.referencia.solicitud_id,'pendiente',v)
            s.pendiente={caso,payload,validacion:v}
            const texto=v.confirmaciones.map(x=>x.codigo+' · '+x.detalle+'. '+x.accion).join('\n')
            const total=paquete.solicitud!.valor_total
            turno={...datos,payload,reply:(texto?texto+'\n':'')+'Vista previa de '+moneda(total,payload.moneda)+'. ¿Confirmas crear la orden?',needsConfirmation:true}
          } else {
            const c=await llamar<OrdenCreada>('oc_crear',crear,{caso,payload})
            turno=c.ok?{...datos,payload,reply:hecho(c.data),orden:c.data,needsConfirmation:false}
              :{...datos,payload,reply:c.error,needsConfirmation:false,error:true}
          }
        }
        if (conversacion && maxIteraciones>1) {
          conversacion.push({tipo:'herramienta',nombre:toolModelo.nombre,datos:{caso,resultado:turno.reply}})
          try { await modeloSeguro(s,conversacion,[toolModelo]) } catch { /* El estado oficial ya se produjo. */ }
        }
        return turno
      }
      let respuesta:Turno
      try { respuesta=await ejecutar() }
      catch(err) { respuesta={...base,reply:err instanceof Error?err.message:'Error inesperado.',needsConfirmation:!!s.pendiente,error:true} }
      s.historial.push({message,respuesta})
      if(s.historial.length>25) s.historial.shift()
      await s.archivos.escribir('out/sesiones/'+sessionId+'.json',bytes(JSON.stringify({
        pendiente:s.pendiente,historial:s.historial,tokens:s.tokens,llamadas:s.llamadas,
      })))
      return respuesta
    })
  }
  return {chat, historial:async(id:string)=>(await sesion(id)).historial,
    archivos:(id:string)=>crearArchivos(id), salud:()=>({ok:true,provider:modelo.proveedor,model:modelo.modelo})}
}
