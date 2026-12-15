# RBAC: matriz de permisos por tabla

Toda tabla nueva lleva RLS y su fila aquí. Las tablas anteriores a este archivo están documentadas en sus migraciones
(`scripts/migrations/`) y en `RBAC_INTEGRACION.md`.

## avisos_tripulacion (migración 165)

Avisos al OVEM, médico y auxiliar cuando les asignan, les quitan o les cancelan un servicio.

| Operación | Quién | Regla |
|---|---|---|
| SELECT | cualquier usuario autenticado | solo sus filas (`user_id = auth.uid()`) |
| UPDATE | cualquier usuario autenticado | solo sus filas y solo la columna `leido_at` (GRANT por columna) |
| INSERT | nadie desde la app | lo hace el trigger `fn_medical_services_avisos_tripulacion` (SECURITY DEFINER) |
| DELETE | nadie desde la app | se borran en cascada con el servicio o el usuario |
| `push_enviado_at` | servidor (clave de servicio) | `src/lib/avisos-push.ts` reclama los avisos al enviar el push |

## push_suscripciones (migración 165)

Una fila por navegador o celular que activó las notificaciones.

| Operación | Quién | Regla |
|---|---|---|
| SELECT | cualquier usuario autenticado | solo sus filas |
| DELETE | cualquier usuario autenticado | solo sus filas |
| INSERT / UPDATE | servidor (clave de servicio) | `guardarSuscripcionPush` verifica la sesión y escribe `user_id` de quien la tiene; el endpoint es único por navegador y pasa al usuario que inició sesión |
| Lectura para enviar push | servidor (clave de servicio) | `enviarPushPendientes`, nunca expuesta como acción de servidor |
