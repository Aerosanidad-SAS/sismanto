# Flujos

## Mantenimientos (historial)

- Entran ADMIN, ANALISTA y MANTENIMIENTO. «Cargar facturas» solo lo ve quien tiene `mantenimiento.pantalla.facturas`.
- Una fila es una **visita**: registros del mismo vehículo, fecha, factura y proveedor. Se abre para ver cada trabajo.
- Los filtros viven en los encabezados (en celular, en el botón «Filtros») y quedan en la URL; `?mPlaca=XXX` es el enlace «Ver historial» del Plan preventivo.
- Las pestañas (Sin factura, Sin soporte) solo aparecen cuando hay algo pendiente.
- El total suma lo filtrado y excluye lo rechazado.

## Trabajos sin factura

- Se anota con un motivo: **factura por llegar** (pendiente) o **trabajo propio** (no tendrá factura).
- Se concilia al cargar la factura, o asociando la anotación a un registro ya facturado del mismo vehículo.

## Trabajos por programar

- Se abre desde Plan preventivo. Junta novedades abiertas y trabajos del plan vencidos o por vencer, por gravedad: primero lo que afecta la operación, luego novedades graves, plan vencido, demás novedades y por vencer. Se puede filtrar por origen.
- Quien administra marca **Hoy** (proveedor opcional) o **Aplazar** (fecha y motivo). Aplazar algo que compromete la operación pide confirmación.
- El trabajo sale de la lista al cerrar la novedad o registrar el mantenimiento, no al decidir.

## Servicios por OVEM (ADMIN)

- El OVEM sale del servicio; si no lo guarda (importados de SISRES), del nombre escrito; y si es de hoy, del turno del móvil, marcado «según el turno».
