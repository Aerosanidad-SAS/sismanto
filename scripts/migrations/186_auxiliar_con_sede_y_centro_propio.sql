-- ============================================================
-- Migración 186: auxiliar de CRA que también atiende en aeropuerto, y centros sin ciudad (decisiones de David, 30/12/2026)
--
--   1. Cargo 13 de SISRES = auxiliar de CRA + auxiliar de aeropuerto. No hace falta otro rol: un AUXILIAR_ENFERMERIA con
--      sede de aeropuerto (user_profiles.aeropuerto_sede, solo la pone un administrador) suma los permisos de
--      AUXILIAR_AEROPUERTO. Sin sede, el auxiliar queda exactamente igual.
--   2. Quien tiene un centro que no es CRA (ADO, AIRPLAN, CTG) ve solo los servicios de su centro. La 127 le mostraba además
--      todos los que no tienen centro, que son de Bogotá y Medellín.
--
-- No cambia datos. Idempotente. Rollback: recrear tiene_permiso y mis_permisos (170) y prefijo_ciudad_de_mi_centro (127).
-- ============================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.mis_roles_de_permisos()
RETURNS SETOF integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT up.role_id::int FROM user_profiles up WHERE up.user_id = auth.uid() AND up.activo = true
  UNION
  SELECT extra.id::int
    FROM user_profiles up
    JOIN roles r ON r.id = up.role_id AND r.codigo = 'AUXILIAR_ENFERMERIA'
    JOIN roles extra ON extra.codigo = 'AUXILIAR_AEROPUERTO'
   WHERE up.user_id = auth.uid() AND up.activo = true AND up.aeropuerto_sede IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.mis_roles_de_permisos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mis_roles_de_permisos() TO authenticated, service_role;

-- Sin perfil activo devuelve NULL, como antes.
CREATE OR REPLACE FUNCTION public.tiene_permiso(p_codigo text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN count(*) = 0 THEN NULL
              ELSE EXISTS (SELECT 1 FROM rol_permisos rp
                            WHERE rp.permiso_codigo = p_codigo AND rp.role_id IN (SELECT mis_roles_de_permisos())) END
  FROM mis_roles_de_permisos();
$$;

CREATE OR REPLACE FUNCTION public.mis_permisos()
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(DISTINCT rp.permiso_codigo ORDER BY rp.permiso_codigo), '{}')
  FROM rol_permisos rp WHERE rp.role_id IN (SELECT mis_roles_de_permisos());
$$;

-- «sin ciudad» no coincide con ninguna ciudad de registro. Sin centro sigue sin fila (NULL).
CREATE OR REPLACE FUNCTION public.prefijo_ciudad_de_mi_centro()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE oc.codigo
           WHEN 'CRA_BOGOTA'   THEN 'bogot'
           WHEN 'CRA_MEDELLIN' THEN 'medell'
           ELSE '«sin ciudad»'
         END
  FROM operational_centers oc
  WHERE oc.id = get_user_center();
$$;

COMMIT;
