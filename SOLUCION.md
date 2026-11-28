# Solución · Agente de órdenes de compra

## 1. Problema

Compras necesita preparar órdenes en SAP con menos digitación, verificar la autoridad de quien aprobó y dejar evidencia de las órdenes retroactivas.

## 2. Arquitectura

```mermaid
flowchart LR
  Chat["Chat"] --> API["Backend y sesión"]
  API --> Gemini["Adaptador Gemini"]
  API --> Tools["Herramientas OC"]
  Tools --> Data["Maestros, expedientes y registros"]
```

El comportamiento está en `agent/prompt.md`, el conocimiento en `src/knowledge/ordenes-compra.md`
y la ejecución en `src/tools/oc.ts`. `src/sap/mock.ts` implementa `SapAdapter`.
Node usa archivos. El Worker usa la misma interfaz de archivos sobre almacenamiento aislado
por sesión mediante D1. Zod valida contratos,
pdf-lib genera evidencia, tsx ejecuta TypeScript en Node y esbuild empaqueta el Worker.

## 3. Ciclo del agente

Gemini interpreta el mensaje y llama a `examinar_expediente`. El backend exige que
el identificador aparezca de forma inequívoca en el mensaje. Ejecuta las herramientas
en orden, entrega el resultado al modelo y muestra un resumen generado por el backend
desde los resultados oficiales. Las llamadas se registran en el historial y en
`out/log.jsonl` mediante la interfaz de archivos. Se hacen como máximo dos rondas de
modelo por turno, o una si el límite configurado es uno. El backend limita las
llamadas por sesión e instancia y el consumo de tokens por sesión. Cada llamada
tiene timeout. El modo sin IA aplica las mismas herramientas.

Para una excepción se registra el intento pendiente y se conserva un borrador
en la sesión. «Confirmo» autoriza ese borrador en el siguiente turno. La herramienta
de creación vuelve a leer y validar las fuentes antes de escribir. El diálogo
permite cancelar y el modelo carece de autoridad para aprobar excepciones.

## 4. Modelo y costo

Gemini 3.1 Flash-Lite admite llamadas a funciones y tiene nivel gratuito sujeto a
disponibilidad y cuota del proyecto. Con dos llamadas, una estimación operativa de
3.000 tokens de entrada y 400 de salida por caso se calcula como
`0.003 × tarifa de entrada por millón + 0.0004 × tarifa de salida por millón`.
El flujo de reglas y las pruebas automatizadas no consumen API.
[Tarifas oficiales de Gemini](https://ai.google.dev/gemini-api/docs/pricing).

## 5. Matriz de controles

| Regla | Implementación |
|---|---|
| RC1 | Busca por NIT normalizado si está informado. En su ausencia coteja el nombre normalizado. Exige proveedor activo. |
| RC2 | Verifica el texto de aprobación y el correo del aprobador para el centro indicado. |
| RC3 | Compara total con el tope del aprobador aplicable. |
| RC4 | Comprueba que la subárea pertenezca al centro. |
| RC5 | Pide confirmación si falta cotización o si la diferencia supera el 2 %. Presenta ambos montos y conserva el valor solicitado. |
| RC6 | Deriva el IVA del proveedor y pide confirmación. Valida el código contra catálogo. |
| RC7 | Deriva la condición de pago, la informa y comprueba el catálogo. |
| RC8 | Marca como retroactiva la factura anterior a la solicitud y exige confirmación. La marca queda en el CSV. |
| RC9 | Pide confirmación cuando la aprobación precede a la fecha de solicitud. |
| RC10 | Verifica cantidad por precio unitario con tolerancia de una unidad monetaria. |

RC5 fue la más delicada. Confirmar la diferencia permite continuar con la solicitud
original, cuyo valor está respaldado por la aprobación. Cambiar al precio cotizado
requeriría validar nuevamente el monto y su aprobación.

## 6. Adaptador SAP real

Primero validaría edición y versión de SAP, permisos para crear órdenes, soporte
de adjuntos y entorno de pruebas. Si existe S/4HANA con el servicio disponible,
propondría OData `API_PURCHASEORDER_PROCESS_SRV` mediante una integración administrada.
Para instalaciones sin ese servicio evaluaría `BAPI_PO_CREATE1` a través de un
conector autorizado.

| Payload | Destino propuesto |
|---|---|
| Sociedad, organización, proveedor, moneda y pago | Cabecera de orden |
| Número, descripción, cantidad, unidad, precio e IVA | Posición; validar catálogo y tratamiento de impuestos |
| Centro de costo y subárea | Imputación contable y campo de extensión aprobado, de ser necesario |
| Solicitud, correo y referencia de cotización | Referencia externa y metadatos de correlación |
| Evidencia, hash y excepciones | Adjuntos y bitácora auditable |

Usaría identidad técnica con privilegios mínimos, credenciales en un gestor de
secretos y conectividad autorizada. Antes de crear, reservaría una referencia única
por solicitud en un registro transaccional. Si SAP confirma la orden y falla el
adjunto, mantendría su número y reintentaría solo el adjunto. Si la respuesta es
ambigua, consultaría por referencia antes de repetir la creación. Como plan B,
generaría una plantilla de carga aprobada y un paquete de evidencia para registro
manual y reconciliación.

## 7. Compras retroactivas

Una factura anterior a la solicitud indica que la orden se usa para regularizar
una compra que ya avanzó. Compras pierde la oportunidad de revisar precio,
presupuesto y autoridad antes del compromiso. La marca es una señal de control.
Su causa puede ser una urgencia justificada, una excepción recurrente o un
problema de datos que merece revisión.

Propondría exigir una referencia de OC en el pedido y medir semanalmente el
porcentaje de órdenes retroactivas y su monto por área y proveedor. Contaría
órdenes únicas emitidas, separando intentos, confirmaciones y reintentos. Para
urgencias, habilitaría una excepción previa documentada, con responsable y plazo de
regularización. Tras construir una línea base, Dirección puede fijar umbrales y
revisar las causas recurrentes con Compras y Auditoría.

## 8. Decisiones

| Decisión | Alternativa evaluada y motivo |
|---|---|
| Controles deterministas | Aplicarlos con el modelo dificulta reproducir resultados y auditar decisiones. |
| Regenerar el payload de fuentes oficiales al crear | Confiar en un payload sugerido por el modelo permitiría modificar valores aprobados. |
| Archivos en Node y D1 en el Worker | D1 mantiene la confirmación entre solicitudes atendidas por diferentes instancias. |
| Respuestas de negocio generadas por el backend | Dejar los números de OC o los montos a la redacción del modelo introduce riesgo de afirmaciones incorrectas. |

## 9. Supuestos

Los expedientes son ficticios. Se compara la fecha calendario local que consta
en el correo. El catálogo corresponde al centro y moneda del expediente. La
unidad es H para bolsas de horas y UN en los demás expedientes de ejemplo. La
OC simulada conserva los precios suministrados en la solicitud; el precio neto
y los impuestos se validarán con SAP antes de una integración real.

## 10. Cobertura

| Historia | Estado | Para producción |
|---|---|---|
| HU1 · Leer paquete | Hecho para formatos suministrados | Ingestión de correo y formatos binarios. |
| HU2 · Validar | Hecho | Maestros vigentes y homologación contable. |
| HU3 · Construir OC | Hecho | Homologación de extensiones y unidades. |
| HU4 · Evidencia | Hecho en TXT y PDF | Retención, correo firmado y políticas de auditoría. |
| HU5 · Crear | Hecho en simulación | Persistencia, control concurrente entre instancias y reconciliación SAP. |
| HU6 · Errores | Hecho para casos probados | Telemetría, monitoreo de fallos y operación de reintentos. |

## 11. Uso de IA

Se usó ChatGPT Codex para revisar el PRD, proponer criterios, implementar el
código, ejecutar pruebas y preparar el despliegue. Se descartó delegar la
validación monetaria o la autorización al modelo. Gemini se usa en ejecución
para interpretar la solicitud y seleccionar la herramienta.

## 12. Riesgos

En producción se requieren identidad corporativa, permisos por rol y registro
duradero de auditoría. Las confirmaciones identificarán a una persona autorizada.
El modelo recibe el mensaje del chat y un resumen del resultado, sujeto a
política de datos. Se debe aplicar filtrado de datos sensibles, límites de
consumo centralizados, monitoreo, reconciliación y pruebas con SAP de calidad.

## Bonus · Módulo reutilizable

`modulo` exporta las herramientas existentes con un contexto de archivos Node.
El prompt y el conocimiento se generan desde sus fuentes canónicas y se
comparan en `npm run test:modulo`. La prueba crea una orden en un directorio
temporal tras verificar que una confirmación sin autorización se rechaza.
