import { http } from './http.ts'
import { archivosD1, type D1 } from './d1.ts'
import pagina from '../web/index.html'
import prompt from '../agent/prompt.md'
import conocimiento from './knowledge/ordenes-compra.md'
import fixtures from '../dist/fixtures.json' with { type: 'json' }

let ejecutar:ReturnType<typeof http>|undefined
export default { fetch(req:Request,env:Record<string,string|undefined> & {DB:D1}) {
  ejecutar ??= http(env,pagina,prompt,conocimiento,id=>archivosD1(env.DB,id,fixtures))
  return ejecutar(req)
} }
