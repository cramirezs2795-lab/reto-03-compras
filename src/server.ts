import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { archivosLocales } from './archivos-locales.ts'
import { http } from './http.ts'

const [pagina,prompt,conocimiento]=await Promise.all(['web/index.html','agent/prompt.md','src/knowledge/ordenes-compra.md'].map(r=>readFile(r,'utf8')))
const fs=archivosLocales(process.cwd())
const ejecutar=http(process.env,pagina,prompt,conocimiento,()=>fs)
createServer(async(req,res)=>{
  try {
    const partes:Buffer[]=[]
    let longitud=0
    for await(const parte of req) {
      longitud+=parte.length
      if(longitud>4096) { res.writeHead(413).end(); return }
      partes.push(parte)
    }
    const metodo=req.method ?? 'GET'
    const r=await ejecutar(new Request('http://localhost'+(req.url ?? '/'),{method:metodo,body:metodo==='POST'?Buffer.concat(partes):undefined}))
    res.writeHead(r.status,Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch { res.writeHead(500).end('Error interno') }
}).listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Chat listo en el puerto '+(process.env.PORT||3000)))
