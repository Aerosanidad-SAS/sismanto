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

## Permisos por rol (migración 170)

Desde la 170, las reglas de acceso ya no nombran roles: preguntan `(SELECT tiene_permiso('modulo.accion'))`, y qué
permisos tiene cada rol se guarda en `rol_permisos`. La migración siembra los permisos de modo que cada rol pueda
exactamente lo mismo que antes. `scripts/permisos/verificar-170.mjs` lo comprueba con lecturas y escrituras reales por rol
antes y después, y `scripts/permisos/reversa-170.sql` deja todo como estaba. El catálogo (244 permisos) se genera desde
las reglas con `scripts/permisos/generar-170.mjs`. Los permisos especiales que salen de funciones están en
`scripts/permisos/funciones-170.mjs`.

El alcance del rol sigue en las reglas, no en el catálogo: ser dueño del registro, el centro propio (`get_user_center()`,
`servicio_visible_para_mi`) y la restricción de TECNICO y AEROPUERTO a soporte, que ahora es el permiso
`acceso.modulos_operativos` (sin él, `es_rol_restringido()` es verdadero). Por eso un rol nuevo empieza sin acceso a nada:
lo que no se le otorga queda cerrado.

| Tabla | Operación | Quién | Regla |
|---|---|---|---|
| permisos | SELECT | cualquier usuario autenticado | el catálogo no es secreto |
| permisos | INSERT / UPDATE / DELETE | nadie desde la app | solo migraciones |
| rol_permisos | SELECT | cualquier usuario autenticado | los de su propio rol; todos con `usuarios.gestionar_permisos` |
| rol_permisos | INSERT / DELETE | `usuarios.gestionar_permisos` (hoy ADMIN) | trigger `rol_permisos_guardia`: no cambia los de su propio rol, no otorga lo que no tiene, ADMIN no pierde `usuarios.gestionar_permisos` |
| roles | INSERT / UPDATE / DELETE | `usuarios.gestionar_permisos` | trigger `roles_guardia`: los 13 roles de hoy son `es_sistema` (no se eliminan ni cambian de código); no se elimina un rol con usuarios ni el propio |

Bitácora: cada permiso otorgado o quitado, cada rol creado, cambiado o eliminado y cada cambio de rol de un usuario
quedan en `audit_log` por trigger, también si el cambio no pasa por la pantalla. Los cambios hechos con la clave de
servicio no pasan por las reglas del trigger (no hay usuario): la acción del servidor que cambie permisos tiene que
usar el cliente del usuario.

Supuestos que falta confirmar con Daniel: un rol por usuario; el centro operativo sigue aparte del rol; no se cambia de
rol a alguien con turno abierto (lo hará la acción del servidor, en el PR de la pantalla).
