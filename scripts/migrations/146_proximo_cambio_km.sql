-- ============================================================
-- Migración 146: próximo cambio declarado por vehículo
--
-- El plan calculaba el próximo servicio como «km del último + intervalo del ítem» (aceite: 10.000 km para toda la flota),
-- pero cada vehículo cambia a 5.000, 8.000 o 10.000 km según el aceite que se le puso. Quien registra el mantenimiento
-- puede anotar a qué km toca el siguiente; si lo deja vacío se sigue usando el intervalo del ítem.
--
-- Aditiva e idempotente. Rollback: volver a crear la vista de la migración 012 (con security_invoker) y
-- ALTER TABLE vehicle_maintenance_log DROP COLUMN km_proximo.
-- ============================================================

ALTER TABLE vehicle_maintenance_log ADD COLUMN IF NOT EXISTS km_proximo INTEGER;

ALTER TABLE vehicle_maintenance_log DROP CONSTRAINT IF EXISTS vml_km_proximo_check;
ALTER TABLE vehicle_maintenance_log ADD CONSTRAINT vml_km_proximo_check
  CHECK (km_proximo IS NULL OR (km_proximo > 0 AND (km_realizado IS NULL OR km_proximo > km_realizado)));

CREATE OR REPLACE VIEW vehicle_maintenance_alerts
WITH (security_invoker = true) AS
WITH latest_log AS (
  SELECT DISTINCT ON (vehicle_id, plan_item_id)
    vehicle_id,
    plan_item_id,
    fecha_realizado,
    km_realizado,
    km_proximo
  FROM vehicle_maintenance_log
  ORDER BY vehicle_id, plan_item_id, fecha_realizado DESC, created_at DESC
),
latest_km AS (
  SELECT DISTINCT ON (vehicle_id)
    vehicle_id,
    lectura_kilometraje
  FROM mileage_logs
  ORDER BY vehicle_id, fecha DESC, created_at DESC
)
SELECT
  v.id                                                    AS vehicle_id,
  v.placa,
  v.centro_operativo,
  mpi.id                                                  AS plan_item_id,
  mpi.descripcion,
  mpi.categoria,
  mpi.intervalo_km,
  mpi.intervalo_dias,
  mpi.aplica_a,
  ll.fecha_realizado                                      AS ultimo_mantenimiento,
  ll.km_realizado                                         AS km_ultimo,
  CASE WHEN mpi.intervalo_km > 0 AND lk.lectura_kilometraje IS NOT NULL
    THEN COALESCE(ll.km_proximo, ll.km_realizado + mpi.intervalo_km) - lk.lectura_kilometraje
    ELSE NULL
  END                                                     AS km_restantes,
  CASE WHEN mpi.intervalo_dias > 0
    THEN ( (ll.fecha_realizado + (mpi.intervalo_dias || ' days')::INTERVAL)::DATE
           - CURRENT_DATE )::INTEGER
    ELSE NULL
  END                                                     AS dias_restantes,
  CASE
    WHEN mpi.intervalo_km > 0 AND lk.lectura_kilometraje IS NOT NULL THEN
      CASE
        WHEN COALESCE(ll.km_proximo, ll.km_realizado + mpi.intervalo_km) - lk.lectura_kilometraje
             < mpi.alerta_roja_km    THEN 'ROJA'
        WHEN COALESCE(ll.km_proximo, ll.km_realizado + mpi.intervalo_km) - lk.lectura_kilometraje
             < mpi.alerta_naranja_km THEN 'NARANJA'
        ELSE 'OK'
      END
    WHEN mpi.intervalo_dias > 0 THEN
      CASE
        WHEN ( (ll.fecha_realizado + (mpi.intervalo_dias || ' days')::INTERVAL)::DATE
               - CURRENT_DATE )::INTEGER < mpi.alerta_roja_dias    THEN 'ROJA'
        WHEN ( (ll.fecha_realizado + (mpi.intervalo_dias || ' days')::INTERVAL)::DATE
               - CURRENT_DATE )::INTEGER < mpi.alerta_naranja_dias THEN 'NARANJA'
        ELSE 'OK'
      END
    ELSE 'OK'
  END                                                     AS nivel_alerta,
  -- Columna nueva al final: CREATE OR REPLACE VIEW no permite reordenar las existentes.
  CASE WHEN mpi.intervalo_km > 0
    THEN COALESCE(ll.km_proximo, ll.km_realizado + mpi.intervalo_km)
  END                                                     AS km_proximo
FROM vehicles v
LEFT JOIN latest_km lk ON lk.vehicle_id = v.id
JOIN maintenance_plan_items mpi
  ON  mpi.activo = TRUE
  AND (mpi.aplica_a = 'TODOS'
       OR mpi.aplica_a = v.centro_operativo::text
       OR mpi.aplica_a = v.placa)
JOIN latest_log ll
  ON  ll.vehicle_id   = v.id
  AND ll.plan_item_id = mpi.id;
