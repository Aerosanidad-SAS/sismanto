-- ============================================================
-- Migración 173: el registro de mantenimiento cumple el plan preventivo (spec plan-desde-registro-mantenimiento, §8-§10)
--
--   · maintenance_records.estado_aprobacion PENDIENTE / APROBADO / RECHAZADO (+ quién, cuándo, motivo). Lo existente
--     queda APROBADO (si no, el historial desaparece de costos/TCO). Lo que registra un usuario ADMIN nace APROBADO; lo de
--     ANALISTA y MANTENIMIENTO, PENDIENTE. Lo que inserta el service_role (cron de facturas, scripts, ETL) conserva el
--     comportamiento de hoy: nace APROBADO. Solo ADMIN cambia el estado (trigger).
--   · El plan se cumple al registrar (no al aprobar). Rechazar borra el cumplimiento enlazado; cambiar fecha o km del
--     registro lo arrastra; borrar el registro lo borra (FK ON DELETE CASCADE).
--   · RPC registrar_mantenimiento: registro + cumplimientos en una sola transacción.
--   · RPC actualizar_cumplimiento_registro: corrige las casillas de un registro.
--   · costos_por_vehiculo suma solo lo APROBADO.
--
-- Aditiva e idempotente. Rollback al final.
-- ============================================================

-- ─── 1. Estado de aprobación ────────────────────────────────────────────────────────────────────────────────────
-- Permiso nuevo (catálogo de la 170/172): se siembra en ADMIN, el único rol que hoy lo cumple.
INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden, tipo) VALUES
  ('mantenimiento.gestionar.aprobacion', 'mantenimiento', 'gestionar', 'Aprobar o rechazar mantenimientos registrados', false, 1301, 'accion')
ON CONFLICT (codigo) DO UPDATE SET descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo;
INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
  ('mantenimiento.gestionar.aprobacion', 'ADMIN')
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;


ALTER TABLE maintenance_records
  ADD COLUMN IF NOT EXISTS estado_aprobacion TEXT,
  ADD COLUMN IF NOT EXISTS aprobado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS aprobado_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS motivo_rechazo TEXT;

-- Backfill antes del NOT NULL: todo lo que ya existe cuenta como aprobado.
UPDATE maintenance_records SET estado_aprobacion = 'APROBADO' WHERE estado_aprobacion IS NULL;
-- Por omisión APROBADO: el trigger fuerza PENDIENTE para los usuarios que no son ADMIN.
ALTER TABLE maintenance_records ALTER COLUMN estado_aprobacion SET DEFAULT 'APROBADO';
ALTER TABLE maintenance_records ALTER COLUMN estado_aprobacion SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mr_estado_aprobacion_check') THEN
    ALTER TABLE maintenance_records ADD CONSTRAINT mr_estado_aprobacion_check
      CHECK (estado_aprobacion IN ('PENDIENTE', 'APROBADO', 'RECHAZADO'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mr_motivo_rechazo_check') THEN
    ALTER TABLE maintenance_records ADD CONSTRAINT mr_motivo_rechazo_check
      CHECK (estado_aprobacion <> 'RECHAZADO' OR length(btrim(COALESCE(motivo_rechazo, ''))) >= 5);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_mr_pendientes ON maintenance_records (fecha) WHERE estado_aprobacion = 'PENDIENTE';

-- Quién puede fijar el estado. auth.uid() NULL = service_role (cron, scripts): no se toca lo que traiga.
CREATE OR REPLACE FUNCTION public.mr_estado_aprobacion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_admin BOOLEAN := COALESCE((SELECT tiene_permiso('mantenimiento.gestionar.aprobacion')), false);
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_admin THEN
      NEW.estado_aprobacion := 'APROBADO';
      NEW.aprobado_por := v_uid;
      NEW.aprobado_at := now();
    ELSE
      NEW.estado_aprobacion := 'PENDIENTE';
      NEW.aprobado_por := NULL;
      NEW.aprobado_at := NULL;
    END IF;
    NEW.motivo_rechazo := NULL;
    RETURN NEW;
  END IF;
  IF NEW.estado_aprobacion IS DISTINCT FROM OLD.estado_aprobacion
     OR NEW.aprobado_por IS DISTINCT FROM OLD.aprobado_por
     OR NEW.aprobado_at IS DISTINCT FROM OLD.aprobado_at
     OR NEW.motivo_rechazo IS DISTINCT FROM OLD.motivo_rechazo THEN
    IF NOT v_admin THEN
      RAISE EXCEPTION 'Solo un administrador aprueba o rechaza mantenimientos' USING ERRCODE = '42501';
    END IF;
    IF OLD.estado_aprobacion = 'RECHAZADO' THEN
      RAISE EXCEPTION 'Un mantenimiento rechazado no cambia de estado: regístralo de nuevo' USING ERRCODE = '22023';
    END IF;
    IF NEW.estado_aprobacion IS DISTINCT FROM OLD.estado_aprobacion THEN
      NEW.aprobado_por := v_uid;
      NEW.aprobado_at := now();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mr_estado_aprobacion ON maintenance_records;
CREATE TRIGGER trg_mr_estado_aprobacion
  BEFORE INSERT OR UPDATE ON maintenance_records
  FOR EACH ROW EXECUTE FUNCTION public.mr_estado_aprobacion();

-- ─── 2. Cumplimiento enlazado al registro ───────────────────────────────────────────────────────────────────────
ALTER TABLE vehicle_maintenance_log DROP CONSTRAINT IF EXISTS vehicle_maintenance_log_maintenance_record_id_fkey;
ALTER TABLE vehicle_maintenance_log ADD CONSTRAINT vehicle_maintenance_log_maintenance_record_id_fkey
  FOREIGN KEY (maintenance_record_id) REFERENCES maintenance_records(id_manto) ON DELETE CASCADE;

-- Un ítem se cumple una vez por registro. Si el histórico ya trae duplicados (ligado dos veces) no se crea el índice y
-- se avisa: las RPC igual evitan duplicar con NOT EXISTS.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM vehicle_maintenance_log WHERE maintenance_record_id IS NOT NULL
    GROUP BY maintenance_record_id, plan_item_id HAVING count(*) > 1
  ) THEN
    RAISE NOTICE '173: hay cumplimientos duplicados por registro e ítem; no se crea uq_vml_registro_item';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_vml_registro_item
      ON vehicle_maintenance_log (maintenance_record_id, plan_item_id) WHERE maintenance_record_id IS NOT NULL;
  END IF;
END $$;

-- Cambiar fecha o km del registro arrastra sus cumplimientos; rechazarlo los borra. SECURITY DEFINER porque
-- MANTENIMIENTO edita registros pero no tiene UPDATE/DELETE sobre vehicle_maintenance_log (vml_update, vml_delete).
CREATE OR REPLACE FUNCTION public.mr_arrastrar_cumplimiento()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.estado_aprobacion = 'RECHAZADO' AND OLD.estado_aprobacion IS DISTINCT FROM 'RECHAZADO' THEN
    DELETE FROM vehicle_maintenance_log WHERE maintenance_record_id = NEW.id_manto;
  ELSIF NEW.fecha IS DISTINCT FROM OLD.fecha OR NEW.kilometraje_actual IS DISTINCT FROM OLD.kilometraje_actual THEN
    UPDATE vehicle_maintenance_log
       SET fecha_realizado = NEW.fecha, km_realizado = NULLIF(NEW.kilometraje_actual, 0)
     WHERE maintenance_record_id = NEW.id_manto;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.mr_arrastrar_cumplimiento() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_mr_arrastrar_cumplimiento ON maintenance_records;
CREATE TRIGGER trg_mr_arrastrar_cumplimiento
  AFTER UPDATE OF fecha, kilometraje_actual, estado_aprobacion ON maintenance_records
  FOR EACH ROW EXECUTE FUNCTION public.mr_arrastrar_cumplimiento();

-- Valida los ítems contra el plan del vehículo y exige km si alguno va por km. Devuelve los ids sin repetir.
CREATE OR REPLACE FUNCTION public.validar_items_plan(p_vehicle_id UUID, p_plan_item_ids INT[], p_km INTEGER)
RETURNS INT[]
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids INT[] := ARRAY(SELECT DISTINCT unnest(COALESCE(p_plan_item_ids, ARRAY[]::INT[])));
  v_ajeno INT;
BEGIN
  SELECT i INTO v_ajeno FROM unnest(v_ids) i
   WHERE NOT EXISTS (SELECT 1 FROM vehicle_plan_items x WHERE x.vehicle_id = p_vehicle_id AND x.plan_item_id = i)
   LIMIT 1;
  IF v_ajeno IS NOT NULL THEN
    RAISE EXCEPTION 'El trabajo % no es del plan de este vehículo', v_ajeno USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_km, 0) <= 0 AND EXISTS (SELECT 1 FROM maintenance_plan_items p WHERE p.id = ANY (v_ids) AND p.intervalo_km > 0) THEN
    RAISE EXCEPTION 'Escribe el kilometraje con el que se hizo: sin él los trabajos por km nunca avisarían' USING ERRCODE = '22023';
  END IF;
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_items_plan(UUID, INT[], INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validar_items_plan(UUID, INT[], INTEGER) TO authenticated;

-- ─── 3. Registrar: registro + cumplimientos en una transacción ──────────────────────────────────────────────────
-- SECURITY INVOKER: las políticas de maintenance_records y vehicle_maintenance_log siguen mandando.
CREATE OR REPLACE FUNCTION public.registrar_mantenimiento(p_record JSONB, p_plan_item_ids INT[] DEFAULT ARRAY[]::INT[])
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  r maintenance_records;
  v_ids INT[];
  v_id INTEGER;
BEGIN
  IF NOT COALESCE((SELECT tiene_permiso('mantenimiento.crear.mantenimiento')), false) THEN
    RAISE EXCEPTION 'Sin permisos para registrar mantenimientos' USING ERRCODE = '42501';
  END IF;
  r := jsonb_populate_record(NULL::maintenance_records, p_record);
  IF r.fecha > (now() AT TIME ZONE 'America/Bogota')::date THEN
    RAISE EXCEPTION 'La fecha no puede ser futura' USING ERRCODE = '22023';
  END IF;
  v_ids := validar_items_plan(r.vehicle_id, p_plan_item_ids, r.kilometraje_actual);

  INSERT INTO maintenance_records (
    vehicle_id, fecha, kilometraje_actual, tipo, categoria_id, descripcion_trabajo, proveedor, supplier_id, valor,
    numero_factura, tiempo_fuera_servicio_horas, notas_adicionales, incident_id, soporte_path, requiere_soporte, created_by)
  VALUES (
    r.vehicle_id, r.fecha, r.kilometraje_actual, r.tipo, r.categoria_id, r.descripcion_trabajo, r.proveedor, r.supplier_id,
    r.valor, r.numero_factura, COALESCE(r.tiempo_fuera_servicio_horas, 0), r.notas_adicionales, r.incident_id,
    r.soporte_path, COALESCE(r.requiere_soporte, false), auth.uid())
  RETURNING id_manto INTO v_id;

  -- Idempotente: el mismo trabajo ya cumplido ese día en ese vehículo no se duplica.
  INSERT INTO vehicle_maintenance_log (vehicle_id, plan_item_id, fecha_realizado, km_realizado, maintenance_record_id, registrado_por, notas)
  SELECT r.vehicle_id, i, r.fecha, NULLIF(r.kilometraje_actual, 0), v_id, auth.uid(), 'Cumplido con el registro de mantenimiento'
    FROM unnest(v_ids) i
   WHERE NOT EXISTS (SELECT 1 FROM vehicle_maintenance_log l
                      WHERE l.vehicle_id = r.vehicle_id AND l.plan_item_id = i AND l.fecha_realizado = r.fecha);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.registrar_mantenimiento(JSONB, INT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_mantenimiento(JSONB, INT[]) TO authenticated;

-- ─── 4. Corregir las casillas de un registro ────────────────────────────────────────────────────────────────────
-- SECURITY DEFINER: quitar una casilla borra un cumplimiento y MANTENIMIENTO no tiene DELETE en la tabla.
CREATE OR REPLACE FUNCTION public.actualizar_cumplimiento_registro(p_id_manto INTEGER, p_plan_item_ids INT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r maintenance_records;
  v_ids INT[];
  v_n INTEGER;
BEGIN
  IF NOT COALESCE((SELECT tiene_permiso('mantenimiento.crear.mantenimiento')), false) THEN
    RAISE EXCEPTION 'Sin permisos para corregir el cumplimiento del plan' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM maintenance_records WHERE id_manto = p_id_manto FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No encontramos ese mantenimiento' USING ERRCODE = 'P0002';
  END IF;
  IF r.estado_aprobacion = 'RECHAZADO' THEN
    RAISE EXCEPTION 'Este mantenimiento fue rechazado: no cumple el plan' USING ERRCODE = '22023';
  END IF;
  v_ids := validar_items_plan(r.vehicle_id, p_plan_item_ids, r.kilometraje_actual);

  DELETE FROM vehicle_maintenance_log WHERE maintenance_record_id = p_id_manto AND plan_item_id <> ALL (v_ids);
  INSERT INTO vehicle_maintenance_log (vehicle_id, plan_item_id, fecha_realizado, km_realizado, maintenance_record_id, registrado_por, notas)
  SELECT r.vehicle_id, i, r.fecha, NULLIF(r.kilometraje_actual, 0), p_id_manto, auth.uid(), 'Cumplido con el registro de mantenimiento'
    FROM unnest(v_ids) i
   WHERE NOT EXISTS (SELECT 1 FROM vehicle_maintenance_log l WHERE l.maintenance_record_id = p_id_manto AND l.plan_item_id = i);
  SELECT count(*) INTO v_n FROM vehicle_maintenance_log WHERE maintenance_record_id = p_id_manto;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.actualizar_cumplimiento_registro(INTEGER, INT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_cumplimiento_registro(INTEGER, INT[]) TO authenticated;

-- ─── 5. Costos: solo lo aprobado ────────────────────────────────────────────────────────────────────────────────
-- Igual a la 089 (con el search_path de la 125) salvo el filtro `estado_aprobacion = 'APROBADO'`.
CREATE OR REPLACE FUNCTION public.costos_por_vehiculo(
  p_desde DATE,
  p_hasta DATE,
  p_tipo TEXT DEFAULT 'AMBOS',
  p_centro_id INTEGER DEFAULT NULL,
  p_placas TEXT[] DEFAULT NULL,
  p_placa_fragmento TEXT DEFAULT NULL,
  p_texto TEXT DEFAULT NULL,
  p_excluir_placas TEXT[] DEFAULT ARRAY[]::TEXT[]
)
RETURNS TABLE (
  vehicle_id UUID,
  placa TEXT,
  marca TEXT,
  centro_operativo TEXT,
  costo_preventivo NUMERIC,
  costo_correctivo NUMERIC,
  costo_combustible NUMERIC,
  costo_fijo NUMERIC,
  costo_mantenimiento NUMERIC,
  costo_total NUMERIC,
  cantidad_mantenimientos INTEGER,
  cantidad_preventivo INTEGER,
  cantidad_correctivo INTEGER
)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_q TEXT;
BEGIN
  IF p_desde IS NULL OR p_hasta IS NULL THEN
    RAISE EXCEPTION 'p_desde y p_hasta son obligatorios';
  END IF;
  IF p_hasta < p_desde THEN
    RAISE EXCEPTION 'p_hasta (%) es anterior a p_desde (%)', p_hasta, p_desde;
  END IF;
  IF p_tipo NOT IN ('AMBOS', 'PREVENTIVO', 'CORRECTIVO') THEN
    RAISE EXCEPTION 'p_tipo debe ser AMBOS, PREVENTIVO o CORRECTIVO (llegó %)', p_tipo;
  END IF;

  v_q := NULLIF(btrim(COALESCE(p_texto, '')), '');
  IF v_q IS NOT NULL THEN
    v_q := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  WITH v AS (
    SELECT ve.id, ve.placa::TEXT AS placa, ve.marca::TEXT AS marca, ve.centro_operativo::TEXT AS centro_operativo
      FROM vehicles ve
     WHERE regexp_replace(upper(btrim(ve.placa)), '[^A-Z0-9]', '', 'g') <> ALL (COALESCE(p_excluir_placas, ARRAY[]::TEXT[]))
       AND (p_centro_id IS NULL OR ve.centro_operativo_id = p_centro_id)
       AND (p_placas IS NULL OR cardinality(p_placas) = 0
            OR regexp_replace(upper(btrim(ve.placa)), '[^A-Z0-9]', '', 'g') = ANY (p_placas))
       AND (NULLIF(btrim(COALESCE(p_placa_fragmento, '')), '') IS NULL
            OR upper(ve.placa) LIKE '%' || upper(btrim(p_placa_fragmento)) || '%')
  ),
  m AS (
    SELECT mr.vehicle_id,
           SUM(mr.valor) FILTER (WHERE mr.tipo::TEXT = 'PREVENTIVO') AS preventivo,
           SUM(mr.valor) FILTER (WHERE mr.tipo::TEXT <> 'PREVENTIVO') AS correctivo,
           COUNT(*) FILTER (WHERE mr.tipo::TEXT = 'PREVENTIVO') AS n_prev,
           COUNT(*) FILTER (WHERE mr.tipo::TEXT <> 'PREVENTIVO') AS n_corr
      FROM maintenance_records mr
     WHERE mr.fecha BETWEEN p_desde AND p_hasta
       AND mr.estado_aprobacion = 'APROBADO'
       AND (p_tipo = 'AMBOS' OR mr.tipo::TEXT = p_tipo)
       AND (v_q IS NULL
            OR mr.descripcion_trabajo ILIKE v_q
            OR EXISTS (SELECT 1 FROM maintenance_categories mc WHERE mc.id = mr.categoria_id AND mc.nombre ILIKE v_q)
            OR EXISTS (SELECT 1 FROM maintenance_items mi WHERE mi.maintenance_record_id = mr.id_manto AND mi.descripcion ILIKE v_q))
     GROUP BY mr.vehicle_id
  ),
  f AS (
    SELECT fl.vehicle_id, SUM(fl.costo) AS combustible
      FROM fuel_logs fl
     WHERE fl.fecha BETWEEN p_desde AND p_hasta
     GROUP BY fl.vehicle_id
  ),
  a AS (
    SELECT c.vehicle_id,
           SUM(public.costo_devengado(c.valor, c.vigencia_desde, c.vigencia_hasta, p_desde, p_hasta)) AS fijo
      FROM vehicle_annual_costs c
     WHERE c.vigencia_desde <= p_hasta AND c.vigencia_hasta >= p_desde
     GROUP BY c.vehicle_id
  )
  SELECT v.id,
         v.placa,
         v.marca,
         v.centro_operativo,
         COALESCE(m.preventivo, 0),
         COALESCE(m.correctivo, 0),
         COALESCE(f.combustible, 0),
         COALESCE(a.fijo, 0),
         COALESCE(m.preventivo, 0) + COALESCE(m.correctivo, 0),
         COALESCE(m.preventivo, 0) + COALESCE(m.correctivo, 0) + COALESCE(f.combustible, 0) + COALESCE(a.fijo, 0),
         (COALESCE(m.n_prev, 0) + COALESCE(m.n_corr, 0))::INTEGER,
         COALESCE(m.n_prev, 0)::INTEGER,
         COALESCE(m.n_corr, 0)::INTEGER
    FROM v
    LEFT JOIN m ON m.vehicle_id = v.id
    LEFT JOIN f ON f.vehicle_id = v.id
    LEFT JOIN a ON a.vehicle_id = v.id
   ORDER BY 10 DESC, v.placa;
END;
$$;
REVOKE ALL ON FUNCTION public.costos_por_vehiculo(DATE, DATE, TEXT, INTEGER, TEXT[], TEXT, TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.costos_por_vehiculo(DATE, DATE, TEXT, INTEGER, TEXT[], TEXT, TEXT, TEXT[]) TO authenticated, service_role;

-- Rollback (en este orden):
-- volver a crear costos_por_vehiculo como en la 089 (sin el filtro de estado) y ALTER FUNCTION ... SET search_path = public, pg_temp;
-- DROP FUNCTION IF EXISTS public.actualizar_cumplimiento_registro(INTEGER, INT[]);
-- DROP FUNCTION IF EXISTS public.registrar_mantenimiento(JSONB, INT[]);
-- DROP FUNCTION IF EXISTS public.validar_items_plan(UUID, INT[], INTEGER);
-- DROP TRIGGER IF EXISTS trg_mr_arrastrar_cumplimiento ON maintenance_records; DROP FUNCTION IF EXISTS public.mr_arrastrar_cumplimiento();
-- DROP TRIGGER IF EXISTS trg_mr_estado_aprobacion ON maintenance_records; DROP FUNCTION IF EXISTS public.mr_estado_aprobacion();
-- DROP INDEX IF EXISTS uq_vml_registro_item; DROP INDEX IF EXISTS idx_mr_pendientes;
-- ALTER TABLE vehicle_maintenance_log DROP CONSTRAINT vehicle_maintenance_log_maintenance_record_id_fkey,
--   ADD CONSTRAINT vehicle_maintenance_log_maintenance_record_id_fkey FOREIGN KEY (maintenance_record_id) REFERENCES maintenance_records(id_manto);
-- ALTER TABLE maintenance_records DROP COLUMN motivo_rechazo, DROP COLUMN aprobado_at, DROP COLUMN aprobado_por, DROP COLUMN estado_aprobacion;
