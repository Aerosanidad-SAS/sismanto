-- ============================================================
-- Migración 170: permisos por rol editables, que la base hace cumplir
--
-- GENERADA por scripts/permisos/generar-170.mjs a partir de las reglas vigentes hasta la 169: no editar a mano.
-- La reversa probada está en scripts/permisos/reversa-170.sql.
--
-- Qué cambia: cada condición de rol escrita en una regla de acceso (`get_user_role() = ANY (...)`) pasa a ser
-- `(SELECT tiene_permiso('modulo.accion'))`, y el permiso se siembra en los mismos roles que hoy cumplen la condición.
-- El resto de la regla (dueño del registro, centro, estado) queda igual. Al aplicarla, nadie gana ni pierde acceso:
-- scripts/permisos/verificar-170.mjs lo comprueba con lecturas y escrituras por rol antes y después.
--
-- Tablas nuevas:
--   permisos      el catálogo: código, módulo, acción, descripción y si toca datos de pacientes. Solo lo cambian las
--                 migraciones.
--   rol_permisos  qué permisos tiene cada rol. Lo cambia quien tenga usuarios.gestionar_permisos, con estas reglas
--                 (trigger, no solo la pantalla): nadie cambia los permisos de su propio rol; nadie otorga un permiso que
--                 no tiene; ADMIN no pierde usuarios.gestionar_permisos. Cada cambio queda en la bitácora.
--   roles         se pueden crear y eliminar roles; los 13 de hoy quedan marcados es_sistema (el código los nombra) y
--                 no se eliminan ni cambian de código. Un rol con usuarios no se elimina (la llave foránea lo impide).
--
-- tiene_permiso(codigo) devuelve NULL si quien llama no tiene un perfil activo, igual que get_user_role(): así una
-- condición negada (NOT ...) se comporta exactamente como antes. Se usa como (SELECT tiene_permiso('x')) para que
-- Postgres la evalúe una vez por consulta y no por fila.
--
-- Quién puede qué:
--   permisos      leer: cualquier usuario autenticado. Escribir: nadie (solo migraciones).
--   rol_permisos  leer: los de su propio rol, o todo con usuarios.gestionar_permisos. Otorgar o quitar: con
--                 usuarios.gestionar_permisos y las reglas del trigger.
--   roles         crear, cambiar y eliminar: con usuarios.gestionar_permisos y las reglas del trigger.
-- ============================================================

DO $$
DECLARE faltan text;
BEGIN
  SELECT string_agg(c, ', ') INTO faltan FROM unnest(ARRAY['ADMIN','AEROPUERTO','ANALISTA','AUXILIAR_ENFERMERIA',
    'COORDINACION','FARMACIA','GERENCIAL','MANTENIMIENTO','MEDICO','OVEM','REGULACION','TECNICO','VISTA']) c
  WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.codigo = c);
  IF faltan IS NOT NULL THEN RAISE EXCEPTION 'Migración 170: faltan roles en la base: %', faltan; END IF;
END $$;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS es_sistema BOOLEAN NOT NULL DEFAULT false;
UPDATE roles SET es_sistema = true WHERE codigo IN ('ADMIN','AEROPUERTO','ANALISTA','AUXILIAR_ENFERMERIA','COORDINACION',
  'FARMACIA','GERENCIAL','MANTENIMIENTO','MEDICO','OVEM','REGULACION','TECNICO','VISTA');
DO $$ BEGIN
  ALTER TABLE roles ADD CONSTRAINT roles_codigo_formato CHECK (codigo ~ '^[A-Z][A-Z0-9_]{1,49}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS permisos (
  codigo          TEXT PRIMARY KEY CHECK (codigo ~ '^[a-z_]+(\.[a-z0-9_]+)+$'),
  modulo          TEXT NOT NULL,
  accion          TEXT NOT NULL CHECK (accion IN ('ver','crear','editar','eliminar','gestionar','especial')),
  descripcion     TEXT NOT NULL,
  datos_pacientes BOOLEAN NOT NULL DEFAULT false,
  orden           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rol_permisos (
  role_id        INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permiso_codigo TEXT NOT NULL REFERENCES permisos(codigo) ON DELETE CASCADE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by     UUID DEFAULT auth.uid(),
  PRIMARY KEY (role_id, permiso_codigo)
);

CREATE OR REPLACE FUNCTION tiene_permiso(p_codigo TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN m.role_id IS NULL THEN NULL
              ELSE EXISTS (SELECT 1 FROM rol_permisos rp WHERE rp.role_id = m.role_id AND rp.permiso_codigo = p_codigo) END
  FROM (SELECT (SELECT up.role_id FROM user_profiles up
                WHERE up.user_id = auth.uid() AND up.activo = true LIMIT 1) AS role_id) m;
$$;

-- Lo que puede hacer quien llama, para el menú y el servidor (una sola consulta por pedido).
CREATE OR REPLACE FUNCTION mis_permisos()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(rp.permiso_codigo ORDER BY rp.permiso_codigo), '{}')
  FROM user_profiles up JOIN rol_permisos rp ON rp.role_id = up.role_id
  WHERE up.user_id = auth.uid() AND up.activo = true;
$$;

INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden) VALUES
--@@PERMISOS@@
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, accion = EXCLUDED.accion, descripcion = EXCLUDED.descripcion,
  datos_pacientes = EXCLUDED.datos_pacientes, orden = EXCLUDED.orden;

INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
--@@ROL_PERMISOS@@
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

-- ── Reglas de acceso: las mismas de hoy, con el permiso en lugar del nombre del rol ──────────────────────────────

--@@POLITICAS@@

-- ── Funciones que traían roles escritos (scripts/permisos/funciones-170.mjs explica cada cambio) ────────────────

--@@FUNCIONES@@

-- ── Reglas de las tablas nuevas y de roles ──────────────────────────────────────────────────────────────────────

ALTER TABLE permisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE rol_permisos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS permisos_select ON permisos;
CREATE POLICY permisos_select ON permisos FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS rol_permisos_select ON rol_permisos;
CREATE POLICY rol_permisos_select ON rol_permisos FOR SELECT TO authenticated USING (
  role_id = (SELECT up.role_id FROM user_profiles up WHERE up.user_id = (SELECT auth.uid()) AND up.activo LIMIT 1)
  OR (SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS rol_permisos_insert ON rol_permisos;
CREATE POLICY rol_permisos_insert ON rol_permisos FOR INSERT TO authenticated
  WITH CHECK ((SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS rol_permisos_delete ON rol_permisos;
CREATE POLICY rol_permisos_delete ON rol_permisos FOR DELETE TO authenticated
  USING ((SELECT tiene_permiso('usuarios.gestionar_permisos')));

DROP POLICY IF EXISTS roles_insert ON roles;
CREATE POLICY roles_insert ON roles FOR INSERT TO authenticated WITH CHECK ((SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS roles_update ON roles;
CREATE POLICY roles_update ON roles FOR UPDATE TO authenticated
  USING ((SELECT tiene_permiso('usuarios.gestionar_permisos'))) WITH CHECK ((SELECT tiene_permiso('usuarios.gestionar_permisos')));
DROP POLICY IF EXISTS roles_delete ON roles;
CREATE POLICY roles_delete ON roles FOR DELETE TO authenticated USING ((SELECT tiene_permiso('usuarios.gestionar_permisos')));

-- ── Reglas que la pantalla no puede saltarse ────────────────────────────────────────────────────────────────────
-- Sin usuario (migraciones, tareas del servidor con la llave de servicio) no aplican: la acción del servidor que cambia
-- permisos debe usar el cliente del usuario, no el de servicio.

CREATE OR REPLACE FUNCTION permisos_auditar(p_accion TEXT, p_entidad TEXT, p_id TEXT, p_detalle TEXT)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO audit_log (user_id, user_label, role, action, entity, entity_id, detail)
  SELECT auth.uid(), COALESCE((SELECT left(nombre_completo, 150) FROM user_profiles WHERE user_id = auth.uid() LIMIT 1), ''),
         COALESCE(get_user_role(), ''), p_accion, p_entidad, left(p_id, 100), left(p_detalle, 500);
$$;

CREATE OR REPLACE FUNCTION rol_permisos_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fila rol_permisos := COALESCE(NEW, OLD);
  v_rol_codigo TEXT := (SELECT codigo FROM roles WHERE id = v_fila.role_id);
BEGIN
  IF TG_OP = 'DELETE' AND OLD.permiso_codigo = 'usuarios.gestionar_permisos' AND v_rol_codigo = 'ADMIN'
     AND EXISTS (SELECT 1 FROM roles WHERE id = OLD.role_id) THEN
    RAISE EXCEPTION 'El rol ADMIN no puede perder el permiso de gestionar permisos';
  END IF;
  IF auth.uid() IS NOT NULL THEN
    IF v_fila.role_id = (SELECT role_id FROM user_profiles WHERE user_id = auth.uid() AND activo LIMIT 1) THEN
      RAISE EXCEPTION 'No puedes cambiar los permisos de tu propio rol';
    END IF;
    IF TG_OP = 'INSERT' AND NOT COALESCE(tiene_permiso(NEW.permiso_codigo), false) THEN
      RAISE EXCEPTION 'No puedes otorgar un permiso que tú no tienes: %', NEW.permiso_codigo;
    END IF;
  END IF;
  RETURN v_fila;
END $$;

CREATE OR REPLACE FUNCTION rol_permisos_bitacora()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_fila rol_permisos := COALESCE(NEW, OLD);
BEGIN
  PERFORM permisos_auditar(CASE TG_OP WHEN 'INSERT' THEN 'INSERTAR' ELSE 'ELIMINAR' END, 'rol_permisos',
    COALESCE((SELECT codigo FROM roles WHERE id = v_fila.role_id), v_fila.role_id::text),
    CASE TG_OP WHEN 'INSERT' THEN 'Otorga ' ELSE 'Quita ' END || v_fila.permiso_codigo);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION roles_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.es_sistema THEN RAISE EXCEPTION 'El rol % es del sistema y no se puede eliminar', OLD.codigo; END IF;
    IF auth.uid() IS NOT NULL AND OLD.id = (SELECT role_id FROM user_profiles WHERE user_id = auth.uid() AND activo LIMIT 1) THEN
      RAISE EXCEPTION 'No puedes eliminar tu propio rol';
    END IF;
    IF EXISTS (SELECT 1 FROM user_profiles WHERE role_id = OLD.id) THEN
      RAISE EXCEPTION 'El rol % tiene usuarios: pásalos a otro rol antes de eliminarlo', OLD.codigo;
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.es_sistema AND (NEW.codigo IS DISTINCT FROM OLD.codigo OR NOT NEW.es_sistema) THEN
    RAISE EXCEPTION 'El rol % es del sistema: no cambia de código', OLD.codigo;
  END IF;
  IF auth.uid() IS NOT NULL AND NEW.es_sistema AND (TG_OP = 'INSERT' OR NOT OLD.es_sistema) THEN
    RAISE EXCEPTION 'Solo una migración marca un rol como del sistema';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION roles_bitacora()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM permisos_auditar(CASE TG_OP WHEN 'INSERT' THEN 'INSERTAR' WHEN 'UPDATE' THEN 'MODIFICAR' ELSE 'ELIMINAR' END, 'roles',
    COALESCE(NEW.codigo, OLD.codigo),
    CASE TG_OP WHEN 'UPDATE' THEN 'Rol: ' || OLD.nombre || ' → ' || NEW.nombre ELSE 'Rol: ' || COALESCE(NEW.nombre, OLD.nombre) END);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION user_profiles_bitacora_rol()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM permisos_auditar('MODIFICAR', 'user_profiles', NEW.user_id::text,
    'Cambio de rol: ' || COALESCE((SELECT codigo FROM roles WHERE id = OLD.role_id), '?') || ' → ' ||
    COALESCE((SELECT codigo FROM roles WHERE id = NEW.role_id), '?'));
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_rol_permisos_guardia ON rol_permisos;
CREATE TRIGGER trg_rol_permisos_guardia BEFORE INSERT OR DELETE ON rol_permisos FOR EACH ROW EXECUTE FUNCTION rol_permisos_guardia();
DROP TRIGGER IF EXISTS trg_rol_permisos_bitacora ON rol_permisos;
CREATE TRIGGER trg_rol_permisos_bitacora AFTER INSERT OR DELETE ON rol_permisos FOR EACH ROW
  WHEN (auth.uid() IS NOT NULL) EXECUTE FUNCTION rol_permisos_bitacora();
DROP TRIGGER IF EXISTS trg_roles_guardia ON roles;
CREATE TRIGGER trg_roles_guardia BEFORE INSERT OR UPDATE OR DELETE ON roles FOR EACH ROW EXECUTE FUNCTION roles_guardia();
DROP TRIGGER IF EXISTS trg_roles_bitacora ON roles;
CREATE TRIGGER trg_roles_bitacora AFTER INSERT OR UPDATE OR DELETE ON roles FOR EACH ROW
  WHEN (auth.uid() IS NOT NULL) EXECUTE FUNCTION roles_bitacora();
DROP TRIGGER IF EXISTS trg_user_profiles_bitacora_rol ON user_profiles;
CREATE TRIGGER trg_user_profiles_bitacora_rol AFTER UPDATE OF role_id ON user_profiles FOR EACH ROW
  WHEN (OLD.role_id IS DISTINCT FROM NEW.role_id) EXECUTE FUNCTION user_profiles_bitacora_rol();

REVOKE ALL ON FUNCTION permisos_auditar(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
