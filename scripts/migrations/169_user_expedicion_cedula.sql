-- ============================================================
-- Migración 169: departamento y ciudad de expedición de la cédula del usuario
--
-- Distintos de la ciudad donde trabaja (`user_profiles.ciudad`, origen por defecto de los servicios) y del departamento
-- de SISRES (`user_profile_extra.departamento`). Se eligen de la lista DIVIPOLA (src/lib/colombia-geo.ts) y se guarda el
-- nombre oficial, igual que en pacientes y servicios. La tabla ya tiene RLS (133): solo el propio usuario y ADMIN.
--
-- Aditiva e idempotente. Rollback:
--   ALTER TABLE public.user_profile_extra DROP COLUMN IF EXISTS departamento_expedicion, DROP COLUMN IF EXISTS ciudad_expedicion;
-- ============================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.user_profile_extra
  ADD COLUMN IF NOT EXISTS departamento_expedicion VARCHAR(100),
  ADD COLUMN IF NOT EXISTS ciudad_expedicion VARCHAR(100);

COMMENT ON COLUMN public.user_profile_extra.departamento_expedicion IS 'Departamento de expedición de la cédula (DIVIPOLA, nombre oficial)';
COMMENT ON COLUMN public.user_profile_extra.ciudad_expedicion IS 'Municipio de expedición de la cédula (DIVIPOLA, nombre oficial)';

COMMIT;
