-- ============================================================
-- Migración 170: permisos por rol editables, que la base hace cumplir
--
-- GENERADA por scripts/permisos/generar-170.mjs a partir de las reglas vigentes hasta la 169: no editar a mano.
-- La reversa probada está en scripts/permisos/reversa-170.sql.
--
-- Qué cambia: cada condición de rol escrita en una regla de acceso (`get_user_role() = ANY (...)`) pasa a ser
-- `(SELECT tiene_permiso('modulo.accion'))`, y el permiso se siembra en los mismos roles que hoy cumplen la condición.
-- El resto de la regla (dueño del registro, centro, estado) queda igual. Al aplicarla, nadie gana ni pierde acceso:
-- scripts/permisos/verificar-170.mjs lo comprueba con lecturas y escrituras por rol antes y después.
--
-- Tablas nuevas:
--   permisos      el catálogo: código, módulo, acción, descripción y si toca datos de pacientes. Solo lo cambian las
--                 migraciones.
--   rol_permisos  qué permisos tiene cada rol. Lo cambia quien tenga usuarios.gestionar_permisos, con estas reglas
--                 (trigger, no solo la pantalla): nadie cambia los permisos de su propio rol; nadie otorga un permiso que
--                 no tiene; ADMIN no pierde usuarios.gestionar_permisos. Cada cambio queda en la bitácora.
--   roles         se pueden crear y eliminar roles; los 13 de hoy quedan marcados es_sistema (el código los nombra) y
--                 no se eliminan ni cambian de código. Un rol con usuarios no se elimina (la llave foránea lo impide).
--
-- tiene_permiso(codigo) devuelve NULL si quien llama no tiene un perfil activo, igual que get_user_role(): así una
-- condición negada (NOT ...) se comporta exactamente como antes. Se usa como (SELECT tiene_permiso('x')) para que
-- Postgres la evalúe una vez por consulta y no por fila.
--
-- Quién puede qué:
--   permisos      leer: cualquier usuario autenticado. Escribir: nadie (solo migraciones).
--   rol_permisos  leer: los de su propio rol, o todo con usuarios.gestionar_permisos. Otorgar o quitar: con
--                 usuarios.gestionar_permisos y las reglas del trigger.
--   roles         crear, cambiar y eliminar: con usuarios.gestionar_permisos y las reglas del trigger.
-- ============================================================

DO $$
DECLARE faltan text;
BEGIN
  SELECT string_agg(c, ', ') INTO faltan FROM unnest(ARRAY['ADMIN','AEROPUERTO','ANALISTA','AUXILIAR_ENFERMERIA',
    'COORDINACION','FARMACIA','GERENCIAL','MANTENIMIENTO','MEDICO','OVEM','REGULACION','TECNICO','VISTA']) c
  WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.codigo = c);
  IF faltan IS NOT NULL THEN RAISE EXCEPTION 'Migración 170: faltan roles en la base: %', faltan; END IF;
END $$;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS es_sistema BOOLEAN NOT NULL DEFAULT false;
UPDATE roles SET es_sistema = true WHERE codigo IN ('ADMIN','AEROPUERTO','ANALISTA','AUXILIAR_ENFERMERIA','COORDINACION',
  'FARMACIA','GERENCIAL','MANTENIMIENTO','MEDICO','OVEM','REGULACION','TECNICO','VISTA');
DO $$ BEGIN
  ALTER TABLE roles ADD CONSTRAINT roles_codigo_formato CHECK (codigo ~ '^[A-Z][A-Z0-9_]{1,49}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS permisos (
  codigo          TEXT PRIMARY KEY CHECK (codigo ~ '^[a-z_]+(\.[a-z0-9_]+)+$'),
  modulo          TEXT NOT NULL,
  accion          TEXT NOT NULL CHECK (accion IN ('ver','crear','editar','eliminar','gestionar','especial')),
  descripcion     TEXT NOT NULL,
  datos_pacientes BOOLEAN NOT NULL DEFAULT false,
  orden           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rol_permisos (
  role_id        INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permiso_codigo TEXT NOT NULL REFERENCES permisos(codigo) ON DELETE CASCADE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by     UUID DEFAULT auth.uid(),
  PRIMARY KEY (role_id, permiso_codigo)
);

CREATE OR REPLACE FUNCTION tiene_permiso(p_codigo TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN m.role_id IS NULL THEN NULL
              ELSE EXISTS (SELECT 1 FROM rol_permisos rp WHERE rp.role_id = m.role_id AND rp.permiso_codigo = p_codigo) END
  FROM (SELECT (SELECT up.role_id FROM user_profiles up
                WHERE up.user_id = auth.uid() AND up.activo = true LIMIT 1) AS role_id) m;
$$;

-- Lo que puede hacer quien llama, para el menú y el servidor (una sola consulta por pedido).
CREATE OR REPLACE FUNCTION mis_permisos()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(rp.permiso_codigo ORDER BY rp.permiso_codigo), '{}')
  FROM user_profiles up JOIN rol_permisos rp ON rp.role_id = up.role_id
  WHERE up.user_id = auth.uid() AND up.activo = true;
$$;

INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden) VALUES
  ('acceso.modulos_operativos', 'acceso', 'especial', 'Entrar a los módulos de operación (sin él, el rol solo ve soporte técnico)', false, 1),
  ('archivos.crear', 'archivos', 'crear', 'Crear: archivos (fotos y documentos)', false, 2),
  ('archivos.crear.branding', 'archivos', 'crear', 'Crear archivos del bucket branding', false, 3),
  ('archivos.crear.campanas_media_propios', 'archivos', 'crear', 'Crear archivos del bucket campanas-media (solo los propios)', false, 4),
  ('archivos.crear.formatos_firmas', 'archivos', 'crear', 'Crear archivos del bucket formatos-firmas', false, 5),
  ('archivos.crear.servicios_boletas', 'archivos', 'crear', 'Crear archivos del bucket servicios-boletas', false, 6),
  ('archivos.crear.siniestros', 'archivos', 'crear', 'Crear archivos del bucket siniestros', false, 7),
  ('archivos.crear.siniestros_propios', 'archivos', 'crear', 'Crear archivos del bucket siniestros (solo los propios)', false, 8),
  ('archivos.crear.vehiculos_fotos', 'archivos', 'crear', 'Crear archivos del bucket vehiculos-fotos', false, 9),
  ('archivos.crear.vehiculos_fotos_propios', 'archivos', 'crear', 'Crear archivos del bucket vehiculos-fotos (solo los propios)', false, 10),
  ('archivos.editar', 'archivos', 'editar', 'Editar: archivos (fotos y documentos)', false, 11),
  ('archivos.editar.branding', 'archivos', 'editar', 'Editar archivos del bucket branding', false, 12),
  ('archivos.editar.equipos_fotos', 'archivos', 'editar', 'Editar archivos del bucket equipos-fotos', false, 13),
  ('archivos.editar.formatos_firmas', 'archivos', 'editar', 'Editar archivos del bucket formatos-firmas', false, 14),
  ('archivos.editar.vehiculos_fotos_propios', 'archivos', 'editar', 'Editar archivos del bucket vehiculos-fotos (solo los propios)', false, 15),
  ('archivos.eliminar', 'archivos', 'eliminar', 'Eliminar: archivos (fotos y documentos)', false, 16),
  ('archivos.eliminar.campanas_media_propios', 'archivos', 'eliminar', 'Eliminar archivos del bucket campanas-media (solo los propios)', false, 17),
  ('archivos.eliminar.equipos_documentos', 'archivos', 'eliminar', 'Eliminar archivos del bucket equipos-documentos', false, 18),
  ('archivos.eliminar.equipos_fotos', 'archivos', 'eliminar', 'Eliminar archivos del bucket equipos-fotos', false, 19),
  ('archivos.eliminar.formatos_firmas', 'archivos', 'eliminar', 'Eliminar archivos del bucket formatos-firmas', false, 20),
  ('archivos.eliminar.mantenimiento_soportes_propios', 'archivos', 'eliminar', 'Eliminar archivos del bucket mantenimiento-soportes (solo los propios)', false, 21),
  ('archivos.eliminar.servicios_boletas', 'archivos', 'eliminar', 'Eliminar archivos del bucket servicios-boletas', false, 22),
  ('archivos.eliminar.vehiculos_fotos', 'archivos', 'eliminar', 'Eliminar archivos del bucket vehiculos-fotos', false, 23),
  ('archivos.eliminar.vehiculos_fotos_propios', 'archivos', 'eliminar', 'Eliminar archivos del bucket vehiculos-fotos (solo los propios)', false, 24),
  ('archivos.ver', 'archivos', 'ver', 'Ver: archivos (fotos y documentos)', false, 25),
  ('archivos.ver.campanas_media', 'archivos', 'ver', 'Ver archivos del bucket campanas-media', false, 26),
  ('archivos.ver.formatos_firmas', 'archivos', 'ver', 'Ver archivos del bucket formatos-firmas', false, 27),
  ('archivos.ver.mantenimiento_soportes', 'archivos', 'ver', 'Ver archivos del bucket mantenimiento-soportes', false, 28),
  ('archivos.ver.servicios_boletas', 'archivos', 'ver', 'Ver archivos del bucket servicios-boletas', false, 29),
  ('archivos.ver.siniestros', 'archivos', 'ver', 'Ver archivos del bucket siniestros', false, 30),
  ('archivos.ver.vehiculos_fotos', 'archivos', 'ver', 'Ver archivos del bucket vehiculos-fotos', false, 31),
  ('auditoria.ver', 'auditoria', 'ver', 'Ver: bitácora', false, 32),
  ('biomedica.crear', 'biomedica', 'crear', 'Crear: equipos biomédicos', false, 33),
  ('biomedica.editar', 'biomedica', 'editar', 'Editar: equipos biomédicos', false, 34),
  ('biomedica.eliminar', 'biomedica', 'eliminar', 'Eliminar: equipos biomédicos', false, 35),
  ('biomedica.gestionar', 'biomedica', 'gestionar', 'Ver y cambiar: equipos biomédicos', false, 36),
  ('biomedica.ver', 'biomedica', 'ver', 'Ver: equipos biomédicos', false, 37),
  ('biomedica.ver.biomedical_alerts_log', 'biomedica', 'ver', 'Ver avisos biomédicos', false, 38),
  ('biomedica.ver.biomedical_equipment', 'biomedica', 'ver', 'Ver equipos biomédicos', false, 39),
  ('biomedica.ver.biomedical_equipment_2', 'biomedica', 'ver', 'Ver equipos biomédicos · regla biomedical_equipment_write', false, 40),
  ('biomedica.ver.biomedical_maintenance', 'biomedica', 'ver', 'Ver mantenimientos biomédicos', false, 41),
  ('capacitaciones.editar', 'capacitaciones', 'editar', 'Editar: capacitaciones', false, 42),
  ('capacitaciones.editar.training_responses', 'capacitaciones', 'editar', 'Editar respuestas de evaluación', false, 43),
  ('capacitaciones.gestionar', 'capacitaciones', 'gestionar', 'Ver y cambiar: capacitaciones', false, 44),
  ('capacitaciones.ver', 'capacitaciones', 'ver', 'Ver: capacitaciones', false, 45),
  ('captacion.acceso', 'captacion', 'especial', 'Usar la captación aeroportuaria', true, 46),
  ('captacion.editar', 'captacion', 'editar', 'Editar: captación aeroportuaria', true, 47),
  ('captacion.eliminar', 'captacion', 'eliminar', 'Eliminar: captación aeroportuaria', true, 48),
  ('captacion.gestionar', 'captacion', 'gestionar', 'Ver y cambiar: captación aeroportuaria', true, 49),
  ('captacion.gestionar.airlines', 'captacion', 'gestionar', 'Ver y cambiar aerolíneas', true, 50),
  ('clientes.crear', 'clientes', 'crear', 'Crear: clientes', false, 51),
  ('clientes.editar', 'clientes', 'editar', 'Editar: clientes', false, 52),
  ('clientes.eliminar', 'clientes', 'eliminar', 'Eliminar: clientes', false, 53),
  ('clientes.ver', 'clientes', 'ver', 'Ver: clientes', false, 54),
  ('clientes.ver.clients', 'clientes', 'ver', 'Ver clientes', false, 55),
  ('combustible.crear', 'combustible', 'crear', 'Crear: combustible', false, 56),
  ('combustible.crear.fuel_logs_propios', 'combustible', 'crear', 'Crear tanqueos (solo los propios)', false, 57),
  ('combustible.editar', 'combustible', 'editar', 'Editar: combustible', false, 58),
  ('combustible.eliminar', 'combustible', 'eliminar', 'Eliminar: combustible', false, 59),
  ('combustible.ver', 'combustible', 'ver', 'Ver: combustible', false, 60),
  ('combustible.ver.fuel_import_batches', 'combustible', 'ver', 'Ver cargues de combustible', false, 61),
  ('combustible.ver.fuel_logs', 'combustible', 'ver', 'Ver tanqueos', false, 62),
  ('combustible.ver.fuel_logs_propios', 'combustible', 'ver', 'Ver tanqueos (solo los propios)', false, 63),
  ('comunicaciones.crear', 'comunicaciones', 'crear', 'Crear: comunicaciones y avisos', false, 64),
  ('comunicaciones.crear.notification_log', 'comunicaciones', 'crear', 'Crear registro de notificaciones', false, 65),
  ('comunicaciones.editar', 'comunicaciones', 'editar', 'Editar: comunicaciones y avisos', false, 66),
  ('comunicaciones.eliminar', 'comunicaciones', 'eliminar', 'Eliminar: comunicaciones y avisos', false, 67),
  ('comunicaciones.ver', 'comunicaciones', 'ver', 'Ver: comunicaciones y avisos', false, 68),
  ('configuracion.crear', 'configuracion', 'crear', 'Crear: configuración', false, 69),
  ('configuracion.editar', 'configuracion', 'editar', 'Editar: configuración', false, 70),
  ('configuracion.editar.operational_centers', 'configuracion', 'editar', 'Editar centros operativos', false, 71),
  ('configuracion.eliminar', 'configuracion', 'eliminar', 'Eliminar: configuración', false, 72),
  ('configuracion.ver', 'configuracion', 'ver', 'Ver: configuración', false, 73),
  ('farmacia.contar_cualquier_ubicacion', 'farmacia', 'especial', 'Contar el inventario de cualquier ubicación, no solo las propias', false, 74),
  ('farmacia.crear', 'farmacia', 'crear', 'Crear: farmacia e inventario', false, 75),
  ('farmacia.gestionar', 'farmacia', 'gestionar', 'Ver y cambiar: farmacia e inventario', false, 76),
  ('farmacia.gestionar.inventario_notificaciones_config', 'farmacia', 'gestionar', 'Ver y cambiar avisos de inventario', false, 77),
  ('farmacia.ver', 'farmacia', 'ver', 'Ver: farmacia e inventario', false, 78),
  ('farmacia.ver.farmacia_conteos', 'farmacia', 'ver', 'Ver conteos de inventario', false, 79),
  ('farmacia.ver.farmacia_ubicacion_responsables', 'farmacia', 'ver', 'Ver responsables de ubicaciones', false, 80),
  ('formatos_ti.gestionar', 'formatos_ti', 'gestionar', 'Ver y cambiar: formatos ti', false, 81),
  ('formatos_ti.ver', 'formatos_ti', 'ver', 'Ver: formatos ti', false, 82),
  ('mantenimiento.crear', 'mantenimiento', 'crear', 'Crear: mantenimiento y proveedores', false, 83),
  ('mantenimiento.crear.maintenance_items', 'mantenimiento', 'crear', 'Crear ítems de mantenimiento', false, 84),
  ('mantenimiento.crear.maintenance_pending_propios', 'mantenimiento', 'crear', 'Crear mantenimientos pendientes de factura (solo los propios)', false, 85),
  ('mantenimiento.crear.maintenance_records', 'mantenimiento', 'crear', 'Crear mantenimientos', false, 86),
  ('mantenimiento.crear.vehicle_maintenance_log', 'mantenimiento', 'crear', 'Crear registro del plan preventivo', false, 87),
  ('mantenimiento.editar', 'mantenimiento', 'editar', 'Editar: mantenimiento y proveedores', false, 88),
  ('mantenimiento.editar.invoice_jobs_propios', 'mantenimiento', 'editar', 'Editar facturas en proceso (solo los propios)', false, 89),
  ('mantenimiento.editar.maintenance_items', 'mantenimiento', 'editar', 'Editar ítems de mantenimiento', false, 90),
  ('mantenimiento.editar.maintenance_pending', 'mantenimiento', 'editar', 'Editar mantenimientos pendientes de factura', false, 91),
  ('mantenimiento.editar.maintenance_records', 'mantenimiento', 'editar', 'Editar mantenimientos', false, 92),
  ('mantenimiento.eliminar', 'mantenimiento', 'eliminar', 'Eliminar: mantenimiento y proveedores', false, 93),
  ('mantenimiento.eliminar.maintenance_items', 'mantenimiento', 'eliminar', 'Eliminar ítems de mantenimiento', false, 94),
  ('mantenimiento.ver', 'mantenimiento', 'ver', 'Ver: mantenimiento y proveedores', false, 95),
  ('mantenimiento.ver.expiry_alerts_log', 'mantenimiento', 'ver', 'Ver avisos de vencimiento', false, 96),
  ('mantenimiento.ver.invoice_jobs_propios', 'mantenimiento', 'ver', 'Ver facturas en proceso (solo los propios)', false, 97),
  ('mantenimiento.ver.maintenance_categories', 'mantenimiento', 'ver', 'Ver categorías de mantenimiento', false, 98),
  ('mantenimiento.ver.maintenance_pending', 'mantenimiento', 'ver', 'Ver mantenimientos pendientes de factura', false, 99),
  ('mantenimiento.ver.maintenance_records', 'mantenimiento', 'ver', 'Ver mantenimientos', false, 100),
  ('mantenimiento.ver.maintenance_schedule', 'mantenimiento', 'ver', 'Ver programación de mantenimiento', false, 101),
  ('mantenimiento.ver.suppliers', 'mantenimiento', 'ver', 'Ver proveedores', false, 102),
  ('novedades.crear', 'novedades', 'crear', 'Crear: novedades', false, 103),
  ('novedades.crear.incident_reportes_propios', 'novedades', 'crear', 'Crear reportes de novedades (solo los propios)', false, 104),
  ('novedades.crear.incidents', 'novedades', 'crear', 'Crear novedades', false, 105),
  ('novedades.crear.incidents_2', 'novedades', 'crear', 'Crear novedades · regla insert_incidents', false, 106),
  ('novedades.editar', 'novedades', 'editar', 'Editar: novedades', false, 107),
  ('novedades.editar.incidents', 'novedades', 'editar', 'Editar novedades', false, 108),
  ('novedades.eliminar', 'novedades', 'eliminar', 'Eliminar: novedades', false, 109),
  ('novedades.ver', 'novedades', 'ver', 'Ver: novedades', false, 110),
  ('novedades.ver.incidents', 'novedades', 'ver', 'Ver novedades', false, 111),
  ('novedades.ver.incidents_2', 'novedades', 'ver', 'Ver novedades · regla select_incidents', false, 112),
  ('novedades.ver.incidents_3', 'novedades', 'ver', 'Ver novedades · regla select_incidents', false, 113),
  ('ovem.casos_conductor_todos_centros', 'ovem', 'especial', 'Gestionar y adjuntar en casos de conductores de cualquier centro', false, 114),
  ('ovem.crear', 'ovem', 'crear', 'Crear: portal ovem y turno', false, 115),
  ('ovem.crear.checklist_groups', 'ovem', 'crear', 'Crear grupos del preoperacional', false, 116),
  ('ovem.crear.checklist_items', 'ovem', 'crear', 'Crear preguntas del preoperacional', false, 117),
  ('ovem.crear.daily_check_items', 'ovem', 'crear', 'Crear respuestas del preoperacional', false, 118),
  ('ovem.crear.supply_checks', 'ovem', 'crear', 'Crear revisiones de insumos', false, 119),
  ('ovem.crear.supply_checks_propios', 'ovem', 'crear', 'Crear revisiones de insumos (solo los propios)', false, 120),
  ('ovem.crear.vehicle_no_apto_solicitudes_propios', 'ovem', 'crear', 'Crear solicitudes de vehículo no apto (solo los propios)', false, 121),
  ('ovem.editar', 'ovem', 'editar', 'Editar: portal ovem y turno', false, 122),
  ('ovem.editar.checklist_groups', 'ovem', 'editar', 'Editar grupos del preoperacional', false, 123),
  ('ovem.editar.daily_check_items_propios', 'ovem', 'editar', 'Editar respuestas del preoperacional (solo los propios)', false, 124),
  ('ovem.editar.daily_checks_propios', 'ovem', 'editar', 'Editar preoperacionales (solo los propios)', false, 125),
  ('ovem.eliminar', 'ovem', 'eliminar', 'Eliminar: portal ovem y turno', false, 126),
  ('ovem.gestionar', 'ovem', 'gestionar', 'Ver y cambiar: portal ovem y turno', false, 127),
  ('ovem.gestionar_casos_conductor', 'ovem', 'especial', 'Gestionar casos de conductores (descargos y veredicto)', false, 128),
  ('ovem.gestionar.supply_check_items', 'ovem', 'gestionar', 'Ver y cambiar respuestas de insumos', false, 129),
  ('ovem.gestionar.vehicle_operacion_diaria', 'ovem', 'gestionar', 'Ver y cambiar operación diaria del vehículo', false, 130),
  ('ovem.gestionar.vehicle_operador_cambios', 'ovem', 'gestionar', 'Ver y cambiar cambios de operador', false, 131),
  ('ovem.registrar_casos_conductor', 'ovem', 'especial', 'Registrar casos de conductores', false, 132),
  ('ovem.registrar_casos_todos_centros', 'ovem', 'especial', 'Registrar casos de conductores de cualquier centro', false, 133),
  ('ovem.resolver_no_apto', 'ovem', 'especial', 'Resolver solicitudes de vehículo no apto', false, 134),
  ('ovem.resolver_no_apto_todos_centros', 'ovem', 'especial', 'Resolver solicitudes de vehículo no apto de cualquier centro', false, 135),
  ('ovem.ver', 'ovem', 'ver', 'Ver: portal ovem y turno', false, 136),
  ('ovem.ver.daily_check_items', 'ovem', 'ver', 'Ver respuestas del preoperacional', false, 137),
  ('ovem.ver.daily_check_items_propios', 'ovem', 'ver', 'Ver respuestas del preoperacional (solo los propios)', false, 138),
  ('ovem.ver.daily_checks', 'ovem', 'ver', 'Ver preoperacionales', false, 139),
  ('ovem.ver.daily_checks_2', 'ovem', 'ver', 'Ver preoperacionales · regla select_daily_checks', false, 140),
  ('ovem.ver.daily_checks_propios', 'ovem', 'ver', 'Ver preoperacionales (solo los propios)', false, 141),
  ('ovem.ver.driver_events', 'ovem', 'ver', 'Ver casos de conductores', false, 142),
  ('ovem.ver.driver_events_centro', 'ovem', 'ver', 'Ver casos de conductores (de su centro)', false, 143),
  ('ovem.ver.driver_events_propios', 'ovem', 'ver', 'Ver casos de conductores (solo los propios)', false, 144),
  ('ovem.ver.supply_checks', 'ovem', 'ver', 'Ver revisiones de insumos', false, 145),
  ('ovem.ver.vehicle_solicitudes_asignacion', 'ovem', 'ver', 'Ver solicitudes de asignación de vehículo', false, 146),
  ('pacientes.crear', 'pacientes', 'crear', 'Crear: pacientes y valoraciones', true, 147),
  ('pacientes.crear.medical_assessments', 'pacientes', 'crear', 'Crear valoraciones', true, 148),
  ('pacientes.crear.medical_providers', 'pacientes', 'crear', 'Crear prestadores', true, 149),
  ('pacientes.crear.patients', 'pacientes', 'crear', 'Crear pacientes', true, 150),
  ('pacientes.editar', 'pacientes', 'editar', 'Editar: pacientes y valoraciones', true, 151),
  ('pacientes.editar.medical_assessments_propios', 'pacientes', 'editar', 'Editar valoraciones (solo los propios)', true, 152),
  ('pacientes.editar.medical_providers', 'pacientes', 'editar', 'Editar prestadores', true, 153),
  ('pacientes.editar.patients_propios', 'pacientes', 'editar', 'Editar pacientes (solo los propios)', true, 154),
  ('pacientes.eliminar', 'pacientes', 'eliminar', 'Eliminar: pacientes y valoraciones', true, 155),
  ('pacientes.eliminar.medical_assessments', 'pacientes', 'eliminar', 'Eliminar valoraciones', true, 156),
  ('pacientes.eliminar.medical_assessments_propios', 'pacientes', 'eliminar', 'Eliminar valoraciones (solo los propios)', true, 157),
  ('pacientes.gestionar', 'pacientes', 'gestionar', 'Ver y cambiar: pacientes y valoraciones', true, 158),
  ('pacientes.ver', 'pacientes', 'ver', 'Ver: pacientes y valoraciones', true, 159),
  ('pacientes.ver.cie10', 'pacientes', 'ver', 'Ver diagnósticos CIE-10', true, 160),
  ('pacientes.ver.medical_assessments_propios', 'pacientes', 'ver', 'Ver valoraciones (solo los propios)', true, 161),
  ('pacientes.ver.patients_propios', 'pacientes', 'ver', 'Ver pacientes (solo los propios)', true, 162),
  ('servicios.confirmar', 'servicios', 'especial', 'Confirmar servicios (el sello de confirmado)', true, 163),
  ('servicios.crear', 'servicios', 'crear', 'Crear: servicios', true, 164),
  ('servicios.crear.cotizaciones_ruta', 'servicios', 'crear', 'Crear cotizaciones de ruta', true, 165),
  ('servicios.crear.medical_services_centro', 'servicios', 'crear', 'Crear servicios (de su centro)', true, 166),
  ('servicios.crear.medical_services_sin_limite_centro', 'servicios', 'crear', 'Crear servicios (sin límite de centro)', true, 167),
  ('servicios.crear.regulacion_entregas_turno_propios', 'servicios', 'crear', 'Crear entregas de turno de regulación (solo los propios)', true, 168),
  ('servicios.editar', 'servicios', 'editar', 'Editar: servicios', true, 169),
  ('servicios.editar.medical_services', 'servicios', 'editar', 'Editar servicios', true, 170),
  ('servicios.editar.medical_services_centro', 'servicios', 'editar', 'Editar servicios (de su centro)', true, 171),
  ('servicios.editar.medical_services_propios', 'servicios', 'editar', 'Editar servicios (solo los propios)', true, 172),
  ('servicios.editar.medical_services_propios_2', 'servicios', 'editar', 'Editar servicios (solo los propios) · regla medical_services_update', true, 173),
  ('servicios.editar.medical_services_propios_3', 'servicios', 'editar', 'Editar servicios (solo los propios) · regla medical_services_update', true, 174),
  ('servicios.editar.medical_services_sin_limite_centro', 'servicios', 'editar', 'Editar servicios (sin límite de centro)', true, 175),
  ('servicios.editar.regulacion_entregas_turno_propios', 'servicios', 'editar', 'Editar entregas de turno de regulación (solo los propios)', true, 176),
  ('servicios.eliminar', 'servicios', 'eliminar', 'Eliminar: servicios', true, 177),
  ('servicios.gestionar', 'servicios', 'gestionar', 'Ver y cambiar: servicios', true, 178),
  ('servicios.ver', 'servicios', 'ver', 'Ver: servicios', true, 179),
  ('servicios.ver.cotizaciones_ruta', 'servicios', 'ver', 'Ver cotizaciones de ruta', true, 180),
  ('servicios.ver.medical_services', 'servicios', 'ver', 'Ver servicios', true, 181),
  ('servicios.ver.medical_services_audit_log', 'servicios', 'ver', 'Ver historial de cambios de servicios', true, 182),
  ('servicios.ver.medical_services_centro', 'servicios', 'ver', 'Ver servicios (de su centro)', true, 183),
  ('servicios.ver.medical_services_propios', 'servicios', 'ver', 'Ver servicios (solo los propios)', true, 184),
  ('servicios.ver.medical_services_propios_2', 'servicios', 'ver', 'Ver servicios (solo los propios) · regla medical_services_select', true, 185),
  ('servicios.ver.medical_services_propios_3', 'servicios', 'ver', 'Ver servicios (solo los propios) · regla medical_services_select', true, 186),
  ('servicios.ver.regulacion_entregas_turno_centro', 'servicios', 'ver', 'Ver entregas de turno de regulación (de su centro)', true, 187),
  ('servicios.ver.service_types', 'servicios', 'ver', 'Ver tipos de servicio', true, 188),
  ('servicios.ver.vehicle_service_revenue', 'servicios', 'ver', 'Ver ingresos por servicio', true, 189),
  ('soporte.configurar_catalogos', 'soporte', 'especial', 'Configurar las áreas, categorías y sedes de soporte', false, 190),
  ('soporte.editar', 'soporte', 'editar', 'Editar: soporte técnico', false, 191),
  ('soporte.eliminar', 'soporte', 'eliminar', 'Eliminar: soporte técnico', false, 192),
  ('soporte.gestionar', 'soporte', 'gestionar', 'Ver y cambiar: soporte técnico', false, 193),
  ('soporte.gestionar_tickets', 'soporte', 'especial', 'Gestionar tickets de soporte (asignar, responder, cerrar)', false, 194),
  ('soporte.ver', 'soporte', 'ver', 'Ver: soporte técnico', false, 195),
  ('usuarios.crear', 'usuarios', 'crear', 'Crear: usuarios, roles y permisos', false, 196),
  ('usuarios.crear.user_profiles', 'usuarios', 'crear', 'Crear usuarios', false, 197),
  ('usuarios.editar', 'usuarios', 'editar', 'Editar: usuarios, roles y permisos', false, 198),
  ('usuarios.editar.user_profiles', 'usuarios', 'editar', 'Editar usuarios', false, 199),
  ('usuarios.gestionar', 'usuarios', 'gestionar', 'Ver y cambiar: usuarios, roles y permisos', false, 200),
  ('usuarios.gestionar_permisos', 'usuarios', 'especial', 'Crear y eliminar roles, cambiar sus permisos y pasar usuarios de un rol a otro', false, 201),
  ('usuarios.ver', 'usuarios', 'ver', 'Ver: usuarios, roles y permisos', false, 202),
  ('usuarios.ver.roles', 'usuarios', 'ver', 'Ver roles', false, 203),
  ('usuarios.ver.user_profiles', 'usuarios', 'ver', 'Ver usuarios', false, 204),
  ('usuarios.ver.user_profiles_2', 'usuarios', 'ver', 'Ver usuarios · regla select_user_profiles', false, 205),
  ('vehiculos.corregir_kilometraje', 'vehiculos', 'especial', 'Corregir una lectura de kilometraje ya registrada', false, 206),
  ('vehiculos.crear', 'vehiculos', 'crear', 'Crear: vehículos', false, 207),
  ('vehiculos.crear.mileage_logs', 'vehiculos', 'crear', 'Crear kilometraje', false, 208),
  ('vehiculos.crear.road_accident_fotos', 'vehiculos', 'crear', 'Crear fotos de siniestros', false, 209),
  ('vehiculos.crear.road_accidents', 'vehiculos', 'crear', 'Crear siniestros viales', false, 210),
  ('vehiculos.crear.vehicle_annual_costs', 'vehiculos', 'crear', 'Crear costos anuales', false, 211),
  ('vehiculos.crear.vehicle_assignments', 'vehiculos', 'crear', 'Crear tripulación asignada', false, 212),
  ('vehiculos.crear.vehicle_assignments_2', 'vehiculos', 'crear', 'Crear tripulación asignada · regla insert_vehicle_assignments', false, 213),
  ('vehiculos.crear.vehicle_model_specs', 'vehiculos', 'crear', 'Crear fichas técnicas por modelo', false, 214),
  ('vehiculos.crear.vehicle_status_history_propios', 'vehiculos', 'crear', 'Crear historial de estado del vehículo (solo los propios)', false, 215),
  ('vehiculos.crear.vehicles', 'vehiculos', 'crear', 'Crear vehículos', false, 216),
  ('vehiculos.editar', 'vehiculos', 'editar', 'Editar: vehículos', false, 217),
  ('vehiculos.editar.road_accidents', 'vehiculos', 'editar', 'Editar siniestros viales', false, 218),
  ('vehiculos.editar.vehicle_annual_costs', 'vehiculos', 'editar', 'Editar costos anuales', false, 219),
  ('vehiculos.editar.vehicle_assignments', 'vehiculos', 'editar', 'Editar tripulación asignada', false, 220),
  ('vehiculos.editar.vehicle_model_specs', 'vehiculos', 'editar', 'Editar fichas técnicas por modelo', false, 221),
  ('vehiculos.editar.vehicles', 'vehiculos', 'editar', 'Editar vehículos', false, 222),
  ('vehiculos.eliminar', 'vehiculos', 'eliminar', 'Eliminar: vehículos', false, 223),
  ('vehiculos.eliminar.vehicle_assignments', 'vehiculos', 'eliminar', 'Eliminar tripulación asignada', false, 224),
  ('vehiculos.eliminar.vehicle_assignments_2', 'vehiculos', 'eliminar', 'Eliminar tripulación asignada · regla delete_vehicle_assignments', false, 225),
  ('vehiculos.eliminar.vehicle_model_specs', 'vehiculos', 'eliminar', 'Eliminar fichas técnicas por modelo', false, 226),
  ('vehiculos.gestionar', 'vehiculos', 'gestionar', 'Ver y cambiar: vehículos', false, 227),
  ('vehiculos.km_cierre_con_preoperacional', 'vehiculos', 'especial', 'Registrar el kilometraje de cierre de turno, solo del vehículo con preoperacional propio de hoy', false, 228),
  ('vehiculos.km_cierre_cualquier_vehiculo', 'vehiculos', 'especial', 'Registrar el kilometraje de cierre de turno de cualquier vehículo', false, 229),
  ('vehiculos.registrar_costo_anual', 'vehiculos', 'especial', 'Registrar costos anuales del vehículo (SOAT, seguros, impuestos)', false, 230),
  ('vehiculos.ver', 'vehiculos', 'ver', 'Ver: vehículos', false, 231),
  ('vehiculos.ver.mileage_logs', 'vehiculos', 'ver', 'Ver kilometraje', false, 232),
  ('vehiculos.ver.mileage_logs_2', 'vehiculos', 'ver', 'Ver kilometraje · regla select_mileage_logs', false, 233),
  ('vehiculos.ver.mileage_logs_3', 'vehiculos', 'ver', 'Ver kilometraje · regla select_mileage_logs', false, 234),
  ('vehiculos.ver.vehicle_assignments', 'vehiculos', 'ver', 'Ver tripulación asignada', false, 235),
  ('vehiculos.ver.vehicle_assignments_2', 'vehiculos', 'ver', 'Ver tripulación asignada · regla select_vehicle_assignments', false, 236),
  ('vehiculos.ver.vehicle_assignments_3', 'vehiculos', 'ver', 'Ver tripulación asignada · regla select_vehicle_assignments', false, 237),
  ('vehiculos.ver.vehicle_assignments_propios', 'vehiculos', 'ver', 'Ver tripulación asignada (solo los propios)', false, 238),
  ('vehiculos.ver.vehicle_gps_estado', 'vehiculos', 'ver', 'Ver estado del GPS', false, 239),
  ('vehiculos.ver.vehicle_gps_estado_2', 'vehiculos', 'ver', 'Ver estado del GPS · regla select_vehicle_gps_estado', false, 240),
  ('vehiculos.ver.vehicle_model_specs', 'vehiculos', 'ver', 'Ver fichas técnicas por modelo', false, 241),
  ('vehiculos.ver.vehicles', 'vehiculos', 'ver', 'Ver vehículos', false, 242),
  ('vehiculos.ver.vehicles_2', 'vehiculos', 'ver', 'Ver vehículos · regla select_vehicles', false, 243),
  ('vehiculos.ver.vehicles_3', 'vehiculos', 'ver', 'Ver vehículos · regla select_vehicles', false, 244)
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, accion = EXCLUDED.accion, descripcion = EXCLUDED.descripcion,
  datos_pacientes = EXCLUDED.datos_pacientes, orden = EXCLUDED.orden;

INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
  ('acceso.modulos_operativos', 'ADMIN'),
  ('acceso.modulos_operativos', 'ANALISTA'),
  ('acceso.modulos_operativos', 'AUXILIAR_ENFERMERIA'),
  ('acceso.modulos_operativos', 'COORDINACION'),
  ('acceso.modulos_operativos', 'FARMACIA'),
  ('acceso.modulos_operativos', 'GERENCIAL'),
  ('acceso.modulos_operativos', 'MANTENIMIENTO'),
  ('acceso.modulos_operativos', 'MEDICO'),
  ('acceso.modulos_operativos', 'OVEM'),
  ('acceso.modulos_operativos', 'REGULACION'),
  ('acceso.modulos_operativos', 'VISTA'),
  ('archivos.crear', 'ADMIN'),
  ('archivos.crear', 'ANALISTA'),
  ('archivos.crear', 'MANTENIMIENTO'),
  ('archivos.crear.branding', 'ADMIN'),
  ('archivos.crear.campanas_media_propios', 'ADMIN'),
  ('archivos.crear.campanas_media_propios', 'COORDINACION'),
  ('archivos.crear.formatos_firmas', 'ADMIN'),
  ('archivos.crear.formatos_firmas', 'ANALISTA'),
  ('archivos.crear.servicios_boletas', 'ADMIN'),
  ('archivos.crear.servicios_boletas', 'ANALISTA'),
  ('archivos.crear.servicios_boletas', 'REGULACION'),
  ('archivos.crear.siniestros', 'ADMIN'),
  ('archivos.crear.siniestros', 'ANALISTA'),
  ('archivos.crear.siniestros', 'REGULACION'),
  ('archivos.crear.siniestros_propios', 'OVEM'),
  ('archivos.crear.vehiculos_fotos', 'ADMIN'),
  ('archivos.crear.vehiculos_fotos', 'ANALISTA'),
  ('archivos.crear.vehiculos_fotos', 'REGULACION'),
  ('archivos.crear.vehiculos_fotos_propios', 'OVEM'),
  ('archivos.editar', 'ADMIN'),
  ('archivos.editar', 'ANALISTA'),
  ('archivos.editar', 'REGULACION'),
  ('archivos.editar.branding', 'ADMIN'),
  ('archivos.editar.equipos_fotos', 'ADMIN'),
  ('archivos.editar.equipos_fotos', 'ANALISTA'),
  ('archivos.editar.equipos_fotos', 'MANTENIMIENTO'),
  ('archivos.editar.formatos_firmas', 'ADMIN'),
  ('archivos.editar.formatos_firmas', 'ANALISTA'),
  ('archivos.editar.vehiculos_fotos_propios', 'OVEM'),
  ('archivos.eliminar', 'ADMIN'),
  ('archivos.eliminar.campanas_media_propios', 'ADMIN'),
  ('archivos.eliminar.campanas_media_propios', 'COORDINACION'),
  ('archivos.eliminar.equipos_documentos', 'ADMIN'),
  ('archivos.eliminar.equipos_documentos', 'MANTENIMIENTO'),
  ('archivos.eliminar.equipos_fotos', 'ADMIN'),
  ('archivos.eliminar.equipos_fotos', 'MANTENIMIENTO'),
  ('archivos.eliminar.formatos_firmas', 'ADMIN'),
  ('archivos.eliminar.formatos_firmas', 'ANALISTA'),
  ('archivos.eliminar.mantenimiento_soportes_propios', 'ADMIN'),
  ('archivos.eliminar.mantenimiento_soportes_propios', 'ANALISTA'),
  ('archivos.eliminar.mantenimiento_soportes_propios', 'MANTENIMIENTO'),
  ('archivos.eliminar.servicios_boletas', 'ADMIN'),
  ('archivos.eliminar.servicios_boletas', 'ANALISTA'),
  ('archivos.eliminar.servicios_boletas', 'REGULACION'),
  ('archivos.eliminar.vehiculos_fotos', 'ADMIN'),
  ('archivos.eliminar.vehiculos_fotos', 'ANALISTA'),
  ('archivos.eliminar.vehiculos_fotos', 'REGULACION'),
  ('archivos.eliminar.vehiculos_fotos_propios', 'OVEM'),
  ('archivos.ver', 'ADMIN'),
  ('archivos.ver', 'ANALISTA'),
  ('archivos.ver', 'COORDINACION'),
  ('archivos.ver', 'GERENCIAL'),
  ('archivos.ver', 'MANTENIMIENTO'),
  ('archivos.ver', 'VISTA'),
  ('archivos.ver.campanas_media', 'ADMIN'),
  ('archivos.ver.campanas_media', 'COORDINACION'),
  ('archivos.ver.formatos_firmas', 'ADMIN'),
  ('archivos.ver.formatos_firmas', 'ANALISTA'),
  ('archivos.ver.mantenimiento_soportes', 'ADMIN'),
  ('archivos.ver.mantenimiento_soportes', 'ANALISTA'),
  ('archivos.ver.mantenimiento_soportes', 'MANTENIMIENTO'),
  ('archivos.ver.servicios_boletas', 'ADMIN'),
  ('archivos.ver.servicios_boletas', 'ANALISTA'),
  ('archivos.ver.servicios_boletas', 'REGULACION'),
  ('archivos.ver.siniestros', 'ADMIN'),
  ('archivos.ver.siniestros', 'ANALISTA'),
  ('archivos.ver.siniestros', 'COORDINACION'),
  ('archivos.ver.siniestros', 'GERENCIAL'),
  ('archivos.ver.siniestros', 'MANTENIMIENTO'),
  ('archivos.ver.siniestros', 'REGULACION'),
  ('archivos.ver.vehiculos_fotos', 'ADMIN'),
  ('archivos.ver.vehiculos_fotos', 'ANALISTA'),
  ('archivos.ver.vehiculos_fotos', 'COORDINACION'),
  ('archivos.ver.vehiculos_fotos', 'GERENCIAL'),
  ('archivos.ver.vehiculos_fotos', 'MANTENIMIENTO'),
  ('archivos.ver.vehiculos_fotos', 'OVEM'),
  ('archivos.ver.vehiculos_fotos', 'REGULACION'),
  ('auditoria.ver', 'ADMIN'),
  ('biomedica.crear', 'ADMIN'),
  ('biomedica.crear', 'ANALISTA'),
  ('biomedica.crear', 'MANTENIMIENTO'),
  ('biomedica.editar', 'ADMIN'),
  ('biomedica.editar', 'ANALISTA'),
  ('biomedica.editar', 'MANTENIMIENTO'),
  ('biomedica.eliminar', 'ADMIN'),
  ('biomedica.eliminar', 'MANTENIMIENTO'),
  ('biomedica.gestionar', 'ADMIN'),
  ('biomedica.gestionar', 'MANTENIMIENTO'),
  ('biomedica.ver', 'ADMIN'),
  ('biomedica.ver', 'ANALISTA'),
  ('biomedica.ver', 'COORDINACION'),
  ('biomedica.ver', 'GERENCIAL'),
  ('biomedica.ver', 'MANTENIMIENTO'),
  ('biomedica.ver', 'VISTA'),
  ('biomedica.ver.biomedical_alerts_log', 'ADMIN'),
  ('biomedica.ver.biomedical_alerts_log', 'ANALISTA'),
  ('biomedica.ver.biomedical_alerts_log', 'COORDINACION'),
  ('biomedica.ver.biomedical_alerts_log', 'GERENCIAL'),
  ('biomedica.ver.biomedical_alerts_log', 'MANTENIMIENTO'),
  ('biomedica.ver.biomedical_equipment', 'ADMIN'),
  ('biomedica.ver.biomedical_equipment', 'ANALISTA'),
  ('biomedica.ver.biomedical_equipment', 'AUXILIAR_ENFERMERIA'),
  ('biomedica.ver.biomedical_equipment', 'COORDINACION'),
  ('biomedica.ver.biomedical_equipment', 'GERENCIAL'),
  ('biomedica.ver.biomedical_equipment', 'MANTENIMIENTO'),
  ('biomedica.ver.biomedical_equipment', 'MEDICO'),
  ('biomedica.ver.biomedical_equipment', 'VISTA'),
  ('biomedica.ver.biomedical_equipment_2', 'ADMIN'),
  ('biomedica.ver.biomedical_equipment_2', 'ANALISTA'),
  ('biomedica.ver.biomedical_equipment_2', 'MANTENIMIENTO'),
  ('biomedica.ver.biomedical_maintenance', 'ADMIN'),
  ('biomedica.ver.biomedical_maintenance', 'ANALISTA'),
  ('biomedica.ver.biomedical_maintenance', 'MANTENIMIENTO'),
  ('capacitaciones.editar', 'ADMIN'),
  ('capacitaciones.editar', 'COORDINACION'),
  ('capacitaciones.editar.training_responses', 'ADMIN'),
  ('capacitaciones.gestionar', 'ADMIN'),
  ('capacitaciones.ver', 'ADMIN'),
  ('capacitaciones.ver', 'COORDINACION'),
  ('captacion.acceso', 'ADMIN'),
  ('captacion.acceso', 'ANALISTA'),
  ('captacion.acceso', 'AUXILIAR_ENFERMERIA'),
  ('captacion.acceso', 'COORDINACION'),
  ('captacion.acceso', 'MEDICO'),
  ('captacion.acceso', 'REGULACION'),
  ('captacion.editar', 'ADMIN'),
  ('captacion.eliminar', 'ADMIN'),
  ('captacion.gestionar', 'ADMIN'),
  ('captacion.gestionar.airlines', 'ADMIN'),
  ('captacion.gestionar.airlines', 'ANALISTA'),
  ('clientes.crear', 'ADMIN'),
  ('clientes.crear', 'ANALISTA'),
  ('clientes.crear', 'REGULACION'),
  ('clientes.editar', 'ADMIN'),
  ('clientes.editar', 'ANALISTA'),
  ('clientes.editar', 'REGULACION'),
  ('clientes.eliminar', 'ADMIN'),
  ('clientes.ver', 'ADMIN'),
  ('clientes.ver', 'ANALISTA'),
  ('clientes.ver.clients', 'ADMIN'),
  ('clientes.ver.clients', 'ANALISTA'),
  ('clientes.ver.clients', 'AUXILIAR_ENFERMERIA'),
  ('clientes.ver.clients', 'COORDINACION'),
  ('clientes.ver.clients', 'GERENCIAL'),
  ('clientes.ver.clients', 'MEDICO'),
  ('clientes.ver.clients', 'REGULACION'),
  ('clientes.ver.clients', 'VISTA'),
  ('combustible.crear', 'ADMIN'),
  ('combustible.crear', 'ANALISTA'),
  ('combustible.crear.fuel_logs_propios', 'OVEM'),
  ('combustible.editar', 'ADMIN'),
  ('combustible.editar', 'ANALISTA'),
  ('combustible.eliminar', 'ADMIN'),
  ('combustible.ver', 'ADMIN'),
  ('combustible.ver', 'ANALISTA'),
  ('combustible.ver', 'GERENCIAL'),
  ('combustible.ver.fuel_import_batches', 'ADMIN'),
  ('combustible.ver.fuel_import_batches', 'ANALISTA'),
  ('combustible.ver.fuel_import_batches', 'GERENCIAL'),
  ('combustible.ver.fuel_import_batches', 'MANTENIMIENTO'),
  ('combustible.ver.fuel_logs', 'COORDINACION'),
  ('combustible.ver.fuel_logs_propios', 'OVEM'),
  ('comunicaciones.crear', 'ADMIN'),
  ('comunicaciones.crear', 'ANALISTA'),
  ('comunicaciones.crear', 'COORDINACION'),
  ('comunicaciones.crear.notification_log', 'ADMIN'),
  ('comunicaciones.crear.notification_log', 'ANALISTA'),
  ('comunicaciones.crear.notification_log', 'AUXILIAR_ENFERMERIA'),
  ('comunicaciones.crear.notification_log', 'COORDINACION'),
  ('comunicaciones.crear.notification_log', 'MEDICO'),
  ('comunicaciones.crear.notification_log', 'REGULACION'),
  ('comunicaciones.editar', 'ADMIN'),
  ('comunicaciones.editar', 'ANALISTA'),
  ('comunicaciones.editar', 'COORDINACION'),
  ('comunicaciones.eliminar', 'ADMIN'),
  ('comunicaciones.eliminar', 'COORDINACION'),
  ('comunicaciones.ver', 'ADMIN'),
  ('comunicaciones.ver', 'ANALISTA'),
  ('comunicaciones.ver', 'COORDINACION'),
  ('configuracion.crear', 'ADMIN'),
  ('configuracion.crear', 'ANALISTA'),
  ('configuracion.editar', 'ADMIN'),
  ('configuracion.editar.operational_centers', 'ADMIN'),
  ('configuracion.editar.operational_centers', 'ANALISTA'),
  ('configuracion.eliminar', 'ADMIN'),
  ('configuracion.ver', 'ADMIN'),
  ('configuracion.ver', 'ANALISTA'),
  ('configuracion.ver', 'GERENCIAL'),
  ('configuracion.ver', 'REGULACION'),
  ('farmacia.contar_cualquier_ubicacion', 'ADMIN'),
  ('farmacia.contar_cualquier_ubicacion', 'FARMACIA'),
  ('farmacia.crear', 'ADMIN'),
  ('farmacia.crear', 'FARMACIA'),
  ('farmacia.gestionar', 'ADMIN'),
  ('farmacia.gestionar', 'FARMACIA'),
  ('farmacia.gestionar.inventario_notificaciones_config', 'ADMIN'),
  ('farmacia.ver', 'ADMIN'),
  ('farmacia.ver', 'ANALISTA'),
  ('farmacia.ver', 'FARMACIA'),
  ('farmacia.ver', 'GERENCIAL'),
  ('farmacia.ver.farmacia_conteos', 'ADMIN'),
  ('farmacia.ver.farmacia_conteos', 'ANALISTA'),
  ('farmacia.ver.farmacia_conteos', 'FARMACIA'),
  ('farmacia.ver.farmacia_conteos', 'GERENCIAL'),
  ('farmacia.ver.farmacia_conteos', 'REGULACION'),
  ('farmacia.ver.farmacia_ubicacion_responsables', 'ADMIN'),
  ('farmacia.ver.farmacia_ubicacion_responsables', 'FARMACIA'),
  ('formatos_ti.gestionar', 'ADMIN'),
  ('formatos_ti.gestionar', 'ANALISTA'),
  ('formatos_ti.ver', 'ADMIN'),
  ('formatos_ti.ver', 'ANALISTA'),
  ('mantenimiento.crear', 'ADMIN'),
  ('mantenimiento.crear', 'ANALISTA'),
  ('mantenimiento.crear.maintenance_items', 'ADMIN'),
  ('mantenimiento.crear.maintenance_items', 'ANALISTA'),
  ('mantenimiento.crear.maintenance_items', 'MANTENIMIENTO'),
  ('mantenimiento.crear.maintenance_pending_propios', 'ADMIN'),
  ('mantenimiento.crear.maintenance_pending_propios', 'MANTENIMIENTO'),
  ('mantenimiento.crear.maintenance_records', 'ADMIN'),
  ('mantenimiento.crear.maintenance_records', 'ANALISTA'),
  ('mantenimiento.crear.maintenance_records', 'MANTENIMIENTO'),
  ('mantenimiento.crear.vehicle_maintenance_log', 'ADMIN'),
  ('mantenimiento.crear.vehicle_maintenance_log', 'ANALISTA'),
  ('mantenimiento.crear.vehicle_maintenance_log', 'MANTENIMIENTO'),
  ('mantenimiento.editar', 'ADMIN'),
  ('mantenimiento.editar', 'ANALISTA'),
  ('mantenimiento.editar.invoice_jobs_propios', 'ADMIN'),
  ('mantenimiento.editar.invoice_jobs_propios', 'ANALISTA'),
  ('mantenimiento.editar.invoice_jobs_propios', 'MANTENIMIENTO'),
  ('mantenimiento.editar.maintenance_items', 'ADMIN'),
  ('mantenimiento.editar.maintenance_items', 'ANALISTA'),
  ('mantenimiento.editar.maintenance_items', 'MANTENIMIENTO'),
  ('mantenimiento.editar.maintenance_pending', 'ADMIN'),
  ('mantenimiento.editar.maintenance_pending', 'MANTENIMIENTO'),
  ('mantenimiento.editar.maintenance_records', 'ADMIN'),
  ('mantenimiento.editar.maintenance_records', 'ANALISTA'),
  ('mantenimiento.editar.maintenance_records', 'MANTENIMIENTO'),
  ('mantenimiento.eliminar', 'ADMIN'),
  ('mantenimiento.eliminar.maintenance_items', 'ADMIN'),
  ('mantenimiento.eliminar.maintenance_items', 'MANTENIMIENTO'),
  ('mantenimiento.ver', 'COORDINACION'),
  ('mantenimiento.ver.expiry_alerts_log', 'ADMIN'),
  ('mantenimiento.ver.expiry_alerts_log', 'ANALISTA'),
  ('mantenimiento.ver.expiry_alerts_log', 'COORDINACION'),
  ('mantenimiento.ver.expiry_alerts_log', 'MANTENIMIENTO'),
  ('mantenimiento.ver.invoice_jobs_propios', 'ADMIN'),
  ('mantenimiento.ver.invoice_jobs_propios', 'ANALISTA'),
  ('mantenimiento.ver.invoice_jobs_propios', 'MANTENIMIENTO'),
  ('mantenimiento.ver.maintenance_categories', 'ADMIN'),
  ('mantenimiento.ver.maintenance_categories', 'ANALISTA'),
  ('mantenimiento.ver.maintenance_categories', 'GERENCIAL'),
  ('mantenimiento.ver.maintenance_categories', 'MANTENIMIENTO'),
  ('mantenimiento.ver.maintenance_categories', 'REGULACION'),
  ('mantenimiento.ver.maintenance_pending', 'ADMIN'),
  ('mantenimiento.ver.maintenance_pending', 'MANTENIMIENTO'),
  ('mantenimiento.ver.maintenance_records', 'ADMIN'),
  ('mantenimiento.ver.maintenance_records', 'ANALISTA'),
  ('mantenimiento.ver.maintenance_records', 'GERENCIAL'),
  ('mantenimiento.ver.maintenance_records', 'MANTENIMIENTO'),
  ('mantenimiento.ver.maintenance_records', 'REGULACION'),
  ('mantenimiento.ver.maintenance_schedule', 'ADMIN'),
  ('mantenimiento.ver.maintenance_schedule', 'ANALISTA'),
  ('mantenimiento.ver.maintenance_schedule', 'GERENCIAL'),
  ('mantenimiento.ver.maintenance_schedule', 'REGULACION'),
  ('mantenimiento.ver.suppliers', 'ADMIN'),
  ('mantenimiento.ver.suppliers', 'ANALISTA'),
  ('mantenimiento.ver.suppliers', 'GERENCIAL'),
  ('mantenimiento.ver.suppliers', 'MANTENIMIENTO'),
  ('novedades.crear', 'ADMIN'),
  ('novedades.crear', 'ANALISTA'),
  ('novedades.crear', 'MANTENIMIENTO'),
  ('novedades.crear.incident_reportes_propios', 'ADMIN'),
  ('novedades.crear.incident_reportes_propios', 'MANTENIMIENTO'),
  ('novedades.crear.incident_reportes_propios', 'OVEM'),
  ('novedades.crear.incident_reportes_propios', 'REGULACION'),
  ('novedades.crear.incidents', 'OVEM'),
  ('novedades.crear.incidents_2', 'REGULACION'),
  ('novedades.editar', 'ADMIN'),
  ('novedades.editar', 'ANALISTA'),
  ('novedades.editar', 'MANTENIMIENTO'),
  ('novedades.editar.incidents', 'REGULACION'),
  ('novedades.eliminar', 'ADMIN'),
  ('novedades.ver', 'ADMIN'),
  ('novedades.ver', 'ANALISTA'),
  ('novedades.ver', 'GERENCIAL'),
  ('novedades.ver', 'MANTENIMIENTO'),
  ('novedades.ver.incidents', 'COORDINACION'),
  ('novedades.ver.incidents_2', 'OVEM'),
  ('novedades.ver.incidents_3', 'REGULACION'),
  ('ovem.casos_conductor_todos_centros', 'ADMIN'),
  ('ovem.crear', 'OVEM'),
  ('ovem.crear.checklist_groups', 'ADMIN'),
  ('ovem.crear.checklist_items', 'ADMIN'),
  ('ovem.crear.checklist_items', 'ANALISTA'),
  ('ovem.crear.daily_check_items', 'ADMIN'),
  ('ovem.crear.daily_check_items', 'ANALISTA'),
  ('ovem.crear.supply_checks', 'ADMIN'),
  ('ovem.crear.supply_checks', 'ANALISTA'),
  ('ovem.crear.supply_checks_propios', 'AUXILIAR_ENFERMERIA'),
  ('ovem.crear.vehicle_no_apto_solicitudes_propios', 'ADMIN'),
  ('ovem.crear.vehicle_no_apto_solicitudes_propios', 'OVEM'),
  ('ovem.crear.vehicle_no_apto_solicitudes_propios', 'REGULACION'),
  ('ovem.editar', 'ADMIN'),
  ('ovem.editar', 'ANALISTA'),
  ('ovem.editar.checklist_groups', 'ADMIN'),
  ('ovem.editar.daily_check_items_propios', 'OVEM'),
  ('ovem.editar.daily_checks_propios', 'OVEM'),
  ('ovem.eliminar', 'ADMIN'),
  ('ovem.gestionar', 'ADMIN'),
  ('ovem.gestionar_casos_conductor', 'ADMIN'),
  ('ovem.gestionar_casos_conductor', 'COORDINACION'),
  ('ovem.gestionar.supply_check_items', 'ADMIN'),
  ('ovem.gestionar.supply_check_items', 'ANALISTA'),
  ('ovem.gestionar.vehicle_operacion_diaria', 'REGULACION'),
  ('ovem.gestionar.vehicle_operador_cambios', 'REGULACION'),
  ('ovem.registrar_casos_conductor', 'ADMIN'),
  ('ovem.registrar_casos_conductor', 'COORDINACION'),
  ('ovem.registrar_casos_conductor', 'MANTENIMIENTO'),
  ('ovem.registrar_casos_conductor', 'REGULACION'),
  ('ovem.registrar_casos_todos_centros', 'ADMIN'),
  ('ovem.registrar_casos_todos_centros', 'MANTENIMIENTO'),
  ('ovem.resolver_no_apto', 'ADMIN'),
  ('ovem.resolver_no_apto', 'COORDINACION'),
  ('ovem.resolver_no_apto', 'MANTENIMIENTO'),
  ('ovem.resolver_no_apto_todos_centros', 'ADMIN'),
  ('ovem.resolver_no_apto_todos_centros', 'MANTENIMIENTO'),
  ('ovem.ver', 'ADMIN'),
  ('ovem.ver', 'ANALISTA'),
  ('ovem.ver', 'COORDINACION'),
  ('ovem.ver', 'GERENCIAL'),
  ('ovem.ver', 'MANTENIMIENTO'),
  ('ovem.ver', 'REGULACION'),
  ('ovem.ver.daily_check_items', 'ADMIN'),
  ('ovem.ver.daily_check_items', 'ANALISTA'),
  ('ovem.ver.daily_check_items', 'COORDINACION'),
  ('ovem.ver.daily_check_items', 'GERENCIAL'),
  ('ovem.ver.daily_check_items', 'REGULACION'),
  ('ovem.ver.daily_check_items_propios', 'OVEM'),
  ('ovem.ver.daily_checks', 'COORDINACION'),
  ('ovem.ver.daily_checks_2', 'ADMIN'),
  ('ovem.ver.daily_checks_2', 'ANALISTA'),
  ('ovem.ver.daily_checks_2', 'GERENCIAL'),
  ('ovem.ver.daily_checks_2', 'REGULACION'),
  ('ovem.ver.daily_checks_propios', 'OVEM'),
  ('ovem.ver.driver_events', 'ADMIN'),
  ('ovem.ver.driver_events', 'GERENCIAL'),
  ('ovem.ver.driver_events_centro', 'COORDINACION'),
  ('ovem.ver.driver_events_propios', 'MANTENIMIENTO'),
  ('ovem.ver.driver_events_propios', 'REGULACION'),
  ('ovem.ver.supply_checks', 'ADMIN'),
  ('ovem.ver.supply_checks', 'ANALISTA'),
  ('ovem.ver.supply_checks', 'COORDINACION'),
  ('ovem.ver.supply_checks', 'GERENCIAL'),
  ('ovem.ver.supply_checks', 'REGULACION'),
  ('ovem.ver.vehicle_solicitudes_asignacion', 'ADMIN'),
  ('ovem.ver.vehicle_solicitudes_asignacion', 'ANALISTA'),
  ('ovem.ver.vehicle_solicitudes_asignacion', 'REGULACION'),
  ('pacientes.crear', 'ADMIN'),
  ('pacientes.crear', 'ANALISTA'),
  ('pacientes.crear.medical_assessments', 'ADMIN'),
  ('pacientes.crear.medical_assessments', 'ANALISTA'),
  ('pacientes.crear.medical_assessments', 'MEDICO'),
  ('pacientes.crear.medical_providers', 'ADMIN'),
  ('pacientes.crear.medical_providers', 'ANALISTA'),
  ('pacientes.crear.medical_providers', 'REGULACION'),
  ('pacientes.crear.patients', 'ADMIN'),
  ('pacientes.crear.patients', 'ANALISTA'),
  ('pacientes.crear.patients', 'AUXILIAR_ENFERMERIA'),
  ('pacientes.crear.patients', 'MEDICO'),
  ('pacientes.crear.patients', 'REGULACION'),
  ('pacientes.editar', 'ADMIN'),
  ('pacientes.editar', 'ANALISTA'),
  ('pacientes.editar.medical_assessments_propios', 'MEDICO'),
  ('pacientes.editar.medical_providers', 'ADMIN'),
  ('pacientes.editar.medical_providers', 'ANALISTA'),
  ('pacientes.editar.medical_providers', 'REGULACION'),
  ('pacientes.editar.patients_propios', 'AUXILIAR_ENFERMERIA'),
  ('pacientes.editar.patients_propios', 'MEDICO'),
  ('pacientes.editar.patients_propios', 'REGULACION'),
  ('pacientes.eliminar', 'ADMIN'),
  ('pacientes.eliminar.medical_assessments', 'ADMIN'),
  ('pacientes.eliminar.medical_assessments', 'ANALISTA'),
  ('pacientes.eliminar.medical_assessments_propios', 'MEDICO'),
  ('pacientes.gestionar', 'ADMIN'),
  ('pacientes.ver', 'ADMIN'),
  ('pacientes.ver', 'ANALISTA'),
  ('pacientes.ver', 'VISTA'),
  ('pacientes.ver.cie10', 'ADMIN'),
  ('pacientes.ver.cie10', 'ANALISTA'),
  ('pacientes.ver.medical_assessments_propios', 'AUXILIAR_ENFERMERIA'),
  ('pacientes.ver.medical_assessments_propios', 'COORDINACION'),
  ('pacientes.ver.medical_assessments_propios', 'MEDICO'),
  ('pacientes.ver.medical_assessments_propios', 'REGULACION'),
  ('pacientes.ver.patients_propios', 'AUXILIAR_ENFERMERIA'),
  ('pacientes.ver.patients_propios', 'COORDINACION'),
  ('pacientes.ver.patients_propios', 'MEDICO'),
  ('pacientes.ver.patients_propios', 'REGULACION'),
  ('servicios.confirmar', 'ADMIN'),
  ('servicios.confirmar', 'ANALISTA'),
  ('servicios.confirmar', 'REGULACION'),
  ('servicios.crear', 'ADMIN'),
  ('servicios.crear', 'ANALISTA'),
  ('servicios.crear.cotizaciones_ruta', 'ADMIN'),
  ('servicios.crear.cotizaciones_ruta', 'ANALISTA'),
  ('servicios.crear.cotizaciones_ruta', 'REGULACION'),
  ('servicios.crear.medical_services_centro', 'ADMIN'),
  ('servicios.crear.medical_services_centro', 'ANALISTA'),
  ('servicios.crear.medical_services_centro', 'REGULACION'),
  ('servicios.crear.medical_services_sin_limite_centro', 'ADMIN'),
  ('servicios.crear.medical_services_sin_limite_centro', 'AEROPUERTO'),
  ('servicios.crear.medical_services_sin_limite_centro', 'ANALISTA'),
  ('servicios.crear.medical_services_sin_limite_centro', 'AUXILIAR_ENFERMERIA'),
  ('servicios.crear.medical_services_sin_limite_centro', 'COORDINACION'),
  ('servicios.crear.medical_services_sin_limite_centro', 'FARMACIA'),
  ('servicios.crear.medical_services_sin_limite_centro', 'GERENCIAL'),
  ('servicios.crear.medical_services_sin_limite_centro', 'MANTENIMIENTO'),
  ('servicios.crear.medical_services_sin_limite_centro', 'MEDICO'),
  ('servicios.crear.medical_services_sin_limite_centro', 'OVEM'),
  ('servicios.crear.medical_services_sin_limite_centro', 'TECNICO'),
  ('servicios.crear.medical_services_sin_limite_centro', 'VISTA'),
  ('servicios.crear.regulacion_entregas_turno_propios', 'ADMIN'),
  ('servicios.crear.regulacion_entregas_turno_propios', 'REGULACION'),
  ('servicios.editar', 'ADMIN'),
  ('servicios.editar', 'ANALISTA'),
  ('servicios.editar.medical_services', 'ADMIN'),
  ('servicios.editar.medical_services', 'ANALISTA'),
  ('servicios.editar.medical_services', 'REGULACION'),
  ('servicios.editar.medical_services_centro', 'ADMIN'),
  ('servicios.editar.medical_services_centro', 'ANALISTA'),
  ('servicios.editar.medical_services_centro', 'REGULACION'),
  ('servicios.editar.medical_services_propios', 'OVEM'),
  ('servicios.editar.medical_services_propios_2', 'MEDICO'),
  ('servicios.editar.medical_services_propios_3', 'AUXILIAR_ENFERMERIA'),
  ('servicios.editar.medical_services_sin_limite_centro', 'ADMIN'),
  ('servicios.editar.medical_services_sin_limite_centro', 'AEROPUERTO'),
  ('servicios.editar.medical_services_sin_limite_centro', 'ANALISTA'),
  ('servicios.editar.medical_services_sin_limite_centro', 'AUXILIAR_ENFERMERIA'),
  ('servicios.editar.medical_services_sin_limite_centro', 'COORDINACION'),
  ('servicios.editar.medical_services_sin_limite_centro', 'FARMACIA'),
  ('servicios.editar.medical_services_sin_limite_centro', 'GERENCIAL'),
  ('servicios.editar.medical_services_sin_limite_centro', 'MANTENIMIENTO'),
  ('servicios.editar.medical_services_sin_limite_centro', 'MEDICO'),
  ('servicios.editar.medical_services_sin_limite_centro', 'OVEM'),
  ('servicios.editar.medical_services_sin_limite_centro', 'TECNICO'),
  ('servicios.editar.medical_services_sin_limite_centro', 'VISTA'),
  ('servicios.editar.regulacion_entregas_turno_propios', 'REGULACION'),
  ('servicios.eliminar', 'ADMIN'),
  ('servicios.gestionar', 'ADMIN'),
  ('servicios.ver', 'ADMIN'),
  ('servicios.ver.cotizaciones_ruta', 'ADMIN'),
  ('servicios.ver.cotizaciones_ruta', 'ANALISTA'),
  ('servicios.ver.cotizaciones_ruta', 'REGULACION'),
  ('servicios.ver.medical_services', 'ADMIN'),
  ('servicios.ver.medical_services', 'ANALISTA'),
  ('servicios.ver.medical_services', 'GERENCIAL'),
  ('servicios.ver.medical_services', 'VISTA'),
  ('servicios.ver.medical_services_audit_log', 'ADMIN'),
  ('servicios.ver.medical_services_audit_log', 'ANALISTA'),
  ('servicios.ver.medical_services_audit_log', 'REGULACION'),
  ('servicios.ver.medical_services_centro', 'COORDINACION'),
  ('servicios.ver.medical_services_centro', 'REGULACION'),
  ('servicios.ver.medical_services_propios', 'OVEM'),
  ('servicios.ver.medical_services_propios_2', 'MEDICO'),
  ('servicios.ver.medical_services_propios_3', 'AUXILIAR_ENFERMERIA'),
  ('servicios.ver.regulacion_entregas_turno_centro', 'REGULACION'),
  ('servicios.ver.service_types', 'ADMIN'),
  ('servicios.ver.service_types', 'ANALISTA'),
  ('servicios.ver.service_types', 'GERENCIAL'),
  ('servicios.ver.service_types', 'MANTENIMIENTO'),
  ('servicios.ver.vehicle_service_revenue', 'ADMIN'),
  ('servicios.ver.vehicle_service_revenue', 'ANALISTA'),
  ('servicios.ver.vehicle_service_revenue', 'GERENCIAL'),
  ('soporte.configurar_catalogos', 'ADMIN'),
  ('soporte.editar', 'ADMIN'),
  ('soporte.eliminar', 'ADMIN'),
  ('soporte.gestionar', 'ADMIN'),
  ('soporte.gestionar_tickets', 'ADMIN'),
  ('soporte.gestionar_tickets', 'ANALISTA'),
  ('soporte.gestionar_tickets', 'COORDINACION'),
  ('soporte.gestionar_tickets', 'TECNICO'),
  ('soporte.ver', 'ADMIN'),
  ('usuarios.crear', 'ADMIN'),
  ('usuarios.crear.user_profiles', 'ANALISTA'),
  ('usuarios.editar', 'ADMIN'),
  ('usuarios.editar.user_profiles', 'ANALISTA'),
  ('usuarios.gestionar', 'ADMIN'),
  ('usuarios.gestionar_permisos', 'ADMIN'),
  ('usuarios.ver', 'ADMIN'),
  ('usuarios.ver.roles', 'ADMIN'),
  ('usuarios.ver.roles', 'ANALISTA'),
  ('usuarios.ver.roles', 'GERENCIAL'),
  ('usuarios.ver.roles', 'REGULACION'),
  ('usuarios.ver.user_profiles', 'COORDINACION'),
  ('usuarios.ver.user_profiles_2', 'ADMIN'),
  ('usuarios.ver.user_profiles_2', 'ANALISTA'),
  ('usuarios.ver.user_profiles_2', 'REGULACION'),
  ('vehiculos.corregir_kilometraje', 'ADMIN'),
  ('vehiculos.crear', 'OVEM'),
  ('vehiculos.crear.mileage_logs', 'ADMIN'),
  ('vehiculos.crear.mileage_logs', 'ANALISTA'),
  ('vehiculos.crear.mileage_logs', 'MANTENIMIENTO'),
  ('vehiculos.crear.road_accident_fotos', 'ADMIN'),
  ('vehiculos.crear.road_accident_fotos', 'ANALISTA'),
  ('vehiculos.crear.road_accident_fotos', 'REGULACION'),
  ('vehiculos.crear.road_accidents', 'ADMIN'),
  ('vehiculos.crear.road_accidents', 'ANALISTA'),
  ('vehiculos.crear.road_accidents', 'REGULACION'),
  ('vehiculos.crear.vehicle_annual_costs', 'ADMIN'),
  ('vehiculos.crear.vehicle_annual_costs', 'ANALISTA'),
  ('vehiculos.crear.vehicle_annual_costs', 'MANTENIMIENTO'),
  ('vehiculos.crear.vehicle_assignments', 'ADMIN'),
  ('vehiculos.crear.vehicle_assignments', 'ANALISTA'),
  ('vehiculos.crear.vehicle_assignments_2', 'REGULACION'),
  ('vehiculos.crear.vehicle_model_specs', 'ADMIN'),
  ('vehiculos.crear.vehicle_model_specs', 'ANALISTA'),
  ('vehiculos.crear.vehicle_model_specs', 'MANTENIMIENTO'),
  ('vehiculos.crear.vehicle_status_history_propios', 'ADMIN'),
  ('vehiculos.crear.vehicle_status_history_propios', 'ANALISTA'),
  ('vehiculos.crear.vehicle_status_history_propios', 'MANTENIMIENTO'),
  ('vehiculos.crear.vehicle_status_history_propios', 'REGULACION'),
  ('vehiculos.crear.vehicles', 'ADMIN'),
  ('vehiculos.crear.vehicles', 'ANALISTA'),
  ('vehiculos.editar', 'ADMIN'),
  ('vehiculos.editar', 'ANALISTA'),
  ('vehiculos.editar.road_accidents', 'ADMIN'),
  ('vehiculos.editar.road_accidents', 'ANALISTA'),
  ('vehiculos.editar.road_accidents', 'REGULACION'),
  ('vehiculos.editar.vehicle_annual_costs', 'ADMIN'),
  ('vehiculos.editar.vehicle_annual_costs', 'ANALISTA'),
  ('vehiculos.editar.vehicle_annual_costs', 'MANTENIMIENTO'),
  ('vehiculos.editar.vehicle_assignments', 'REGULACION'),
  ('vehiculos.editar.vehicle_model_specs', 'ADMIN'),
  ('vehiculos.editar.vehicle_model_specs', 'ANALISTA'),
  ('vehiculos.editar.vehicle_model_specs', 'MANTENIMIENTO'),
  ('vehiculos.editar.vehicles', 'REGULACION'),
  ('vehiculos.eliminar', 'ADMIN'),
  ('vehiculos.eliminar.vehicle_assignments', 'ADMIN'),
  ('vehiculos.eliminar.vehicle_assignments', 'ANALISTA'),
  ('vehiculos.eliminar.vehicle_assignments_2', 'REGULACION'),
  ('vehiculos.eliminar.vehicle_model_specs', 'ADMIN'),
  ('vehiculos.eliminar.vehicle_model_specs', 'ANALISTA'),
  ('vehiculos.gestionar', 'ADMIN'),
  ('vehiculos.gestionar', 'REGULACION'),
  ('vehiculos.km_cierre_con_preoperacional', 'OVEM'),
  ('vehiculos.km_cierre_cualquier_vehiculo', 'ADMIN'),
  ('vehiculos.registrar_costo_anual', 'ADMIN'),
  ('vehiculos.registrar_costo_anual', 'ANALISTA'),
  ('vehiculos.registrar_costo_anual', 'MANTENIMIENTO'),
  ('vehiculos.ver', 'ADMIN'),
  ('vehiculos.ver', 'ANALISTA'),
  ('vehiculos.ver', 'COORDINACION'),
  ('vehiculos.ver', 'GERENCIAL'),
  ('vehiculos.ver', 'MANTENIMIENTO'),
  ('vehiculos.ver', 'REGULACION'),
  ('vehiculos.ver.mileage_logs', 'COORDINACION'),
  ('vehiculos.ver.mileage_logs_2', 'ADMIN'),
  ('vehiculos.ver.mileage_logs_2', 'ANALISTA'),
  ('vehiculos.ver.mileage_logs_2', 'GERENCIAL'),
  ('vehiculos.ver.mileage_logs_2', 'MANTENIMIENTO'),
  ('vehiculos.ver.mileage_logs_2', 'REGULACION'),
  ('vehiculos.ver.mileage_logs_3', 'OVEM'),
  ('vehiculos.ver.vehicle_assignments', 'COORDINACION'),
  ('vehiculos.ver.vehicle_assignments_2', 'ADMIN'),
  ('vehiculos.ver.vehicle_assignments_2', 'ANALISTA'),
  ('vehiculos.ver.vehicle_assignments_2', 'GERENCIAL'),
  ('vehiculos.ver.vehicle_assignments_3', 'REGULACION'),
  ('vehiculos.ver.vehicle_assignments_propios', 'OVEM'),
  ('vehiculos.ver.vehicle_gps_estado', 'ADMIN'),
  ('vehiculos.ver.vehicle_gps_estado_2', 'COORDINACION'),
  ('vehiculos.ver.vehicle_gps_estado_2', 'REGULACION'),
  ('vehiculos.ver.vehicle_model_specs', 'ADMIN'),
  ('vehiculos.ver.vehicle_model_specs', 'ANALISTA'),
  ('vehiculos.ver.vehicle_model_specs', 'COORDINACION'),
  ('vehiculos.ver.vehicle_model_specs', 'MANTENIMIENTO'),
  ('vehiculos.ver.vehicle_model_specs', 'REGULACION'),
  ('vehiculos.ver.vehicles', 'COORDINACION'),
  ('vehiculos.ver.vehicles_2', 'ADMIN'),
  ('vehiculos.ver.vehicles_2', 'ANALISTA'),
  ('vehiculos.ver.vehicles_2', 'GERENCIAL'),
  ('vehiculos.ver.vehicles_2', 'MANTENIMIENTO'),
  ('vehiculos.ver.vehicles_2', 'OVEM'),
  ('vehiculos.ver.vehicles_3', 'REGULACION')
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

-- ── Reglas de acceso: las mismas de hoy, con el permiso en lugar del nombre del rol ──────────────────────────────

ALTER POLICY "airlines_write" ON public."airlines"
  USING (((SELECT tiene_permiso('captacion.gestionar.airlines'))))
  WITH CHECK (((SELECT tiene_permiso('captacion.gestionar.airlines'))));

ALTER POLICY "audit_log_select" ON public."audit_log"
  USING (((SELECT tiene_permiso('auditoria.ver'))));

ALTER POLICY "select_biomedical_alerts_log" ON public."biomedical_alerts_log"
  USING (((SELECT tiene_permiso('biomedica.ver.biomedical_alerts_log'))));

ALTER POLICY "biomedical_checklists_select" ON public."biomedical_checklists"
  USING (((SELECT tiene_permiso('biomedica.ver'))));

ALTER POLICY "biomedical_checklists_write" ON public."biomedical_checklists"
  USING (((SELECT tiene_permiso('biomedica.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('biomedica.gestionar'))));

ALTER POLICY "biomedical_equipment_delete" ON public."biomedical_equipment"
  USING (((SELECT tiene_permiso('biomedica.eliminar'))));

ALTER POLICY "biomedical_equipment_insert" ON public."biomedical_equipment"
  WITH CHECK (((SELECT tiene_permiso('biomedica.crear'))));

ALTER POLICY "biomedical_equipment_select" ON public."biomedical_equipment"
  USING (((SELECT tiene_permiso('biomedica.ver.biomedical_equipment'))));

ALTER POLICY "biomedical_equipment_update" ON public."biomedical_equipment"
  USING (((SELECT tiene_permiso('biomedica.editar'))))
  WITH CHECK (((SELECT tiene_permiso('biomedica.editar'))));

ALTER POLICY "biomedical_equipment_write" ON public."biomedical_equipment"
  USING (((SELECT tiene_permiso('biomedica.ver.biomedical_equipment_2'))));

ALTER POLICY "biomedical_documents_delete" ON public."biomedical_equipment_documents"
  USING (((SELECT tiene_permiso('biomedica.eliminar'))));

ALTER POLICY "biomedical_documents_insert" ON public."biomedical_equipment_documents"
  WITH CHECK (((SELECT tiene_permiso('biomedica.crear'))));

ALTER POLICY "biomedical_documents_select" ON public."biomedical_equipment_documents"
  USING (((SELECT tiene_permiso('biomedica.ver'))));

ALTER POLICY "biomedical_maintenance_delete" ON public."biomedical_maintenance"
  USING (((SELECT tiene_permiso('biomedica.eliminar'))));

ALTER POLICY "biomedical_maintenance_insert" ON public."biomedical_maintenance"
  WITH CHECK (((SELECT tiene_permiso('biomedica.crear'))));

ALTER POLICY "biomedical_maintenance_select" ON public."biomedical_maintenance"
  USING (((SELECT tiene_permiso('biomedica.ver'))));

ALTER POLICY "biomedical_maintenance_update" ON public."biomedical_maintenance"
  USING (((SELECT tiene_permiso('biomedica.editar'))))
  WITH CHECK (((SELECT tiene_permiso('biomedica.editar'))));

ALTER POLICY "biomedical_maintenance_write" ON public."biomedical_maintenance"
  USING (((SELECT tiene_permiso('biomedica.ver.biomedical_maintenance'))));

ALTER POLICY "biomedical_plantillas_select" ON public."biomedical_plantillas_texto"
  USING (((SELECT tiene_permiso('biomedica.ver'))));

ALTER POLICY "biomedical_plantillas_write" ON public."biomedical_plantillas_texto"
  USING (((SELECT tiene_permiso('biomedica.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('biomedica.gestionar'))));

ALTER POLICY "campos_obligatorios_write" ON public."campos_obligatorios"
  USING (((SELECT tiene_permiso('servicios.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('servicios.gestionar'))));

ALTER POLICY "captacion_campos_write" ON public."captacion_campos_obligatorios"
  USING (((SELECT tiene_permiso('captacion.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('captacion.gestionar'))));

ALTER POLICY "captacion_procedimientos_delete" ON public."captacion_procedimientos"
  USING (((SELECT tiene_permiso('captacion.eliminar'))));

ALTER POLICY "captacion_procedimientos_update" ON public."captacion_procedimientos"
  USING (((SELECT tiene_permiso('captacion.editar'))))
  WITH CHECK (((SELECT tiene_permiso('captacion.editar'))));

ALTER POLICY "captaciones_delete" ON public."captaciones_aeroportuarias"
  USING (((SELECT tiene_permiso('captacion.eliminar'))));

ALTER POLICY "captaciones_update" ON public."captaciones_aeroportuarias"
  USING (((SELECT tiene_permiso('captacion.editar'))))
  WITH CHECK (((SELECT tiene_permiso('captacion.editar'))));

ALTER POLICY "checklist_groups_delete_admin" ON public."checklist_groups"
  USING (((SELECT tiene_permiso('ovem.eliminar'))));

ALTER POLICY "checklist_groups_insert_admin" ON public."checklist_groups"
  WITH CHECK (((SELECT tiene_permiso('ovem.crear.checklist_groups'))));

ALTER POLICY "checklist_groups_update_admin" ON public."checklist_groups"
  USING (((SELECT tiene_permiso('ovem.editar.checklist_groups'))))
  WITH CHECK (((SELECT tiene_permiso('ovem.editar.checklist_groups'))));

ALTER POLICY "checklist_items_delete_admin" ON public."checklist_items"
  USING (((SELECT tiene_permiso('ovem.eliminar'))));

ALTER POLICY "checklist_items_insert_admin" ON public."checklist_items"
  WITH CHECK (((SELECT tiene_permiso('ovem.crear.checklist_items'))));

ALTER POLICY "checklist_items_update_admin" ON public."checklist_items"
  USING (((SELECT tiene_permiso('ovem.editar'))))
  WITH CHECK (((SELECT tiene_permiso('ovem.editar'))));

ALTER POLICY "cie10_delete" ON public."cie10"
  USING (((SELECT tiene_permiso('pacientes.eliminar'))));

ALTER POLICY "cie10_insert" ON public."cie10"
  WITH CHECK (((SELECT tiene_permiso('pacientes.crear'))));

ALTER POLICY "cie10_update" ON public."cie10"
  USING (((SELECT tiene_permiso('pacientes.editar'))))
  WITH CHECK (((SELECT tiene_permiso('pacientes.editar'))));

ALTER POLICY "cie10_write" ON public."cie10"
  USING (((SELECT tiene_permiso('pacientes.ver.cie10'))));

ALTER POLICY "clients_delete" ON public."clients"
  USING (((SELECT tiene_permiso('clientes.eliminar'))));

ALTER POLICY "clients_insert" ON public."clients"
  WITH CHECK (((SELECT tiene_permiso('clientes.crear'))));

ALTER POLICY "clients_select" ON public."clients"
  USING (((SELECT tiene_permiso('clientes.ver.clients'))));

ALTER POLICY "clients_update" ON public."clients"
  USING (((SELECT tiene_permiso('clientes.editar'))))
  WITH CHECK (((SELECT tiene_permiso('clientes.editar'))));

ALTER POLICY "clients_write" ON public."clients"
  USING (((SELECT tiene_permiso('clientes.ver'))));

ALTER POLICY "company_settings_update" ON public."company_settings"
  USING (((SELECT tiene_permiso('configuracion.editar'))))
  WITH CHECK (((SELECT tiene_permiso('configuracion.editar'))));

ALTER POLICY "cotizaciones_ruta_delete" ON public."cotizaciones_ruta"
  USING (((SELECT tiene_permiso('servicios.eliminar'))));

ALTER POLICY "cotizaciones_ruta_insert" ON public."cotizaciones_ruta"
  WITH CHECK (((SELECT tiene_permiso('servicios.crear.cotizaciones_ruta'))));

ALTER POLICY "cotizaciones_ruta_select" ON public."cotizaciones_ruta"
  USING (((SELECT tiene_permiso('servicios.ver.cotizaciones_ruta'))));

ALTER POLICY "daily_check_items_insert" ON public."daily_check_items"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND ((((SELECT tiene_permiso('ovem.crear'))) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota))) OR ((SELECT tiene_permiso('ovem.crear.daily_check_items'))))))));

ALTER POLICY "daily_check_items_select" ON public."daily_check_items"
  USING ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND (((SELECT tiene_permiso('ovem.ver.daily_check_items'))) OR (((SELECT tiene_permiso('ovem.ver.daily_check_items_propios'))) AND (dc.user_id = ( SELECT auth.uid() AS uid))))))));

ALTER POLICY "daily_check_items_update" ON public."daily_check_items"
  USING ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND ((((SELECT tiene_permiso('ovem.editar.daily_check_items_propios'))) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota))) OR ((SELECT tiene_permiso('ovem.editar'))))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND ((((SELECT tiene_permiso('ovem.editar.daily_check_items_propios'))) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota))) OR ((SELECT tiene_permiso('ovem.editar'))))))));

ALTER POLICY "coord_select_daily_checks" ON public."daily_checks"
  USING (((SELECT tiene_permiso('ovem.ver.daily_checks'))));

ALTER POLICY "insert_daily_checks" ON public."daily_checks"
  WITH CHECK ((((SELECT tiene_permiso('ovem.crear'))) AND (user_id = ( SELECT auth.uid() AS uid)) AND (fecha = ( SELECT hoy_bogota() AS hoy_bogota)) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = daily_checks.vehicle_id)))));

ALTER POLICY "select_daily_checks" ON public."daily_checks"
  USING ((((SELECT tiene_permiso('ovem.ver.daily_checks_2'))) OR (((SELECT tiene_permiso('ovem.ver.daily_checks_propios'))) AND (user_id = auth.uid()))));

ALTER POLICY "update_daily_checks" ON public."daily_checks"
  USING ((((SELECT tiene_permiso('ovem.editar.daily_checks_propios'))) AND (user_id = auth.uid()) AND (fecha = hoy_bogota())))
  WITH CHECK ((((SELECT tiene_permiso('ovem.editar.daily_checks_propios'))) AND (user_id = auth.uid()) AND (fecha = hoy_bogota())));

ALTER POLICY "driver_events_select" ON public."driver_events"
  USING ((((SELECT tiene_permiso('ovem.ver.driver_events'))) OR (((SELECT tiene_permiso('ovem.ver.driver_events_centro'))) AND (centro_operativo_id = ( SELECT get_user_center() AS get_user_center))) OR (((SELECT tiene_permiso('ovem.ver.driver_events_propios'))) AND (reportado_por = auth.uid())) OR ((conductor_id = auth.uid()) AND ((estado)::text = ANY ((ARRAY['REGISTRADO'::character varying, 'EN_DESCARGOS'::character varying, 'CERRADO'::character varying])::text[])))));

ALTER POLICY "eps_delete" ON public."eps"
  USING (((SELECT tiene_permiso('pacientes.eliminar'))));

ALTER POLICY "eps_insert" ON public."eps"
  WITH CHECK (((SELECT tiene_permiso('pacientes.crear'))));

ALTER POLICY "eps_update" ON public."eps"
  USING (((SELECT tiene_permiso('pacientes.editar'))))
  WITH CHECK (((SELECT tiene_permiso('pacientes.editar'))));

ALTER POLICY "select_expiry_alerts_log" ON public."expiry_alerts_log"
  USING (((SELECT tiene_permiso('mantenimiento.ver.expiry_alerts_log'))));

ALTER POLICY "farmacia_conteos_select" ON public."farmacia_conteos"
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((SELECT tiene_permiso('farmacia.ver.farmacia_conteos')))));

ALTER POLICY "farmacia_item_propiedades_write" ON public."farmacia_item_propiedades"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_items_write" ON public."farmacia_items"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_lista_items_write" ON public."farmacia_lista_items"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_listas_write" ON public."farmacia_listas"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_movimientos_insert" ON public."farmacia_movimientos"
  WITH CHECK ((((SELECT tiene_permiso('farmacia.crear'))) AND (user_id = ( SELECT auth.uid() AS uid))));

ALTER POLICY "farmacia_movimientos_select" ON public."farmacia_movimientos"
  USING ((((SELECT tiene_permiso('farmacia.ver'))) OR farmacia_puede_contar(ubicacion_id)));

ALTER POLICY "farmacia_principios_control_write" ON public."farmacia_principios_control"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_propiedades_write" ON public."farmacia_propiedades"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_ubicacion_responsables_select" ON public."farmacia_ubicacion_responsables"
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((SELECT tiene_permiso('farmacia.ver.farmacia_ubicacion_responsables')))));

ALTER POLICY "farmacia_ubicacion_responsables_write" ON public."farmacia_ubicacion_responsables"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "farmacia_ubicaciones_write" ON public."farmacia_ubicaciones"
  USING (((SELECT tiene_permiso('farmacia.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar'))));

ALTER POLICY "fib_insert" ON public."fuel_import_batches"
  WITH CHECK (((SELECT tiene_permiso('combustible.crear'))));

ALTER POLICY "fib_select" ON public."fuel_import_batches"
  USING (((SELECT tiene_permiso('combustible.ver.fuel_import_batches'))));

ALTER POLICY "coord_select_fuel_logs" ON public."fuel_logs"
  USING (((SELECT tiene_permiso('combustible.ver.fuel_logs'))));

ALTER POLICY "delete_fuel_logs" ON public."fuel_logs"
  USING (((SELECT tiene_permiso('combustible.eliminar'))));

ALTER POLICY "insert_fuel_logs" ON public."fuel_logs"
  WITH CHECK ((((SELECT tiene_permiso('combustible.crear'))) OR (((SELECT tiene_permiso('combustible.crear.fuel_logs_propios'))) AND (registrado_por = auth.uid()) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = fuel_logs.vehicle_id))))));

ALTER POLICY "select_fuel_logs" ON public."fuel_logs"
  USING (((SELECT tiene_permiso('combustible.ver'))));

ALTER POLICY "select_fuel_logs_own" ON public."fuel_logs"
  USING ((((SELECT tiene_permiso('combustible.ver.fuel_logs_propios'))) AND (registrado_por = auth.uid())));

ALTER POLICY "update_fuel_logs" ON public."fuel_logs"
  USING (((SELECT tiene_permiso('combustible.editar'))))
  WITH CHECK (((SELECT tiene_permiso('combustible.editar'))));

ALTER POLICY "incident_reportes_insert" ON public."incident_reportes"
  WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND ((SELECT tiene_permiso('novedades.crear.incident_reportes_propios'))) AND (EXISTS ( SELECT 1
   FROM incidents i
  WHERE ((i.id = incident_reportes.incident_id) AND (i.estado = ANY (ARRAY['ABIERTO'::incident_status, 'EN_PROCESO'::incident_status])))))));

ALTER POLICY "coord_select_incidents" ON public."incidents"
  USING ((((SELECT tiene_permiso('novedades.ver.incidents'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id))))));

ALTER POLICY "delete_incidents" ON public."incidents"
  USING (((SELECT tiene_permiso('novedades.eliminar'))));

ALTER POLICY "insert_incidents" ON public."incidents"
  WITH CHECK ((((SELECT tiene_permiso('novedades.crear'))) OR (((SELECT tiene_permiso('novedades.crear.incidents'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = incidents.vehicle_id)))) OR (((SELECT tiene_permiso('novedades.crear.incidents_2'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "select_incidents" ON public."incidents"
  USING ((((SELECT tiene_permiso('novedades.ver'))) OR (((SELECT tiene_permiso('novedades.ver.incidents_2'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = incidents.vehicle_id)))) OR (((SELECT tiene_permiso('novedades.ver.incidents_3'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "update_incidents" ON public."incidents"
  USING ((((SELECT tiene_permiso('novedades.editar'))) OR (((SELECT tiene_permiso('novedades.editar.incidents'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))))
  WITH CHECK ((((SELECT tiene_permiso('novedades.editar'))) OR (((SELECT tiene_permiso('novedades.editar.incidents'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "inventario_notificaciones_admin" ON public."inventario_notificaciones_config"
  USING (((SELECT tiene_permiso('farmacia.gestionar.inventario_notificaciones_config'))))
  WITH CHECK (((SELECT tiene_permiso('farmacia.gestionar.inventario_notificaciones_config'))));

ALTER POLICY "invoice_jobs_select" ON public."invoice_jobs"
  USING ((EXISTS ( SELECT 1
   FROM (user_profiles up
     JOIN roles r ON ((r.id = up.role_id)))
  WHERE ((up.user_id = auth.uid()) AND (up.activo = true) AND ((SELECT tiene_permiso('mantenimiento.ver.invoice_jobs_propios')))))));

ALTER POLICY "invoice_jobs_update" ON public."invoice_jobs"
  USING ((EXISTS ( SELECT 1
   FROM (user_profiles up
     JOIN roles r ON ((r.id = up.role_id)))
  WHERE ((up.user_id = auth.uid()) AND (up.activo = true) AND ((SELECT tiene_permiso('mantenimiento.editar.invoice_jobs_propios')))))));

ALTER POLICY "insert_maintenance_categories" ON public."maintenance_categories"
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.crear'))));

ALTER POLICY "select_maintenance_categories" ON public."maintenance_categories"
  USING (((SELECT tiene_permiso('mantenimiento.ver.maintenance_categories'))));

ALTER POLICY "update_maintenance_categories" ON public."maintenance_categories"
  USING (((SELECT tiene_permiso('mantenimiento.editar'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar'))));

ALTER POLICY "maintenance_items_delete" ON public."maintenance_items"
  USING (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((SELECT tiene_permiso('mantenimiento.eliminar.maintenance_items')))));

ALTER POLICY "maintenance_items_insert" ON public."maintenance_items"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((SELECT tiene_permiso('mantenimiento.crear.maintenance_items')))));

ALTER POLICY "maintenance_items_update" ON public."maintenance_items"
  USING (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((SELECT tiene_permiso('mantenimiento.editar.maintenance_items')))))
  WITH CHECK (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((SELECT tiene_permiso('mantenimiento.editar.maintenance_items')))));

ALTER POLICY "maintenance_pending_insert" ON public."maintenance_pending"
  WITH CHECK ((((SELECT tiene_permiso('mantenimiento.crear.maintenance_pending_propios'))) AND (created_by = ( SELECT auth.uid() AS uid))));

ALTER POLICY "maintenance_pending_select" ON public."maintenance_pending"
  USING (((SELECT tiene_permiso('mantenimiento.ver.maintenance_pending'))));

ALTER POLICY "maintenance_pending_update" ON public."maintenance_pending"
  USING (((SELECT tiene_permiso('mantenimiento.editar.maintenance_pending'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar.maintenance_pending'))));

ALTER POLICY "coord_select_mpi" ON public."maintenance_plan_items"
  USING (((SELECT tiene_permiso('mantenimiento.ver'))));

ALTER POLICY "mpi_delete" ON public."maintenance_plan_items"
  USING (((SELECT tiene_permiso('mantenimiento.eliminar'))));

ALTER POLICY "mpi_insert" ON public."maintenance_plan_items"
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.crear'))));

ALTER POLICY "mpi_update" ON public."maintenance_plan_items"
  USING (((SELECT tiene_permiso('mantenimiento.editar'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar'))));

ALTER POLICY "coord_select_maintenance_records" ON public."maintenance_records"
  USING (((SELECT tiene_permiso('mantenimiento.ver'))));

ALTER POLICY "delete_maintenance_records" ON public."maintenance_records"
  USING (((SELECT tiene_permiso('mantenimiento.eliminar'))));

ALTER POLICY "insert_maintenance_records" ON public."maintenance_records"
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.crear.maintenance_records'))));

ALTER POLICY "select_maintenance_records" ON public."maintenance_records"
  USING (((SELECT tiene_permiso('mantenimiento.ver.maintenance_records'))));

ALTER POLICY "update_maintenance_records" ON public."maintenance_records"
  USING (((SELECT tiene_permiso('mantenimiento.editar.maintenance_records'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar.maintenance_records'))));

ALTER POLICY "delete_maintenance_schedule" ON public."maintenance_schedule"
  USING (((SELECT tiene_permiso('mantenimiento.eliminar'))));

ALTER POLICY "insert_maintenance_schedule" ON public."maintenance_schedule"
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.crear'))));

ALTER POLICY "select_maintenance_schedule" ON public."maintenance_schedule"
  USING (((SELECT tiene_permiso('mantenimiento.ver.maintenance_schedule'))));

ALTER POLICY "update_maintenance_schedule" ON public."maintenance_schedule"
  USING (((SELECT tiene_permiso('mantenimiento.editar'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar'))));

ALTER POLICY "medical_assessments_delete" ON public."medical_assessments"
  USING ((((SELECT tiene_permiso('pacientes.eliminar.medical_assessments'))) OR (((SELECT tiene_permiso('pacientes.eliminar.medical_assessments_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))));

ALTER POLICY "medical_assessments_insert" ON public."medical_assessments"
  WITH CHECK (((SELECT tiene_permiso('pacientes.crear.medical_assessments'))));

ALTER POLICY "medical_assessments_select" ON public."medical_assessments"
  USING ((((SELECT tiene_permiso('pacientes.ver'))) OR (((SELECT tiene_permiso('pacientes.ver.medical_assessments_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))));

ALTER POLICY "medical_assessments_update" ON public."medical_assessments"
  USING ((((SELECT tiene_permiso('pacientes.editar'))) OR (((SELECT tiene_permiso('pacientes.editar.medical_assessments_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))))
  WITH CHECK ((((SELECT tiene_permiso('pacientes.editar'))) OR (((SELECT tiene_permiso('pacientes.editar.medical_assessments_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))));

ALTER POLICY "medical_providers_delete" ON public."medical_providers"
  USING (((SELECT tiene_permiso('pacientes.eliminar'))));

ALTER POLICY "medical_providers_insert" ON public."medical_providers"
  WITH CHECK (((SELECT tiene_permiso('pacientes.crear.medical_providers'))));

ALTER POLICY "medical_providers_update" ON public."medical_providers"
  USING (((SELECT tiene_permiso('pacientes.editar.medical_providers'))))
  WITH CHECK (((SELECT tiene_permiso('pacientes.editar.medical_providers'))));

ALTER POLICY "medical_services_delete" ON public."medical_services"
  USING (((SELECT tiene_permiso('servicios.eliminar'))));

ALTER POLICY "medical_services_insert" ON public."medical_services"
  WITH CHECK ((((SELECT tiene_permiso('servicios.crear.medical_services_centro'))) AND (((SELECT tiene_permiso('servicios.crear.medical_services_sin_limite_centro'))) OR servicio_visible_para_mi(operational_center_id, (ciudad_registro)::text))));

ALTER POLICY "medical_services_select" ON public."medical_services"
  USING ((((SELECT tiene_permiso('servicios.ver.medical_services'))) OR (((SELECT tiene_permiso('servicios.ver.medical_services_centro'))) AND ((( SELECT get_user_center() AS get_user_center) IS NULL) OR (operational_center_id = ( SELECT get_user_center() AS get_user_center)) OR ((operational_center_id IS NULL) AND ((( SELECT prefijo_ciudad_de_mi_centro() AS prefijo_ciudad_de_mi_centro) IS NULL) OR ((ciudad_registro)::text ~~* (( SELECT prefijo_ciudad_de_mi_centro() AS prefijo_ciudad_de_mi_centro) || '%'::text)))))) OR (((SELECT tiene_permiso('servicios.ver.medical_services_propios'))) AND (ovem_user_id = ( SELECT auth.uid() AS uid))) OR (((SELECT tiene_permiso('servicios.ver.medical_services_propios_2'))) AND (medico_user_id = ( SELECT auth.uid() AS uid))) OR (((SELECT tiene_permiso('servicios.ver.medical_services_propios_3'))) AND (auxiliar_user_id = ( SELECT auth.uid() AS uid)))));

ALTER POLICY "medical_services_update" ON public."medical_services"
  USING (
CASE
    WHEN ((etapa)::text = 'FINALIZADO'::text) THEN ((SELECT tiene_permiso('servicios.editar.medical_services')))
    ELSE (((SELECT tiene_permiso('servicios.editar.medical_services'))) OR (((SELECT tiene_permiso('servicios.editar.medical_services_propios'))) AND (ovem_user_id = auth.uid())) OR (((SELECT tiene_permiso('servicios.editar.medical_services_propios_2'))) AND (medico_user_id = auth.uid())) OR (((SELECT tiene_permiso('servicios.editar.medical_services_propios_3'))) AND (auxiliar_user_id = auth.uid())))
END)
  WITH CHECK (((((SELECT tiene_permiso('servicios.editar.medical_services_centro'))) AND (((SELECT tiene_permiso('servicios.editar.medical_services_sin_limite_centro'))) OR servicio_visible_para_mi(operational_center_id, (ciudad_registro)::text))) OR (((SELECT tiene_permiso('servicios.editar.medical_services_propios'))) AND (ovem_user_id = auth.uid())) OR (((SELECT tiene_permiso('servicios.editar.medical_services_propios_2'))) AND (medico_user_id = auth.uid())) OR (((SELECT tiene_permiso('servicios.editar.medical_services_propios_3'))) AND (auxiliar_user_id = auth.uid()))));

ALTER POLICY "medical_services_audit_log_select" ON public."medical_services_audit_log"
  USING (((SELECT tiene_permiso('servicios.ver.medical_services_audit_log'))));

ALTER POLICY "coord_select_mileage_logs" ON public."mileage_logs"
  USING (((SELECT tiene_permiso('vehiculos.ver.mileage_logs'))));

ALTER POLICY "insert_mileage_logs" ON public."mileage_logs"
  WITH CHECK ((((SELECT tiene_permiso('vehiculos.crear.mileage_logs'))) OR (((SELECT tiene_permiso('vehiculos.crear'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = mileage_logs.vehicle_id))))));

ALTER POLICY "select_mileage_logs" ON public."mileage_logs"
  USING ((((SELECT tiene_permiso('vehiculos.ver.mileage_logs_2'))) OR (((SELECT tiene_permiso('vehiculos.ver.mileage_logs_3'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = mileage_logs.vehicle_id))))));

ALTER POLICY "update_mileage_logs" ON public."mileage_logs"
  USING (((SELECT tiene_permiso('vehiculos.editar'))))
  WITH CHECK (((SELECT tiene_permiso('vehiculos.editar'))));

ALTER POLICY "notification_log_insert" ON public."notification_log"
  WITH CHECK (((SELECT tiene_permiso('comunicaciones.crear.notification_log'))));

ALTER POLICY "notification_log_select" ON public."notification_log"
  USING (((SELECT tiene_permiso('comunicaciones.ver'))));

ALTER POLICY "delete_operational_centers" ON public."operational_centers"
  USING (((SELECT tiene_permiso('configuracion.eliminar'))));

ALTER POLICY "insert_operational_centers" ON public."operational_centers"
  WITH CHECK (((SELECT tiene_permiso('configuracion.crear'))));

ALTER POLICY "select_operational_centers" ON public."operational_centers"
  USING ((((SELECT tiene_permiso('configuracion.ver'))) OR (id = get_user_center())));

ALTER POLICY "update_operational_centers" ON public."operational_centers"
  USING (((SELECT tiene_permiso('configuracion.editar.operational_centers'))))
  WITH CHECK (((SELECT tiene_permiso('configuracion.editar.operational_centers'))));

ALTER POLICY "cierres_turno_admin" ON public."ovem_cierres_turno"
  USING (((SELECT tiene_permiso('ovem.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('ovem.gestionar'))));

ALTER POLICY "cierres_turno_insert_ovem" ON public."ovem_cierres_turno"
  WITH CHECK ((((SELECT tiene_permiso('ovem.crear'))) AND (user_id = auth.uid()) AND (fecha = ((now() AT TIME ZONE 'America/Bogota'::text))::date) AND (cerrado_at = now())));

ALTER POLICY "cierres_turno_select" ON public."ovem_cierres_turno"
  USING ((((SELECT tiene_permiso('ovem.ver'))) OR (user_id = auth.uid())));

ALTER POLICY "patients_delete" ON public."patients"
  USING (((SELECT tiene_permiso('pacientes.eliminar'))));

ALTER POLICY "patients_insert" ON public."patients"
  WITH CHECK (((SELECT tiene_permiso('pacientes.crear.patients'))));

ALTER POLICY "patients_select" ON public."patients"
  USING ((((SELECT tiene_permiso('pacientes.ver'))) OR (((SELECT tiene_permiso('pacientes.ver.patients_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = patients.id)))))));

ALTER POLICY "patients_update" ON public."patients"
  USING ((((SELECT tiene_permiso('pacientes.editar'))) OR (((SELECT tiene_permiso('pacientes.editar.patients_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = patients.id)))))))
  WITH CHECK ((((SELECT tiene_permiso('pacientes.editar'))) OR (((SELECT tiene_permiso('pacientes.editar.patients_propios'))) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = patients.id)))))));

ALTER POLICY "entregas_turno_insert" ON public."regulacion_entregas_turno"
  WITH CHECK ((((SELECT tiene_permiso('servicios.crear.regulacion_entregas_turno_propios'))) AND (entregado_por = ( SELECT auth.uid() AS uid)) AND (NOT (operational_center_id IS DISTINCT FROM ( SELECT get_user_center() AS get_user_center)))));

ALTER POLICY "entregas_turno_leer" ON public."regulacion_entregas_turno"
  USING ((((SELECT tiene_permiso('servicios.editar.regulacion_entregas_turno_propios'))) AND (leido_at IS NULL) AND (entregado_por <> ( SELECT auth.uid() AS uid)) AND ((( SELECT get_user_center() AS get_user_center) IS NULL) OR (operational_center_id IS NULL) OR (operational_center_id = ( SELECT get_user_center() AS get_user_center)))))
  WITH CHECK ((leido_por = ( SELECT auth.uid() AS uid)));

ALTER POLICY "entregas_turno_select" ON public."regulacion_entregas_turno"
  USING ((((SELECT tiene_permiso('servicios.ver'))) OR (((SELECT tiene_permiso('servicios.ver.regulacion_entregas_turno_centro'))) AND ((( SELECT get_user_center() AS get_user_center) IS NULL) OR (operational_center_id IS NULL) OR (operational_center_id = ( SELECT get_user_center() AS get_user_center))))));

ALTER POLICY "road_accident_fotos_insert" ON public."road_accident_fotos"
  WITH CHECK ((((SELECT tiene_permiso('vehiculos.crear.road_accident_fotos'))) OR (((SELECT tiene_permiso('vehiculos.crear'))) AND (subido_por = auth.uid()) AND (EXISTS ( SELECT 1
   FROM road_accidents r
  WHERE ((r.id = road_accident_fotos.accident_id) AND (r.reportado_por = auth.uid())))))));

ALTER POLICY "road_accident_fotos_select" ON public."road_accident_fotos"
  USING ((((SELECT tiene_permiso('vehiculos.ver'))) OR (subido_por = auth.uid())));

ALTER POLICY "delete_road_accidents" ON public."road_accidents"
  USING (((SELECT tiene_permiso('vehiculos.eliminar'))));

ALTER POLICY "insert_road_accidents" ON public."road_accidents"
  WITH CHECK ((((SELECT tiene_permiso('vehiculos.crear.road_accidents'))) OR (((SELECT tiene_permiso('vehiculos.crear'))) AND (reportado_por = auth.uid()) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = road_accidents.vehicle_id))))));

ALTER POLICY "select_road_accidents" ON public."road_accidents"
  USING ((((SELECT tiene_permiso('vehiculos.ver'))) OR (reportado_por = auth.uid())));

ALTER POLICY "update_road_accidents" ON public."road_accidents"
  USING (((SELECT tiene_permiso('vehiculos.editar.road_accidents'))))
  WITH CHECK (((SELECT tiene_permiso('vehiculos.editar.road_accidents'))));

ALTER POLICY "rol_modulo_oculto_write" ON public."rol_modulo_oculto"
  USING (((SELECT tiene_permiso('usuarios.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('usuarios.gestionar'))));

ALTER POLICY "select_roles" ON public."roles"
  USING ((((SELECT tiene_permiso('usuarios.ver.roles'))) OR (id = ( SELECT user_profiles.role_id
   FROM user_profiles
  WHERE ((user_profiles.user_id = auth.uid()) AND (user_profiles.activo = true))
 LIMIT 1))));

ALTER POLICY "insert_service_types" ON public."service_types"
  WITH CHECK (((SELECT tiene_permiso('servicios.crear'))));

ALTER POLICY "select_service_types" ON public."service_types"
  USING (((SELECT tiene_permiso('servicios.ver.service_types'))));

ALTER POLICY "update_service_types" ON public."service_types"
  USING (((SELECT tiene_permiso('servicios.editar'))))
  WITH CHECK (((SELECT tiene_permiso('servicios.editar'))));

ALTER POLICY "servicio_opciones_write" ON public."servicio_opciones_campo"
  USING (((SELECT tiene_permiso('servicios.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('servicios.gestionar'))));

ALTER POLICY "sispro_aeropuertos_write" ON public."sispro_aeropuertos"
  USING (((SELECT tiene_permiso('captacion.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('captacion.gestionar'))));

ALTER POLICY "sispro_aeropuertos_atencion_write" ON public."sispro_aeropuertos_atencion"
  USING (((SELECT tiene_permiso('captacion.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('captacion.gestionar'))));

ALTER POLICY "sispro_ips_write" ON public."sispro_ips"
  USING (((SELECT tiene_permiso('pacientes.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('pacientes.gestionar'))));

ALTER POLICY "sispro_paises_write" ON public."sispro_paises"
  USING (((SELECT tiene_permiso('pacientes.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('pacientes.gestionar'))));

ALTER POLICY "sisres_archivo_select" ON public."sisres_archivo"
  USING (((SELECT tiene_permiso('servicios.ver'))));

ALTER POLICY "delete_suppliers" ON public."suppliers"
  USING (((SELECT tiene_permiso('mantenimiento.eliminar'))));

ALTER POLICY "insert_suppliers" ON public."suppliers"
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.crear'))));

ALTER POLICY "select_suppliers" ON public."suppliers"
  USING (((SELECT tiene_permiso('mantenimiento.ver.suppliers'))));

ALTER POLICY "update_suppliers" ON public."suppliers"
  USING (((SELECT tiene_permiso('mantenimiento.editar'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar'))));

ALTER POLICY "write_supply_check_items" ON public."supply_check_items"
  USING ((EXISTS ( SELECT 1
   FROM supply_checks sc
  WHERE ((sc.id = supply_check_items.supply_check_id) AND (((SELECT tiene_permiso('ovem.gestionar.supply_check_items'))) OR ((sc.user_id = auth.uid()) AND (sc.fecha = hoy_bogota())))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM supply_checks sc
  WHERE ((sc.id = supply_check_items.supply_check_id) AND (((SELECT tiene_permiso('ovem.gestionar.supply_check_items'))) OR ((sc.user_id = auth.uid()) AND (sc.fecha = hoy_bogota())))))));

ALTER POLICY "insert_supply_checks" ON public."supply_checks"
  WITH CHECK ((((SELECT tiene_permiso('ovem.crear.supply_checks'))) OR (((SELECT tiene_permiso('ovem.crear.supply_checks_propios'))) AND (user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = supply_checks.vehicle_id))))));

ALTER POLICY "select_supply_checks" ON public."supply_checks"
  USING ((((SELECT tiene_permiso('ovem.ver.supply_checks'))) OR (user_id = auth.uid())));

ALTER POLICY "update_supply_checks" ON public."supply_checks"
  USING ((((SELECT tiene_permiso('ovem.editar'))) OR ((user_id = auth.uid()) AND (fecha = hoy_bogota()))))
  WITH CHECK ((((SELECT tiene_permiso('ovem.editar'))) OR ((user_id = auth.uid()) AND (fecha = hoy_bogota()))));

ALTER POLICY "ti_acta_entrega_select" ON public."ti_acta_entrega"
  USING (((SELECT tiene_permiso('formatos_ti.ver'))));

ALTER POLICY "ti_acta_entrega_write" ON public."ti_acta_entrega"
  USING (((SELECT tiene_permiso('formatos_ti.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('formatos_ti.gestionar'))));

ALTER POLICY "ti_baja_equipo_select" ON public."ti_baja_equipo"
  USING (((SELECT tiene_permiso('formatos_ti.ver'))));

ALTER POLICY "ti_baja_equipo_write" ON public."ti_baja_equipo"
  USING (((SELECT tiene_permiso('formatos_ti.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('formatos_ti.gestionar'))));

ALTER POLICY "ti_diagnostico_select" ON public."ti_diagnostico"
  USING (((SELECT tiene_permiso('formatos_ti.ver'))));

ALTER POLICY "ti_diagnostico_write" ON public."ti_diagnostico"
  USING (((SELECT tiene_permiso('formatos_ti.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('formatos_ti.gestionar'))));

ALTER POLICY "ti_diagnostico_repuestos_select" ON public."ti_diagnostico_repuestos"
  USING (((SELECT tiene_permiso('formatos_ti.ver'))));

ALTER POLICY "ti_diagnostico_repuestos_write" ON public."ti_diagnostico_repuestos"
  USING (((SELECT tiene_permiso('formatos_ti.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('formatos_ti.gestionar'))));

ALTER POLICY "ti_firma_tokens_select" ON public."ti_firma_tokens"
  USING (((SELECT tiene_permiso('formatos_ti.ver'))));

ALTER POLICY "ti_prestamo_equipo_select" ON public."ti_prestamo_equipo"
  USING (((SELECT tiene_permiso('formatos_ti.ver'))));

ALTER POLICY "ti_prestamo_equipo_write" ON public."ti_prestamo_equipo"
  USING (((SELECT tiene_permiso('formatos_ti.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('formatos_ti.gestionar'))));

ALTER POLICY "ticket_areas_select" ON public."ticket_areas"
  USING ((activo OR ((SELECT tiene_permiso('soporte.ver')))));

ALTER POLICY "ticket_areas_write" ON public."ticket_areas"
  USING (((SELECT tiene_permiso('soporte.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('soporte.gestionar'))));

ALTER POLICY "ticket_categorias_select" ON public."ticket_categorias"
  USING ((activo OR ((SELECT tiene_permiso('soporte.ver')))));

ALTER POLICY "ticket_categorias_write" ON public."ticket_categorias"
  USING (((SELECT tiene_permiso('soporte.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('soporte.gestionar'))));

ALTER POLICY "ticket_config_write" ON public."ticket_config"
  USING (((SELECT tiene_permiso('soporte.editar'))))
  WITH CHECK (((SELECT tiene_permiso('soporte.editar'))));

ALTER POLICY "ticket_correos_all" ON public."ticket_correos_gestores"
  USING (((SELECT tiene_permiso('soporte.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('soporte.gestionar'))));

ALTER POLICY "ticket_sedes_select" ON public."ticket_sedes"
  USING ((activo OR ((SELECT tiene_permiso('soporte.ver')))));

ALTER POLICY "ticket_sedes_write" ON public."ticket_sedes"
  USING (((SELECT tiene_permiso('soporte.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('soporte.gestionar'))));

ALTER POLICY "tickets_delete" ON public."tickets"
  USING (((SELECT tiene_permiso('soporte.eliminar'))));

ALTER POLICY "tickets_disp_write" ON public."tickets_disponibilidad_mensual"
  USING (((SELECT tiene_permiso('soporte.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('soporte.gestionar'))));

ALTER POLICY "ta_select" ON public."training_assignments"
  USING (((user_id = auth.uid()) OR ((SELECT tiene_permiso('capacitaciones.ver')))));

ALTER POLICY "ta_write" ON public."training_assignments"
  USING (((SELECT tiene_permiso('capacitaciones.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('capacitaciones.gestionar'))));

ALTER POLICY "tqo_write" ON public."training_question_options"
  USING (((SELECT tiene_permiso('capacitaciones.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('capacitaciones.gestionar'))));

ALTER POLICY "tq_write" ON public."training_questions"
  USING (((SELECT tiene_permiso('capacitaciones.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('capacitaciones.gestionar'))));

ALTER POLICY "tres_select" ON public."training_responses"
  USING (((EXISTS ( SELECT 1
   FROM (training_sessions ts
     JOIN training_assignments ta ON ((ta.id = ts.assignment_id)))
  WHERE ((ts.id = training_responses.session_id) AND (ta.user_id = auth.uid())))) OR ((SELECT tiene_permiso('capacitaciones.ver')))));

ALTER POLICY "tres_update" ON public."training_responses"
  USING (((SELECT tiene_permiso('capacitaciones.editar.training_responses'))));

ALTER POLICY "ts_select" ON public."training_sessions"
  USING (((EXISTS ( SELECT 1
   FROM training_assignments ta
  WHERE ((ta.id = training_sessions.assignment_id) AND (ta.user_id = auth.uid())))) OR ((SELECT tiene_permiso('capacitaciones.ver')))));

ALTER POLICY "ts_update" ON public."training_sessions"
  USING (((SELECT tiene_permiso('capacitaciones.editar'))))
  WITH CHECK (((SELECT tiene_permiso('capacitaciones.editar'))));

ALTER POLICY "tr_select" ON public."trainings"
  USING (((activo = true) OR ((SELECT tiene_permiso('capacitaciones.ver')))));

ALTER POLICY "tr_write" ON public."trainings"
  USING (((SELECT tiene_permiso('capacitaciones.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('capacitaciones.gestionar'))));

ALTER POLICY "user_profile_extra_admin" ON public."user_profile_extra"
  USING (((SELECT tiene_permiso('usuarios.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('usuarios.gestionar'))));

ALTER POLICY "user_profile_extra_select" ON public."user_profile_extra"
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((SELECT tiene_permiso('usuarios.ver')))));

ALTER POLICY "coord_select_user_profiles" ON public."user_profiles"
  USING ((tiene_permiso('usuarios.ver.user_profiles')));

ALTER POLICY "insert_user_profiles" ON public."user_profiles"
  WITH CHECK (((tiene_permiso('usuarios.crear')) OR ((tiene_permiso('usuarios.crear.user_profiles')) AND (role_id <> ( SELECT roles.id
   FROM roles
  WHERE ((roles.codigo)::text = 'ADMIN'::text))))));

ALTER POLICY "select_user_profiles" ON public."user_profiles"
  USING (((tiene_permiso('usuarios.ver.user_profiles_2')) OR (auth.uid() = user_id)));

ALTER POLICY "update_user_profiles" ON public."user_profiles"
  USING (((tiene_permiso('usuarios.editar')) OR ((tiene_permiso('usuarios.editar.user_profiles')) AND (role_id <> ( SELECT roles.id
   FROM roles
  WHERE ((roles.codigo)::text = 'ADMIN'::text))))))
  WITH CHECK (((tiene_permiso('usuarios.editar')) OR ((tiene_permiso('usuarios.editar.user_profiles')) AND (role_id <> ( SELECT roles.id
   FROM roles
  WHERE ((roles.codigo)::text = 'ADMIN'::text))))));

ALTER POLICY "vac_delete" ON public."vehicle_annual_costs"
  USING (((SELECT tiene_permiso('vehiculos.eliminar'))));

ALTER POLICY "vac_insert" ON public."vehicle_annual_costs"
  WITH CHECK (((SELECT tiene_permiso('vehiculos.crear.vehicle_annual_costs'))));

ALTER POLICY "vac_select" ON public."vehicle_annual_costs"
  USING (((SELECT tiene_permiso('vehiculos.ver'))));

ALTER POLICY "vac_update" ON public."vehicle_annual_costs"
  USING (((SELECT tiene_permiso('vehiculos.editar.vehicle_annual_costs'))))
  WITH CHECK (((SELECT tiene_permiso('vehiculos.editar.vehicle_annual_costs'))));

ALTER POLICY "coord_select_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((SELECT tiene_permiso('vehiculos.ver.vehicle_assignments'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id))))));

ALTER POLICY "delete_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((SELECT tiene_permiso('vehiculos.eliminar.vehicle_assignments'))) OR (((SELECT tiene_permiso('vehiculos.eliminar.vehicle_assignments_2'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "insert_vehicle_assignments" ON public."vehicle_assignments"
  WITH CHECK ((((SELECT tiene_permiso('vehiculos.crear.vehicle_assignments'))) OR (((SELECT tiene_permiso('vehiculos.crear.vehicle_assignments_2'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id))))) OR (((SELECT tiene_permiso('vehiculos.crear'))) AND (user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = vehicle_assignments.vehicle_id))))));

ALTER POLICY "select_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((SELECT tiene_permiso('vehiculos.ver.vehicle_assignments_2'))) OR (((SELECT tiene_permiso('vehiculos.ver.vehicle_assignments_propios'))) AND (user_id = ( SELECT auth.uid() AS uid))) OR (((SELECT tiene_permiso('vehiculos.ver.vehicle_assignments_3'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "update_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((SELECT tiene_permiso('vehiculos.editar'))) OR (((SELECT tiene_permiso('vehiculos.editar.vehicle_assignments'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))))
  WITH CHECK ((((SELECT tiene_permiso('vehiculos.editar'))) OR (((SELECT tiene_permiso('vehiculos.editar.vehicle_assignments'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "select_vehicle_gps_estado" ON public."vehicle_gps_estado"
  USING ((((SELECT tiene_permiso('vehiculos.ver.vehicle_gps_estado'))) OR (((SELECT tiene_permiso('vehiculos.ver.vehicle_gps_estado_2'))) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_gps_estado.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "coord_select_vml" ON public."vehicle_maintenance_log"
  USING (((SELECT tiene_permiso('mantenimiento.ver'))));

ALTER POLICY "vml_delete" ON public."vehicle_maintenance_log"
  USING (((SELECT tiene_permiso('mantenimiento.eliminar'))));

ALTER POLICY "vml_insert" ON public."vehicle_maintenance_log"
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.crear.vehicle_maintenance_log'))));

ALTER POLICY "vml_update" ON public."vehicle_maintenance_log"
  USING (((SELECT tiene_permiso('mantenimiento.editar'))))
  WITH CHECK (((SELECT tiene_permiso('mantenimiento.editar'))));

ALTER POLICY "vms_delete" ON public."vehicle_model_specs"
  USING (((SELECT tiene_permiso('vehiculos.eliminar.vehicle_model_specs'))));

ALTER POLICY "vms_insert" ON public."vehicle_model_specs"
  WITH CHECK (((SELECT tiene_permiso('vehiculos.crear.vehicle_model_specs'))));

ALTER POLICY "vms_select" ON public."vehicle_model_specs"
  USING (((SELECT tiene_permiso('vehiculos.ver.vehicle_model_specs'))));

ALTER POLICY "vms_update" ON public."vehicle_model_specs"
  USING (((SELECT tiene_permiso('vehiculos.editar.vehicle_model_specs'))))
  WITH CHECK (((SELECT tiene_permiso('vehiculos.editar.vehicle_model_specs'))));

ALTER POLICY "no_apto_insert" ON public."vehicle_no_apto_solicitudes"
  WITH CHECK ((((SELECT tiene_permiso('ovem.crear.vehicle_no_apto_solicitudes_propios'))) AND (solicitado_por = ( SELECT auth.uid() AS uid)) AND ((estado)::text = 'PENDIENTE'::text)));

ALTER POLICY "no_apto_select" ON public."vehicle_no_apto_solicitudes"
  USING ((((SELECT tiene_permiso('ovem.ver'))) OR (solicitado_por = ( SELECT auth.uid() AS uid))));

ALTER POLICY "operacion_diaria_select" ON public."vehicle_operacion_diaria"
  USING ((((SELECT tiene_permiso('ovem.ver'))) OR (user_id = auth.uid())));

ALTER POLICY "operacion_diaria_write" ON public."vehicle_operacion_diaria"
  USING ((((SELECT tiene_permiso('ovem.gestionar'))) OR (((SELECT tiene_permiso('ovem.gestionar.vehicle_operacion_diaria'))) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))))
  WITH CHECK ((((SELECT tiene_permiso('ovem.gestionar'))) OR (((SELECT tiene_permiso('ovem.gestionar.vehicle_operacion_diaria'))) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))));

ALTER POLICY "operador_cambios_select" ON public."vehicle_operador_cambios"
  USING ((((SELECT tiene_permiso('ovem.ver'))) OR (user_id = auth.uid())));

ALTER POLICY "operador_cambios_write" ON public."vehicle_operador_cambios"
  USING ((((SELECT tiene_permiso('ovem.gestionar'))) OR (((SELECT tiene_permiso('ovem.gestionar.vehicle_operador_cambios'))) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))))
  WITH CHECK ((((SELECT tiene_permiso('ovem.gestionar'))) OR (((SELECT tiene_permiso('ovem.gestionar.vehicle_operador_cambios'))) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))));

ALTER POLICY "delete_vehicle_service_revenue" ON public."vehicle_service_revenue"
  USING (((SELECT tiene_permiso('servicios.eliminar'))));

ALTER POLICY "insert_vehicle_service_revenue" ON public."vehicle_service_revenue"
  WITH CHECK (((SELECT tiene_permiso('servicios.crear'))));

ALTER POLICY "select_vehicle_service_revenue" ON public."vehicle_service_revenue"
  USING (((SELECT tiene_permiso('servicios.ver.vehicle_service_revenue'))));

ALTER POLICY "update_vehicle_service_revenue" ON public."vehicle_service_revenue"
  USING (((SELECT tiene_permiso('servicios.editar'))))
  WITH CHECK (((SELECT tiene_permiso('servicios.editar'))));

ALTER POLICY "solicitud_asignacion_insert" ON public."vehicle_solicitudes_asignacion"
  WITH CHECK ((((SELECT tiene_permiso('ovem.crear'))) AND (user_id = ( SELECT auth.uid() AS uid)) AND ((estado)::text = 'PENDIENTE'::text) AND (fecha = hoy_bogota()) AND (revisado_por IS NULL) AND (revisado_at IS NULL) AND (nota_revision IS NULL)));

ALTER POLICY "solicitud_asignacion_select" ON public."vehicle_solicitudes_asignacion"
  USING ((((SELECT tiene_permiso('ovem.ver.vehicle_solicitudes_asignacion'))) OR (user_id = ( SELECT auth.uid() AS uid))));

ALTER POLICY "vsh_insert" ON public."vehicle_status_history"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM (user_profiles up
     JOIN roles r ON ((r.id = up.role_id)))
  WHERE ((up.user_id = auth.uid()) AND ((SELECT tiene_permiso('vehiculos.crear.vehicle_status_history_propios'))) AND (up.activo = true)))));

ALTER POLICY "vehicle_titulares_select" ON public."vehicle_titulares"
  USING ((((SELECT tiene_permiso('vehiculos.ver'))) OR (user_id = auth.uid())));

ALTER POLICY "vehicle_titulares_write" ON public."vehicle_titulares"
  USING (((SELECT tiene_permiso('vehiculos.gestionar'))))
  WITH CHECK (((SELECT tiene_permiso('vehiculos.gestionar'))));

ALTER POLICY "coord_select_vehicles" ON public."vehicles"
  USING ((((SELECT tiene_permiso('vehiculos.ver.vehicles'))) AND centro_de_flota_visible(centro_operativo_id)));

ALTER POLICY "delete_vehicles" ON public."vehicles"
  USING (((SELECT tiene_permiso('vehiculos.eliminar'))));

ALTER POLICY "insert_vehicles" ON public."vehicles"
  WITH CHECK (((SELECT tiene_permiso('vehiculos.crear.vehicles'))));

ALTER POLICY "select_vehicles" ON public."vehicles"
  USING ((((SELECT tiene_permiso('vehiculos.ver.vehicles_2'))) OR (((SELECT tiene_permiso('vehiculos.ver.vehicles_3'))) AND centro_de_flota_visible(centro_operativo_id))));

ALTER POLICY "update_vehicles" ON public."vehicles"
  USING ((((SELECT tiene_permiso('vehiculos.editar'))) OR (((SELECT tiene_permiso('vehiculos.editar.vehicles'))) AND centro_de_flota_visible(centro_operativo_id))))
  WITH CHECK ((((SELECT tiene_permiso('vehiculos.editar'))) OR (((SELECT tiene_permiso('vehiculos.editar.vehicles'))) AND centro_de_flota_visible(centro_operativo_id))));

ALTER POLICY "wa_recipients_delete" ON public."wa_campaign_recipients"
  USING (((SELECT tiene_permiso('comunicaciones.eliminar'))));

ALTER POLICY "wa_recipients_insert" ON public."wa_campaign_recipients"
  WITH CHECK (((SELECT tiene_permiso('comunicaciones.crear'))));

ALTER POLICY "wa_recipients_select" ON public."wa_campaign_recipients"
  USING (((SELECT tiene_permiso('comunicaciones.ver'))));

ALTER POLICY "wa_recipients_update" ON public."wa_campaign_recipients"
  USING (((SELECT tiene_permiso('comunicaciones.editar'))))
  WITH CHECK (((SELECT tiene_permiso('comunicaciones.editar'))));

ALTER POLICY "wa_campaigns_delete" ON public."wa_campaigns"
  USING (((SELECT tiene_permiso('comunicaciones.eliminar'))));

ALTER POLICY "wa_campaigns_insert" ON public."wa_campaigns"
  WITH CHECK (((SELECT tiene_permiso('comunicaciones.crear'))));

ALTER POLICY "wa_campaigns_select" ON public."wa_campaigns"
  USING (((SELECT tiene_permiso('comunicaciones.ver'))));

ALTER POLICY "wa_campaigns_update" ON public."wa_campaigns"
  USING (((SELECT tiene_permiso('comunicaciones.editar'))))
  WITH CHECK (((SELECT tiene_permiso('comunicaciones.editar'))));

ALTER POLICY "branding_admin_delete" ON storage."objects"
  USING (((bucket_id = 'branding'::text) AND ((SELECT tiene_permiso('archivos.eliminar')))));

ALTER POLICY "branding_admin_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'branding'::text) AND ((SELECT tiene_permiso('archivos.crear.branding')))));

ALTER POLICY "branding_admin_update" ON storage."objects"
  USING (((bucket_id = 'branding'::text) AND ((SELECT tiene_permiso('archivos.editar.branding')))))
  WITH CHECK (((bucket_id = 'branding'::text) AND ((SELECT tiene_permiso('archivos.editar.branding')))));

ALTER POLICY "campanas_media_delete" ON storage."objects"
  USING (((bucket_id = 'campanas-media'::text) AND ((SELECT tiene_permiso('archivos.eliminar.campanas_media_propios'))) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

ALTER POLICY "campanas_media_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'campanas-media'::text) AND ((SELECT tiene_permiso('archivos.crear.campanas_media_propios'))) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

ALTER POLICY "campanas_media_select" ON storage."objects"
  USING (((bucket_id = 'campanas-media'::text) AND ((SELECT tiene_permiso('archivos.ver.campanas_media')))));

ALTER POLICY "equipos_documentos_delete" ON storage."objects"
  USING (((bucket_id = 'equipos-documentos'::text) AND ((SELECT tiene_permiso('archivos.eliminar.equipos_documentos')))));

ALTER POLICY "equipos_documentos_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'equipos-documentos'::text) AND ((SELECT tiene_permiso('archivos.crear')))));

ALTER POLICY "equipos_documentos_select" ON storage."objects"
  USING (((bucket_id = 'equipos-documentos'::text) AND ((SELECT tiene_permiso('archivos.ver')))));

ALTER POLICY "equipos_fotos_delete" ON storage."objects"
  USING (((bucket_id = 'equipos-fotos'::text) AND ((SELECT tiene_permiso('archivos.eliminar.equipos_fotos')))));

ALTER POLICY "equipos_fotos_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'equipos-fotos'::text) AND ((SELECT tiene_permiso('archivos.crear')))));

ALTER POLICY "equipos_fotos_select" ON storage."objects"
  USING (((bucket_id = 'equipos-fotos'::text) AND ((SELECT tiene_permiso('archivos.ver')))));

ALTER POLICY "equipos_fotos_update" ON storage."objects"
  USING (((bucket_id = 'equipos-fotos'::text) AND ((SELECT tiene_permiso('archivos.editar.equipos_fotos')))))
  WITH CHECK (((bucket_id = 'equipos-fotos'::text) AND ((SELECT tiene_permiso('archivos.editar.equipos_fotos')))));

ALTER POLICY "formatos_firmas_delete" ON storage."objects"
  USING (((bucket_id = 'formatos-firmas'::text) AND ((SELECT tiene_permiso('archivos.eliminar.formatos_firmas')))));

ALTER POLICY "formatos_firmas_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'formatos-firmas'::text) AND ((SELECT tiene_permiso('archivos.crear.formatos_firmas')))));

ALTER POLICY "formatos_firmas_select" ON storage."objects"
  USING (((bucket_id = 'formatos-firmas'::text) AND ((SELECT tiene_permiso('archivos.ver.formatos_firmas')))));

ALTER POLICY "formatos_firmas_update" ON storage."objects"
  USING (((bucket_id = 'formatos-firmas'::text) AND ((SELECT tiene_permiso('archivos.editar.formatos_firmas')))))
  WITH CHECK (((bucket_id = 'formatos-firmas'::text) AND ((SELECT tiene_permiso('archivos.editar.formatos_firmas')))));

ALTER POLICY "mantenimiento_soportes_delete" ON storage."objects"
  USING (((bucket_id = 'mantenimiento-soportes'::text) AND ((SELECT tiene_permiso('archivos.eliminar.mantenimiento_soportes_propios'))) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (NOT (EXISTS ( SELECT 1
   FROM maintenance_records r
  WHERE (r.soporte_path = objects.name))))));

ALTER POLICY "mantenimiento_soportes_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'mantenimiento-soportes'::text) AND ((SELECT tiene_permiso('archivos.crear'))) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

ALTER POLICY "mantenimiento_soportes_select" ON storage."objects"
  USING (((bucket_id = 'mantenimiento-soportes'::text) AND ((SELECT tiene_permiso('archivos.ver.mantenimiento_soportes')))));

ALTER POLICY "servicios_boletas_delete" ON storage."objects"
  USING (((bucket_id = 'servicios-boletas'::text) AND ((SELECT tiene_permiso('archivos.eliminar.servicios_boletas')))));

ALTER POLICY "servicios_boletas_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'servicios-boletas'::text) AND ((SELECT tiene_permiso('archivos.crear.servicios_boletas')))));

ALTER POLICY "servicios_boletas_select" ON storage."objects"
  USING (((bucket_id = 'servicios-boletas'::text) AND ((SELECT tiene_permiso('archivos.ver.servicios_boletas')))));

ALTER POLICY "servicios_boletas_update" ON storage."objects"
  USING (((bucket_id = 'servicios-boletas'::text) AND ((SELECT tiene_permiso('archivos.editar')))))
  WITH CHECK (((bucket_id = 'servicios-boletas'::text) AND ((SELECT tiene_permiso('archivos.editar')))));

ALTER POLICY "siniestros_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'siniestros'::text) AND (((SELECT tiene_permiso('archivos.crear.siniestros'))) OR (((SELECT tiene_permiso('archivos.crear.siniestros_propios'))) AND (EXISTS ( SELECT 1
   FROM road_accidents r
  WHERE (((r.id)::text = (storage.foldername(objects.name))[1]) AND (r.reportado_por = auth.uid()))))))));

ALTER POLICY "siniestros_select" ON storage."objects"
  USING (((bucket_id = 'siniestros'::text) AND (((SELECT tiene_permiso('archivos.ver.siniestros'))) OR (EXISTS ( SELECT 1
   FROM road_accidents r
  WHERE (((r.id)::text = (storage.foldername(objects.name))[1]) AND (r.reportado_por = auth.uid())))))));

ALTER POLICY "tickets_adjuntos_delete" ON storage."objects"
  USING (((bucket_id = 'tickets-adjuntos'::text) AND ((SELECT tiene_permiso('archivos.eliminar')))));

ALTER POLICY "vehiculos_fotos_delete" ON storage."objects"
  USING (((bucket_id = 'vehiculos-fotos'::text) AND (((SELECT tiene_permiso('archivos.eliminar.vehiculos_fotos'))) OR (((SELECT tiene_permiso('archivos.eliminar.vehiculos_fotos_propios'))) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))));

ALTER POLICY "vehiculos_fotos_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'vehiculos-fotos'::text) AND (((SELECT tiene_permiso('archivos.crear.vehiculos_fotos'))) OR (((SELECT tiene_permiso('archivos.crear.vehiculos_fotos_propios'))) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))));

ALTER POLICY "vehiculos_fotos_select" ON storage."objects"
  USING (((bucket_id = 'vehiculos-fotos'::text) AND ((SELECT tiene_permiso('archivos.ver.vehiculos_fotos')))));

ALTER POLICY "vehiculos_fotos_update" ON storage."objects"
  USING (((bucket_id = 'vehiculos-fotos'::text) AND (((SELECT tiene_permiso('archivos.editar'))) OR (((SELECT tiene_permiso('archivos.editar.vehiculos_fotos_propios'))) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))))
  WITH CHECK (((bucket_id = 'vehiculos-fotos'::text) AND (((SELECT tiene_permiso('archivos.editar'))) OR (((SELECT tiene_permiso('archivos.editar.vehiculos_fotos_propios'))) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))));

-- ── Funciones que traían roles escritos (scripts/permisos/funciones-170.mjs explica cada cambio) ────────────────

CREATE OR REPLACE FUNCTION public.corregir_lectura_km(p_vehicle_id uuid, p_fecha date, p_km_actual integer, p_km_nuevo integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_filas    INTEGER := 0;
  v_n        INTEGER;
  v_inferior INTEGER;
  v_superior INTEGER;
  v_max_km   INTEGER;
  v_max_fecha DATE;
BEGIN
  IF NOT COALESCE(tiene_permiso('vehiculos.corregir_kilometraje'), false) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_km_nuevo IS NULL OR p_km_nuevo <= 0 OR p_km_nuevo > 2000000 THEN
    RAISE EXCEPTION 'El kilometraje nuevo debe estar entre 1 y 2.000.000';
  END IF;
  IF p_km_actual IS NULL OR p_km_actual <= 0 OR p_km_actual = p_km_nuevo THEN
    RAISE EXCEPTION 'El kilometraje nuevo debe ser distinto del actual';
  END IF;

  PERFORM 1 FROM vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehículo no encontrado';
  END IF;

  -- Lecturas que NO se corrigen: el resto de la línea de tiempo del vehículo.
  WITH otras AS (
    SELECT fecha, lectura_kilometraje AS km
      FROM mileage_logs
     WHERE vehicle_id = p_vehicle_id AND NOT (fecha = p_fecha AND lectura_kilometraje = p_km_actual)
    UNION ALL
    SELECT fecha, kilometraje
      FROM fuel_logs
     WHERE vehicle_id = p_vehicle_id AND NOT (fecha = p_fecha AND kilometraje = p_km_actual)
    UNION ALL
    SELECT fecha, kilometraje_inicial
      FROM daily_checks
     WHERE vehicle_id = p_vehicle_id AND kilometraje_inicial IS NOT NULL
       AND NOT (fecha = p_fecha AND kilometraje_inicial = p_km_actual)
    UNION ALL
    SELECT fecha, kilometraje_final
      FROM daily_checks
     WHERE vehicle_id = p_vehicle_id AND kilometraje_final IS NOT NULL
       AND NOT (fecha = p_fecha AND kilometraje_final = p_km_actual)
  )
  SELECT max(km) FILTER (WHERE fecha < p_fecha), min(km) FILTER (WHERE fecha > p_fecha)
    INTO v_inferior, v_superior
    FROM otras;

  IF v_inferior IS NOT NULL AND p_km_nuevo < v_inferior THEN
    RAISE EXCEPTION 'El kilometraje nuevo (%) no puede ser menor a la lectura de un día anterior (% km)', p_km_nuevo, v_inferior;
  END IF;
  IF v_superior IS NOT NULL AND p_km_nuevo > v_superior THEN
    RAISE EXCEPTION 'El kilometraje nuevo (%) no puede superar la lectura posterior registrada (% km)', p_km_nuevo, v_superior;
  END IF;

  -- El odómetro se escribe aquí; el sync desde daily_checks se salta mientras dure esta transacción (set_config local).
  PERFORM set_config('app.correccion_km', 'on', true);

  UPDATE mileage_logs
     SET lectura_kilometraje = p_km_nuevo
   WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha AND lectura_kilometraje = p_km_actual;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_filas := v_filas + v_n;

  UPDATE fuel_logs
     SET kilometraje = p_km_nuevo
   WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha AND kilometraje = p_km_actual;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_filas := v_filas + v_n;

  -- Inicial y final en la misma sentencia: trg_validar_km_daily exige final >= inicial.
  UPDATE daily_checks
     SET kilometraje_inicial = CASE WHEN kilometraje_inicial = p_km_actual THEN p_km_nuevo ELSE kilometraje_inicial END,
         kilometraje_final   = CASE WHEN kilometraje_final   = p_km_actual THEN p_km_nuevo ELSE kilometraje_final   END
   WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
     AND (kilometraje_inicial = p_km_actual OR kilometraje_final = p_km_actual);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_filas := v_filas + v_n;

  IF v_filas = 0 THEN
    RAISE EXCEPTION 'No se encontró ninguna lectura de % km el % para ese vehículo (¿ya la corrigió otra persona?)', p_km_actual, p_fecha;
  END IF;

  -- El odómetro del día no puede quedar por debajo de otra lectura del mismo día que sí sobrevive (p. ej. el km final).
  UPDATE mileage_logs m
     SET lectura_kilometraje = GREATEST(
           m.lectura_kilometraje,
           COALESCE((
             SELECT max(km) FROM (
               SELECT kilometraje_inicial AS km FROM daily_checks WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
               UNION ALL
               SELECT kilometraje_final FROM daily_checks WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
               UNION ALL
               SELECT kilometraje FROM fuel_logs WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
             ) dia
           ), 0)
         )
   WHERE m.vehicle_id = p_vehicle_id AND m.fecha = p_fecha;

  -- km_actual solo sube por trigger: se recalcula desde el odómetro para que baje si hacía falta.
  SELECT lectura_kilometraje, fecha INTO v_max_km, v_max_fecha
    FROM mileage_logs
   WHERE vehicle_id = p_vehicle_id
   ORDER BY lectura_kilometraje DESC, fecha DESC
   LIMIT 1;
  IF FOUND THEN
    UPDATE vehicles SET km_actual = v_max_km, fecha_km_actual = v_max_fecha WHERE id = p_vehicle_id;
  END IF;

  RETURN v_filas;
END;
$function$;

CREATE OR REPLACE FUNCTION public.es_gestor_tickets()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(tiene_permiso('soporte.gestionar_tickets'), false);
$function$;

CREATE OR REPLACE FUNCTION public.es_rol_restringido()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT NOT COALESCE(tiene_permiso('acceso.modulos_operativos'), true);
$function$;

CREATE OR REPLACE FUNCTION public.farmacia_puede_contar(p_ubicacion_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT tiene_permiso('farmacia.contar_cualquier_ubicacion') OR EXISTS (
    SELECT 1 FROM farmacia_ubicaciones u
    WHERE u.id = p_ubicacion_id AND u.activo AND (
      (u.tipo = 'VEHICULO' AND EXISTS (
        SELECT 1 FROM vehicle_assignments va
        WHERE va.vehicle_id = u.vehicle_id AND va.user_id = auth.uid() AND va.activo
          AND va.rol_en_turno IN ('AUXILIAR_ENFERMERIA', 'MEDICO')
          AND va.fecha_inicio <= hoy_bogota() AND (va.fecha_fin IS NULL OR va.fecha_fin >= hoy_bogota())))
      OR (u.tipo = 'MALETIN_MEDICO' AND u.user_id = auth.uid())
      OR (u.tipo NOT IN ('VEHICULO', 'MALETIN_MEDICO') AND EXISTS (
        SELECT 1 FROM farmacia_ubicacion_responsables r WHERE r.ubicacion_id = u.id AND r.user_id = auth.uid()))
    ));
$function$;

CREATE OR REPLACE FUNCTION public.fn_medical_services_limpiar_confirmacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_usuario UUID := auth.uid();
  v_puede_confirmar BOOLEAN := TRUE;
BEGIN
  IF v_usuario IS NOT NULL THEN
    v_puede_confirmar := COALESCE(public.tiene_permiso('servicios.confirmar'), FALSE);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_puede_confirmar THEN
      NEW.confirmado_at := NULL;
      NEW.confirmado_por := NULL;
    ELSIF v_usuario IS NOT NULL AND NEW.confirmado_at IS NOT NULL THEN
      NEW.confirmado_por := v_usuario;
    END IF;
    RETURN NEW;
  END IF;

  IF NOT v_puede_confirmar THEN
    NEW.confirmado_at := OLD.confirmado_at;
    NEW.confirmado_por := OLD.confirmado_por;
  ELSIF v_usuario IS NOT NULL
        AND NEW.confirmado_at IS NOT NULL
        AND (NEW.confirmado_at IS DISTINCT FROM OLD.confirmado_at OR NEW.confirmado_por IS DISTINCT FROM OLD.confirmado_por) THEN
    NEW.confirmado_por := v_usuario;
  END IF;

  IF OLD.confirmado_at IS NOT NULL
     AND NEW.confirmado_at IS NOT DISTINCT FROM OLD.confirmado_at
     AND (
       NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
       OR NEW.ovem_user_id IS DISTINCT FROM OLD.ovem_user_id
       OR NEW.medico_user_id IS DISTINCT FROM OLD.medico_user_id
       OR NEW.auxiliar_user_id IS DISTINCT FROM OLD.auxiliar_user_id
     ) THEN
    NEW.confirmado_at := NULL;
    NEW.confirmado_por := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.gestionar_caso_conductor(p_id bigint, p_accion text, p_veredicto text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text, p_aviso text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid       uuid    := auth.uid();
  v_rol       text    := (SELECT get_user_role());
  v_mi_centro integer := (SELECT get_user_center());
  v_motivo    text    := nullif(btrim(coalesce(p_motivo, '')), '');
  v_aviso     text    := nullif(btrim(coalesce(p_aviso, '')), '');
  v_ev        driver_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR NOT tiene_permiso('ovem.gestionar_casos_conductor') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para gestionar casos de conductores.');
  END IF;
  IF p_accion IS NULL OR p_accion NOT IN ('PEDIR_DESCARGOS', 'CERRAR', 'ANULAR') THEN
    RETURN jsonb_build_object('error', 'Acción inválida.');
  END IF;

  SELECT * INTO v_ev FROM driver_events WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR (NOT tiene_permiso('ovem.casos_conductor_todos_centros') AND (v_mi_centro IS NULL OR v_ev.centro_operativo_id IS DISTINCT FROM v_mi_centro)) THEN
    RETURN jsonb_build_object('error', 'No encontramos el caso en tu centro.');
  END IF;
  IF v_ev.conductor_id = v_uid THEN
    RETURN jsonb_build_object('error', 'No puedes gestionar un caso propio.');
  END IF;

  IF p_accion = 'PEDIR_DESCARGOS' THEN
    IF v_ev.estado <> 'ABIERTO' THEN
      RETURN jsonb_build_object('error', 'El caso ya no está abierto.');
    END IF;
    UPDATE driver_events SET estado = 'EN_DESCARGOS', descargos_vence = public.hoy_bogota() + 5 WHERE id = p_id;

  ELSIF p_accion = 'CERRAR' THEN
    IF v_ev.estado <> 'EN_DESCARGOS' THEN
      RETURN jsonb_build_object('error', 'Primero hay que pedir los descargos.');
    END IF;
    IF v_ev.reportado_por = v_uid THEN
      RETURN jsonb_build_object('error', 'Quien reportó el hecho no puede dar el veredicto.');
    END IF;
    IF p_veredicto IS NULL OR p_veredicto NOT IN ('ATRIBUIBLE', 'COMPARTIDO', 'NO_ATRIBUIBLE', 'NO_CONCLUYENTE') THEN
      RETURN jsonb_build_object('error', 'Elige un veredicto.');
    END IF;
    IF coalesce(length(v_motivo), 0) < 10 THEN
      RETURN jsonb_build_object('error', 'Explica el veredicto (mínimo 10 caracteres).');
    END IF;
    IF v_ev.descargos IS NULL AND (public.hoy_bogota() <= v_ev.descargos_vence OR coalesce(length(v_aviso), 0) < 10) THEN
      RETURN jsonb_build_object('error', 'Sin descargos solo se cierra con el plazo vencido y anotando cómo se le avisó.');
    END IF;
    UPDATE driver_events
       SET estado = 'CERRADO', veredicto = p_veredicto, veredicto_motivo = v_motivo,
           veredicto_por = v_uid, veredicto_at = now(), aviso_nota = v_aviso
     WHERE id = p_id;

  ELSE
    IF v_ev.estado = 'ANULADO' THEN
      RETURN jsonb_build_object('error', 'Este evento ya está anulado.');
    END IF;
    IF coalesce(length(v_motivo), 0) < 10 THEN
      RETURN jsonb_build_object('error', 'Explica por qué lo anulas (mínimo 10 caracteres).');
    END IF;
    UPDATE driver_events SET estado = 'ANULADO', anulado_motivo = v_motivo, anulado_por = v_uid WHERE id = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.guardar_catalogo_ticket(p_tipo text, p_nombres text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tabla   TEXT;
  v_nombres TEXT[];
BEGIN
  IF NOT COALESCE(tiene_permiso('soporte.configurar_catalogos'), false) THEN RAISE EXCEPTION 'Solo un Administrador puede configurar los catálogos'; END IF;

  v_tabla := CASE p_tipo WHEN 'sedes' THEN 'ticket_sedes' WHEN 'areas' THEN 'ticket_areas' WHEN 'categorias' THEN 'ticket_categorias' END;
  IF v_tabla IS NULL THEN RAISE EXCEPTION 'Catálogo desconocido'; END IF;

  -- Se limpian espacios, se descartan vacíos y se quitan repetidos (sin distinguir mayúsculas).
  SELECT COALESCE(array_agg(n ORDER BY n), '{}')
    INTO v_nombres
    FROM (
      SELECT DISTINCT ON (upper(n)) n
        FROM (SELECT btrim(x) AS n FROM unnest(COALESCE(p_nombres, '{}')) AS x) t
       WHERE n <> ''
       ORDER BY upper(n), n
    ) d;

  IF cardinality(v_nombres) = 0 THEN RAISE EXCEPTION 'El catálogo no puede quedar vacío'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_nombres) AS n WHERE char_length(n) > 100) THEN
    RAISE EXCEPTION 'Cada nombre puede tener máximo 100 caracteres';
  END IF;

  EXECUTE format(
    'INSERT INTO %I (nombre, activo) SELECT n, true FROM unnest($1) AS n
       ON CONFLICT (nombre) DO UPDATE SET activo = true', v_tabla) USING v_nombres;
  EXECUTE format('UPDATE %I SET activo = false WHERE activo AND nombre <> ALL ($1)', v_tabla) USING v_nombres;
END;
$function$;

CREATE OR REPLACE FUNCTION public.puede_adjuntar_caso_conductor(p_event text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM driver_events e
     WHERE e.id = CASE WHEN p_event ~ '^[0-9]{1,18}$' THEN p_event::bigint END   -- usa el índice; texto raro = ningún caso
       AND e.estado IN ('REGISTRADO', 'ABIERTO', 'EN_DESCARGOS')
       AND (
         -- El conductor adjunta mientras escribe sus descargos; después de responder, ya no.
         (e.conductor_id = auth.uid() AND e.estado = 'EN_DESCARGOS' AND e.descargos IS NULL)
         OR (e.conductor_id <> auth.uid() AND (
              e.reportado_por = auth.uid()
              OR (SELECT tiene_permiso('ovem.casos_conductor_todos_centros'))
              OR ((SELECT tiene_permiso('ovem.gestionar_casos_conductor')) AND e.centro_operativo_id = (SELECT get_user_center()))
         ))
       )
  );
$function$;

CREATE OR REPLACE FUNCTION public.puede_captacion()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT tiene_permiso('captacion.acceso');
$function$;

CREATE OR REPLACE FUNCTION public.registrar_costo_anual(p_vehicle_id uuid, p_tipo text, p_desde date, p_hasta date, p_valor numeric, p_fecha_pago date DEFAULT NULL::date, p_proveedor text DEFAULT NULL::text, p_numero_documento text DEFAULT NULL::text, p_notas text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id BIGINT;
  v_real RECORD;
  r RECORD;
  v_tasa NUMERIC;
BEGIN
  IF NOT COALESCE(tiene_permiso('vehiculos.registrar_costo_anual'), false) THEN
    RAISE EXCEPTION 'No tienes permiso para registrar costos anuales' USING ERRCODE = '42501';
  END IF;
  IF p_tipo NOT IN ('SOAT', 'POLIZA', 'RTM') THEN
    RAISE EXCEPTION 'El tipo debe ser SOAT, POLIZA o RTM (llegó %)', p_tipo;
  END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde THEN
    RAISE EXCEPTION 'La vigencia es inválida: el fin no puede ser anterior al inicio';
  END IF;
  IF p_valor IS NULL OR p_valor < 0 THEN
    RAISE EXCEPTION 'El valor debe ser mayor o igual a cero';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id) THEN
    RAISE EXCEPTION 'El vehículo no existe';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_vehicle_id::text || ':' || p_tipo));

  SELECT c.vigencia_desde, c.vigencia_hasta INTO v_real
    FROM vehicle_annual_costs c
   WHERE c.vehicle_id = p_vehicle_id AND c.tipo = p_tipo AND NOT c.estimado
     AND daterange(c.vigencia_desde, c.vigencia_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Ya hay un % registrado del % al % que se solapa con esas fechas',
      p_tipo, to_char(v_real.vigencia_desde, 'DD/MM/YYYY'), to_char(v_real.vigencia_hasta, 'DD/MM/YYYY');
  END IF;

  FOR r IN
    SELECT * FROM vehicle_annual_costs c
     WHERE c.vehicle_id = p_vehicle_id AND c.tipo = p_tipo AND c.estimado
       AND daterange(c.vigencia_desde, c.vigencia_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
     ORDER BY c.vigencia_desde
  LOOP
    v_tasa := r.valor / (r.vigencia_hasta - r.vigencia_desde + 1);
    DELETE FROM vehicle_annual_costs WHERE id = r.id;
    IF r.vigencia_desde < p_desde THEN
      INSERT INTO vehicle_annual_costs (vehicle_id, tipo, vigencia_desde, vigencia_hasta, valor, estimado, notas, created_by)
      VALUES (r.vehicle_id, r.tipo, r.vigencia_desde, p_desde - 1,
              round(v_tasa * (p_desde - r.vigencia_desde), 2), TRUE, r.notas, r.created_by);
    END IF;
    IF r.vigencia_hasta > p_hasta THEN
      INSERT INTO vehicle_annual_costs (vehicle_id, tipo, vigencia_desde, vigencia_hasta, valor, estimado, notas, created_by)
      VALUES (r.vehicle_id, r.tipo, p_hasta + 1, r.vigencia_hasta,
              round(v_tasa * (r.vigencia_hasta - p_hasta), 2), TRUE, r.notas, r.created_by);
    END IF;
  END LOOP;

  INSERT INTO vehicle_annual_costs
    (vehicle_id, tipo, vigencia_desde, vigencia_hasta, valor, fecha_pago, proveedor, numero_documento, notas, estimado, created_by)
  VALUES
    (p_vehicle_id, p_tipo, p_desde, p_hasta, p_valor, p_fecha_pago,
     NULLIF(btrim(COALESCE(p_proveedor, '')), ''), NULLIF(btrim(COALESCE(p_numero_documento, '')), ''),
     NULLIF(btrim(COALESCE(p_notas, '')), ''), FALSE, auth.uid())
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_evento_conductor(p_conductor uuid, p_tipo integer, p_ocurrido timestamp with time zone, p_descripcion text, p_vehicle uuid DEFAULT NULL::uuid, p_road_accident integer DEFAULT NULL::integer, p_incident integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid        uuid    := auth.uid();
  v_rol        text    := (SELECT get_user_role());
  v_mi_centro  integer := (SELECT get_user_center());
  v_centro     integer;
  v_vehicle    uuid    := p_vehicle;
  v_investiga  boolean;
  v_id         bigint;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR NOT tiene_permiso('ovem.registrar_casos_conductor') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para registrar eventos de conductores.');
  END IF;
  IF p_conductor = v_uid THEN
    RETURN jsonb_build_object('error', 'No puedes registrar un evento sobre ti.');
  END IF;

  SELECT up.operational_center_id INTO v_centro
    FROM user_profiles up JOIN roles r ON r.id = up.role_id
   WHERE up.user_id = p_conductor AND up.activo AND r.codigo = 'OVEM';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'La persona elegida no es un conductor activo.');
  END IF;

  SELECT requiere_investigacion INTO v_investiga FROM driver_event_types WHERE id = p_tipo AND activo;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Tipo de evento inválido.');
  END IF;
  IF p_ocurrido IS NULL OR p_ocurrido > now() THEN
    RETURN jsonb_build_object('error', 'La fecha del hecho no puede estar en el futuro.');
  END IF;
  IF coalesce(length(btrim(p_descripcion)), 0) < 10 THEN
    RETURN jsonb_build_object('error', 'Describe el hecho (mínimo 10 caracteres).');
  END IF;

  IF p_road_accident IS NOT NULL THEN
    SELECT vehicle_id INTO v_vehicle FROM road_accidents WHERE id = p_road_accident;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', 'No encontramos el siniestro.');
    END IF;
  END IF;

  IF NOT tiene_permiso('ovem.registrar_casos_todos_centros') AND (v_mi_centro IS NULL OR v_centro IS DISTINCT FROM v_mi_centro) THEN
    RETURN jsonb_build_object('error', 'Solo puedes registrar eventos de tu centro.');
  END IF;

  INSERT INTO driver_events (conductor_id, tipo_id, centro_operativo_id, vehicle_id, ocurrido_at, descripcion,
                             reportado_por, road_accident_id, incident_id, estado)
  VALUES (p_conductor, p_tipo, v_centro, v_vehicle, p_ocurrido, btrim(p_descripcion),
          v_uid, p_road_accident, p_incident, CASE WHEN v_investiga THEN 'ABIERTO' ELSE 'REGISTRADO' END)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('error', 'Ese siniestro ya tiene un caso para este conductor.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_km_cierre_turno(p_vehicle_id uuid, p_km integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  hoy DATE := (now() AT TIME ZONE 'America/Bogota')::date;
BEGIN
  IF p_km IS NULL OR p_km < 0 THEN
    RAISE EXCEPTION 'Kilometraje inválido';
  END IF;

  IF tiene_permiso('vehiculos.km_cierre_con_preoperacional') THEN
    IF NOT EXISTS (
      SELECT 1 FROM daily_checks dc
      WHERE dc.user_id = auth.uid() AND dc.vehicle_id = p_vehicle_id AND dc.fecha = hoy
    ) THEN
      RAISE EXCEPTION 'Sin preoperacional de hoy en este vehículo';
    END IF;
  ELSIF NOT COALESCE(tiene_permiso('vehiculos.km_cierre_cualquier_vehiculo'), false) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  INSERT INTO mileage_logs (vehicle_id, fecha, lectura_kilometraje)
  VALUES (p_vehicle_id, hoy, p_km)
  ON CONFLICT (vehicle_id, fecha)
  DO UPDATE SET lectura_kilometraje = GREATEST(mileage_logs.lectura_kilometraje, EXCLUDED.lectura_kilometraje);
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolver_solicitud_no_apto(p_id bigint, p_decision text, p_nota text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid      uuid    := auth.uid();
  v_rol      text    := (SELECT get_user_role());
  v_centro   integer := (SELECT get_user_center());
  v_nota     text    := nullif(btrim(coalesce(p_nota, '')), '');
  v_aval     boolean;
  v_sol      vehicle_no_apto_solicitudes%ROWTYPE;
  v_veh      vehicles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR NOT tiene_permiso('ovem.resolver_no_apto') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para resolver solicitudes de NO APTO.');
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('AVALAR', 'RECHAZAR') THEN
    RETURN jsonb_build_object('error', 'Decisión inválida.');
  END IF;
  v_aval := (p_decision = 'AVALAR');

  IF NOT v_aval AND coalesce(length(v_nota), 0) < 5 THEN
    RETURN jsonb_build_object('error', 'Explica por qué rechazas la solicitud (mínimo 5 caracteres).');
  END IF;

  -- Bloquea la solicitud para que dos revisores no la resuelvan a la vez.
  SELECT * INTO v_sol FROM vehicle_no_apto_solicitudes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'No encontramos la solicitud.');
  END IF;
  IF v_sol.estado <> 'PENDIENTE' THEN
    RETURN jsonb_build_object('error', 'Esta solicitud ya fue resuelta.');
  END IF;

  SELECT * INTO v_veh FROM vehicles WHERE id = v_sol.vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'No encontramos el vehículo de la solicitud.');
  END IF;

  -- Coordinación solo resuelve las de su centro (igual que `puedeResolver`: sin centro, o vehículo sin centro, no pasa).
  IF NOT tiene_permiso('ovem.resolver_no_apto_todos_centros') AND (v_centro IS NULL OR v_veh.centro_operativo_id IS DISTINCT FROM v_centro) THEN
    RETURN jsonb_build_object('error', 'Solo puedes resolver las solicitudes de tu centro.');
  END IF;

  UPDATE vehicle_no_apto_solicitudes
     SET estado        = CASE WHEN v_aval THEN 'AVALADA' ELSE 'RECHAZADA' END,
         revisado_por  = v_uid,
         revisado_at   = now(),
         nota_revision = v_nota
   WHERE id = p_id;

  -- Avalar deja el vehículo FUERA_DE_SERVICIO, con fecha e historial (igual que el cambio manual de Regulación).
  IF v_aval AND v_veh.estado_actual IS DISTINCT FROM 'FUERA_DE_SERVICIO' THEN
    UPDATE vehicles
       SET estado_actual = 'FUERA_DE_SERVICIO',
           fds_desde     = public.hoy_bogota(),
           updated_at    = now()
     WHERE id = v_veh.id;

    INSERT INTO vehicle_status_history (vehicle_id, estado_nuevo, estado_anterior, registrado_por, fecha_cambio, notas)
    VALUES (
      v_veh.id,
      'FUERA_DE_SERVICIO',
      CASE WHEN v_veh.estado_actual IN ('OPERATIVO', 'FUERA_DE_SERVICIO') THEN v_veh.estado_actual ELSE NULL END,
      v_uid,
      now(),
      'NO APTO avalado' || CASE WHEN v_nota IS NOT NULL THEN ': ' || v_nota ELSE '' END
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'vehicle_id', v_veh.id);
END;
$function$;

-- ── Reglas de las tablas nuevas y de roles ──────────────────────────────────────────────────────────────────────

ALTER TABLE permisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE rol_permisos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS permisos_select ON permisos;
CREATE POLICY permisos_select ON permisos FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS rol_permisos_select ON rol_permisos;
CREATE POLICY rol_permisos_select ON rol_permisos FOR SELECT TO authenticated USING (
  role_id = (SELECT up.role_id FROM user_profiles up WHERE up.user_id = (SELECT auth.uid()) AND up.activo LIMIT 1)
  OR (SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS rol_permisos_insert ON rol_permisos;
CREATE POLICY rol_permisos_insert ON rol_permisos FOR INSERT TO authenticated
  WITH CHECK ((SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS rol_permisos_delete ON rol_permisos;
CREATE POLICY rol_permisos_delete ON rol_permisos FOR DELETE TO authenticated
  USING ((SELECT tiene_permiso('usuarios.gestionar_permisos')));

DROP POLICY IF EXISTS roles_insert ON roles;
CREATE POLICY roles_insert ON roles FOR INSERT TO authenticated WITH CHECK ((SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS roles_update ON roles;
CREATE POLICY roles_update ON roles FOR UPDATE TO authenticated
  USING ((SELECT tiene_permiso('usuarios.gestionar_permisos'))) WITH CHECK ((SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS roles_delete ON roles;
CREATE POLICY roles_delete ON roles FOR DELETE TO authenticated USING ((SELECT tiene_permiso('usuarios.gestionar_permisos')));

-- ── Reglas que la pantalla no puede saltarse ────────────────────────────────────────────────────────────────────
-- Sin usuario (migraciones, tareas del servidor con la llave de servicio) no aplican: la acción del servidor que cambia
-- permisos debe usar el cliente del usuario, no el de servicio.

CREATE OR REPLACE FUNCTION permisos_auditar(p_accion TEXT, p_entidad TEXT, p_id TEXT, p_detalle TEXT)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO audit_log (user_id, user_label, role, action, entity, entity_id, detail)
  SELECT auth.uid(), COALESCE((SELECT left(nombre_completo, 150) FROM user_profiles WHERE user_id = auth.uid() LIMIT 1), ''),
         COALESCE(get_user_role(), ''), p_accion, p_entidad, left(p_id, 100), left(p_detalle, 500);
$$;

CREATE OR REPLACE FUNCTION rol_permisos_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fila rol_permisos := COALESCE(NEW, OLD);
  v_rol_codigo TEXT := (SELECT codigo FROM roles WHERE id = v_fila.role_id);
BEGIN
  IF TG_OP = 'DELETE' AND OLD.permiso_codigo = 'usuarios.gestionar_permisos' AND v_rol_codigo = 'ADMIN'
     AND EXISTS (SELECT 1 FROM roles WHERE id = OLD.role_id) THEN
    RAISE EXCEPTION 'El rol ADMIN no puede perder el permiso de gestionar permisos';
  END IF;
  IF auth.uid() IS NOT NULL THEN
    IF v_fila.role_id = (SELECT role_id FROM user_profiles WHERE user_id = auth.uid() AND activo LIMIT 1) THEN
      RAISE EXCEPTION 'No puedes cambiar los permisos de tu propio rol';
    END IF;
    IF TG_OP = 'INSERT' AND NOT COALESCE(tiene_permiso(NEW.permiso_codigo), false) THEN
      RAISE EXCEPTION 'No puedes otorgar un permiso que tú no tienes: %', NEW.permiso_codigo;
    END IF;
  END IF;
  RETURN v_fila;
END $$;

CREATE OR REPLACE FUNCTION rol_permisos_bitacora()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_fila rol_permisos := COALESCE(NEW, OLD);
BEGIN
  PERFORM permisos_auditar(CASE TG_OP WHEN 'INSERT' THEN 'INSERTAR' ELSE 'ELIMINAR' END, 'rol_permisos',
    COALESCE((SELECT codigo FROM roles WHERE id = v_fila.role_id), v_fila.role_id::text),
    CASE TG_OP WHEN 'INSERT' THEN 'Otorga ' ELSE 'Quita ' END || v_fila.permiso_codigo);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION roles_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.es_sistema THEN RAISE EXCEPTION 'El rol % es del sistema y no se puede eliminar', OLD.codigo; END IF;
    IF auth.uid() IS NOT NULL AND OLD.id = (SELECT role_id FROM user_profiles WHERE user_id = auth.uid() AND activo LIMIT 1) THEN
      RAISE EXCEPTION 'No puedes eliminar tu propio rol';
    END IF;
    IF EXISTS (SELECT 1 FROM user_profiles WHERE role_id = OLD.id) THEN
      RAISE EXCEPTION 'El rol % tiene usuarios: pásalos a otro rol antes de eliminarlo', OLD.codigo;
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.es_sistema AND (NEW.codigo IS DISTINCT FROM OLD.codigo OR NOT NEW.es_sistema) THEN
    RAISE EXCEPTION 'El rol % es del sistema: no cambia de código', OLD.codigo;
  END IF;
  IF auth.uid() IS NOT NULL AND NEW.es_sistema AND (TG_OP = 'INSERT' OR NOT OLD.es_sistema) THEN
    RAISE EXCEPTION 'Solo una migración marca un rol como del sistema';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION roles_bitacora()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM permisos_auditar(CASE TG_OP WHEN 'INSERT' THEN 'INSERTAR' WHEN 'UPDATE' THEN 'MODIFICAR' ELSE 'ELIMINAR' END, 'roles',
    COALESCE(NEW.codigo, OLD.codigo),
    CASE TG_OP WHEN 'UPDATE' THEN 'Rol: ' || OLD.nombre || ' → ' || NEW.nombre ELSE 'Rol: ' || COALESCE(NEW.nombre, OLD.nombre) END);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION user_profiles_bitacora_rol()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM permisos_auditar('MODIFICAR', 'user_profiles', NEW.user_id::text,
    'Cambio de rol: ' || COALESCE((SELECT codigo FROM roles WHERE id = OLD.role_id), '?') || ' → ' ||
    COALESCE((SELECT codigo FROM roles WHERE id = NEW.role_id), '?'));
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_rol_permisos_guardia ON rol_permisos;
CREATE TRIGGER trg_rol_permisos_guardia BEFORE INSERT OR DELETE ON rol_permisos FOR EACH ROW EXECUTE FUNCTION rol_permisos_guardia();
DROP TRIGGER IF EXISTS trg_rol_permisos_bitacora ON rol_permisos;
CREATE TRIGGER trg_rol_permisos_bitacora AFTER INSERT OR DELETE ON rol_permisos FOR EACH ROW
  WHEN (auth.uid() IS NOT NULL) EXECUTE FUNCTION rol_permisos_bitacora();
DROP TRIGGER IF EXISTS trg_roles_guardia ON roles;
CREATE TRIGGER trg_roles_guardia BEFORE INSERT OR UPDATE OR DELETE ON roles FOR EACH ROW EXECUTE FUNCTION roles_guardia();
DROP TRIGGER IF EXISTS trg_roles_bitacora ON roles;
CREATE TRIGGER trg_roles_bitacora AFTER INSERT OR UPDATE OR DELETE ON roles FOR EACH ROW
  WHEN (auth.uid() IS NOT NULL) EXECUTE FUNCTION roles_bitacora();
DROP TRIGGER IF EXISTS trg_user_profiles_bitacora_rol ON user_profiles;
CREATE TRIGGER trg_user_profiles_bitacora_rol AFTER UPDATE OF role_id ON user_profiles FOR EACH ROW
  WHEN (OLD.role_id IS DISTINCT FROM NEW.role_id) EXECUTE FUNCTION user_profiles_bitacora_rol();

REVOKE ALL ON FUNCTION permisos_auditar(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
