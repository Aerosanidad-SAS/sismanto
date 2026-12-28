# RBAC: matriz de permisos por tabla

Toda tabla nueva lleva RLS y su fila aquí. Las tablas anteriores a este archivo están documentadas en sus migraciones
(`scripts/migrations/`) y en `RBAC_INTEGRACION.md`.

## avisos_usuario (migración 165)

Avisos a cada usuario, con sonido y push. `modulo` dice quién lo genera: SERVICIOS (al OVEM, médico y auxiliar cuando les
asignan, les quitan o les cancelan un servicio) o FARMACIA. `titulo` sale en la pantalla bloqueada y no lleva datos del paciente.

| Operación | Quién | Regla |
|---|---|---|
| SELECT | cualquier usuario autenticado | solo sus filas (`user_id = auth.uid()`) |
| UPDATE | cualquier usuario autenticado | solo sus filas y solo la columna `leido_at` (GRANT por columna) |
| INSERT | nadie desde la app | SERVICIOS: el trigger `fn_medical_services_avisos_tripulacion` (SECURITY DEFINER). Otros módulos: `crearAvisos` en `src/lib/avisos-push.ts` con la clave de servicio, llamado solo desde código del servidor que ya verificó al usuario |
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

## Inventario de farmacia (migración 166)

Rol nuevo **FARMACIA** (regente de farmacia). Detalle del módulo en `docs/PRD_INVENTARIO_FARMACIA.md`.

| Tabla | Lectura | Escritura |
|---|---|---|
| `farmacia_principios_control`, `farmacia_propiedades`, `farmacia_items`, `farmacia_item_propiedades`, `farmacia_listas`, `farmacia_lista_items`, `farmacia_ubicaciones` | cualquier usuario autenticado (es el catálogo que cuenta la tripulación) | FARMACIA, ADMIN |
| `farmacia_ubicacion_responsables` | FARMACIA, ADMIN; cada quien sus filas | FARMACIA, ADMIN |
| `farmacia_conteos`, `farmacia_conteo_items` | quien contó; FARMACIA, ADMIN, REGULACION, GERENCIAL, ANALISTA | nadie directo: solo `farmacia_registrar_conteo()` (SECURITY DEFINER). Sin UPDATE ni DELETE: son formatos inmutables |
| `farmacia_movimientos` | FARMACIA, ADMIN, GERENCIAL, ANALISTA; quien puede contar esa ubicación | INSERT: FARMACIA, ADMIN, con `user_id` propio. Sin UPDATE ni DELETE |
| `incident_reportes` (reportes sobre una novedad abierta) | quien ve la novedad (hereda la RLS de `incidents`) | INSERT: OVEM, ADMIN, MANTENIMIENTO, REGULACION, con `user_id` propio y solo sobre novedades ABIERTAS que ve. Sin UPDATE ni DELETE |
| vista `farmacia_saldos` | `security_invoker`: aplica la RLS de las tablas de arriba | — |

**Quién cuenta** (`farmacia_puede_contar`): FARMACIA y ADMIN siempre. En una ambulancia, quien Regulación le asignó hoy como
AUXILIAR_ENFERMERIA o MEDICO (`vehicle_assignments`). En un maletín de domiciliaria, su médico. En un servicio de aeropuerto, un
kit aéreo o la bodega, los responsables que asigna FARMACIA o ADMIN.

`farmacia_registrar_conteo` exige contar todos los ítems de la lista de la ubicación, y guarda el saldo esperado sin
mostrarlo antes del conteo.
