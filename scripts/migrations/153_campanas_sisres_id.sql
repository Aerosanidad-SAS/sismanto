-- ============================================================
-- Migración 153: identidad de origen de las campañas de WhatsApp (historial de SISRES)
--
-- Decisión D-W1 del dueño (plan de migración de datos): aprobada el 2026-12-01.
--
-- `campana.id` y `campana_destinatario.id` de SISRES, para cargar el historial con scripts/etl-formatos.ts
-- --campanas sin duplicar. Mismo criterio que la 058: UNIQUE simple, varios NULL conviven.
--
-- Aditiva e idempotente. Rollback:
--   ALTER TABLE wa_campaigns DROP COLUMN IF EXISTS sisres_id;
--   ALTER TABLE wa_campaign_recipients DROP COLUMN IF EXISTS sisres_id;
-- ============================================================

-- Si otra transacción retiene la tabla, falla a los 5 s (y se relanza) en vez de encolar las demás consultas.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS sisres_id INTEGER UNIQUE;
ALTER TABLE wa_campaign_recipients ADD COLUMN IF NOT EXISTS sisres_id INTEGER UNIQUE;

COMMENT ON COLUMN wa_campaigns.sisres_id IS 'campana.id de SISRES (NULL si la campaña se creó en SISMANTO)';
COMMENT ON COLUMN wa_campaign_recipients.sisres_id IS 'campana_destinatario.id de SISRES (NULL si se creó en SISMANTO)';

COMMIT;
