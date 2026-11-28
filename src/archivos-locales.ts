import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import type { Archivos } from './storage.ts'

export function archivosLocales(directory: string): Archivos {
  const raiz = resolve(directory)
  function rutaAbsoluta(ruta: string) {
    const destino = resolve(raiz, ruta)
    if (!destino.startsWith(raiz + sep)) throw new Error('Ruta fuera del proyecto')
    return destino
  }
  return {
    async leer(ruta) {
      try { return await readFile(rutaAbsoluta(ruta)) }
      catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null; throw err }
    },
    async escribir(ruta, datos) {
      const destino = rutaAbsoluta(ruta)
      await mkdir(dirname(destino), { recursive: true })
      await writeFile(destino, datos)
    },
    async anexar(ruta, datos) {
      const destino = rutaAbsoluta(ruta)
      await mkdir(dirname(destino), { recursive: true })
      await appendFile(destino, datos)
    },
  }
}
