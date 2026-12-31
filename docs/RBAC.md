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
rol a alguien con turno abierto (lo aplica la migración 172).

## Permisos del servidor y del menú (migración 172)

Sin tablas nuevas. `permisos` gana la columna `tipo`: `pantalla` (entradas del menú `menu.<ruta>` y pantallas),
`accion` (lo que el servidor deja hacer, más los especiales de la 170) y `datos` (las reglas de la base de la 170).

- Cada `requireRole([...])` del servidor pasó a `requirePermiso("codigo")`: 87 permisos para 144 llamadas, cada uno
  sembrado en exactamente los roles de antes. Catálogo y usos en `scripts/permisos/servidor-172.json`; lo genera
  `scripts/permisos/generar-172.mjs` y lo comprueba `src/lib/permisos-servidor.test.ts`.
- El menú, sus pestañas, las páginas que usaban `rolesDeRuta` y el chat IA se abren con `menu.<claveDeRuta(href)>`:
  42 permisos con los roles de `navegacion.ts` (foto en `scripts/permisos/menu-172.json`), menos lo que un
  administrador había ocultado en `rol_modulo_oculto` (107). Esa tabla queda sin uso.
- Cambia la regla de la 170: quien tiene `usuarios.gestionar_permisos` puede otorgar cualquier permiso (antes solo los de
  su rol, lo que impedía armar un rol con cerrar turno, que es solo de OVEM). Sigue sin poder cambiar su propio rol.
- Regla nueva (trigger `user_profiles_guardia_turno`): no cambia el `role_id` de quien tiene un `vehicle_assignments`
  con `activo = true`, venga de la pantalla de roles o de la ficha del usuario. Supuesto: `activo` es el turno abierto.
- Un rol creado que abre una pantalla sin permiso termina en Soporte técnico (`getDefaultRoute`), que abre cualquiera.

- Botones, pestañas y filtros también van por permiso (`getMisPermisos()`): cada uno pide el permiso de la acción del
  servidor que llama cuando tiene los mismos roles; si no, un permiso de interfaz de `scripts/permisos/interfaz-172.json`
  sembrado con los roles exactos de la comparación vieja. Nadie gana ni pierde botones. Las páginas más estrictas que su
  acción, y las comprobaciones que se
  quedan por rol a propósito (las que describen a la persona), están en `docs/PERMISOS_INTERFAZ.md`.
- `usuarios.gestionar_permisos` y `menu.admin_permisos` son solo de ADMIN: el trigger rechaza otorgarlos a otro rol.

## Categorías de proveedores y aprobación de mantenimientos (migraciones 174 y 175)

Tabla nueva `supplier_categories` (catálogo editable; sin DELETE, se desactiva con `activo`). `suppliers` gana
`categoria_id`; biomédica, costos anuales e importación de combustible guardan el proveedor elegido (`supplier_id`).

| Tabla | Operación | Permiso | Hoy lo tienen |
|---|---|---|---|
| supplier_categories | SELECT | `mantenimiento.ver.suppliers` | ADMIN, ANALISTA, GERENCIAL, MANTENIMIENTO |
| supplier_categories | INSERT / UPDATE | `mantenimiento.gestionar.categorias_proveedor` (nuevo) | ADMIN |
| supplier_categories | DELETE | nadie (REVOKE) | — |

`maintenance_records` gana `estado_aprobacion`, `aprobado_por`, `aprobado_at` y `motivo_rechazo`:
- Registrar y marcar qué trabajos del plan cubrió exige `mantenimiento.crear.mantenimiento` (las funciones de la 175 lo
  comprueban en la base).
- Desde la 182 todo registro nace APROBADO: el ADMIN no aprueba. Cambiar el estado sigue exigiendo
  `mantenimiento.gestionar.aprobacion` (trigger). Lo que inserta la clave de servicio conserva lo que traiga.
- `maintenance_pending.motivo` (182): factura por llegar o trabajo propio. No cambia quién lee ni escribe la tabla.

## vehicle_circulacion_historial (migración 159, aplicada después de la 175)

Bitácora append-only de retiros (FDC, fuera de circulación) y reintegros de vehículos.

| Operación | Permiso | Hoy lo tienen |
|---|---|---|
| SELECT | `vehiculos.ver.circulacion` (nuevo) | ADMIN, ANALISTA, GERENCIAL, MANTENIMIENTO, REGULACION, COORDINACION |
| INSERT | `vehiculos.gestionar.circulacion` (nuevo), solo vía `marcar_fuera_de_circulacion` / `reintegrar_a_circulacion` | ADMIN |
| UPDATE / DELETE | nadie | — |

## vehicles.fuera_circulacion_desde / fuera_circulacion_motivo (migración 159)

| Acción | Quién | Cómo se hace cumplir |
|---|---|---|
| Marcar FDC (con fecha ≤ hoy y motivo 5–500) | `vehiculos.gestionar.circulacion` (hoy ADMIN) | función `marcar_fuera_de_circulacion` (SECURITY DEFINER, valida `tiene_permiso`) |
| Reintegrar (con motivo) | `vehiculos.gestionar.circulacion` | función `reintegrar_a_circulacion` |
| UPDATE directo de las columnas | nadie desde la app | trigger `trg_vehicles_circulacion_protegida` (aunque REGULACION y ANALISTA tengan UPDATE sobre `vehicles`) |
| Crear preop, programación, titular, asignación, solicitud de asignación o servicio sobre un vehículo FDC | nadie desde la app | triggers `trg_*_vehiculo_en_circulacion` (la clave de servicio y el ETL quedan por fuera para cargar historia) |
| Cargar mantenimiento, factura, ítem del plan o combustible a un vehículo FDC | `vehiculos.gestionar.circulacion` (override explícito: casilla «Incluir vehículos fuera de circulación» en nuevo mantenimiento, cargar facturas y revisión de facturas; queda en auditoría) | triggers `trg_maintenance_records_fdc_solo_admin`, `trg_fuel_logs_fdc_solo_admin`, `trg_vehicle_maintenance_log_fdc_solo_admin` + `revisarCargaSobreFdc` en las acciones; cargas masivas e importación de combustible rechazan la fila; el cron de facturas la manda a revisión |

## maintenance_job_decisions (migración 183): trabajos por programar

Bitácora de decisiones «hoy» / «aplazado» sobre novedades y trabajos del plan. RLS activa.

| Operación | Permiso | Hoy lo tienen |
|---|---|---|
| SELECT | `mantenimiento.pantalla.mantenimientos` | ADMIN, ANALISTA, MANTENIMIENTO |
| INSERT | `mantenimiento.gestionar.programacion` (nuevo) | ADMIN |
| UPDATE / DELETE | nadie (REVOKE) | — |

## Captación aeroportuaria: cargos de aeropuerto (migraciones 184 y 185)

Tres roles nuevos, equivalentes a los cargos 10, 11 y 12 de SISRES. Siguen restringidos: además del soporte solo leen las tablas
de captación (`tabla_de_captacion()`), y buscan un paciente únicamente por documento exacto (`buscar_paciente_captacion()`).

| Rol | Registra | Edita las suyas en su sede | Cierre SISPRO (parte 3) | Agrega procedimientos o emergencia |
|---|---|---|---|---|
| MEDICO_AEROPUERTO | completa, solo procedimiento, solo emergencia | sí | cualquiera de su sede | de su sede, o suyas |
| AUXILIAR_AEROPUERTO | completa sin cierre, solo procedimiento, solo emergencia | sí, sin la parte 3 | no | de su sede, o suyas |
| OVEM_AEROPUERTO | solo procedimiento, solo emergencia | sí | no | de su sede, o suyas |
| OVEM | completa, solo procedimiento, solo emergencia | no | al registrar | no |

La sede es `user_profiles.aeropuerto_sede` y la asigna quien administra usuarios; sin sede se registra, pero no se edita ni se
cierra. Los demás roles conservan lo que podían hacer. Eliminar sigue siendo de ADMIN.

| Tabla | Lectura | Escritura |
|---|---|---|
| `captaciones_aeroportuarias` | `captacion.acceso` | INSERT: `captacion.crear.completa`, con autor propio; la parte 3 pide `captacion.crear.cierre`. UPDATE: `captacion.editar`, o la tabla de arriba; qué columnas cambia cada quien lo decide el trigger `captaciones_limitar_cambios` |
| `captacion_procedimientos` | `captacion.acceso` | INSERT con autor propio. Editar lo propio de la sede: solo por `editar_procedimientos_propios()` (SECURITY DEFINER) |
| `sispro_municipios` | cualquier usuario con perfil, salvo TECNICO y AEROPUERTO | `captacion.gestionar` |

`node scripts/probar-migracion-184.mjs` comprueba lo permitido y lo rechazado por rol, en una transacción que se deshace.

### Sede y centro (migraciones 186 y 187)

- `AUXILIAR_ENFERMERIA` con `aeropuerto_sede` suma los permisos de `AUXILIAR_AEROPUERTO` (cargo 13 de SISRES). Sin sede no cambia. La sede solo la asigna un administrador.
- Quien tiene un centro que no es CRA (ADO, AIRPLAN, CTG) ve solo los servicios de su centro, no los que no tienen centro.
- `COORDINACION` del centro ADO ve solo las captaciones de Bucaramanga, Cúcuta, Barrancabermeja, Santa Marta, Valledupar y Riohacha, y las que registre.
