import { http } from './http.ts'
import { memoria } from './storage.ts'
import pagina from '../web/index.html'
import prompt from '../agent/prompt.md'
import conocimiento from './knowledge/ordenes-compra.md'
import fixtures from '../dist/fixtures.json' with { type: 'json' }

let ejecutar:ReturnType<typeof http>|undefined
export default { fetch(req:Request,env:Record<string,string|undefined>) {
  ejecutar ??= http(env,pagina,prompt,conocimiento,()=>memoria(fixtures))
  return ejecutar(req)
} }
