import { z } from 'zod'
import type { AdaptadorLLM, MensajeModelo, HerramientaModelo } from './adapter.ts'

const respuestaSchema = z.object({
  candidates: z.array(z.object({ content: z.object({
    role: z.string().optional(),
    parts: z.array(z.object({
      functionCall: z.object({ name:z.string(), id:z.string().optional(), args:z.unknown() }).optional(),
    }).passthrough()),
  }).optional() })).optional(),
  usageMetadata: z.object({ totalTokenCount:z.number().optional() }).optional(),
})

export class Gemini implements AdaptadorLLM {
  proveedor = 'Google Gemini'
  constructor(readonly modelo: string, private readonly clave: string, private readonly instrucciones: string) {}

  async enviar(mensajes: MensajeModelo[], herramientas: HerramientaModelo[], limite: number) {
    if (!this.clave) throw new Error('Configura GEMINI_API_KEY en el servidor para usar el agente con IA.')
    const contents = mensajes.map(m => {
      if (m.tipo === 'usuario') return { role:'user', parts:[{text:m.texto}] }
      if (m.tipo === 'modelo') return m.original
      return { role:'user', parts:[{functionResponse:{name:m.nombre, ...(m.id ? {id:m.id} : {}),response:m.datos}}] }
    })
    let res: Response
    try {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(this.modelo) + ':generateContent', {
        method:'POST',
        headers:{'Content-Type':'application/json','x-goog-api-key':this.clave},
        signal:AbortSignal.timeout(12000),
        body:JSON.stringify({
          systemInstruction:{parts:[{text:this.instrucciones}]}, contents,
          tools: herramientas.length ? [{functionDeclarations:herramientas.map(h=>({name:h.nombre,description:h.descripcion,parametersJsonSchema:h.parametros}))}] : undefined,
          toolConfig:herramientas.length ? {functionCallingConfig:{mode:mensajes.length===1?'ANY':'NONE'}} : undefined,
          generationConfig:{temperature:0,maxOutputTokens:Math.max(64,Math.min(limite,384)),thinkingConfig:{thinkingLevel:"MINIMAL"}},
        }),
      })
    } catch {
      throw new Error('Gemini no respondió dentro del tiempo disponible o hubo un problema de conexión.')
    }
    if (!res.ok) {
      if (res.status===429) throw new Error('Gemini alcanzó el límite de cuota. Reintenta o usa el modo de reglas.')
      if (res.status===400 || res.status===401 || res.status===403) throw new Error('Gemini rechazó la solicitud (HTTP ' + res.status + '). Revisa la clave, el modelo o el acceso del proyecto.')
      throw new Error('El proveedor devolvió HTTP ' + res.status + '. La sesión sigue disponible.')
    }
    const datos = respuestaSchema.parse(await res.json())
    const original = datos.candidates?.[0]?.content
    return {
      original, tokens:datos.usageMetadata?.totalTokenCount ?? 384,
      llamadas:original?.parts.flatMap(p=>p.functionCall?[{nombre:p.functionCall.name,id:p.functionCall.id,args:p.functionCall.args}]:[]) ?? [],
    }
  }
}
