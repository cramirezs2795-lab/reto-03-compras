import { z } from 'zod'
import { servicio } from './agente.ts'
import { Gemini } from './llm/gemini.ts'
import type { Archivos } from './storage.ts'

type Entorno = Record<string,string|undefined>
const limite=(v:string|undefined,d:number,max:number) => Number.isInteger(Number(v))&&Number(v)>0?Math.min(Number(v),max):d
export function http(env:Entorno,pagina:string,prompt:string,conocimiento:string,crearArchivos:(id:string)=>Archivos) {
  const api=servicio({crearArchivos,modelo:new Gemini(env.GEMINI_MODEL||'gemini-3.1-flash-lite',env.GEMINI_API_KEY||'',prompt+'\n'+conocimiento),
    maxIteraciones:limite(env.MAX_ITERATIONS,8,25),maxTokens:limite(env.MAX_SESSION_TOKENS,40000,80000),
    maxLlamadas:limite(env.MAX_HOURLY_MODEL_CALLS,80,300)})
  return async (req:Request):Promise<Response> => {
    const ruta=new URL(req.url).pathname
    if(req.method==='GET'&&ruta==='/') return new Response(pagina,{headers:{'Content-Type':'text/html; charset=utf-8'}})
    if(req.method==='GET'&&ruta==='/api/health') return Response.json(api.salud())
    const sesion=ruta.match(/^\/api\/sessions\/([a-f0-9-]{36})$/i)
    if(req.method==='GET'&&sesion) return Response.json(await api.historial(sesion[1]))
    const archivo=ruta.match(/^\/api\/evidencia\/([a-f0-9-]{36})\/(sol-00[1-6])\/(aprobacion\.(txt|pdf)|trazabilidad\.json)$/i)
    if(req.method==='GET'&&archivo) {
      const datos=await api.archivos(archivo[1])?.leer('out/'+archivo[2]+'/'+archivo[3])
      if(!datos) return Response.json({error:'Archivo no disponible.'},{status:404})
      return new Response(new Uint8Array(datos),{headers:{'Content-Type':archivo[4]==='pdf'?'application/pdf':'text/plain; charset=utf-8',
        'Content-Disposition':'attachment; filename="'+archivo[3]+'"','Cache-Control':'no-store'}})
    }
    if(req.method==='POST'&&ruta==='/api/chat') {
      try {
        const texto=await req.text()
        if(texto.length>4096) return Response.json({error:'Mensaje demasiado largo.'},{status:413})
        return Response.json(await api.chat(JSON.parse(texto)),{headers:{'Cache-Control':'no-store'}})
      } catch(e) {
        if(e instanceof z.ZodError||e instanceof SyntaxError) return Response.json({error:'Sesión o mensaje inválido.'},{status:400})
        return Response.json({error:'No se pudo procesar el turno. Puedes reintentar.'},{status:503})
      }
    }
    return Response.json({error:'Ruta no encontrada.'},{status:404})
  }
}
