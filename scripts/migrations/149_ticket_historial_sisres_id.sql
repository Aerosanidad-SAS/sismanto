-- ============================================================
-- Migración 149: identidad de origen del historial de tickets (carga desde SISRES)
--
-- `tickets.sisres_id` ya existe (065, «lo llena la ETL»), pero `ticket_historial` no guarda el id de SISRES
-- (tickets_tecnologia_historial.id): al volver a correr la carga, cada evento se duplicaría y los indicadores de
-- soporte contarían de más. Mismo criterio que la 058: UNIQUE simple, varios NULL conviven (eventos creados en
-- SISMANTO) y habilita ON CONFLICT (sisres_id).
--
-- Aditiva e idempotente. Rollback: ALTER TABLE ticket_historial DROP COLUMN IF EXISTS sisres_id;
-- ============================================================

-- Si otra transacción retiene la tabla, falla a los 5 s (y se relanza) en vez de encolar las demás consultas.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE ticket_historial ADD COLUMN IF NOT EXISTS sisres_id INTEGER UNIQUE;

COMMENT ON COLUMN ticket_historial.sisres_id IS 'tickets_tecnologia_historial.id de SISRES (NULL si el evento se creó en SISMANTO)';

COMMIT;
