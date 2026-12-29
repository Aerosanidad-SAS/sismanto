# Botones y filtros por permiso (migración 172)

Las páginas y acciones que comparaban el rol para mostrar un botón o dejar hacer algo ahora piden un permiso. Si la
acción del servidor pide exactamente los mismos roles, el botón usa ese permiso; si la página era más estricta que su
acción, el botón usa un permiso propio de la interfaz (`scripts/permisos/interfaz-172.json`) sembrado con los roles de
la comparación vieja. Nadie gana ni pierde un botón: la única ampliación de esta reorganización es el chat para ANALISTA
(decisión de Daniel).

Siguen por rol, a propósito, las comparaciones que describen a la persona y no lo que puede hacer (portal OVEM, «mis
servicios asignados» de la tripulación, médico por omisión en la captación, redirecciones de inicio): cada una lleva
su razón en el código.

## Páginas más estrictas que su acción (se dejan como estaban)

En estas la acción del servidor ya dejaba pasar a ANALISTA desde antes de este cambio, pero el botón no se lo mostraba.
Se conserva así; si Daniel decide dárselo, se le agrega el permiso al rol en la pantalla de Roles.

| Pantalla | Botón o sección | Roles (permiso de interfaz) | La acción además deja |
|---|---|---|---|
| Ficha de vehículo | Ingresos por servicio (ver) | ADMIN, GERENCIAL (`vehiculos.ver.ingresos_ficha`) | ANALISTA |
| Ficha de vehículo | Ingresos por servicio (editar) | ADMIN (`vehiculos.editar.ingresos_ficha`) | ANALISTA |
| Ficha de vehículo | Registrar km | ADMIN, REGULACION, MANTENIMIENTO (`vehiculos.crear.km_ficha`) | ANALISTA |
| Ficha de vehículo | Editar datos generales y especificaciones | ADMIN, REGULACION, MANTENIMIENTO (`vehiculos.editar.datos_ficha`) | ANALISTA |
| Ficha, lista de vehículos e inicio | Alternar operativo / FDS | ADMIN, REGULACION, MANTENIMIENTO (`vehiculos.editar.estado_operativo`) | ANALISTA |
| Cargar facturas y Revisión de facturas | Abrir la pantalla | ADMIN, MANTENIMIENTO (`mantenimiento.pantalla.facturas`) | ANALISTA |

Sin cambio de roles: novedades (reportar, `novedades.crear.reporte_desde_novedades` nuevo; cerrar, prioridad, crear
mantenimiento, resolver no aptos), registrar mantenimiento y crear proveedor, «Anotar trabajo», equipos biomédicos, plan preventivo (`mantenimiento.crear.cumplimiento_plan`, nuevo, ADMIN y MANTENIMIENTO), costos
anuales, lecturas de km. Servicios: editar desde la lista, resumen operativo, armar tripulación, crear servicio,
configuración de opciones y de estancados, aviso de fin de día, seguimiento y aviso al paciente (todos con los mismos
roles de antes; nuevos en `interfaz-172.json` donde no había equivalente).
Regulación (sala de control, entregas de turno, asignaciones, programación), pacientes (editar, exportar, desactivar,
campos obligatorios) y valoraciones (editar, eliminar, enviar certificado): mismos roles. Las decisiones que antes
cuidaban pruebas de listas de roles ahora las cuida `src/lib/permisos-decisiones.test.ts` sobre la siembra.
Soporte (gestionar, configurar catálogos, eliminar tickets) y las acciones solo de ADMIN (configuración general,
integraciones, bitácora, campos obligatorios, avisos de inventario): mismos roles, ahora por su permiso.
Clientes, prestadores, aerolíneas, captación y WhatsApp al paciente: mismos roles. La exportación a Excel pasa de una
lista de roles (todo ADMIN) a un permiso por listado (`PERMISO_EXPORTAR`, cinco permisos nuevos `*.especial.exportar_*`,
sembrados en ADMIN); los listados que aún no exportan quedan en `null`.
Biomédica (documentos, plantillas, listas de chequeo), campañas, campana de alertas de vehículos, cotizaciones,
capacitaciones, comunicaciones, Formatos TI, flota del día de Coordinación, AI Insights, HC en Goujana y los botones de
la tabla de Servicios (cierre en bloque, editar finalizados, asignar tripulación, eliminar): mismos roles. Permisos
nuevos donde no había equivalente: `comunicaciones.gestionar.campanas`, `vehiculos.ver.campana_alertas`,
`servicios.ver.flota_del_dia`, `servicios.ver.ai_insights`, `pacientes.ver.hc_goujana`.

Configuración (pestañas de preoperacional y campos requeridos, marca, eliminar clientes, corregir placa), usuarios
(datos personales, correo, borrar) y la entrada a Configuración, Usuarios y portal OVEM: mismos roles. Permiso nuevo
`vehiculos.editar.placa` (ADMIN), que también exige `actualizarVehiculo`.

**Inconsistencia previa, sin tocar:** el menú muestra AI Insights a ANALISTA (`menu.ai_insights`) pero la pantalla y su
API no lo dejan entrar (`servicios.ver.ai_insights`: ADMIN, GERENCIAL, COORDINACION). Decide Daniel: dárselo o quitarle
el ítem.

Por rol a propósito: la vista «Mis servicios» de la tripulación, el enlace del aviso de fin de día (Coordinación va a
Servicios, el resto a Regulación) y las reglas de etapas de `servicios-medicos.ts`, que dependen de quién es la
persona en el servicio. También: el portal y la pantalla de capacitaciones del OVEM (quien las rinde), y las
ubicaciones de farmacia que cuenta cada quien (repite `farmacia_puede_contar()` de la base, que decide por rol), la forma del menú y los avisos de tripulación,
la confirmación automática según el rol de quien creó el servicio y el freno «solo un ADMIN crea otro ADMIN» de la
carga masiva.
