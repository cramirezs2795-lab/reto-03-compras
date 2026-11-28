import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'

const carpeta='fixtures/reto-03'
const fixtures={}
async function cargar(ruta) {
  for(const e of await readdir(ruta,{withFileTypes:true})) {
    const archivo=ruta+'/'+e.name
    if(e.isDirectory()) await cargar(archivo)
    else fixtures[archivo]=await readFile(archivo,'utf8')
  }
}
await cargar(carpeta)
await mkdir('dist',{recursive:true})
await writeFile('dist/fixtures.json',JSON.stringify(fixtures))
await build({entryPoints:['src/worker.ts'],bundle:true,format:'esm',outfile:'dist/server/index.js',
  loader:{'.html':'text','.md':'text'},minify:true})
