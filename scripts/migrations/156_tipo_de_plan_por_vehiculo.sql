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
  -- Estas las reemplaza el cronograma propio de los eléctricos (más abajo).
  'Cambio Aceite de Caja, Diferencial y Transfer',
  'Limpieza de bornes de batería y revisión de carga',
  'Alineación, balanceo y rotación de llantas',
  'Cambio de pastillas de frenos y ajuste de bandas',
  'Sustitución Líquido de Frenos y Refrigerante',
  'Revisión de soportes de motor y caja',
  'Limpieza y sondeo de Radiador e Intercooler'
);

-- Cronograma de los eléctricos (Changan), por kilómetros o por tiempo: lo que llegue primero.
INSERT INTO maintenance_plan_items
  (descripcion, categoria, intervalo_km, intervalo_dias, aplica_a, requiere,
   alerta_naranja_km, alerta_roja_km, alerta_naranja_dias, alerta_roja_dias)
SELECT n.descripcion, n.categoria, n.km, n.dias, 'TODOS', 'ELECTRICO', 500, 200, 30, 15
FROM (VALUES
  ('Revisión rápida: llantas, niveles, luces, limpiaparabrisas y bocina',      'Chasis',         5000,    0),
  ('Rotación, alineación y balanceo de llantas (eléctrico)',                   'Llantas',       10000,  180),
  ('Inspección de frenos: espesor de pastillas y discos',                      'Frenos',        10000,  180),
  ('Escáner de batería de alta tensión, inversor y motor (códigos, SOH, celdas)', 'Eléctrico',  10000,  180),
  ('Inspección de alto voltaje: arneses, conectores, aislamiento y puerto de carga', 'Eléctrico', 10000, 180),
  ('Batería de 12V: prueba de voltaje y limpieza de bornes',                   'Eléctrico',     10000,  180),
  ('Inspección de suspensión, rótulas, guardapolvos y dirección',              'Suspensión',    10000,  180),
  ('Cambio de filtro de cabina (aire acondicionado)',                          'Cabina',        20000,  365),
  ('Lubricación de bisagras y cerraduras, y sellos de puertas',                'Chasis',        20000,  365),
  ('Limpieza y engrase de mordazas, guías y pasadores de freno',               'Frenos',        20000,  365),
  ('Cambio de líquido de frenos DOT 4',                                        'Fluidos',       40000,  730),
  ('Inspección de soportes del motor eléctrico y reductor',                    'Motor',         40000,  730),
  ('Cambio de aceite del reductor',                                            'Transmisión',   40000,  730),
  ('Cambio de refrigerante de batería e inversor (específico para eléctricos)', 'Refrigeración', 60000, 1095)
) AS n(descripcion, categoria, km, dias)
WHERE NOT EXISTS (SELECT 1 FROM maintenance_plan_items p WHERE p.descripcion = n.descripcion);

-- Lo ya registrado a los eléctricos en las tareas generales se copia a su equivalente (el original no se toca).
INSERT INTO vehicle_maintenance_log
  (vehicle_id, plan_item_id, fecha_realizado, km_realizado, maintenance_record_id, notas)
SELECT l.vehicle_id, nuevo.id, l.fecha_realizado, l.km_realizado, l.maintenance_record_id,
       'Copiado de «' || viejo.descripcion || '» (migración 156)'
FROM vehicle_maintenance_log l
JOIN vehicles v ON v.id = l.vehicle_id
 AND lower(COALESCE(NULLIF(v.tipo_combustible, ''), v.combustible, '')) ~ '^el[eé]ctric'
JOIN maintenance_plan_items viejo ON viejo.id = l.plan_item_id
JOIN (VALUES
  ('Alineación, balanceo y rotación de llantas',       'Rotación, alineación y balanceo de llantas (eléctrico)'),
  ('Cambio de pastillas de frenos y ajuste de bandas', 'Inspección de frenos: espesor de pastillas y discos')
) AS m(antes, ahora) ON m.antes = viejo.descripcion
JOIN maintenance_plan_items nuevo ON nuevo.descripcion = m.ahora
WHERE NOT EXISTS (SELECT 1 FROM vehicle_maintenance_log x
  WHERE x.vehicle_id = l.vehicle_id AND x.plan_item_id = nuevo.id AND x.fecha_realizado = l.fecha_realizado);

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
           - (now() AT TIME ZONE 'America/Bogota')::date )::INTEGER
    ELSE NULL
  END                                                     AS dias_restantes,
  -- Gana lo más urgente entre km y tiempo. Una comparación con NULL es falsa: no cambia los ítems de una sola unidad.
  CASE
    WHEN (CASE WHEN mpi.intervalo_km > 0 THEN COALESCE(ll.km_proximo, ll.km_realizado + mpi.intervalo_km) - lk.lectura_kilometraje END) < mpi.alerta_roja_km
      OR (CASE WHEN mpi.intervalo_dias > 0 THEN ll.fecha_realizado + mpi.intervalo_dias - (now() AT TIME ZONE 'America/Bogota')::date END) < mpi.alerta_roja_dias    THEN 'ROJA'
    WHEN (CASE WHEN mpi.intervalo_km > 0 THEN COALESCE(ll.km_proximo, ll.km_realizado + mpi.intervalo_km) - lk.lectura_kilometraje END) < mpi.alerta_naranja_km
      OR (CASE WHEN mpi.intervalo_dias > 0 THEN ll.fecha_realizado + mpi.intervalo_dias - (now() AT TIME ZONE 'America/Bogota')::date END) < mpi.alerta_naranja_dias THEN 'NARANJA'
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

-- ─── Línea base de los eléctricos en operación (2026-12-08) ────────────────
-- Evita arrastrar como vencido lo que no tiene historial. El primer servicio de cada uno es completo: todas las
-- tareas del cronograma eléctrico vencen a la misma meta de km. Después rigen los intervalos normales.

-- Lecturas reportadas por los conductores. Si ya hay una igual o posterior, no se inserta.
INSERT INTO mileage_logs (vehicle_id, fecha, lectura_kilometraje)
SELECT v.id, n.fecha::date, n.km
FROM (VALUES ('JQS366', '2026-12-07', 89563), ('JQS528', '2026-12-08', 61071), ('JRN202', '2026-12-08', 75231))
  AS n(placa, fecha, km)
JOIN vehicles v ON v.placa = n.placa
WHERE NOT EXISTS (SELECT 1 FROM mileage_logs m
  WHERE m.vehicle_id = v.id AND (m.fecha >= n.fecha::date OR m.lectura_kilometraje >= n.km));

-- Esto sí se hizo: líquido de frenos de JQS528 en la revisión de 50.000 km.
INSERT INTO vehicle_maintenance_log (vehicle_id, plan_item_id, fecha_realizado, km_realizado, notas)
SELECT v.id, p.id, DATE '2025-10-07', 50000, 'Revisión de 50.000 km en Talleres Autorizados (líquido DOT3)'
FROM vehicles v
JOIN maintenance_plan_items p ON p.descripcion = 'Cambio de líquido de frenos DOT 4'
WHERE v.placa = 'JQS528'
  AND NOT EXISTS (SELECT 1 FROM vehicle_maintenance_log x WHERE x.vehicle_id = v.id AND x.plan_item_id = p.id);

INSERT INTO vehicle_maintenance_log (vehicle_id, plan_item_id, fecha_realizado, km_realizado, km_proximo, notas)
SELECT v.id, p.id, DATE '2026-12-08', n.km,
       CASE WHEN p.requiere = 'ELECTRICO' THEN n.meta END,
       'Línea base 2026-12-08: no es un mantenimiento realizado'
FROM (VALUES ('JQS366', 89563, 90000), ('JQS528', 61071, 62500), ('JRN202', 75231, 80000)) AS n(placa, km, meta)
JOIN vehicles v ON v.placa = n.placa
JOIN vehicle_plan_items x ON x.vehicle_id = v.id
JOIN maintenance_plan_items p ON p.id = x.plan_item_id AND p.intervalo_km > 0
WHERE NOT EXISTS (
  SELECT 1 FROM vehicle_maintenance_log l
  WHERE l.vehicle_id = v.id AND l.plan_item_id = p.id
    -- En el cronograma eléctrico la meta reemplaza lo copiado; en las demás tareas, un registro real se respeta.
    AND (p.requiere IS DISTINCT FROM 'ELECTRICO' OR l.fecha_realizado >= DATE '2026-12-08'
         OR (v.placa = 'JQS528' AND p.descripcion = 'Cambio de líquido de frenos DOT 4'))
);
