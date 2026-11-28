export type Archivos = {
  leer(ruta: string): Promise<Uint8Array | null>
  escribir(ruta: string, datos: Uint8Array): Promise<void>
  anexar(ruta: string, datos: string): Promise<void>
}
export const bytes = (texto: string) => new TextEncoder().encode(texto)
export async function leerTexto(fs: Archivos, ruta: string) {
  const datos = await fs.leer(ruta)
  return datos ? new TextDecoder().decode(datos) : null
}
export async function sha256(texto: string) {
  const datos = await crypto.subtle.digest('SHA-256', bytes(texto))
  return [...new Uint8Array(datos)].map(n => n.toString(16).padStart(2, '0')).join('')
}
export function memoria(fixtures: Record<string, string>): Archivos {
  const datos = new Map<string, Uint8Array>()
  return {
    async leer(ruta) {
      return datos.get(ruta) ?? (Object.hasOwn(fixtures, ruta) ? bytes(fixtures[ruta]) : null)
    },
    async escribir(ruta, valor) { datos.set(ruta, valor) },
    async anexar(ruta, texto) {
      datos.set(ruta, bytes((datos.has(ruta) ? new TextDecoder().decode(datos.get(ruta)) : '') + texto))
    },
  }
}
export function serializar() {
  let cola = Promise.resolve()
  return function ejecutar<T>(tarea: () => Promise<T>): Promise<T> {
    const resultado = cola.then(tarea)
    cola = resultado.then(() => {}, () => {})
    return resultado
  }
}
