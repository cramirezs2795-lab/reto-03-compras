import { readFile, writeFile } from 'node:fs/promises'

const archivos = [
  ['agent/prompt.md', 'modulo/agent.md', [
    'description: Agente para preparar y crear órdenes de compra simuladas',
    'mode: primary',
    'permission:',
    '  edit: deny',
    '  bash: deny',
  ]],
  ['src/knowledge/ordenes-compra.md', 'modulo/skill/ordenes-compra/SKILL.md', [
    'name: ordenes-compra',
    'description: Controles y manejo de excepciones de órdenes de compra',
  ]],
]
for (const [fuente, destino, campos] of archivos) {
  const contenido = ['---', ...campos, '---', ''].join('\n') + await readFile(fuente, 'utf8')
  if (process.argv.includes('--check')) {
    if (await readFile(destino, 'utf8') !== contenido) throw new Error(destino + ' difiere de la fuente')
  } else await writeFile(destino, contenido)
}
