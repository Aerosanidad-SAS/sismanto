-- 160: Médico y auxiliar en Servicios (decisión de Daniel, 2026-12-09).
-- 1) Cada usuario lee su propio centro. Antes MEDICO, AUXILIAR_ENFERMERIA y COORDINACION no podían leer
--    operational_centers: el perfil llegaba sin centro y la pantalla de Servicios les mostraba las dos ciudades.
-- 2) Médico y auxiliar ya no registran servicios: atienden los que les asignan. Crear queda en ADMIN, REGULACION y
--    ANALISTA (igual que ROLES_CREAN_SERVICIO en src/lib/auth-utils.ts). Editar los suyos no cambia.
-- Idempotente.

ALTER POLICY "select_operational_centers" ON operational_centers
  USING (
    (get_user_role())::text = ANY (ARRAY['ADMIN','ANALISTA','GERENCIAL','REGULACION']::text[])
    OR id = get_user_center()
  );

DROP POLICY IF EXISTS medical_services_insert ON medical_services;
CREATE POLICY medical_services_insert ON medical_services
  FOR INSERT TO authenticated
  WITH CHECK (
    get_user_role() IN ('ADMIN','REGULACION','ANALISTA')
    AND (
      get_user_role() <> 'REGULACION'
      OR servicio_visible_para_mi(operational_center_id, ciudad_registro)
    )
  );
