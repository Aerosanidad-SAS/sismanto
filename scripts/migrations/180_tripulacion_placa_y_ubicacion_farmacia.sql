-- ============================================================
-- Migración 180: la tripulación ve la placa de su servicio y cada ambulancia tiene su inventario de farmacia
--
-- Hallados en el recorrido de Medellín en dev (2026-12-28):
--   1. La auxiliar y el médico veían «Móvil: —» en su servicio. La RLS de `vehicles` (126) no los deja leer la tabla,
--      y la pantalla ya cae a `medical_services.movil_placa`, pero ese campo solo venía lleno en los servicios de SISRES.
--      Ahora se llena solo al poner o cambiar el móvil, sin abrir `vehicles` a más roles.
--   2. La auxiliar asignada no tenía «inventario a cargo»: 166 creó la ubicación de farmacia de cada ambulancia una sola
--      vez, así que la ambulancia que se registra (o pasa a TAB/TAM) después se quedaba sin ella. Ahora la crea un
--      trigger, y se repite el relleno de 166 para las que faltan.
--
-- Aditiva e idempotente. No rellena `movil_placa` en servicios viejos (el filtro por centro de servicios-centro.ts lo
-- usa en los que no tienen centro). Rollback:
--   DROP TRIGGER IF EXISTS trg_medical_services_movil_placa ON public.medical_services;
--   DROP FUNCTION IF EXISTS public.medical_services_movil_placa();
--   DROP TRIGGER IF EXISTS trg_vehicles_ubicacion_farmacia ON public.vehicles;
--   DROP FUNCTION IF EXISTS public.vehicles_ubicacion_farmacia();
--   (las ubicaciones creadas se dejan: borrarlas borraría sus conteos)
-- ============================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── 1. Placa del móvil en el servicio ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.medical_services_movil_placa() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Solo si el móvil cambia: un UPDATE que repite vehicle_id NULL no borra la placa de texto que traía SISRES.
  IF TG_OP = 'INSERT' OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id THEN
    IF NEW.vehicle_id IS NULL THEN
      IF TG_OP = 'UPDATE' THEN NEW.movil_placa := NULL; END IF;
    ELSE
      NEW.movil_placa := (SELECT v.placa FROM vehicles v WHERE v.id = NEW.vehicle_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.medical_services_movil_placa() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_medical_services_movil_placa ON public.medical_services;
CREATE TRIGGER trg_medical_services_movil_placa
  BEFORE INSERT OR UPDATE OF vehicle_id ON public.medical_services
  FOR EACH ROW EXECUTE FUNCTION public.medical_services_movil_placa();

-- ── 2. Ubicación de farmacia de cada ambulancia ────────────────────────────

CREATE OR REPLACE FUNCTION public.vehicles_ubicacion_farmacia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.tipo_vehiculo IN ('AMBULANCIA_TAB', 'AMBULANCIA_TAM') THEN
    INSERT INTO farmacia_ubicaciones (tipo, nombre, lista, vehicle_id, operational_center_id)
    VALUES ('VEHICULO', NEW.placa, NEW.tipo_vehiculo, NEW.id, NEW.centro_operativo_id)
    ON CONFLICT (vehicle_id) DO UPDATE
      SET nombre = EXCLUDED.nombre, lista = EXCLUDED.lista,
          operational_center_id = EXCLUDED.operational_center_id, activo = true;
  ELSE
    -- Dejó de ser ambulancia: la ubicación se apaga y conserva su historial de conteos.
    UPDATE farmacia_ubicaciones SET activo = false WHERE vehicle_id = NEW.id AND activo;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vehicles_ubicacion_farmacia() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_vehicles_ubicacion_farmacia ON public.vehicles;
CREATE TRIGGER trg_vehicles_ubicacion_farmacia
  AFTER INSERT OR UPDATE OF tipo_vehiculo, placa, centro_operativo_id ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION public.vehicles_ubicacion_farmacia();

-- Las ambulancias que se quedaron sin ubicación (mismo relleno que 166).
INSERT INTO farmacia_ubicaciones (tipo, nombre, lista, vehicle_id, operational_center_id)
SELECT 'VEHICULO', v.placa, v.tipo_vehiculo, v.id, v.centro_operativo_id
FROM vehicles v
WHERE v.tipo_vehiculo IN ('AMBULANCIA_TAB', 'AMBULANCIA_TAM')
ON CONFLICT (vehicle_id) DO NOTHING;

COMMIT;
