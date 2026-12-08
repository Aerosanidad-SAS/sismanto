-- ============================================================
-- Migración 157: bitácora del conductor (OVEM) con investigación, descargos y veredicto
--
-- Requerimiento de Daniel (2026-12-07): medir a los conductores con lo negativo y lo positivo; ningún hecho
-- investigable cuenta sin que el conductor haya podido responder y alguien haya dado un veredicto.
--
-- Seguridad: `driver_events` NO tiene políticas de escritura. Registrar, pasar a descargos, responder, cerrar y anular
-- van por funciones SECURITY DEFINER que validan rol, centro y estado (patrón de la 138), para que nadie cambie un
-- veredicto con un PATCH directo a la API. El centro del caso es el del CONDUCTOR al registrar (no el del vehículo:
-- así nadie abre ni cierra casos de conductores de otra sede pasando un vehículo propio). El centro es estricto
-- (como la 138): Coordinación sin centro, o un caso sin centro, solo lo gestiona ADMIN.
--
-- Aditiva e idempotente.
-- ============================================================

-- ─── 1. Catálogo ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS driver_event_types (
  id                     SERIAL PRIMARY KEY,
  codigo                 VARCHAR(40)  NOT NULL UNIQUE,
  nombre                 VARCHAR(120) NOT NULL,
  eje                    VARCHAR(12)  NOT NULL CHECK (eje IN ('CUIDADO', 'COLABORACION')),
  signo                  VARCHAR(8)   NOT NULL CHECK (signo IN ('POSITIVO', 'NEGATIVO')),
  gravedad               VARCHAR(5)   NOT NULL CHECK (gravedad IN ('LEVE', 'MEDIA', 'GRAVE')),
  requiere_investigacion BOOLEAN      NOT NULL,
  activo                 BOOLEAN      NOT NULL DEFAULT true,
  CHECK (signo = 'POSITIVO' OR requiere_investigacion)   -- nada negativo cuenta sin investigación
);

INSERT INTO driver_event_types (codigo, nombre, eje, signo, gravedad, requiere_investigacion) VALUES
  ('SINIESTRO',            'Choque o siniestro vial',                               'CUIDADO',      'NEGATIVO', 'GRAVE', true),
  ('RAYON_SIN_REPORTE',    'Rayón o golpe sin reportar',                            'CUIDADO',      'NEGATIVO', 'MEDIA', true),
  ('DANO_MALA_OPERACION',  'Daño mecánico por mala operación',                      'CUIDADO',      'NEGATIVO', 'GRAVE', true),
  ('EXCESO_VELOCIDAD',     'Exceso de velocidad',                                   'CUIDADO',      'NEGATIVO', 'MEDIA', true),
  ('COMPARENDO',           'Comparendo o infracción de tránsito',                   'CUIDADO',      'NEGATIVO', 'MEDIA', true),
  ('PREOP_NO_REALIZADO',   'Preoperacional no realizado',                           'CUIDADO',      'NEGATIVO', 'MEDIA', true),
  ('PREOP_TARDIO',         'Preoperacional tardío',                                 'CUIDADO',      'NEGATIVO', 'LEVE',  true),
  ('PREOP_MAL_HECHO',      'Preoperacional mal hecho (falla visible no reportada)', 'CUIDADO',      'NEGATIVO', 'MEDIA', true),
  ('ENTREGA_DEFICIENTE',   'Entrega de turno sin limpieza o sin combustible',       'CUIDADO',      'NEGATIVO', 'LEVE',  true),
  ('REPORTE_OPORTUNO',     'Reporta a tiempo una falla que evita un daño mayor',    'CUIDADO',      'POSITIVO', 'MEDIA', false),
  ('CUBRE_TURNO',          'Cubre un turno fuera de programación',                  'COLABORACION', 'POSITIVO', 'MEDIA', false),
  ('APOYA_SERVICIO',       'Apoya un servicio o a otra sede',                       'COLABORACION', 'POSITIVO', 'LEVE',  false),
  ('FAVOR_OPERACION',      'Hace un favor a la operación',                          'COLABORACION', 'POSITIVO', 'LEVE',  false),
  ('NIEGA_SERVICIO',       'Se niega sin justificación a un servicio asignado',     'COLABORACION', 'NEGATIVO', 'MEDIA', true)
ON CONFLICT (codigo) DO NOTHING;

-- ─── 2. Eventos ─────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS driver_events (
  id                  BIGSERIAL PRIMARY KEY,
  conductor_id        UUID    NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  tipo_id             INTEGER NOT NULL REFERENCES driver_event_types(id),
  -- Centro del conductor al crear: no cambia si después se traslada.
  centro_operativo_id INTEGER,
  vehicle_id          UUID    REFERENCES vehicles(id) ON DELETE RESTRICT,
  ocurrido_at         TIMESTAMPTZ NOT NULL,
  descripcion         TEXT    NOT NULL CHECK (length(btrim(descripcion)) >= 10),
  reportado_por       UUID    NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  road_accident_id    INTEGER REFERENCES road_accidents(id) ON DELETE RESTRICT,
  incident_id         INTEGER REFERENCES incidents(id) ON DELETE SET NULL,
  estado              VARCHAR(12) NOT NULL CHECK (estado IN ('REGISTRADO', 'ABIERTO', 'EN_DESCARGOS', 'CERRADO', 'ANULADO')),
  descargos           TEXT,
  descargos_at        TIMESTAMPTZ,
  descargos_vence     DATE,
  aviso_nota          TEXT,
  veredicto           VARCHAR(15) CHECK (veredicto IN ('ATRIBUIBLE', 'COMPARTIDO', 'NO_ATRIBUIBLE', 'NO_CONCLUYENTE')),
  veredicto_motivo    TEXT,
  veredicto_por       UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  veredicto_at        TIMESTAMPTZ,
  anulado_motivo      TEXT,
  anulado_por         UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (estado <> 'CERRADO' OR veredicto IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_driver_events_conductor ON driver_events (conductor_id, ocurrido_at DESC);
CREATE INDEX IF NOT EXISTS idx_driver_events_centro ON driver_events (centro_operativo_id, estado);
CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_events_siniestro
  ON driver_events (road_accident_id, conductor_id) WHERE road_accident_id IS NOT NULL AND estado <> 'ANULADO';

ALTER TABLE driver_event_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE driver_events      ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS driver_event_types_select ON driver_event_types;
CREATE POLICY driver_event_types_select ON driver_event_types FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS driver_events_select ON driver_events;
CREATE POLICY driver_events_select ON driver_events
  FOR SELECT TO authenticated
  USING (
    (SELECT get_user_role()) IN ('ADMIN', 'GERENCIAL')
    OR ((SELECT get_user_role()) = 'COORDINACION' AND centro_operativo_id = (SELECT get_user_center()))
    OR ((SELECT get_user_role()) IN ('REGULACION', 'MANTENIMIENTO') AND reportado_por = auth.uid())
    -- El conductor ve lo suyo, nunca un caso ABIERTO (todavía en recolección) ni uno ANULADO.
    OR (conductor_id = auth.uid() AND estado IN ('REGISTRADO', 'EN_DESCARGOS', 'CERRADO'))
  );

-- ─── 3. Funciones: único camino de escritura ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.registrar_evento_conductor(
  p_conductor uuid, p_tipo integer, p_ocurrido timestamptz, p_descripcion text,
  p_vehicle uuid DEFAULT NULL, p_road_accident integer DEFAULT NULL, p_incident integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid        uuid    := auth.uid();
  v_rol        text    := (SELECT get_user_role());
  v_mi_centro  integer := (SELECT get_user_center());
  v_centro     integer;
  v_vehicle    uuid    := p_vehicle;
  v_investiga  boolean;
  v_id         bigint;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('ADMIN', 'COORDINACION', 'REGULACION', 'MANTENIMIENTO') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para registrar eventos de conductores.');
  END IF;
  IF p_conductor = v_uid THEN
    RETURN jsonb_build_object('error', 'No puedes registrar un evento sobre ti.');
  END IF;

  SELECT up.operational_center_id INTO v_centro
    FROM user_profiles up JOIN roles r ON r.id = up.role_id
   WHERE up.user_id = p_conductor AND up.activo AND r.codigo = 'OVEM';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'La persona elegida no es un conductor activo.');
  END IF;

  SELECT requiere_investigacion INTO v_investiga FROM driver_event_types WHERE id = p_tipo AND activo;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Tipo de evento inválido.');
  END IF;
  IF p_ocurrido IS NULL OR p_ocurrido > now() THEN
    RETURN jsonb_build_object('error', 'La fecha del hecho no puede estar en el futuro.');
  END IF;
  IF coalesce(length(btrim(p_descripcion)), 0) < 10 THEN
    RETURN jsonb_build_object('error', 'Describe el hecho (mínimo 10 caracteres).');
  END IF;

  IF p_road_accident IS NOT NULL THEN
    SELECT vehicle_id INTO v_vehicle FROM road_accidents WHERE id = p_road_accident;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', 'No encontramos el siniestro.');
    END IF;
  END IF;

  IF v_rol IN ('COORDINACION', 'REGULACION') AND (v_mi_centro IS NULL OR v_centro IS DISTINCT FROM v_mi_centro) THEN
    RETURN jsonb_build_object('error', 'Solo puedes registrar eventos de tu centro.');
  END IF;

  INSERT INTO driver_events (conductor_id, tipo_id, centro_operativo_id, vehicle_id, ocurrido_at, descripcion,
                             reportado_por, road_accident_id, incident_id, estado)
  VALUES (p_conductor, p_tipo, v_centro, v_vehicle, p_ocurrido, btrim(p_descripcion),
          v_uid, p_road_accident, p_incident, CASE WHEN v_investiga THEN 'ABIERTO' ELSE 'REGISTRADO' END)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('error', 'Ese siniestro ya tiene un caso para este conductor.');
END;
$$;

-- Abrir descargos, cerrar y anular: ADMIN, o Coordinación del centro del caso. Nadie sobre un caso propio.
CREATE OR REPLACE FUNCTION public.gestionar_caso_conductor(
  p_id bigint, p_accion text, p_veredicto text DEFAULT NULL, p_motivo text DEFAULT NULL, p_aviso text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid       uuid    := auth.uid();
  v_rol       text    := (SELECT get_user_role());
  v_mi_centro integer := (SELECT get_user_center());
  v_motivo    text    := nullif(btrim(coalesce(p_motivo, '')), '');
  v_aviso     text    := nullif(btrim(coalesce(p_aviso, '')), '');
  v_ev        driver_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('ADMIN', 'COORDINACION') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para gestionar casos de conductores.');
  END IF;
  IF p_accion IS NULL OR p_accion NOT IN ('PEDIR_DESCARGOS', 'CERRAR', 'ANULAR') THEN
    RETURN jsonb_build_object('error', 'Acción inválida.');
  END IF;

  SELECT * INTO v_ev FROM driver_events WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR (v_rol = 'COORDINACION' AND (v_mi_centro IS NULL OR v_ev.centro_operativo_id IS DISTINCT FROM v_mi_centro)) THEN
    RETURN jsonb_build_object('error', 'No encontramos el caso en tu centro.');
  END IF;
  IF v_ev.conductor_id = v_uid THEN
    RETURN jsonb_build_object('error', 'No puedes gestionar un caso propio.');
  END IF;

  IF p_accion = 'PEDIR_DESCARGOS' THEN
    IF v_ev.estado <> 'ABIERTO' THEN
      RETURN jsonb_build_object('error', 'El caso ya no está abierto.');
    END IF;
    UPDATE driver_events SET estado = 'EN_DESCARGOS', descargos_vence = public.hoy_bogota() + 5 WHERE id = p_id;

  ELSIF p_accion = 'CERRAR' THEN
    IF v_ev.estado <> 'EN_DESCARGOS' THEN
      RETURN jsonb_build_object('error', 'Primero hay que pedir los descargos.');
    END IF;
    IF v_ev.reportado_por = v_uid THEN
      RETURN jsonb_build_object('error', 'Quien reportó el hecho no puede dar el veredicto.');
    END IF;
    IF p_veredicto IS NULL OR p_veredicto NOT IN ('ATRIBUIBLE', 'COMPARTIDO', 'NO_ATRIBUIBLE', 'NO_CONCLUYENTE') THEN
      RETURN jsonb_build_object('error', 'Elige un veredicto.');
    END IF;
    IF coalesce(length(v_motivo), 0) < 10 THEN
      RETURN jsonb_build_object('error', 'Explica el veredicto (mínimo 10 caracteres).');
    END IF;
    IF v_ev.descargos IS NULL AND (public.hoy_bogota() <= v_ev.descargos_vence OR coalesce(length(v_aviso), 0) < 10) THEN
      RETURN jsonb_build_object('error', 'Sin descargos solo se cierra con el plazo vencido y anotando cómo se le avisó.');
    END IF;
    UPDATE driver_events
       SET estado = 'CERRADO', veredicto = p_veredicto, veredicto_motivo = v_motivo,
           veredicto_por = v_uid, veredicto_at = now(), aviso_nota = v_aviso
     WHERE id = p_id;

  ELSE
    IF v_ev.estado = 'ANULADO' THEN
      RETURN jsonb_build_object('error', 'Este evento ya está anulado.');
    END IF;
    IF coalesce(length(v_motivo), 0) < 10 THEN
      RETURN jsonb_build_object('error', 'Explica por qué lo anulas (mínimo 10 caracteres).');
    END IF;
    UPDATE driver_events SET estado = 'ANULADO', anulado_motivo = v_motivo, anulado_por = v_uid WHERE id = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- El conductor responde una sola vez; después el texto no se cambia.
CREATE OR REPLACE FUNCTION public.responder_descargos_conductor(p_id bigint, p_texto text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(length(btrim(p_texto)), 0) < 10 THEN
    RETURN jsonb_build_object('error', 'Escribe tu versión (mínimo 10 caracteres).');
  END IF;
  UPDATE driver_events SET descargos = btrim(p_texto), descargos_at = now()
   WHERE id = p_id AND conductor_id = auth.uid() AND estado = 'EN_DESCARGOS' AND descargos IS NULL;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Este caso no está esperando tu respuesta.');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_evento_conductor(uuid, integer, timestamptz, text, uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gestionar_caso_conductor(bigint, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.responder_descargos_conductor(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_evento_conductor(uuid, integer, timestamptz, text, uuid, integer, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.gestionar_caso_conductor(bigint, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.responder_descargos_conductor(bigint, text) TO authenticated, service_role;

-- ─── 4. Evidencia (inmutable) ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS driver_event_files (
  id           BIGSERIAL PRIMARY KEY,
  event_id     BIGINT NOT NULL REFERENCES driver_events(id) ON DELETE RESTRICT,
  storage_path TEXT   NOT NULL UNIQUE,
  subido_por   UUID   NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_driver_event_files_event ON driver_event_files (event_id);

CREATE OR REPLACE FUNCTION public.driver_event_files_inmutables()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'La evidencia de un caso no se modifica ni se borra';
END;
$$;
DROP TRIGGER IF EXISTS trg_driver_event_files_inmutables ON driver_event_files;
CREATE TRIGGER trg_driver_event_files_inmutables
  BEFORE UPDATE OR DELETE ON driver_event_files
  FOR EACH ROW EXECUTE FUNCTION public.driver_event_files_inmutables();

-- Adjunta quien gestiona el caso, quien lo reportó (mientras no esté cerrado) o el conductor durante sus descargos.
CREATE OR REPLACE FUNCTION public.puede_adjuntar_caso_conductor(p_event text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM driver_events e
     WHERE e.id = CASE WHEN p_event ~ '^[0-9]{1,18}$' THEN p_event::bigint END   -- usa el índice; texto raro = ningún caso
       AND e.estado IN ('REGISTRADO', 'ABIERTO', 'EN_DESCARGOS')
       AND (
         -- El conductor adjunta mientras escribe sus descargos; después de responder, ya no.
         (e.conductor_id = auth.uid() AND e.estado = 'EN_DESCARGOS' AND e.descargos IS NULL)
         OR (e.conductor_id <> auth.uid() AND (
              e.reportado_por = auth.uid()
              OR (SELECT get_user_role()) = 'ADMIN'
              OR ((SELECT get_user_role()) = 'COORDINACION' AND e.centro_operativo_id = (SELECT get_user_center()))
         ))
       )
  );
$$;
REVOKE ALL ON FUNCTION public.puede_adjuntar_caso_conductor(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_adjuntar_caso_conductor(text) TO authenticated, service_role;

ALTER TABLE driver_event_files ENABLE ROW LEVEL SECURITY;

-- La subconsulta corre con la RLS de driver_events: ve el archivo quien ve el caso.
DROP POLICY IF EXISTS driver_event_files_select ON driver_event_files;
CREATE POLICY driver_event_files_select ON driver_event_files
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM driver_events e WHERE e.id = driver_event_files.event_id));

DROP POLICY IF EXISTS driver_event_files_insert ON driver_event_files;
CREATE POLICY driver_event_files_insert ON driver_event_files
  FOR INSERT TO authenticated
  WITH CHECK (
    subido_por = auth.uid()
    AND split_part(storage_path, '/', 1) = event_id::text
    AND puede_adjuntar_caso_conductor(event_id::text)
    -- Solo se anota un archivo que ya está subido: evita filas inmutables sin archivo y rutas «reservadas».
    AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'conductores' AND o.name = driver_event_files.storage_path)
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('conductores', 'conductores', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS conductores_select ON storage.objects;
CREATE POLICY conductores_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'conductores'
         AND EXISTS (SELECT 1 FROM driver_events e
                     WHERE e.id = CASE WHEN (storage.foldername(storage.objects.name))[1] ~ '^[0-9]{1,18}$'
                                       THEN (storage.foldername(storage.objects.name))[1]::bigint END));

DROP POLICY IF EXISTS conductores_insert ON storage.objects;
CREATE POLICY conductores_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'conductores' AND puede_adjuntar_caso_conductor((storage.foldername(name))[1]));

-- Igual que la 116: TECNICO/AEROPUERTO (076) tampoco tocan estas tablas.
DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM aplicar_politica_rol_restringido('driver_event_types');
    PERFORM aplicar_politica_rol_restringido('driver_events');
    PERFORM aplicar_politica_rol_restringido('driver_event_files');
  END IF;
END $$;

-- Rollback (solo si no hay casos reales):
--   DROP POLICY IF EXISTS conductores_insert ON storage.objects; DROP POLICY IF EXISTS conductores_select ON storage.objects;
--   DELETE FROM storage.buckets WHERE id = 'conductores';
--   DROP TABLE IF EXISTS driver_event_files, driver_events, driver_event_types;
--   DROP FUNCTION IF EXISTS driver_event_files_inmutables(), puede_adjuntar_caso_conductor(text),
--     registrar_evento_conductor(uuid, integer, timestamptz, text, uuid, integer, integer),
--     gestionar_caso_conductor(bigint, text, text, text, text), responder_descargos_conductor(bigint, text);
