import { leerTexto, type Archivos } from '../storage.ts'
import type { OrdenCompra, Proveedor } from '../types.ts'
import type { SapAdapter } from './adapter.ts'

type Registro = { numero_oc: string; fecha: string; orden: OrdenCompra }
export class SapSimulado implements SapAdapter {
  constructor(private readonly fs: Archivos, private readonly proveedores: Proveedor[]) {}
  async consultarProveedor(nit: string) {
    const p = this.proveedores.find(p => p.nit === nit)
    return p ? { codigo_sap: p.codigo_sap, activo: p.activo } : null
  }
  private async ordenes(): Promise<Registro[]> {
    const texto = await leerTexto(this.fs, 'out/sap/ordenes.jsonl')
    return texto?.trim().split('\n').filter(Boolean).map(linea => JSON.parse(linea)) ?? []
  }
  async buscarOrdenPorReferencia(id: string) {
    return (await this.ordenes()).find(registro => registro.orden.referencia.solicitud_id === id) ?? null
  }
  async crearOrden(orden: OrdenCompra) {
    const registros = await this.ordenes()
    const existente = registros.find(registro => registro.orden.referencia.solicitud_id === orden.referencia.solicitud_id)
    if (existente) return { numero_oc: existente.numero_oc, fecha: existente.fecha }
    const numero_oc = String(4500000001 + registros.length)
    const fecha = new Date().toISOString()
    await this.fs.anexar('out/sap/ordenes.jsonl', JSON.stringify({ numero_oc, fecha, orden }) + '\n')
    return { numero_oc, fecha }
  }
}
