-- ============================================================
-- Migración 159: vehículos fuera de circulación (FDC)
--
-- Regla de negocio (Daniel, 2026-12-08): un vehículo FDC se vendió o salió de la empresa. Su historial se conserva
-- (costos, mantenimientos, servicios, informes), pero no vuelve a aparecer en ninguna vista operativa: listas,
-- selectores, preoperacional, programación diaria, sala de control, plan preventivo, alertas ni KPIs de flota.
-- Es distinto de FDS (fuera de servicio), que es temporal y sí cuenta en la disponibilidad.
--
-- Diseño: FDC NO es un valor más de `estado_actual`. Es el ciclo de vida del vehículo (está o no está en la
-- empresa), ortogonal a su estado operativo (OPERATIVO / FUERA_DE_SERVICIO). Así:
--   · el código que hoy trata "no OPERATIVO" como FDS no cuenta un vendido como varado;
--   · revertir un FDC devuelve el vehículo con el estado operativo que tenía;
--   · no hace falta ALTER TYPE ... ADD VALUE (no usable en la misma transacción) ni tocar los CHECK de 010.
--
--   · vehicles.fuera_circulacion_desde / fuera_circulacion_motivo: NULL = en circulación.
--   · vehicle_circulacion_historial: bitácora append-only de cada retiro y reintegro (quién, cuándo, por qué).
--   · marcar_fuera_de_circulacion / reintegrar_a_circulacion: únicas vías de escritura, solo ADMIN.
--   · trg_vehicles_circulacion_protegida: nadie cambia esas columnas por fuera de las dos funciones (Regulación y
--     Analista tienen UPDATE sobre vehicles por RLS y podrían saltarse la regla).
--   · trg_*_vehiculo_en_circulacion: la base de datos rechaza preop, programación, titulares, asignaciones,
--     solicitudes de asignación y servicios nuevos sobre un vehículo FDC, aunque alguien llame la API a mano.
--   · trg_*_fdc_solo_admin: mantenimientos, combustible y registros del plan sobre un FDC solo los carga el ADMIN
--     (override explícito en la aplicación); cualquier otro rol es rechazado.
--   · materializar_operacion_dia: no materializa vehículos FDC.
--
-- La vista vehicle_maintenance_alerts NO se toca aquí: #436 (156) la redefine y una segunda definición la pisaría
-- según el orden de aplicación. El filtro del plan preventivo se hace en la aplicación (src/lib/vehiculos-circulacion.ts).
--
-- Aditiva e idempotente. No marca ningún vehículo: los primeros FDC los marca el ADMIN desde la ficha del vehículo.
-- Rollback (al final del archivo).
-- ============================================================

-- ─── 1. Columnas ─────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS fuera_circulacion_desde DATE;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS fuera_circulacion_motivo TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vehicles_fuera_circulacion_consistente') THEN
    ALTER TABLE vehicles ADD CONSTRAINT vehicles_fuera_circulacion_consistente CHECK (
      (fuera_circulacion_desde IS NULL AND fuera_circulacion_motivo IS NULL)
      OR (fuera_circulacion_desde IS NOT NULL AND length(btrim(coalesce(fuera_circulacion_motivo, ''))) >= 5)
    );
  END IF;
END $$;

COMMENT ON COLUMN vehicles.fuera_circulacion_desde IS
  'Día (Bogotá) desde el que el vehículo salió de la empresa (FDC). NULL = en circulación. Solo lo escriben marcar_fuera_de_circulacion / reintegrar_a_circulacion.';

-- ─── 2. Bitácora ─────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_circulacion_historial (
  id             BIGSERIAL PRIMARY KEY,
  -- RESTRICT: borrar el vehículo no se lleva el rastro de su retiro.
  vehicle_id     UUID NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  accion         VARCHAR(10) NOT NULL CHECK (accion IN ('RETIRO', 'REINTEGRO')),
  fecha          DATE NOT NULL,
  motivo         TEXT NOT NULL CHECK (length(btrim(motivo)) BETWEEN 5 AND 500),
  registrado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_circulacion_historial_vehiculo
  ON vehicle_circulacion_historial (vehicle_id, created_at DESC);

ALTER TABLE vehicle_circulacion_historial ENABLE ROW LEVEL SECURITY;

-- Lectura: los mismos roles que leen la ficha del vehículo. Sin políticas de escritura: solo las funciones de abajo
-- (SECURITY DEFINER) insertan, y nadie edita ni borra.
DROP POLICY IF EXISTS vehicle_circulacion_historial_select ON vehicle_circulacion_historial;
CREATE POLICY vehicle_circulacion_historial_select ON vehicle_circulacion_historial
  FOR SELECT TO authenticated
  USING ((SELECT tiene_permiso('vehiculos.ver.circulacion')));

DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM aplicar_politica_rol_restringido('vehicle_circulacion_historial');
  END IF;
END $$;

-- ─── 3. Las columnas FDC solo cambian por las funciones ──────────────────────────────────────────────────────────
-- auth.uid() NULL = clave de servicio, migraciones o SQL directo del dueño de la base: se permite (cargas y
-- correcciones de soporte). Para cualquier usuario de la aplicación, solo dentro de las funciones de abajo.
CREATE OR REPLACE FUNCTION vehicles_circulacion_protegida()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR current_setting('sismanto.circulacion', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.fuera_circulacion_desde IS NOT NULL OR NEW.fuera_circulacion_motivo IS NOT NULL THEN
      RAISE EXCEPTION 'Un vehículo nuevo no puede crearse fuera de circulación' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.fuera_circulacion_desde IS DISTINCT FROM OLD.fuera_circulacion_desde
     OR NEW.fuera_circulacion_motivo IS DISTINCT FROM OLD.fuera_circulacion_motivo THEN
    RAISE EXCEPTION 'Solo el Administrador marca o revierte «fuera de circulación», desde la ficha del vehículo'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vehicles_circulacion_protegida ON vehicles;
CREATE TRIGGER trg_vehicles_circulacion_protegida
  BEFORE INSERT OR UPDATE ON vehicles
  FOR EACH ROW EXECUTE FUNCTION vehicles_circulacion_protegida();

-- ─── 4. Nada operativo nuevo sobre un vehículo FDC ───────────────────────────────────────────────────────────────
-- Un solo trigger genérico. TG_ARGV[0] = columna con el día de la fila (o '' si la tabla no tiene día: se bloquea
-- siempre). Solo aplica a usuarios de la aplicación (auth.uid() no NULL): el ETL de SISRES y las cargas históricas
-- con clave de servicio pueden seguir escribiendo el pasado de un vehículo vendido.
-- SECURITY DEFINER: la lectura de vehicles no puede depender de la RLS de quien escribe (Coordinación, Médico o
-- Regulación de otro centro no ven el vehículo y el trigger dejaría pasar la fila). auth.uid() sigue saliendo del JWT.
-- Es función de trigger: no se puede invocar por RPC.
CREATE OR REPLACE FUNCTION vehiculo_en_circulacion_requerido()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_desde DATE;
  v_placa TEXT;
  v_dia   DATE;
BEGIN
  IF auth.uid() IS NULL OR NEW.vehicle_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- Al editar, solo importa si cambia el vehículo: editar un servicio viejo de un vehículo vendido sigue permitido.
  IF TG_OP = 'UPDATE' AND NEW.vehicle_id IS NOT DISTINCT FROM OLD.vehicle_id THEN
    RETURN NEW;
  END IF;

  -- FOR KEY SHARE: espera a un marcar_fuera_de_circulacion en curso (FOR UPDATE) sin frenar las actualizaciones de km.
  SELECT fuera_circulacion_desde, placa INTO v_desde, v_placa FROM vehicles WHERE id = NEW.vehicle_id FOR KEY SHARE;
  IF v_desde IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_ARGV[0] <> '' THEN
    v_dia := (to_jsonb(NEW) ->> TG_ARGV[0])::date;
    IF v_dia IS NOT NULL AND v_dia < v_desde THEN
      RETURN NEW;  -- un registro de antes del retiro (p. ej. el ADMIN corrigiendo el pasado)
    END IF;
  END IF;

  RAISE EXCEPTION 'El vehículo % está fuera de circulación desde el %: no admite registros nuevos', v_placa, to_char(v_desde, 'DD/MM/YYYY')
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_daily_checks_vehiculo_en_circulacion ON daily_checks;
CREATE TRIGGER trg_daily_checks_vehiculo_en_circulacion
  BEFORE INSERT OR UPDATE OF vehicle_id ON daily_checks
  FOR EACH ROW EXECUTE FUNCTION vehiculo_en_circulacion_requerido('fecha');

DROP TRIGGER IF EXISTS trg_operacion_diaria_vehiculo_en_circulacion ON vehicle_operacion_diaria;
CREATE TRIGGER trg_operacion_diaria_vehiculo_en_circulacion
  BEFORE INSERT OR UPDATE OF vehicle_id ON vehicle_operacion_diaria
  FOR EACH ROW EXECUTE FUNCTION vehiculo_en_circulacion_requerido('fecha');

DROP TRIGGER IF EXISTS trg_titulares_vehiculo_en_circulacion ON vehicle_titulares;
CREATE TRIGGER trg_titulares_vehiculo_en_circulacion
  BEFORE INSERT OR UPDATE OF vehicle_id ON vehicle_titulares
  FOR EACH ROW EXECUTE FUNCTION vehiculo_en_circulacion_requerido('desde');

DROP TRIGGER IF EXISTS trg_assignments_vehiculo_en_circulacion ON vehicle_assignments;
CREATE TRIGGER trg_assignments_vehiculo_en_circulacion
  BEFORE INSERT OR UPDATE OF vehicle_id ON vehicle_assignments
  FOR EACH ROW EXECUTE FUNCTION vehiculo_en_circulacion_requerido('fecha_inicio');

DROP TRIGGER IF EXISTS trg_solicitudes_asignacion_vehiculo_en_circulacion ON vehicle_solicitudes_asignacion;
CREATE TRIGGER trg_solicitudes_asignacion_vehiculo_en_circulacion
  BEFORE INSERT OR UPDATE OF vehicle_id ON vehicle_solicitudes_asignacion
  FOR EACH ROW EXECUTE FUNCTION vehiculo_en_circulacion_requerido('fecha');

-- Servicios: sin día (fecha_hora_programacion es un instante y puede venir vacía); se bloquea asignar el vehículo.
DROP TRIGGER IF EXISTS trg_medical_services_vehiculo_en_circulacion ON medical_services;
CREATE TRIGGER trg_medical_services_vehiculo_en_circulacion
  BEFORE INSERT OR UPDATE OF vehicle_id ON medical_services
  FOR EACH ROW EXECUTE FUNCTION vehiculo_en_circulacion_requerido('');

-- ─── 4b. Costos sobre un vehículo FDC: solo el ADMIN (override) ────────────────────────────────────────────────
-- Regla (Daniel, 2026-12-08): a un FDC ya no se le cargan mantenimientos, facturas ni combustible, salvo que el
-- Administrador lo haga a propósito (botón «Incluir fuera de circulación» en esos formularios). Aquí la base de datos
-- rechaza a cualquier otro rol; la aplicación registra el override en la auditoría. La clave de servicio (cron de
-- facturas, cargas) pasa: esas rutas validan en la aplicación.
CREATE OR REPLACE FUNCTION costo_sobre_vehiculo_fdc_solo_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_desde DATE;
  v_placa TEXT;
BEGIN
  IF auth.uid() IS NULL OR NEW.vehicle_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.vehicle_id IS NOT DISTINCT FROM OLD.vehicle_id THEN
    RETURN NEW;
  END IF;
  SELECT fuera_circulacion_desde, placa INTO v_desde, v_placa FROM vehicles WHERE id = NEW.vehicle_id FOR KEY SHARE;
  IF v_desde IS NULL OR tiene_permiso('vehiculos.gestionar.circulacion') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'El vehículo % está fuera de circulación desde el %: solo el Administrador puede cargarle registros',
    v_placa, to_char(v_desde, 'DD/MM/YYYY') USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_maintenance_records_fdc_solo_admin ON maintenance_records;
CREATE TRIGGER trg_maintenance_records_fdc_solo_admin
  BEFORE INSERT OR UPDATE OF vehicle_id ON maintenance_records
  FOR EACH ROW EXECUTE FUNCTION costo_sobre_vehiculo_fdc_solo_admin();

DROP TRIGGER IF EXISTS trg_fuel_logs_fdc_solo_admin ON fuel_logs;
CREATE TRIGGER trg_fuel_logs_fdc_solo_admin
  BEFORE INSERT OR UPDATE OF vehicle_id ON fuel_logs
  FOR EACH ROW EXECUTE FUNCTION costo_sobre_vehiculo_fdc_solo_admin();

DROP TRIGGER IF EXISTS trg_vehicle_maintenance_log_fdc_solo_admin ON vehicle_maintenance_log;
CREATE TRIGGER trg_vehicle_maintenance_log_fdc_solo_admin
  BEFORE INSERT OR UPDATE OF vehicle_id ON vehicle_maintenance_log
  FOR EACH ROW EXECUTE FUNCTION costo_sobre_vehiculo_fdc_solo_admin();

-- ─── 5. Marcar FDC (solo ADMIN) ──────────────────────────────────────────────────────────────────────────────────
-- Efectos, en una sola transacción:
--   · rechaza si el vehículo tiene servicios PROGRAMADO/CURSO desde ese día (hay que reasignarlos antes);
--   · cierra sus titulares vigentes el día anterior y borra los que empezaban después;
--   · desactiva sus asignaciones vigentes del portal OVEM (vehicle_assignments);
--   · borra su programación diaria de hoy en adelante (los días pasados son historia y se conservan);
--   · rechaza sus solicitudes de asignación y de NO APTO pendientes (dejarían colas que nadie puede resolver);
--   · deja rastro en vehicle_circulacion_historial.
CREATE OR REPLACE FUNCTION marcar_fuera_de_circulacion(p_vehicle_id UUID, p_fecha DATE, p_motivo TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hoy        DATE := (now() AT TIME ZONE 'America/Bogota')::date;
  v_motivo     TEXT := btrim(coalesce(p_motivo, ''));
  v_veh        vehicles%ROWTYPE;
  v_abiertos   INTEGER;
  v_titulares  INTEGER;
  v_asignac    INTEGER;
  v_programac  INTEGER;
  v_solicitud  INTEGER;
  v_no_apto    INTEGER;
BEGIN
  IF auth.uid() IS NULL OR tiene_permiso('vehiculos.gestionar.circulacion') IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo el Administrador puede marcar un vehículo fuera de circulación' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'La fecha de salida es obligatoria';
  END IF;
  IF p_fecha > v_hoy THEN
    RAISE EXCEPTION 'La fecha de salida no puede ser futura: marca el vehículo el día que sale';
  END IF;
  IF length(v_motivo) < 5 OR length(v_motivo) > 500 THEN
    RAISE EXCEPTION 'El motivo debe tener entre 5 y 500 caracteres';
  END IF;

  SELECT * INTO v_veh FROM vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehículo no encontrado';
  END IF;
  IF v_veh.fuera_circulacion_desde IS NOT NULL THEN
    RAISE EXCEPTION 'El vehículo % ya está fuera de circulación desde el %', v_veh.placa, to_char(v_veh.fuera_circulacion_desde, 'DD/MM/YYYY');
  END IF;

  SELECT count(*) INTO v_abiertos
    FROM medical_services
   WHERE vehicle_id = p_vehicle_id
     AND etapa IN ('PROGRAMADO', 'CURSO')
     AND (fecha_hora_programacion IS NULL OR (fecha_hora_programacion AT TIME ZONE 'America/Bogota')::date >= p_fecha);
  IF v_abiertos > 0 THEN
    RAISE EXCEPTION 'El vehículo % tiene % servicio(s) programado(s) o en curso desde esa fecha: reasígnalos o ciérralos antes de retirarlo',
      v_veh.placa, v_abiertos;
  END IF;

  PERFORM set_config('sismanto.circulacion', 'on', true);

  UPDATE vehicles
     SET fuera_circulacion_desde = p_fecha,
         fuera_circulacion_motivo = v_motivo,
         updated_at = now()
   WHERE id = p_vehicle_id;

  -- Titulares: los vigentes que empezaron antes terminan el día anterior; los que empezaban ese día o después sobran.
  UPDATE vehicle_titulares
     SET hasta = p_fecha - 1
   WHERE vehicle_id = p_vehicle_id
     AND desde < p_fecha
     AND (hasta IS NULL OR hasta >= p_fecha);
  GET DIAGNOSTICS v_titulares = ROW_COUNT;
  DELETE FROM vehicle_titulares WHERE vehicle_id = p_vehicle_id AND desde >= p_fecha;

  -- Asignaciones del portal OVEM (modelo 003): las vigentes se desactivan con fin el día anterior.
  UPDATE vehicle_assignments
     SET activo = false,
         fecha_fin = GREATEST(fecha_inicio, LEAST(coalesce(fecha_fin, p_fecha - 1), p_fecha - 1))
   WHERE vehicle_id = p_vehicle_id
     AND activo = true
     AND (fecha_fin IS NULL OR fecha_fin >= p_fecha);
  GET DIAGNOSTICS v_asignac = ROW_COUNT;

  DELETE FROM vehicle_operacion_diaria WHERE vehicle_id = p_vehicle_id AND fecha >= v_hoy;
  GET DIAGNOSTICS v_programac = ROW_COUNT;

  UPDATE vehicle_solicitudes_asignacion
     SET estado = 'RECHAZADA', revisado_por = auth.uid(), revisado_at = now(),
         nota_revision = 'Vehículo fuera de circulación (vendido o retirado de la empresa)'
   WHERE vehicle_id = p_vehicle_id AND estado = 'PENDIENTE';
  GET DIAGNOSTICS v_solicitud = ROW_COUNT;

  UPDATE vehicle_no_apto_solicitudes
     SET estado = 'RECHAZADA', revisado_por = auth.uid(), revisado_at = now(),
         nota_revision = 'Vehículo fuera de circulación (vendido o retirado de la empresa)'
   WHERE vehicle_id = p_vehicle_id AND estado = 'PENDIENTE';
  GET DIAGNOSTICS v_no_apto = ROW_COUNT;

  INSERT INTO vehicle_circulacion_historial (vehicle_id, accion, fecha, motivo, registrado_por)
  VALUES (p_vehicle_id, 'RETIRO', p_fecha, v_motivo, auth.uid());

  RETURN jsonb_build_object(
    'titulares_cerrados', v_titulares,
    'asignaciones_cerradas', v_asignac,
    'programacion_borrada', v_programac,
    'solicitudes_asignacion_rechazadas', v_solicitud,
    'solicitudes_no_apto_rechazadas', v_no_apto
  );
END;
$$;

-- ─── 6. Reintegrar (solo ADMIN) ──────────────────────────────────────────────────────────────────────────────────
-- Para corregir un error o un vehículo que vuelve. Recupera el estado operativo que tenía; los titulares y la
-- programación borrados NO vuelven (Regulación los asigna de nuevo).
CREATE OR REPLACE FUNCTION reintegrar_a_circulacion(p_vehicle_id UUID, p_motivo TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hoy    DATE := (now() AT TIME ZONE 'America/Bogota')::date;
  v_motivo TEXT := btrim(coalesce(p_motivo, ''));
  v_veh    vehicles%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR tiene_permiso('vehiculos.gestionar.circulacion') IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo el Administrador puede reintegrar un vehículo a circulación' USING ERRCODE = '42501';
  END IF;
  IF length(v_motivo) < 5 OR length(v_motivo) > 500 THEN
    RAISE EXCEPTION 'El motivo debe tener entre 5 y 500 caracteres';
  END IF;

  SELECT * INTO v_veh FROM vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehículo no encontrado';
  END IF;
  IF v_veh.fuera_circulacion_desde IS NULL THEN
    RAISE EXCEPTION 'El vehículo % no está fuera de circulación', v_veh.placa;
  END IF;

  PERFORM set_config('sismanto.circulacion', 'on', true);

  UPDATE vehicles
     SET fuera_circulacion_desde = NULL,
         fuera_circulacion_motivo = NULL,
         updated_at = now()
   WHERE id = p_vehicle_id;

  INSERT INTO vehicle_circulacion_historial (vehicle_id, accion, fecha, motivo, registrado_por)
  VALUES (p_vehicle_id, 'REINTEGRO', v_hoy, v_motivo, auth.uid());
END;
$$;

-- SECURITY DEFINER: en Supabase anon y authenticated reciben EXECUTE explícito por defecto; se retira a anon.
REVOKE ALL ON FUNCTION marcar_fuera_de_circulacion(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION marcar_fuera_de_circulacion(UUID, DATE, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION reintegrar_a_circulacion(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION reintegrar_a_circulacion(UUID, TEXT) TO authenticated;

-- ─── 7. La programación diaria no materializa vehículos FDC ──────────────────────────────────────────────────────
-- Igual a la 108, con una condición más.
CREATE OR REPLACE FUNCTION materializar_operacion_dia(p_fecha DATE)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  creadas INTEGER;
BEGIN
  IF p_fecha < (now() AT TIME ZONE 'America/Bogota')::date THEN
    RAISE EXCEPTION 'No se materializan días pasados (%): el historial no se reescribe', p_fecha;
  END IF;

  IF p_fecha > (now() AT TIME ZONE 'America/Bogota')::date + 7 THEN
    RAISE EXCEPTION 'No se materializan días a más de 7 días (%)', p_fecha;
  END IF;

  INSERT INTO vehicle_operacion_diaria (fecha, vehicle_id, user_id, origen)
  SELECT p_fecha, t.vehicle_id, t.user_id, 'TITULAR'
  FROM vehicle_titulares t
  JOIN vehicles v ON v.id = t.vehicle_id
  WHERE t.desde <= p_fecha
    AND (t.hasta IS NULL OR t.hasta >= p_fecha)
    AND v.estado_actual = 'OPERATIVO'
    AND v.fuera_circulacion_desde IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM vehicle_operacion_diaria d WHERE d.fecha = p_fecha AND d.vehicle_id = t.vehicle_id
    )
  ON CONFLICT (fecha, vehicle_id, user_id) DO NOTHING;

  GET DIAGNOSTICS creadas = ROW_COUNT;
  RETURN creadas;
END;
$$;

REVOKE ALL ON FUNCTION materializar_operacion_dia(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION materializar_operacion_dia(DATE) TO authenticated, service_role;

-- ─── Rollback ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Re-aplicar la definición de materializar_operacion_dia de la 108, y:
-- DROP TRIGGER IF EXISTS trg_medical_services_vehiculo_en_circulacion ON medical_services;
-- DROP TRIGGER IF EXISTS trg_solicitudes_asignacion_vehiculo_en_circulacion ON vehicle_solicitudes_asignacion;
-- DROP TRIGGER IF EXISTS trg_assignments_vehiculo_en_circulacion ON vehicle_assignments;
-- DROP TRIGGER IF EXISTS trg_titulares_vehiculo_en_circulacion ON vehicle_titulares;
-- DROP TRIGGER IF EXISTS trg_operacion_diaria_vehiculo_en_circulacion ON vehicle_operacion_diaria;
-- DROP TRIGGER IF EXISTS trg_daily_checks_vehiculo_en_circulacion ON daily_checks;
-- DROP TRIGGER IF EXISTS trg_vehicle_maintenance_log_fdc_solo_admin ON vehicle_maintenance_log;
-- DROP TRIGGER IF EXISTS trg_fuel_logs_fdc_solo_admin ON fuel_logs;
-- DROP TRIGGER IF EXISTS trg_maintenance_records_fdc_solo_admin ON maintenance_records;
-- DROP FUNCTION IF EXISTS costo_sobre_vehiculo_fdc_solo_admin();
-- DROP TRIGGER IF EXISTS trg_vehicles_circulacion_protegida ON vehicles;
-- DROP FUNCTION IF EXISTS reintegrar_a_circulacion(UUID, TEXT);
-- DROP FUNCTION IF EXISTS marcar_fuera_de_circulacion(UUID, DATE, TEXT);
-- DROP FUNCTION IF EXISTS vehiculo_en_circulacion_requerido();
-- DROP FUNCTION IF EXISTS vehicles_circulacion_protegida();
-- DROP TABLE IF EXISTS vehicle_circulacion_historial;
-- ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS vehicles_fuera_circulacion_consistente;
-- ALTER TABLE vehicles DROP COLUMN IF EXISTS fuera_circulacion_motivo, DROP COLUMN IF EXISTS fuera_circulacion_desde;
