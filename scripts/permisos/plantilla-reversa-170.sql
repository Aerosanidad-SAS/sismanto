-- ============================================================
-- Reversa de la migración 170: vuelve las reglas de acceso y las funciones exactamente a como estaban en la 169 y
-- borra los permisos. GENERADA por scripts/permisos/generar-170.mjs. Probada por scripts/permisos/verificar-170.mjs.
--
-- No es una migración registrada: se corre a mano (psql -f) solo si hay que deshacer la 170, y después se borra la
-- fila '170_permisos_por_rol.sql' de schema_migrations. Los roles creados después de la 170 se pierden si tienen
-- usuarios: la reversa se detiene antes de borrar nada si hay alguno.
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM roles WHERE NOT es_sistema) THEN
    RAISE EXCEPTION 'Hay roles creados después de la 170: pasa sus usuarios a un rol del sistema y elimínalos primero';
  END IF;
END $$;

--@@POLITICAS@@

--@@FUNCIONES@@

DROP TRIGGER IF EXISTS trg_user_profiles_bitacora_rol ON user_profiles;
DROP TRIGGER IF EXISTS trg_roles_bitacora ON roles;
DROP TRIGGER IF EXISTS trg_roles_guardia ON roles;
DROP POLICY IF EXISTS roles_insert ON roles;
DROP POLICY IF EXISTS roles_update ON roles;
DROP POLICY IF EXISTS roles_delete ON roles;
DROP TABLE IF EXISTS rol_permisos;
DROP TABLE IF EXISTS permisos;
DROP FUNCTION IF EXISTS user_profiles_bitacora_rol();
DROP FUNCTION IF EXISTS roles_bitacora();
DROP FUNCTION IF EXISTS roles_guardia();
DROP FUNCTION IF EXISTS rol_permisos_bitacora();
DROP FUNCTION IF EXISTS rol_permisos_guardia();
DROP FUNCTION IF EXISTS permisos_auditar(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS mis_permisos();
DROP FUNCTION IF EXISTS tiene_permiso(TEXT);
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_codigo_formato;
ALTER TABLE roles DROP COLUMN IF EXISTS es_sistema;
