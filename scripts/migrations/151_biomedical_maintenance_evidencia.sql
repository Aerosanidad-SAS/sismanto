-- ============================================================
-- Migración 151: evidencia (PDF) de un mantenimiento biomédico
--
-- SISRES guarda en `mantenimiento.evidencia_pdf` el soporte del mantenimiento o la calibración que entrega un
-- proveedor externo. SISMANTO no tenía dónde ponerlo. La columna guarda la RUTA dentro del bucket privado
-- `equipos-documentos` (migración 099: PDF, JPG o PNG hasta 15 MB, con sus políticas); no se crea otro bucket.
-- La llena scripts/copiar-archivos-sisres.ts. Mostrarla en pantalla es un cambio aparte.
--
-- El índice único (parcial) impide que un mismo archivo quede en dos mantenimientos.
--
-- Aditiva e idempotente. Rollback:
--   DROP INDEX IF EXISTS uq_biomedical_maintenance_evidencia_ruta;
--   ALTER TABLE biomedical_maintenance DROP COLUMN IF EXISTS evidencia_ruta;
-- ============================================================

-- Si otra transacción retiene la tabla, falla a los 5 s (y se relanza) en vez de encolar las demás consultas.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE biomedical_maintenance ADD COLUMN IF NOT EXISTS evidencia_ruta TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_biomedical_maintenance_evidencia_ruta
  ON biomedical_maintenance (evidencia_ruta)
  WHERE evidencia_ruta IS NOT NULL;

COMMENT ON COLUMN biomedical_maintenance.evidencia_ruta IS 'Ruta en el bucket privado equipos-documentos (no URL pública)';

COMMIT;
