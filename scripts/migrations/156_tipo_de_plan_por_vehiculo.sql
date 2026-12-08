-- 156: qué tarea del plan le toca a cada vehículo, definido en un solo sitio (vista vehicle_plan_items).
--   vehicles.tipo_plan: KM (plan general), TIEMPO (plan por días, el de Airplan) o SIN_SEGUIMIENTO (gerencia).
--   maintenance_plan_items.requiere: motor que exige la tarea (NULL = cualquiera).
-- La leen la vista de alertas, la ficha del vehículo y scripts/vincular-historial-al-plan.mjs. No borra historial.

ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS tipo_plan TEXT NOT NULL DEFAULT 'KM'
  CHECK (tipo_plan IN ('KM', 'TIEMPO', 'SIN_SEGUIMIENTO'));

ALTER TABLE maintenance_plan_items ADD COLUMN IF NOT EXISTS requiere TEXT
  CHECK (requiere IN ('COMBUSTION', 'DIESEL', 'ELECTRICO'));

UPDATE maintenance_plan_items SET requiere = 'DIESEL' WHERE aplica_a = 'TODOS' AND descripcion IN (
  'Inspección de agua en separador de combustible',
  'Regeneración forzada DPF y Bujías Incandescentes',
  'Laboratorio de Inyectores y Common Rail',
  'Drenaje de filtro separador y ajuste de AdBlue'
);

UPDATE maintenance_plan_items SET requiere = 'COMBUSTION' WHERE aplica_a = 'TODOS' AND descripcion IN (
  'Inspección de Turbo (mangueras y estanqueidad)',
  'Limpieza de Válvula EGR y Sensores MAF/MAP',
  'Mantenimiento Tanque de Combustible (Lavado)',
  'Mantenimiento de Alternador y Motor de Arranque',
  'Inspección de sistema de escape y sujeciones',
  'Cambio Kit Filtros (Aire, Combustible, Aceite)',
  'Cambio de Aceite de Motor (Sintético)',
  'Análisis de muestra de aceite (Opcional/Control)',
  'Kit Distribución + Bomba de Agua + Termostato',
  'Revisión de compresión y estado interno de motor',
  'Cambio Kit de Embrague (Clutch completo)',
  'Cambio Aceite de Caja, Diferencial y Transfer' -- en los eléctricos lo reemplaza el aceite del reductor
);

-- Tareas propias de los eléctricos. Intervalos PROVISIONALES: ajustarlos con el programa del fabricante.
INSERT INTO maintenance_plan_items
  (descripcion, categoria, intervalo_km, intervalo_dias, aplica_a, requiere,
   alerta_naranja_km, alerta_roja_km, alerta_naranja_dias, alerta_roja_dias)
SELECT n.descripcion, n.categoria, n.km, 0, 'TODOS', 'ELECTRICO', n.naranja, n.roja, 0, 0
FROM (VALUES
  ('Inspección de batería de alta tensión y su cableado',     'Eléctrico',     10000,  500,  200),
  ('Inspección de puerto y cable de carga',                   'Eléctrico',     10000,  500,  200),
  ('Inspección de refrigeración de batería y motor eléctrico', 'Refrigeración', 20000,  500,  200),
  ('Cambio de aceite del reductor',                           'Transmisión',   40000,  500,  200)
) AS n(descripcion, categoria, km, naranja, roja)
WHERE NOT EXISTS (SELECT 1 FROM maintenance_plan_items p WHERE p.descripcion = n.descripcion);

UPDATE vehicles SET tipo_plan = 'TIEMPO' WHERE centro_operativo::text = 'AIRPLAN' OR placa = 'KIF071';
UPDATE vehicles SET tipo_plan = 'SIN_SEGUIMIENTO' WHERE placa IN ('JZO514', 'LSN367');

CREATE OR REPLACE VIEW vehicle_plan_items
WITH (security_invoker = true) AS
SELECT v.id AS vehicle_id, p.id AS plan_item_id
FROM vehicles v
CROSS JOIN LATERAL (SELECT lower(COALESCE(NULLIF(v.tipo_combustible, ''), v.combustible, '')) AS fuel) f
JOIN maintenance_plan_items p
  ON  p.activo
  AND v.tipo_plan <> 'SIN_SEGUIMIENTO'
  AND (p.aplica_a = v.placa
       OR p.aplica_a = v.centro_operativo::text
       -- De lo general, a un vehículo por tiempo solo le tocan las tareas por días.
       OR (p.aplica_a = 'TODOS' AND (v.tipo_plan = 'KM' OR p.intervalo_dias > 0))
       -- El plan por tiempo es el de Airplan, aunque el vehículo sea de otro centro.
       OR (p.aplica_a = 'AIRPLAN' AND v.tipo_plan = 'TIEMPO'))
  -- Combustible desconocido: la tarea aplica (mejor un aviso de más que uno de menos).
  AND (p.requiere IS NULL
       OR (p.requiere = 'COMBUSTION' AND f.fuel !~ '^el[eé]ctric')
       OR (p.requiere = 'DIESEL'     AND (f.fuel = '' OR f.fuel ~ '^di[eé]sel'))
       OR (p.requiere = 'ELECTRICO'  AND f.fuel ~ '^el[eé]ctric'));

REVOKE ALL ON vehicle_plan_items FROM anon;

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
JOIN vehicle_plan_items vpi ON vpi.vehicle_id = v.id
JOIN maintenance_plan_items mpi ON mpi.id = vpi.plan_item_id
JOIN latest_log ll
  ON  ll.vehicle_id   = v.id
  AND ll.plan_item_id = mpi.id;
