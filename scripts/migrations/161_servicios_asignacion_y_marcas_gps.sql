-- ============================================================
-- Migración 161: hora de asignación del servicio y marcas del GPS por etapa (#338, GPS 2/3)
--
-- La regla «un servicio asignado debe iniciar desplazamiento en 10 minutos» (#336) necesita saber CUÁNDO se asignó el servicio,
-- y medical_services no lo guardaba. Tampoco había dónde registrar lo que mide el GPS sin pisar lo que marca el OVEM.
--
--   · medical_services.asignado_at: lo fija un trigger BEFORE INSERT OR UPDATE cuando el servicio queda con vehículo u OVEM y lo
--     renueva cuando cambia vehicle_id u ovem_user_id. Así cubre los tres caminos (crear con móvil, «armar tripulación» de
--     Regulación y edición desde el formulario) sin tocar cada acción. Si el servicio se queda sin vehículo y sin OVEM, vuelve a NULL.
--       - Los servicios FINALIZADO no se sellan ni se renuevan: cambiar el móvil de uno cerrado es una corrección histórica, no una
--         asignación (y así una carga ETL de históricos no los llena con la hora de la carga).
--       - Una sesión de usuario no puede escribir la columna: se ignora lo que mande. Sin sesión (service_role, tareas de la base,
--         ETL) sí se respeta un valor explícito, por si hay que corregir o cargar un dato.
--       - Servicios existentes: quedan en NULL (no se reescribe ninguna fila).
--
--   · medical_services.gps_inicio_desplazamiento_at, gps_llegada_origen_at, gps_salida_origen_at, gps_llegada_destino_at:
--     marcas medidas por el GPS, SEPARADAS de las que marca el OVEM (fecha_hora_inicio_desplazamiento, fecha_hora_llegada_origen,
--     fecha_hora_salida_origen, fecha_hora_llegada_destino). Nunca las sobrescriben: la diferencia entre lo que marcó el conductor
--     y lo que midió el GPS es un indicador de calidad y sirve de auditoría. Las escribirá el proceso del GPS (#337/#339).
--       - Un trigger deja estas columnas en solo lectura para toda sesión de usuario (OVEM, médico, auxiliar, Regulación, ADMIN,
--         la pantalla de servicios): en INSERT quedan NULL y en UPDATE conservan el valor anterior. Solo escribe quien no tiene
--         sesión de usuario, es decir, la clave de servicio (service_role) del proceso del GPS. Es la misma convención de la 145.
--       - No hace falta política RLS nueva: son columnas de una tabla que ya tiene RLS, y el candado por columna es el trigger.
--
-- Aditiva e idempotente: solo ADD COLUMN nullable sin valor por defecto (Postgres no reescribe la tabla de ~41.500 filas) y dos
-- triggers. No borra nada ni cambia tipos. Los UPDATE sobre filas FINALIZADO siguen pasando por el candado y la auditoría de la 055
-- (la 161 no las modifica: las columnas nuevas solo aparecen en el to_jsonb del log).
-- Fuera de alcance: lectura del GPS (#337), alertas (#339) y coordenadas de origen/destino (necesitan la llave de Google Maps).
--
-- Rollback: DROP TRIGGER trg_medical_services_asignado_at ON medical_services; DROP TRIGGER trg_medical_services_gps_solo_servicio
-- ON medical_services; DROP FUNCTION fn_medical_services_asignado_at(); DROP FUNCTION fn_medical_services_gps_solo_servicio();
-- ALTER TABLE medical_services DROP COLUMN asignado_at, DROP COLUMN gps_inicio_desplazamiento_at, DROP COLUMN gps_llegada_origen_at,
-- DROP COLUMN gps_salida_origen_at, DROP COLUMN gps_llegada_destino_at;
-- ============================================================

ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS asignado_at TIMESTAMPTZ;
ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS gps_inicio_desplazamiento_at TIMESTAMPTZ;
ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS gps_llegada_origen_at TIMESTAMPTZ;
ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS gps_salida_origen_at TIMESTAMPTZ;
ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS gps_llegada_destino_at TIMESTAMPTZ;

-- ─── asignado_at ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_medical_services_asignado_at()
RETURNS TRIGGER AS $$
DECLARE
  v_asignado BOOLEAN := (NEW.vehicle_id IS NOT NULL OR NEW.ovem_user_id IS NOT NULL);
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Sin sesión de usuario y con valor explícito (carga ETL, corrección): se respeta.
    IF auth.uid() IS NULL AND NEW.asignado_at IS NOT NULL THEN
      RETURN NEW;
    END IF;
    NEW.asignado_at := CASE WHEN v_asignado AND NEW.etapa IS DISTINCT FROM 'FINALIZADO' THEN now() ELSE NULL END;
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL AND NEW.asignado_at IS DISTINCT FROM OLD.asignado_at THEN
    RETURN NEW;
  END IF;

  IF (NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id OR NEW.ovem_user_id IS DISTINCT FROM OLD.ovem_user_id)
     AND NEW.etapa IS DISTINCT FROM 'FINALIZADO' THEN
    NEW.asignado_at := CASE WHEN v_asignado THEN now() ELSE NULL END;
  ELSE
    NEW.asignado_at := OLD.asignado_at;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER trg_medical_services_asignado_at
  BEFORE INSERT OR UPDATE ON medical_services
  FOR EACH ROW
  EXECUTE FUNCTION fn_medical_services_asignado_at();

-- ─── marcas gps_*: solo las escribe el proceso del GPS (sin sesión de usuario) ───

CREATE OR REPLACE FUNCTION fn_medical_services_gps_solo_servicio()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.gps_inicio_desplazamiento_at := NULL;
    NEW.gps_llegada_origen_at := NULL;
    NEW.gps_salida_origen_at := NULL;
    NEW.gps_llegada_destino_at := NULL;
  ELSE
    NEW.gps_inicio_desplazamiento_at := OLD.gps_inicio_desplazamiento_at;
    NEW.gps_llegada_origen_at := OLD.gps_llegada_origen_at;
    NEW.gps_salida_origen_at := OLD.gps_salida_origen_at;
    NEW.gps_llegada_destino_at := OLD.gps_llegada_destino_at;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER trg_medical_services_gps_solo_servicio
  BEFORE INSERT OR UPDATE ON medical_services
  FOR EACH ROW
  EXECUTE FUNCTION fn_medical_services_gps_solo_servicio();
