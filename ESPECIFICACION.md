# Criterios de aceptación · reto 3

| Caso | Estado inicial esperado | Control | Creación |
|---|---|---|---|
| sol-001 | Apta | Flujo normal | Automática, idempotente al repetir |
| sol-002 | Bloqueada | RC1 · Proveedor inexistente | Cero órdenes |
| sol-003 | Bloqueada | RC2 · Aprobador de otro centro | Cero órdenes |
| sol-004 | Pendiente | RC5 · COP 25.000.000 frente a COP 26.500.000 | Tras confirmación, por el valor de solicitud |
| sol-005 | Pendiente | RC8 · Factura anterior a solicitud | Tras confirmación, retroactiva en CSV |
| sol-006 | Pendiente | RC6 · IVA por defecto C1; RC7 · Pago derivado Z030 | Tras confirmación de IVA |

Cada intento deja una fila de control. Las herramientas son la única fuente de montos y atributos.
La confirmación queda vinculada al caso y a la sesión; nunca habilita un bloqueo.
