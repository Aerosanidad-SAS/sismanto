-- ============================================================
-- Migración 162: último estado del GPS (ProTrack365) por vehículo — issue #337 (GPS 1/3)
--
-- Una fila por vehículo con la última lectura: la reescribe cada pocos minutos /api/cron/leer-gps. Sin historial.
--
-- Columnas:
--   encendido      NULL = no se sabe. El campo de ignición de /api/track NO está verificado (issue #337); hasta
--                  entonces el cron no lo llena y la regla «encendido y detenido» no puede usarse.
--   leido_at       hora que reporta el GPS de la última posición.
--   consultado_at  última vez que ProTrack365 respondió bien para este vehículo. Si la API falla, no avanza: así un
--                  estado viejo se distingue de uno al día aunque `leido_at` sea reciente.
--   detenido_desde instante en que bajó de ~3 km/h; NULL si se mueve (lógica en src/lib/gps/estado.ts).
--
-- Seguridad: sin políticas de escritura; solo la escribe el servidor con la clave de servicio (que salta la RLS).
-- Leen ADMIN y, de su centro, REGULACION y COORDINACION (mismo criterio de `vehicles`: centro_de_flota_visible, 126).
--
-- DEPENDENCIA DE ORDEN: usa el número 162 porque 161 está tomado por #465 y #466 en ramas propias. Si el orden de
-- merge cambia, renumerar (el pipeline registra por nombre, no por número). Aditiva e idempotente.
-- Rollback: DROP TABLE vehicle_gps_estado;
-- ============================================================

CREATE TABLE IF NOT EXISTS vehicle_gps_estado (
  vehicle_id     UUID PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  encendido      BOOLEAN,
  velocidad_kmh  NUMERIC(6,1),
  lat            DOUBLE PRECISION NOT NULL,
  lng            DOUBLE PRECISION NOT NULL,
  leido_at       TIMESTAMPTZ,
  detenido_desde TIMESTAMPTZ,
  consultado_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE vehicle_gps_estado IS 'Último estado del GPS ProTrack365 por vehículo (issue #337). Lo escribe solo el cron del servidor.';
COMMENT ON COLUMN vehicle_gps_estado.encendido IS 'NULL = desconocido: el campo de ignición de ProTrack365 no está verificado.';

ALTER TABLE vehicle_gps_estado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vehicle_gps_estado FROM anon;

DROP POLICY IF EXISTS select_vehicle_gps_estado ON vehicle_gps_estado;
CREATE POLICY select_vehicle_gps_estado ON vehicle_gps_estado
  FOR SELECT TO authenticated
  USING (
    (SELECT get_user_role()) = 'ADMIN'
    OR (
      (SELECT get_user_role()) IN ('REGULACION', 'COORDINACION')
      AND EXISTS (
        SELECT 1 FROM vehicles v
        WHERE v.id = vehicle_gps_estado.vehicle_id AND centro_de_flota_visible(v.centro_operativo_id)
      )
    )
  );
