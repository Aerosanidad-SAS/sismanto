# Flujos

## Mantenimientos (historial)

- Entran ADMIN, ANALISTA y MANTENIMIENTO. «Cargar facturas» solo lo ve quien tiene `mantenimiento.pantalla.facturas`.
- Una fila es una **visita**: registros del mismo vehículo, fecha, factura y proveedor. Se abre para ver cada trabajo.
- Los filtros viven en los encabezados (en celular, en el botón «Filtros») y quedan en la URL; `?mPlaca=XXX` es el enlace «Ver historial» del Plan preventivo.
- Las pestañas (Por aprobar, Sin factura, Sin soporte) solo aparecen cuando hay algo pendiente.
- El total suma lo filtrado y excluye lo rechazado.
