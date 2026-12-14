-- ============================================================
-- Migración 154: número de orden original de las actas de entrega de SISRES
--
-- Decisión D-F3 del dueño (plan de migración de datos): aprobada el 2026-12-01.
--
-- `ti_acta_entrega.numero_orden` se genera del id (migración 070), así que el consecutivo que ya está impreso en el
-- acta de SISRES se perdería. Se guarda aparte; lo llena scripts/etl-formatos.ts --numero-orden-sisres.
--
-- Aditiva e idempotente. Rollback: ALTER TABLE ti_acta_entrega DROP COLUMN IF EXISTS numero_orden_sisres;
-- ============================================================

-- Si otra transacción retiene la tabla, falla a los 5 s (y se relanza) en vez de encolar las demás consultas.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE ti_acta_entrega ADD COLUMN IF NOT EXISTS numero_orden_sisres VARCHAR(20);

COMMENT ON COLUMN ti_acta_entrega.numero_orden_sisres IS 'Número de orden que tenía el acta en SISRES';

COMMIT;
