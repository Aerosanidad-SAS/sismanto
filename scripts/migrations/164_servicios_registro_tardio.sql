-- ============================================================
-- Migración 164: registro tardío de servicios y fecha real del servicio
--
-- Cuando se cae la luz o internet, Regulación anota el servicio en otro lado y lo registra en SISMANTO horas después. Hoy eso no
-- queda marcado, no tiene motivo y los informes lo cuentan en la fecha en que se digitó (fecha_hora_registro = NOW()), no en la
-- fecha en que se prestó.
--
--   · medical_services.registro_tardio: true cuando al crear el servicio sus horas reales ya habían pasado (lo decide la acción
--     del servidor con src/lib/registro-tardio.ts; umbral documentado allí). Servicios existentes: false.
--   · medical_services.motivo_registro_tardio: obligatorio (5 a 200 caracteres) cuando registro_tardio = true. También queda en
--     la auditoría (acción INSERTAR, módulo servicios).
--   · medical_services.fecha_servicio: columna GENERADA = la hora real del servicio: programación, o el primer paso marcado, o en
--     último caso la hora de registro. Los informes (estadísticas y resumen de Coordinación) filtran por ella.
--       - GENERATED ... STORED: Postgres la calcula en cada INSERT/UPDATE sin trigger ni acción que la mantenga, y al agregarla
--         reescribe la tabla (~41.500 filas, segundos) SIN disparar triggers de fila: no pasa por el candado ni la auditoría de la
--         055, así que no genera 41.500 registros de auditoría como lo haría un UPDATE de relleno.
--       - Toma ACCESS EXCLUSIVE sobre medical_services mientras reescribe. Aplicar fuera de hora pico.
--
-- Aditiva: no borra nada ni cambia tipos. No necesita RLS nueva (columnas de una tabla que ya la tiene).
--
-- Rollback: DROP INDEX IF EXISTS idx_medical_services_fecha_servicio;
-- ALTER TABLE medical_services DROP CONSTRAINT IF EXISTS medical_services_registro_tardio_motivo_chk,
--   DROP COLUMN IF EXISTS fecha_servicio, DROP COLUMN IF EXISTS motivo_registro_tardio, DROP COLUMN IF EXISTS registro_tardio;
-- ============================================================

ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS registro_tardio BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS motivo_registro_tardio TEXT;

ALTER TABLE medical_services DROP CONSTRAINT IF EXISTS medical_services_registro_tardio_motivo_chk;
ALTER TABLE medical_services ADD CONSTRAINT medical_services_registro_tardio_motivo_chk CHECK (
  (motivo_registro_tardio IS NULL OR char_length(btrim(motivo_registro_tardio)) BETWEEN 5 AND 200)
  AND (NOT registro_tardio OR motivo_registro_tardio IS NOT NULL)
);

ALTER TABLE medical_services ADD COLUMN IF NOT EXISTS fecha_servicio TIMESTAMPTZ
  GENERATED ALWAYS AS (
    COALESCE(fecha_hora_programacion, fecha_hora_inicio_desplazamiento, fecha_hora_llegada_origen, fecha_hora_registro)
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_medical_services_fecha_servicio ON medical_services (fecha_servicio);
