-- ============================================================
-- Migración 184: captación aeroportuaria con los cargos y los modos de SISRES (formulario combinado)
--
-- SISRES separa la captación en paciente y atención (partes 1 y 2) y cierre SISPRO (parte 3), y limita a los tres cargos
-- de aeropuerto por sede y por autor (includes/captacionAcceso.php). Aquí queda igual, y lo hace cumplir la base:
--
--   Rol nuevo              cargo   crear                              editar          cierre (parte 3)      procedimientos y emergencia
--   MEDICO_AEROPUERTO      10      completa con cierre, o solo        las suyas       cualquiera de su sede  de su sede, o suyas
--   AUXILIAR_AEROPUERTO    11      completa sin cierre, o solo        las suyas       no                     de su sede, o suyas
--   OVEM_AEROPUERTO        12      solo procedimiento o emergencia    las suyas       no                     de su sede, o suyas
--
--   · «Las suyas» se editan solo si son del aeropuerto de su sede (user_profiles.aeropuerto_sede). Sin sede no se edita ni se cierra.
--   · Los tres siguen siendo roles restringidos (076): fuera del soporte y de la captación no leen nada. El paciente se
--     busca por documento exacto con buscar_paciente_captacion().
--   · OVEM (cargo 7) también registra captaciones completas en SISRES: recibe los permisos de registrar.
--   · Los roles que ya usaban la captación conservan exactamente lo que podían hacer.
--   · El rol AEROPUERTO no cambia: queda para quien no tenga todavía uno de los tres nuevos.
--
-- Captación sin cierre: los campos de la parte 3 dejan de ser NOT NULL (o están todos, o falta el cierre completo).
-- No borra ni cambia datos. El código anterior sigue funcionando con esta migración aplicada.
-- Rollback: quitar los permisos nuevos de rol_permisos y restaurar las políticas de 080/144/170; los NOT NULL solo se pueden
-- volver a poner cuando no queden captaciones pendientes de cierre.
-- ============================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ─── 1. Roles y permisos ─────────────────────────────────────────────────────
INSERT INTO roles (codigo, nombre, descripcion, es_sistema) VALUES
  ('MEDICO_AEROPUERTO', 'Médico de aeropuerto', 'Captación completa con cierre SISPRO en su sede, y soporte técnico (cargo 10 de SISRES)', true),
  ('AUXILIAR_AEROPUERTO', 'Auxiliar de enfermería de aeropuerto', 'Captación sin el cierre SISPRO en su sede, y soporte técnico (cargo 11 de SISRES)', true),
  ('OVEM_AEROPUERTO', 'OVEM de aeropuerto', 'Solo procedimientos y emergencias de captación, y soporte técnico (cargo 12 de SISRES)', true)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden, tipo) VALUES
  ('captacion.crear.completa', 'captacion', 'crear', 'Registrar la captación completa (sin este permiso, solo procedimientos y emergencias)', true, 1190, 'accion'),
  ('captacion.crear.cierre', 'captacion', 'crear', 'Llenar el cierre SISPRO (parte 3) al registrar una captación', true, 1191, 'accion'),
  ('captacion.editar.propias', 'captacion', 'editar', 'Editar las captaciones y procedimientos que registró, si son de su sede', true, 1192, 'accion'),
  ('captacion.editar.cierre', 'captacion', 'editar', 'Completar o corregir el cierre SISPRO (parte 3) de las captaciones de su sede', true, 1193, 'accion'),
  ('captacion.editar.procedimientos', 'captacion', 'editar', 'Agregar procedimientos o emergencia a las captaciones de su sede o a las que registró', true, 1194, 'accion')
ON CONFLICT (codigo) DO NOTHING;

-- Quien ya registraba captaciones (también en roles creados a mano) lo sigue haciendo igual.
INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT rp.role_id, v.codigo
  FROM rol_permisos rp CROSS JOIN (VALUES ('captacion.crear.completa'), ('captacion.crear.cierre')) AS v(codigo)
 WHERE rp.permiso_codigo = 'captacion.acceso'
   AND rp.role_id NOT IN (SELECT id FROM roles WHERE codigo IN ('MEDICO_AEROPUERTO', 'AUXILIAR_AEROPUERTO', 'OVEM_AEROPUERTO'))
ON CONFLICT DO NOTHING;

INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
  ('captacion.editar.propias', 'ADMIN'),
  ('captacion.editar.cierre', 'ADMIN'),
  ('captacion.editar.procedimientos', 'ADMIN'),
  ('captacion.acceso', 'OVEM'),
  ('captacion.crear.completa', 'OVEM'),
  ('captacion.crear.cierre', 'OVEM'),
  ('captacion.pantalla.captacion_informes', 'OVEM'),
  ('menu.captacion', 'OVEM'),
  ('menu.captacion_procedimientos', 'OVEM'),
  ('captacion.acceso', 'MEDICO_AEROPUERTO'),
  ('captacion.crear.completa', 'MEDICO_AEROPUERTO'),
  ('captacion.crear.cierre', 'MEDICO_AEROPUERTO'),
  ('captacion.editar.propias', 'MEDICO_AEROPUERTO'),
  ('captacion.editar.cierre', 'MEDICO_AEROPUERTO'),
  ('captacion.editar.procedimientos', 'MEDICO_AEROPUERTO'),
  ('captacion.pantalla.captacion_informes', 'MEDICO_AEROPUERTO'),
  ('menu.captacion', 'MEDICO_AEROPUERTO'),
  ('menu.captacion_procedimientos', 'MEDICO_AEROPUERTO'),
  ('menu.soporte', 'MEDICO_AEROPUERTO'),
  ('captacion.acceso', 'AUXILIAR_AEROPUERTO'),
  ('captacion.crear.completa', 'AUXILIAR_AEROPUERTO'),
  ('captacion.editar.propias', 'AUXILIAR_AEROPUERTO'),
  ('captacion.editar.procedimientos', 'AUXILIAR_AEROPUERTO'),
  ('captacion.pantalla.captacion_informes', 'AUXILIAR_AEROPUERTO'),
  ('menu.captacion', 'AUXILIAR_AEROPUERTO'),
  ('menu.captacion_procedimientos', 'AUXILIAR_AEROPUERTO'),
  ('menu.soporte', 'AUXILIAR_AEROPUERTO'),
  ('captacion.acceso', 'OVEM_AEROPUERTO'),
  ('captacion.editar.propias', 'OVEM_AEROPUERTO'),
  ('captacion.editar.procedimientos', 'OVEM_AEROPUERTO'),
  ('captacion.pantalla.captacion_informes', 'OVEM_AEROPUERTO'),
  ('menu.captacion', 'OVEM_AEROPUERTO'),
  ('menu.captacion_procedimientos', 'OVEM_AEROPUERTO'),
  ('menu.soporte', 'OVEM_AEROPUERTO')
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

-- ─── 2. Sede del usuario ─────────────────────────────────────────────────────
-- Nadie edita su propia fila de user_profiles (118): la sede la asigna quien administra usuarios.
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS aeropuerto_sede VARCHAR(150)
  REFERENCES sispro_aeropuertos_atencion(nombre) ON UPDATE CASCADE ON DELETE SET NULL;
COMMENT ON COLUMN user_profiles.aeropuerto_sede IS 'Aeropuerto donde trabaja (roles de aeropuerto): limita qué captaciones puede editar y cerrar. sede.aeropuerto_id en SISRES.';

CREATE OR REPLACE FUNCTION public.mi_aeropuerto_sede()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT aeropuerto_sede::text FROM user_profiles WHERE user_id = auth.uid() AND activo = true LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.mi_aeropuerto_sede() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mi_aeropuerto_sede() TO authenticated, service_role;

-- ─── 3. Captación sin cierre ─────────────────────────────────────────────────
ALTER TABLE captaciones_aeroportuarias
  ALTER COLUMN tipo_usuario DROP NOT NULL,
  ALTER COLUMN momento_atencion DROP NOT NULL,
  ALTER COLUMN motivo_consulta DROP NOT NULL,
  ALTER COLUMN tipo_egreso DROP NOT NULL,
  ALTER COLUMN nacionalidad DROP NOT NULL,
  ALTER COLUMN pais_residencia DROP NOT NULL,
  ALTER COLUMN pais_procedencia DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS ciudad_procedencia VARCHAR(100),
  ADD COLUMN IF NOT EXISTS ciudad_procedencia_codigo VARCHAR(5),
  ADD COLUMN IF NOT EXISTS cierre_pendiente BOOLEAN GENERATED ALWAYS AS (tipo_usuario IS NULL) STORED,
  ADD COLUMN IF NOT EXISTS cierre_por_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cierre_at TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE captaciones_aeroportuarias ADD CONSTRAINT captaciones_cierre_completo CHECK (
    num_nonnulls(tipo_usuario, momento_atencion, motivo_consulta, tipo_egreso, nacionalidad, pais_residencia, pais_procedencia) = 7
    OR num_nonnulls(tipo_usuario, momento_atencion, motivo_consulta, tipo_egreso, nacionalidad, pais_residencia, pais_procedencia) = 0
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_captaciones_pendientes ON captaciones_aeroportuarias (fecha_atencion DESC) WHERE cierre_pendiente AND activo;

-- ─── 4. Solo procedimiento o emergencia, con paciente ────────────────────────
-- Vacío en las ambulancias externas y procedimientos sin paciente (144). Nunca cuenta como paciente atendido.
ALTER TABLE captacion_procedimientos
  ADD COLUMN IF NOT EXISTS paciente_id INTEGER REFERENCES patients(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tipo_identificacion VARCHAR(2)
    CHECK (tipo_identificacion IN ('CC','RC','TI','CE','PA','MS','AS','CD','NV')),
  ADD COLUMN IF NOT EXISTS numero_identificacion VARCHAR(18),
  ADD COLUMN IF NOT EXISTS nombre_paciente VARCHAR(150),
  ADD COLUMN IF NOT EXISTS sexo CHAR(1) CHECK (sexo IN ('F','M')),
  ADD COLUMN IF NOT EXISTS fecha_nacimiento DATE;

-- ─── 5. Roles restringidos: la captación, solo con su permiso ────────────────
CREATE OR REPLACE FUNCTION public.tabla_de_captacion(p_tabla text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT p_tabla IN ('captaciones_aeroportuarias', 'captacion_procedimientos', 'captacion_campos_obligatorios',
                     'sispro_paises', 'sispro_ips', 'sispro_aeropuertos', 'sispro_aeropuertos_atencion', 'sispro_municipios',
                     'airlines', 'cie10');
$$;

CREATE OR REPLACE FUNCTION public.aplicar_politica_rol_restringido(p_tabla text)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_regla text := '(NOT (SELECT public.es_rol_restringido()))';
BEGIN
  IF public.tabla_permitida_a_rol_restringido(p_tabla) THEN
    RETURN; -- el soporte y el perfil propio se rigen por sus políticas normales
  END IF;
  -- Los roles de aeropuerto (184) solo ven el soporte y la captación; TECNICO y AEROPUERTO siguen sin verla.
  IF public.tabla_de_captacion(p_tabla) THEN
    v_regla := '((NOT (SELECT public.es_rol_restringido())) OR (SELECT public.puede_captacion()))';
  END IF;
  EXECUTE format('DROP POLICY IF EXISTS zz_rol_restringido ON public.%I', p_tabla);
  EXECUTE format(
    'CREATE POLICY zz_rol_restringido ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
    p_tabla, v_regla, v_regla
  );
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.relname::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity AND public.tabla_de_captacion(c.relname::text)
  LOOP
    PERFORM public.aplicar_politica_rol_restringido(t);
  END LOOP;
END $$;

-- ─── 6. Quién registra y quién cambia una captación ──────────────────────────
DROP POLICY IF EXISTS captaciones_insert ON captaciones_aeroportuarias;
CREATE POLICY captaciones_insert ON captaciones_aeroportuarias
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT puede_captacion())
    AND (SELECT tiene_permiso('captacion.crear.completa'))
    AND (tipo_usuario IS NULL OR (SELECT tiene_permiso('captacion.crear.cierre')))
    AND registrado_por_id = (SELECT auth.uid())
    AND sisres_id IS NULL
    AND fecha_atencion <= now() + interval '5 minutes'
  );

-- Qué filas toca cada quien; qué columnas, lo decide el trigger de abajo.
DROP POLICY IF EXISTS captaciones_update ON captaciones_aeroportuarias;
CREATE POLICY captaciones_update ON captaciones_aeroportuarias
  FOR UPDATE TO authenticated
  USING (
    (SELECT tiene_permiso('captacion.editar'))
    OR ((SELECT puede_captacion()) AND activo AND (
      (aeropuerto_atencion = (SELECT mi_aeropuerto_sede()) AND (
        (SELECT tiene_permiso('captacion.editar.cierre'))
        OR (SELECT tiene_permiso('captacion.editar.procedimientos'))
        OR (registrado_por_id = (SELECT auth.uid()) AND (SELECT tiene_permiso('captacion.editar.propias')))
      ))
      OR (registrado_por_id = (SELECT auth.uid()) AND (SELECT tiene_permiso('captacion.editar.procedimientos')))
    ))
  )
  WITH CHECK (
    (SELECT tiene_permiso('captacion.editar'))
    OR ((SELECT puede_captacion()) AND activo AND (
      aeropuerto_atencion = (SELECT mi_aeropuerto_sede())
      OR registrado_por_id = (SELECT auth.uid())
    ))
  );

CREATE OR REPLACE FUNCTION public.captaciones_limitar_cambios()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid         uuid := auth.uid();
  c_cierre      constant text[] := ARRAY['telefono','nacionalidad','pais_residencia','pais_procedencia','aeropuerto_procedencia',
    'ciudad_procedencia','ciudad_procedencia_codigo','origen','destino','tipo_usuario','momento_atencion','motivo_consulta',
    'tipo_egreso','remision','ips_receptora','recibio_medicamentos','medicamento','evento_adverso_medicamento','uso_dispositivo',
    'dispositivo','evento_adverso_dispositivo','medico_atendio'];
  c_opcionales  constant text[] := ARRAY['procedimientos','emergencia_tipo','emergencia_notas'];
  -- No los cambia nadie desde la aplicación; los del cierre los pone este trigger.
  c_fijos       constant text[] := ARRAY['id','sisres_id','registrado_por_id','nombre_registrado_por','created_at','activo'];
  c_control     constant text[] := ARRAY['updated_at','cierre_pendiente','cierre_por_id','cierre_at'];
  v_cambios     text[];
  v_permitidos  text[] := '{}';
  v_mia         boolean;
  v_de_mi_sede  boolean;
BEGIN
  IF v_uid IS NULL THEN RETURN NEW; END IF; -- cargas y tareas del servidor

  IF TG_OP = 'INSERT' THEN
    -- Sin el permiso del cierre no entra ningún dato de la parte 3, tampoco los sueltos (teléfono, remisión, médico…).
    IF NOT COALESCE(tiene_permiso('captacion.crear.cierre'), false) AND EXISTS (
      SELECT 1 FROM jsonb_each_text(to_jsonb(NEW)) c WHERE c.key = ANY (c_cierre) AND c.value IS NOT NULL AND c.value <> 'false'
    ) THEN
      RAISE EXCEPTION 'Tu cargo no puede llenar el cierre SISPRO' USING ERRCODE = '42501';
    END IF;
    NEW.cierre_por_id := CASE WHEN NEW.tipo_usuario IS NULL THEN NULL ELSE v_uid END;
    NEW.cierre_at     := CASE WHEN NEW.tipo_usuario IS NULL THEN NULL ELSE now() END;
    RETURN NEW;
  END IF;

  SELECT COALESCE(array_agg(n.key), '{}') INTO v_cambios
    FROM jsonb_each(to_jsonb(NEW)) n JOIN jsonb_each(to_jsonb(OLD)) o USING (key)
   WHERE n.value IS DISTINCT FROM o.value AND NOT (n.key = ANY (c_control));

  IF NOT COALESCE(tiene_permiso('captacion.editar'), false) THEN
    v_mia        := COALESCE(OLD.registrado_por_id = v_uid, false);
    v_de_mi_sede := COALESCE(OLD.aeropuerto_atencion = mi_aeropuerto_sede(), false);

    IF v_cambios && c_fijos THEN
      RAISE EXCEPTION 'No se puede cambiar quién ni cuándo registró la captación' USING ERRCODE = '42501';
    END IF;
    IF v_mia AND v_de_mi_sede AND COALESCE(tiene_permiso('captacion.editar.propias'), false) THEN
      -- Todo menos la parte 3: esa tiene su propio permiso.
      v_permitidos := v_permitidos || ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(OLD)) k WHERE NOT (k = ANY (c_cierre || c_fijos)));
      IF NEW.aeropuerto_atencion IS DISTINCT FROM OLD.aeropuerto_atencion THEN
        RAISE EXCEPTION 'No se puede pasar la captación a otro aeropuerto' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF v_de_mi_sede AND COALESCE(tiene_permiso('captacion.editar.cierre'), false) THEN
      v_permitidos := v_permitidos || c_cierre;
      IF OLD.tipo_usuario IS NOT NULL AND NEW.tipo_usuario IS NULL THEN
        RAISE EXCEPTION 'No se puede quitar el cierre de la captación' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF (v_mia OR v_de_mi_sede) AND COALESCE(tiene_permiso('captacion.editar.procedimientos'), false) THEN
      IF NOT ('procedimientos' = ANY (v_permitidos)) AND NOT (NEW.procedimientos @> OLD.procedimientos) THEN
        RAISE EXCEPTION 'Solo se pueden agregar procedimientos, no quitar los ya registrados' USING ERRCODE = '42501';
      END IF;
      v_permitidos := v_permitidos || c_opcionales;
    END IF;

    IF NOT (v_cambios <@ v_permitidos) THEN
      RAISE EXCEPTION 'Tu cargo no puede cambiar esos datos de la captación' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_cambios && c_cierre THEN
    NEW.cierre_por_id := v_uid;
    NEW.cierre_at     := now();
  ELSE
    NEW.cierre_por_id := OLD.cierre_por_id;
    NEW.cierre_at     := OLD.cierre_at;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.captaciones_limitar_cambios() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_captaciones_limitar_cambios ON captaciones_aeroportuarias;
CREATE TRIGGER trg_captaciones_limitar_cambios BEFORE INSERT OR UPDATE ON captaciones_aeroportuarias
  FOR EACH ROW EXECUTE FUNCTION captaciones_limitar_cambios();

-- ─── 7. Editar un registro «solo procedimiento o emergencia» propio ──────────
-- Un registro son varias filas con el mismo lote: se cambian todas en una sola operación. La tabla sigue cerrada a la
-- edición directa (solo captacion.editar), y eliminar el registro completo sigue siendo de captacion.eliminar.
CREATE OR REPLACE FUNCTION public.editar_procedimientos_propios(p_lote uuid, p_datos jsonb, p_lineas jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_base captacion_procedimientos%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(puede_captacion() AND tiene_permiso('captacion.editar.propias'), false) THEN
    RAISE EXCEPTION 'Sin permiso para editar este registro' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_base FROM captacion_procedimientos WHERE lote = p_lote AND activo ORDER BY id LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El registro no existe' USING ERRCODE = 'P0002'; END IF;
  IF v_base.registrado_por_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Solo puedes editar los registros que hiciste' USING ERRCODE = '42501';
  END IF;
  IF v_base.aeropuerto_atencion IS DISTINCT FROM mi_aeropuerto_sede() THEN
    RAISE EXCEPTION 'Este registro no es del aeropuerto de tu sede' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_lineas) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lineas) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Agrega entre 1 y 30 procedimientos' USING ERRCODE = '22023';
  END IF;
  IF (p_datos->>'fecha_atencion')::timestamptz > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'La fecha no puede ser futura' USING ERRCODE = '22023';
  END IF;

  INSERT INTO captacion_procedimientos (lote, aeropuerto_atencion, procedimiento, cantidad, registrado_por_id, nombre_registrado_por, created_at)
  SELECT p_lote, v_base.aeropuerto_atencion, l.procedimiento, l.cantidad, v_uid, v_base.nombre_registrado_por, v_base.created_at
    FROM jsonb_to_recordset(p_lineas) AS l(procedimiento text, cantidad smallint)
  ON CONFLICT (lote, procedimiento) DO UPDATE SET cantidad = EXCLUDED.cantidad, activo = true;

  UPDATE captacion_procedimientos SET
    activo                = EXISTS (SELECT 1 FROM jsonb_array_elements(p_lineas) l WHERE l->>'procedimiento' = procedimiento),
    fecha_atencion        = (p_datos->>'fecha_atencion')::timestamptz,
    emergencia_tipo       = p_datos->>'emergencia_tipo',
    notas                 = p_datos->>'notas',
    paciente_id           = (p_datos->>'paciente_id')::integer,
    tipo_identificacion   = p_datos->>'tipo_identificacion',
    numero_identificacion = p_datos->>'numero_identificacion',
    nombre_paciente       = p_datos->>'nombre_paciente',
    sexo                  = p_datos->>'sexo',
    fecha_nacimiento      = (p_datos->>'fecha_nacimiento')::date,
    updated_at            = now()
  WHERE lote = p_lote;
END;
$$;
REVOKE ALL ON FUNCTION public.editar_procedimientos_propios(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editar_procedimientos_propios(uuid, jsonb, jsonb) TO authenticated;

-- ─── 8. Buscar al paciente sin abrir el maestro ──────────────────────────────
-- Los roles de aeropuerto no leen `patients`: solo este dato puntual, por documento exacto y con permiso de captación.
CREATE OR REPLACE FUNCTION public.buscar_paciente_captacion(p_documento text)
RETURNS TABLE (id integer, tipo_documento text, cedula text, nombre1 text, nombre2 text, apellido1 text, apellido2 text,
               fecha_nacimiento date, sexo text, celular text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id::integer, p.tipo_documento::text, p.cedula::text, p.nombre1::text, p.nombre2::text, p.apellido1::text, p.apellido2::text,
         p.fecha_nacimiento::date, p.sexo::text, p.celular::text
    FROM patients p
   WHERE (SELECT puede_captacion())
     AND length(btrim(p_documento)) >= 4
     AND p.cedula = btrim(p_documento)
     AND p.activo
   ORDER BY p.id DESC
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.buscar_paciente_captacion(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_paciente_captacion(text) TO authenticated;

COMMIT;
