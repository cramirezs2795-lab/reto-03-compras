import { bytes, type Archivos } from './storage.ts'

export interface D1 {
  prepare(sql:string): {
    bind(...args:(string|Uint8Array)[]): { first<T>():Promise<T|null>; run():Promise<unknown> }
  }
}

export function archivosD1(db:D1,id:string,fixtures:Record<string,string>):Archivos {
  return {
    async leer(ruta) {
      if(Object.hasOwn(fixtures,ruta)) return bytes(fixtures[ruta])
      const fila=await db.prepare('SELECT datos FROM archivos WHERE sesion=? AND ruta=?').bind(id,ruta).first<{datos:number[]}>()
      return fila ? new Uint8Array(fila.datos) : null
    },
    async escribir(ruta,datos) {
      await db.prepare('INSERT INTO archivos VALUES (?,?,?) ON CONFLICT(sesion,ruta) DO UPDATE SET datos=excluded.datos').bind(id,ruta,datos).run()
    },
    async anexar(ruta,datos) {
      await db.prepare('INSERT INTO archivos VALUES (?,?,?) ON CONFLICT(sesion,ruta) DO UPDATE SET datos=CAST(archivos.datos || excluded.datos AS BLOB)').bind(id,ruta,bytes(datos)).run()
    },
  }
}
