-- ============================================================
-- Migración 150: registro o tarjeta profesional del usuario
--
-- SISRES guarda en `usuarios.registro` el registro o tarjeta profesional (VARCHAR(15)). La 133 llevó a
-- `user_profile_extra` el resto de los datos personales, pero no este. Lo llena scripts/etl-perfiles-extra.ts.
-- La tabla ya tiene RLS (133): solo el propio usuario y ADMIN.
--
-- Aditiva e idempotente. Rollback: ALTER TABLE public.user_profile_extra DROP COLUMN IF EXISTS registro_profesional;
-- ============================================================

-- Si otra transacción retiene la tabla, falla a los 5 s (y se relanza) en vez de encolar las demás consultas.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.user_profile_extra ADD COLUMN IF NOT EXISTS registro_profesional VARCHAR(15);

COMMENT ON COLUMN public.user_profile_extra.registro_profesional IS 'Registro o tarjeta profesional (usuarios.registro de SISRES)';

COMMIT;
