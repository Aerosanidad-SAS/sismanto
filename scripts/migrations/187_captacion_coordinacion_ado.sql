-- ============================================================
-- Migración 187: Coordinación de ADO ve solo las captaciones de sus aeropuertos (decisión de David, 30/12/2026)
--
-- ADO = Aeropuertos de Oriente: Bucaramanga, Cúcuta, Barrancabermeja, Santa Marta, Valledupar y Riohacha. Además ve lo que
-- registre la propia persona. Los demás centros y roles quedan igual. No cambia datos. Idempotente.
-- Rollback: DROP POLICY captacion_centro_ado en las dos tablas y DROP FUNCTION mis_aeropuertos_de_coordinacion().
-- ============================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

-- NULL = sin límite.
CREATE OR REPLACE FUNCTION public.mis_aeropuertos_de_coordinacion()
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT (SELECT array_agg(a.nombre::text) FROM sispro_aeropuertos_atencion a
           WHERE a.oaci IN ('SKBG', 'SKCC', 'SKEJ', 'SKSM', 'SKVP', 'SKRH'))
    FROM user_profiles up
    JOIN roles r ON r.id = up.role_id AND r.codigo = 'COORDINACION'
    JOIN operational_centers oc ON oc.id = up.operational_center_id AND oc.codigo = 'ADO'
   WHERE up.user_id = auth.uid() AND up.activo = true;
$$;
REVOKE ALL ON FUNCTION public.mis_aeropuertos_de_coordinacion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mis_aeropuertos_de_coordinacion() TO authenticated, service_role;

DROP POLICY IF EXISTS captacion_centro_ado ON captaciones_aeroportuarias;
CREATE POLICY captacion_centro_ado ON captaciones_aeroportuarias AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT mis_aeropuertos_de_coordinacion()) IS NULL
         OR aeropuerto_atencion = ANY ((SELECT mis_aeropuertos_de_coordinacion())::text[])
         OR registrado_por_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS captacion_centro_ado ON captacion_procedimientos;
CREATE POLICY captacion_centro_ado ON captacion_procedimientos AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT mis_aeropuertos_de_coordinacion()) IS NULL
         OR aeropuerto_atencion = ANY ((SELECT mis_aeropuertos_de_coordinacion())::text[])
         OR registrado_por_id = (SELECT auth.uid()));

COMMIT;
