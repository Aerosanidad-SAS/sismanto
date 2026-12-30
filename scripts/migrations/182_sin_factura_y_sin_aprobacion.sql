-- ============================================================
-- Migración 182: motivo del trabajo sin factura y registro sin aprobación (Daniel, 2026-12-30)
--
--   · maintenance_pending.motivo: FACTURA_POR_LLEGAR (está pendiente) o TRABAJO_PROPIO (lo hizo la casa; no tendrá
--     factura, aunque se le puede asociar la del repuesto).
--   · Todo registro de mantenimiento nace APROBADO: el ADMIN no aprueba, decide qué se ejecuta y en qué orden. Los que
--     estaban PENDIENTE pasan a APROBADO (empiezan a sumar en costos y a cumplir el plan).
--
-- Idempotente. Rollback: volver a crear mr_estado_aprobacion() como en la 175 y
-- ALTER TABLE maintenance_pending DROP COLUMN motivo; el paso PENDIENTE → APROBADO no se deshace.
-- ============================================================

ALTER TABLE maintenance_pending
  ADD COLUMN IF NOT EXISTS motivo TEXT NOT NULL DEFAULT 'FACTURA_POR_LLEGAR'
  CHECK (motivo IN ('FACTURA_POR_LLEGAR', 'TRABAJO_PROPIO'));

-- Igual a la 175 salvo el INSERT. auth.uid() NULL (esta migración, service_role) no se toca.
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
    NEW.estado_aprobacion := 'APROBADO';
    NEW.aprobado_por := NULL;
    NEW.aprobado_at := NULL;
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

UPDATE maintenance_records SET estado_aprobacion = 'APROBADO' WHERE estado_aprobacion = 'PENDIENTE';
