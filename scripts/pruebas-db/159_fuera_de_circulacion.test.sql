-- Prueba de la migración 159 (fuera de circulación) en un Postgres DESECHABLE. Nunca contra SISMANTO_Staging.
--
--   createdb fdc_test
--   psql -d fdc_test -v ON_ERROR_STOP=1 -f scripts/pruebas-db/stub-supabase-minimo.sql
--   psql -d fdc_test -v ON_ERROR_STOP=1 -f scripts/migrations/159_vehiculos_fuera_de_circulacion.sql
--   psql -d fdc_test -v ON_ERROR_STOP=1 -f scripts/migrations/159_vehiculos_fuera_de_circulacion.sql   -- idempotente
--   psql -d fdc_test -v ON_ERROR_STOP=1 -f scripts/pruebas-db/159_fuera_de_circulacion.test.sql
--
-- Termina con «159 OK»; cualquier fallo corta con ERROR. auth.uid() y get_user_role() del stub leen test.uid / test.role.

CREATE OR REPLACE FUNCTION pg_temp.como(p_uid text, p_rol text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('test.uid', coalesce(p_uid, ''), false), set_config('test.role', coalesce(p_rol, ''), false);
$$;

-- Ejecuta `sql` y exige que falle con un mensaje que contenga `fragmento`. No deja rastro (el bloque se revierte).
CREATE OR REPLACE FUNCTION pg_temp.debe_fallar(p_sql text, p_fragmento text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF position(p_fragmento IN SQLERRM) = 0 THEN
      RAISE EXCEPTION 'Falló con otro mensaje. SQL: % | esperado: % | obtenido: %', p_sql, p_fragmento, SQLERRM;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Debía fallar y no falló: %', p_sql;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.debe_pasar(p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION USING ERRCODE = 'XX999', MESSAGE = 'revertir';
  EXCEPTION WHEN SQLSTATE 'XX999' THEN
    RETURN;
  END;
END;
$$;

INSERT INTO auth.users VALUES ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
INSERT INTO vehicles (id, placa) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'VEN001'),
  ('00000000-0000-0000-0000-00000000000b', 'ACT001');
INSERT INTO vehicle_titulares (vehicle_id, user_id, posicion, desde) VALUES
  ('00000000-0000-0000-0000-00000000000a', gen_random_uuid(), 1, CURRENT_DATE - 30),
  ('00000000-0000-0000-0000-00000000000a', gen_random_uuid(), 2, CURRENT_DATE + 2),
  ('00000000-0000-0000-0000-00000000000b', gen_random_uuid(), 1, CURRENT_DATE - 30);
INSERT INTO vehicle_operacion_diaria (fecha, vehicle_id, user_id) VALUES
  (CURRENT_DATE - 1, '00000000-0000-0000-0000-00000000000a', gen_random_uuid()),
  (CURRENT_DATE + 1, '00000000-0000-0000-0000-00000000000a', gen_random_uuid());
INSERT INTO vehicle_assignments (user_id, vehicle_id, fecha_inicio) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', CURRENT_DATE - 10);
INSERT INTO vehicle_solicitudes_asignacion (vehicle_id, user_id, fecha) VALUES ('00000000-0000-0000-0000-00000000000a', gen_random_uuid(), CURRENT_DATE);
INSERT INTO vehicle_no_apto_solicitudes (vehicle_id) VALUES ('00000000-0000-0000-0000-00000000000a');
INSERT INTO medical_services (vehicle_id, etapa, fecha_hora_programacion) VALUES ('00000000-0000-0000-0000-00000000000a', 'PROGRAMADO', now() + interval '1 day');

-- 1. Solo ADMIN, y nadie por fuera de las funciones.
SELECT pg_temp.como('11111111-1111-1111-1111-111111111111', 'REGULACION');
SELECT pg_temp.debe_fallar($$SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', CURRENT_DATE, 'Vendido a particular')$$, 'Solo el Administrador');
SELECT pg_temp.debe_fallar($$UPDATE vehicles SET fuera_circulacion_desde = CURRENT_DATE, fuera_circulacion_motivo = 'Vendido x' WHERE placa = 'VEN001'$$, 'Solo el Administrador');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicles (placa, fuera_circulacion_desde, fuera_circulacion_motivo) VALUES ('NUE001', CURRENT_DATE, 'Vendido x')$$, 'no puede crearse fuera de circulación');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicle_circulacion_historial (vehicle_id, accion, fecha, motivo) VALUES ('00000000-0000-0000-0000-00000000000a', 'RETIRO', CURRENT_DATE, 'x')$$, 'check');

-- 2. Validaciones del ADMIN.
SELECT pg_temp.como('11111111-1111-1111-1111-111111111111', 'ADMIN');
SELECT pg_temp.debe_fallar($$SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', CURRENT_DATE, 'Vendido a particular')$$, 'servicio(s) programado(s)');
UPDATE medical_services SET etapa = 'FINALIZADO';
SELECT pg_temp.debe_fallar($$SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', CURRENT_DATE + 1, 'Vendido a particular')$$, 'no puede ser futura');
SELECT pg_temp.debe_fallar($$SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', CURRENT_DATE, 'abc')$$, 'entre 5 y 500');
SELECT pg_temp.debe_fallar($$SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', NULL, 'Vendido a particular')$$, 'obligatoria');

-- 3. Retiro con efectos.
SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', CURRENT_DATE - 1, '  Vendido a particular  ');
DO $$
BEGIN
  ASSERT (SELECT fuera_circulacion_desde FROM vehicles WHERE placa = 'VEN001') = CURRENT_DATE - 1, 'fecha de salida';
  ASSERT (SELECT fuera_circulacion_motivo FROM vehicles WHERE placa = 'VEN001') = 'Vendido a particular', 'motivo recortado';
  ASSERT (SELECT estado_actual::text FROM vehicles WHERE placa = 'VEN001') = 'OPERATIVO', 'el estado operativo no se toca';
  ASSERT (SELECT hasta FROM vehicle_titulares WHERE vehicle_id = '00000000-0000-0000-0000-00000000000a' AND posicion = 1) = CURRENT_DATE - 2, 'titular cerrado el día anterior';
  ASSERT NOT EXISTS (SELECT 1 FROM vehicle_titulares WHERE vehicle_id = '00000000-0000-0000-0000-00000000000a' AND posicion = 2), 'titular futuro borrado';
  ASSERT (SELECT hasta FROM vehicle_titulares WHERE vehicle_id = '00000000-0000-0000-0000-00000000000b') IS NULL, 'el otro vehículo no se toca';
  ASSERT (SELECT array_agg(fecha - CURRENT_DATE) FROM vehicle_operacion_diaria) = ARRAY[-1], 'programación pasada se conserva, futura se borra';
  ASSERT (SELECT NOT activo AND fecha_fin = CURRENT_DATE - 2 FROM vehicle_assignments), 'asignación OVEM cerrada';
  ASSERT (SELECT estado FROM vehicle_solicitudes_asignacion) = 'RECHAZADA', 'solicitud de asignación rechazada';
  ASSERT (SELECT estado FROM vehicle_no_apto_solicitudes) = 'RECHAZADA', 'solicitud NO APTO rechazada';
  ASSERT (SELECT count(*) FROM vehicle_circulacion_historial WHERE accion = 'RETIRO' AND registrado_por = '11111111-1111-1111-1111-111111111111') = 1, 'bitácora';
END $$;
SELECT pg_temp.debe_fallar($$SELECT marcar_fuera_de_circulacion('00000000-0000-0000-0000-00000000000a', CURRENT_DATE, 'Vendido otra vez')$$, 'ya está fuera de circulación');

-- 4. Nada operativo nuevo sobre el vendido.
SELECT pg_temp.como('22222222-2222-2222-2222-222222222222', 'OVEM');
SELECT pg_temp.debe_fallar($$INSERT INTO daily_checks (user_id, vehicle_id, fecha) VALUES (auth.uid(), '00000000-0000-0000-0000-00000000000a', CURRENT_DATE)$$, 'fuera de circulación');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicle_solicitudes_asignacion (vehicle_id, user_id, fecha) VALUES ('00000000-0000-0000-0000-00000000000a', auth.uid(), CURRENT_DATE)$$, 'fuera de circulación');
SELECT pg_temp.como('22222222-2222-2222-2222-222222222222', 'REGULACION');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicle_operacion_diaria (fecha, vehicle_id, user_id) VALUES (CURRENT_DATE, '00000000-0000-0000-0000-00000000000a', gen_random_uuid())$$, 'fuera de circulación');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicle_titulares (vehicle_id, user_id, posicion, desde) VALUES ('00000000-0000-0000-0000-00000000000a', gen_random_uuid(), 1, CURRENT_DATE)$$, 'fuera de circulación');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicle_assignments (user_id, vehicle_id, fecha_inicio) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', CURRENT_DATE)$$, 'fuera de circulación');
SELECT pg_temp.debe_fallar($$INSERT INTO medical_services (vehicle_id, etapa) VALUES ('00000000-0000-0000-0000-00000000000a', 'PROGRAMADO')$$, 'fuera de circulación');

-- 5. Lo que sí se permite: el pasado, editar sin cambiar de vehículo, la clave de servicio (ETL) y los demás vehículos.
INSERT INTO medical_services (vehicle_id, etapa) VALUES ('00000000-0000-0000-0000-00000000000b', 'FINALIZADO');
SELECT pg_temp.debe_fallar($$UPDATE medical_services SET vehicle_id = '00000000-0000-0000-0000-00000000000a' WHERE vehicle_id = '00000000-0000-0000-0000-00000000000b'$$, 'fuera de circulación');
SELECT pg_temp.como('11111111-1111-1111-1111-111111111111', 'ADMIN');
SELECT pg_temp.debe_pasar($$INSERT INTO daily_checks (user_id, vehicle_id, fecha) VALUES (auth.uid(), '00000000-0000-0000-0000-00000000000a', CURRENT_DATE - 5)$$);
SELECT pg_temp.debe_pasar($$UPDATE medical_services SET etapa = 'CANCELADO' WHERE vehicle_id = '00000000-0000-0000-0000-00000000000a'$$);
SELECT pg_temp.debe_pasar($$INSERT INTO daily_checks (user_id, vehicle_id, fecha) VALUES (auth.uid(), '00000000-0000-0000-0000-00000000000b', CURRENT_DATE)$$);
SELECT pg_temp.como(NULL, NULL);
SELECT pg_temp.debe_pasar($$INSERT INTO medical_services (vehicle_id, etapa) VALUES ('00000000-0000-0000-0000-00000000000a', 'FINALIZADO')$$);

-- 5a. Costos sobre el FDC: solo ADMIN (override); otros roles rechazados; la clave de servicio pasa.
SELECT pg_temp.como('22222222-2222-2222-2222-222222222222', 'MANTENIMIENTO');
SELECT pg_temp.debe_fallar($$INSERT INTO maintenance_records (vehicle_id, valor) VALUES ('00000000-0000-0000-0000-00000000000a', 100)$$, 'solo el Administrador puede cargarle');
SELECT pg_temp.debe_fallar($$INSERT INTO vehicle_maintenance_log (vehicle_id, fecha_realizado) VALUES ('00000000-0000-0000-0000-00000000000a', CURRENT_DATE)$$, 'solo el Administrador puede cargarle');
SELECT pg_temp.como('22222222-2222-2222-2222-222222222222', 'ANALISTA');
SELECT pg_temp.debe_fallar($$INSERT INTO fuel_logs (vehicle_id, fecha) VALUES ('00000000-0000-0000-0000-00000000000a', CURRENT_DATE - 3)$$, 'solo el Administrador puede cargarle');
SELECT pg_temp.debe_pasar($$INSERT INTO fuel_logs (vehicle_id, fecha) VALUES ('00000000-0000-0000-0000-00000000000b', CURRENT_DATE)$$);
SELECT pg_temp.como('11111111-1111-1111-1111-111111111111', 'ADMIN');
SELECT pg_temp.debe_pasar($$INSERT INTO maintenance_records (vehicle_id, valor) VALUES ('00000000-0000-0000-0000-00000000000a', 100)$$);
SELECT pg_temp.debe_pasar($$INSERT INTO fuel_logs (vehicle_id, fecha) VALUES ('00000000-0000-0000-0000-00000000000a', CURRENT_DATE)$$);
SELECT pg_temp.como(NULL, NULL);
SELECT pg_temp.debe_pasar($$INSERT INTO maintenance_records (vehicle_id, valor) VALUES ('00000000-0000-0000-0000-00000000000a', 100)$$);

-- 5b. El bloqueo no depende de que quien escribe pueda VER el vehículo (RLS): un rol sin lectura de vehicles tampoco pasa.
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS prueba_select_vehicles ON vehicles;
CREATE POLICY prueba_select_vehicles ON vehicles FOR SELECT TO authenticated USING (get_user_role() = 'ADMIN');
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
SELECT pg_temp.como('22222222-2222-2222-2222-222222222222', 'COORDINACION');
SET ROLE authenticated;
DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM vehicles), 'el stub de RLS debía ocultar los vehículos'; END $$;
SELECT pg_temp.debe_fallar($$INSERT INTO medical_services (vehicle_id, etapa) VALUES ('00000000-0000-0000-0000-00000000000a', 'PROGRAMADO')$$, 'fuera de circulación');
SELECT pg_temp.debe_fallar($$INSERT INTO maintenance_records (vehicle_id, valor) VALUES ('00000000-0000-0000-0000-00000000000a', 1)$$, 'solo el Administrador');
RESET ROLE;
ALTER TABLE vehicles DISABLE ROW LEVEL SECURITY;

-- 6. La programación diaria no materializa al vendido aunque tenga un titular vigente.
UPDATE vehicle_titulares SET hasta = NULL WHERE vehicle_id = '00000000-0000-0000-0000-00000000000a' AND posicion = 1;
SELECT materializar_operacion_dia((now() AT TIME ZONE 'America/Bogota')::date + 1);
DO $$
BEGIN
  ASSERT NOT EXISTS (
    SELECT 1 FROM vehicle_operacion_diaria
     WHERE vehicle_id = '00000000-0000-0000-0000-00000000000a' AND fecha = (now() AT TIME ZONE 'America/Bogota')::date + 1
  ), 'materializó un vehículo FDC';
  ASSERT EXISTS (
    SELECT 1 FROM vehicle_operacion_diaria
     WHERE vehicle_id = '00000000-0000-0000-0000-00000000000b' AND fecha = (now() AT TIME ZONE 'America/Bogota')::date + 1
  ), 'no materializó el vehículo en circulación';
END $$;

-- 7. Reintegro: solo ADMIN, recupera el estado y deja bitácora.
SELECT pg_temp.como('22222222-2222-2222-2222-222222222222', 'OVEM');
SELECT pg_temp.debe_fallar($$SELECT reintegrar_a_circulacion('00000000-0000-0000-0000-00000000000a', 'Marcado por error')$$, 'Solo el Administrador');
SELECT pg_temp.como('11111111-1111-1111-1111-111111111111', 'ADMIN');
SELECT pg_temp.debe_fallar($$SELECT reintegrar_a_circulacion('00000000-0000-0000-0000-00000000000b', 'Marcado por error')$$, 'no está fuera de circulación');
SELECT reintegrar_a_circulacion('00000000-0000-0000-0000-00000000000a', 'Marcado por error');
DO $$
BEGIN
  ASSERT (SELECT fuera_circulacion_desde IS NULL AND fuera_circulacion_motivo IS NULL FROM vehicles WHERE placa = 'VEN001'), 'reintegro';
  ASSERT (SELECT array_agg(accion ORDER BY id) FROM vehicle_circulacion_historial) = ARRAY['RETIRO', 'REINTEGRO']::varchar[], 'bitácora del reintegro';
END $$;

-- 8. Permisos: anon no ejecuta; la bitácora solo tiene política de lectura.
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anon', 'marcar_fuera_de_circulacion(uuid,date,text)', 'EXECUTE'), 'anon marca';
  ASSERT NOT has_function_privilege('anon', 'reintegrar_a_circulacion(uuid,text)', 'EXECUTE'), 'anon reintegra';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE relname = 'vehicle_circulacion_historial'), 'RLS activa';
  ASSERT (SELECT array_agg(polcmd) FROM pg_policy WHERE polrelid = 'vehicle_circulacion_historial'::regclass) = ARRAY['r']::"char"[], 'solo SELECT';
END $$;

SELECT '159 OK' AS resultado;
