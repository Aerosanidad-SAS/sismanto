# Cobertura E2E: caso del plan → prueba

Fuente de los casos (los `R-383-nn` son IDs provisionales del issue #383; el plan no está en el repositorio): `PLAN_PRUEBAS_REGULACION_OVEM.md` (IDs `O-`, `R-`, `X-`) y los planes de prueba existentes (IDs `A`, `G`).
**Oráculo:** quién fijó el resultado esperado. `observado` = lo vi en staging el 2026-10-21 y falta que Daniel lo confirme; `Daniel` = decisión escrita por él.
**Estado:** `auto` (hay prueba), `pendiente` (falta escribirla), `manual` (no se automatiza; se anota fecha de la última prueba a mano).

| ID | Caso | Spec | Oráculo | Estado |
|---|---|---|---|---|
| A2 | Login con usuario inexistente muestra mensaje claro | `smoke/acceso.spec.ts` | observado | auto |
| A3 | Rutas protegidas sin sesión redirigen a `/login` | `smoke/acceso.spec.ts` | observado | auto |
| A5 | Rutas prohibidas por rol no muestran su contenido | `smoke/permisos.spec.ts` | observado | auto (7 roles; faltan COORDINACION, GERENCIAL, ANALISTA y VISTA) |
| G5 | Ruta inexistente muestra la 404 propia | `smoke/roles-cargan.spec.ts` | observado | auto |
| R-01 / O-01 | Cada rol aterriza en su ruta sin error, excepción ni 5xx | `smoke/roles-cargan.spec.ts` | observado | auto |
| R-02 / R-03 | Regulación solo ve vehículos de su ciudad (pantalla) | `smoke/aislamiento.spec.ts` | Daniel | auto |
| O-02 / O-03 | OVEM solo ve vehículos de su ciudad en el selector | `smoke/ovem@mobile.spec.ts` | Daniel | auto |
| O-33 | OVEM sin scroll horizontal (390 y 360) | `smoke/ovem@mobile.spec.ts` | observado | auto |
| R-04 / R-05 | Aislamiento por URL y por API (RLS con el token del usuario) | — | Daniel | pendiente |
| O-04 a O-11 | Preoperacional (validaciones, falla, novedad, km) | — | observado | pendiente |
| O-12 a O-18 | Recibir el servicio y la tripulación | — | observado | pendiente (cubierto de paso por X-10 a X-15) |
| O-19 a O-24 | Pasos del servicio (orden, doble clic, horas, sin conexión) | — | observado | pendiente |
| O-25 a O-30 | Tanqueo, novedad, siniestro y cierre de turno | — | observado | pendiente |
| R-06 a R-14 | FDS y tripulación (Programación del día como fuente única) | — | Daniel | pendiente |
| R-15 a R-33 | Crear, asignar, choque, cancelar, filtros, edición de FINALIZADO | — | R-28 sin decidir | pendiente |
| R-383-01 | Sala de control sin «Repetir tripulación de ayer» (#383) | `journeys/regulacion-confirmar-servicios.spec.ts` | Daniel | auto (REGULACION_MDE y REGULACION_BOG; solo lectura) |
| R-383-02 | Diálogo «Tripulación» sin botón de repetir; cancelar no abre «Confirmar servicios programados» (#383) | `journeys/regulacion-confirmar-servicios.spec.ts` | Daniel | auto (solo lectura) |
| R-383-03 | «Por confirmar» solo en servicios PROGRAMADO con vehículo, en sala de control y en la lista (#383) | `journeys/regulacion-confirmar-servicios.spec.ts` | Daniel | auto (solo lectura) |
| R-383-04 | Guardar tripulación abre «Confirmar servicios programados»; «Confirmar» y «Confirmar todos» quitan la marca (#383) | — | Daniel | pendiente (cambia la tripulación real del móvil de prueba y suelta a personas de otros vehículos: falta una cuenta/persona reservada para pruebas) |
| R-383-05 | Cambiar tripulación o móvil borra la confirmación y el servicio no se mueve solo (#383) | — | Daniel | pendiente (mismo motivo que R-383-04) |
| X-01 a X-05 | Cruce Regulación ↔ OVEM con dos contextos | — | observado | pendiente |
| X-10 | TAB simple: Regulación crea, el OVEM recorre los 5 pasos y finaliza | `journeys/traslados-regulacion-ovem.spec.ts` | Daniel | auto |
| X-11 | TAB doble: 7 pasos (punto intermedio y regreso) | `journeys/traslados-regulacion-ovem.spec.ts` | Daniel | auto |
| X-12 | TAM simple | `journeys/traslados-regulacion-ovem.spec.ts` | Daniel | auto |
| X-13 | TAM doble | `journeys/traslados-regulacion-ovem.spec.ts` | Daniel | auto |
| X-14 | Medicina domiciliaria: inicio de desplazamiento, inicio y fin de atención | `journeys/traslados-regulacion-ovem.spec.ts` | Daniel | auto |
| X-15 | Traslado aéreo (lo crea ADMIN: Regulación no lo ofrece, SRG-06): 7 pasos con aeropuerto | `journeys/traslados-regulacion-ovem.spec.ts` | Daniel | auto |
| — | Pasos y estados por tipo de servicio (lógica pura) | `src/lib/estado-servicio.test.ts` | Daniel | auto |
| Regresión | Novedad en el vehículo elegido (#326) | — | Daniel | pendiente (primera prueba tras los cimientos) |
| O-09 / O-11 / O-24 / O-35 | Borrador, fotos, señal débil y celular real | — | — | manual |

## Pendiente de decisión (oráculos)

1. ~~¿Regulación puede editar un servicio FINALIZADO? (R-28)~~ Decidido el 2026-11-23: sí, con auditoría.
2. ~~¿OVEM puede abrir `/pacientes` y `/vehiculos`?~~ Decidido el 2026-11-23: no (#389, PR #392).
3. ¿Un servicio sin móvil, fecha ni destino es válido? (R-20)
4. Mecanismo de limpieza de datos `TEST-` (cuenta de servicio con permiso acotado, o la cuenta de administración).
