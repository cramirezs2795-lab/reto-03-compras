---
name: ordenes-compra
description: Controles y manejo de excepciones de órdenes de compra
---
# Órdenes de compra
Validar proveedor y aprobador contra sus maestros, centro y subárea, tope y consistencia aritmética.
Comparar el total de solicitud con cotización, con tolerancia del 2 %. Derivar IVA y pago cuando
falte, confirmar IVA, diferencias o ausencia de cotización, factura previa o aprobación previa.
Una confirmación no elimina un bloqueo. La orden conserva los montos de solicitud.
Registrar evidencia y trazabilidad, y reutilizar el número existente por solicitud.
