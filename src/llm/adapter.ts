export type HerramientaModelo = {
  nombre: string
  descripcion: string
  parametros: Record<string, unknown>
}
export type MensajeModelo =
  | { tipo: 'usuario'; texto: string }
  | { tipo: 'modelo'; original: unknown }
  | { tipo: 'herramienta'; nombre: string; id?: string; datos: Record<string, unknown> }
export type RespuestaModelo = {
  original: unknown
  tokens: number
  llamadas: { nombre: string; id?: string; args: unknown }[]
}
export interface AdaptadorLLM {
  proveedor: string
  modelo: string
  enviar(mensajes: MensajeModelo[], herramientas: HerramientaModelo[], limite: number): Promise<RespuestaModelo>
}
