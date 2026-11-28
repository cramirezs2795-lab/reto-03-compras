# Reto 3 · Órdenes de compra SAP

[Probar el chat](https://reto3-compras-carlos.merrycrystal2.chatgpt.site)
| [Repositorio](https://github.com/cramirezs2795-lab/reto-03-compras)

## Ejecutar en local

Requiere Node 20.19 o superior. Crea un archivo `.env` a partir de `.env.example`.
En `GEMINI_API_KEY` configura una clave de Google AI Studio. `GEMINI_MODEL`,
`PORT`, `MAX_ITERATIONS`, `MAX_SESSION_TOKENS` y `MAX_HOURLY_MODEL_CALLS` son opcionales.

```sh
npm ci && npm run dev
```

Abre http://localhost:3000. Prueba «Procesa sol-004, muéstrame la orden y espera mi
confirmación». Luego confirma. Puedes descargar la evidencia y ver cada llamada.
El modo «Validación sin IA» permite probar los controles sin clave.

## Pruebas

```sh
npm ci
npm test
npm run check
npm run build
```

`npm test` ejecuta los seis expedientes sin proveedor LLM. Limpia `out` al iniciar
y comprueba RC1 a RC10, idempotencia, confirmaciones, evidencia y entradas inválidas.
En local los artefactos quedan en `out`; el despliegue conserva artefactos en memoria
por sesión y permite descargar la evidencia y la trazabilidad desde el chat.

## API

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/health` | Proveedor y modelo |
| POST | `/api/chat` | Envía `sessionId` UUID, `message` y `modo` opcional `ia` o `reglas` |
| GET | `/api/sessions/:id` | Historial de la sesión |
| GET | `/api/evidencia/:id/:caso/:archivo` | Evidencia TXT o PDF y trazabilidad |

Usa únicamente los datos simulados del reto. El despliegue empaqueta un Worker con
`npm run build` y requiere configurar `GEMINI_API_KEY` como secreto del servidor.
