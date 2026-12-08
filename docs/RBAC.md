# RBAC — matriz de permisos por tabla

Fuente de verdad de los roles: `src/lib/auth-utils.ts` (`UserRole`). Las políticas viven en `scripts/migrations/`. Este
archivo documenta la matriz de cada tabla nueva (regla del proyecto: toda tabla nueva lleva RLS y su matriz aquí).
Las tablas anteriores a 159 aún no están documentadas aquí.

## vehicle_circulacion_historial (migración 159)

Bitácora append-only de retiros (FDC, fuera de circulación) y reintegros de vehículos.

| Rol | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| ADMIN | ✓ | solo vía `marcar_fuera_de_circulacion` / `reintegrar_a_circulacion` | ✗ | ✗ |
| ANALISTA, GERENCIAL, MANTENIMIENTO, REGULACION, COORDINACION | ✓ | ✗ | ✗ | ✗ |
| OVEM, MEDICO, AUXILIAR_ENFERMERIA, VISTA, demás | ✗ | ✗ | ✗ | ✗ |

## vehicles.fuera_circulacion_desde / fuera_circulacion_motivo (migración 159)

| Acción | Quién | Cómo se hace cumplir |
|---|---|---|
| Marcar FDC (con fecha ≤ hoy y motivo 5–500) | solo ADMIN | función `marcar_fuera_de_circulacion` (SECURITY DEFINER, valida `get_user_role()`) |
| Reintegrar (con motivo) | solo ADMIN | función `reintegrar_a_circulacion` |
| UPDATE directo de las columnas | nadie desde la app | trigger `trg_vehicles_circulacion_protegida` (aunque REGULACION y ANALISTA tengan UPDATE sobre `vehicles`) |
| Crear preop, programación, titular, asignación, solicitud de asignación o servicio sobre un vehículo FDC | nadie desde la app | triggers `trg_*_vehiculo_en_circulacion` (la clave de servicio y el ETL quedan por fuera para cargar historia) |
| Cargar mantenimiento, factura, ítem del plan o combustible a un vehículo FDC | solo ADMIN (override explícito: casilla «Incluir vehículos fuera de circulación» en nuevo mantenimiento, cargar facturas y revisión de facturas; queda en auditoría) | triggers `trg_maintenance_records_fdc_solo_admin`, `trg_fuel_logs_fdc_solo_admin`, `trg_vehicle_maintenance_log_fdc_solo_admin` + `revisarCargaSobreFdc` en las acciones; cargas masivas e importación de combustible rechazan la fila; el cron de facturas la manda a revisión |
