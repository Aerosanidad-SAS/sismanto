-- ============================================================
-- Migración 165: avisos a la tripulación cuando le asignan, le quitan o le cancelan un servicio
--
-- Hoy el OVEM, el médico y el auxiliar se enteran de un servicio nuevo solo si abren la app y miran. Esta migración deja un
-- aviso por persona en avisos_tripulacion; la app lo muestra con sonido y, si la persona activó las notificaciones en su
-- celular, el servidor le manda un push (suscripciones en push_suscripciones).
--
--   · avisos_tripulacion: lo llena SOLO el trigger de medical_services (SECURITY DEFINER). Cada quien ve y marca como leídos
--     únicamente los suyos. tipo:
--       - ASIGNADO: la persona entra como ovem_user_id, medico_user_id o auxiliar_user_id de un servicio PROGRAMADO o CURSO
--         (al crearlo o al cambiar la tripulación, por cualquier camino: formulario, Regulación, programación del día).
--       - RETIRADO: sale de la tripulación de un servicio que seguía abierto.
--       - CANCELADO: el servicio pasa a CANCELADO; avisa a quien estaba en la tripulación.
--     Quien se asigna a sí mismo (OVEM que toma un servicio) no recibe aviso de su propia acción.
--     Un servicio creado ya cerrado (FINALIZADO, FALLIDO…, p. ej. registro tardío o carga de históricos) no avisa.
--     Si insertar el aviso falla, el trigger lo deja en WARNING y NO bloquea el guardado del servicio.
--   · push_suscripciones: una fila por navegador/celular suscrito (endpoint del servicio de push + llaves públicas del
--     navegador; no son secretos del servidor). Cada quien ve y borra las suyas; el alta la hace el servidor con la clave de
--     servicio porque el mismo celular puede cambiar de usuario (endpoint único).
--
-- Aditiva: dos tablas nuevas y un trigger AFTER sobre medical_services. No modifica filas existentes.
--
-- Rollback: DROP TRIGGER IF EXISTS trg_medical_services_avisos_tripulacion ON medical_services;
-- DROP FUNCTION IF EXISTS fn_medical_services_avisos_tripulacion(); DROP TABLE IF EXISTS avisos_tripulacion;
-- DROP TABLE IF EXISTS push_suscripciones;
-- ============================================================

CREATE TABLE IF NOT EXISTS avisos_tripulacion (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  servicio_id      INTEGER NOT NULL REFERENCES medical_services(id) ON DELETE CASCADE,
  tipo             TEXT NOT NULL CHECK (tipo IN ('ASIGNADO', 'RETIRADO', 'CANCELADO')),
  texto            TEXT NOT NULL,
  leido_at         TIMESTAMPTZ,
  push_enviado_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_avisos_tripulacion_pendientes ON avisos_tripulacion (user_id, created_at DESC) WHERE leido_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_avisos_tripulacion_sin_push ON avisos_tripulacion (created_at) WHERE push_enviado_at IS NULL;

ALTER TABLE avisos_tripulacion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON avisos_tripulacion FROM anon, authenticated;
GRANT SELECT ON avisos_tripulacion TO authenticated;
GRANT UPDATE (leido_at) ON avisos_tripulacion TO authenticated;

DROP POLICY IF EXISTS avisos_tripulacion_select ON avisos_tripulacion;
CREATE POLICY avisos_tripulacion_select ON avisos_tripulacion
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS avisos_tripulacion_update ON avisos_tripulacion;
CREATE POLICY avisos_tripulacion_update ON avisos_tripulacion
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

CREATE TABLE IF NOT EXISTS push_suscripciones (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%'),
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_suscripciones_user ON push_suscripciones (user_id);

ALTER TABLE push_suscripciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON push_suscripciones FROM anon, authenticated;
GRANT SELECT, DELETE ON push_suscripciones TO authenticated;

DROP POLICY IF EXISTS push_suscripciones_select ON push_suscripciones;
CREATE POLICY push_suscripciones_select ON push_suscripciones
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS push_suscripciones_delete ON push_suscripciones;
CREATE POLICY push_suscripciones_delete ON push_suscripciones
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION fn_medical_services_avisos_tripulacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  antes    UUID[] := '{}';
  despues  UUID[] := array_remove(ARRAY[NEW.ovem_user_id, NEW.medico_user_id, NEW.auxiliar_user_id], NULL);
  abierto_antes BOOLEAN := false;
  abierto  BOOLEAN := NEW.etapa IN ('PROGRAMADO', 'CURSO');
  detalle  TEXT := NEW.tipo_servicio || ' · ' || NEW.nombre_completo
    || COALESCE(' · ' || to_char(NEW.fecha_hora_programacion AT TIME ZONE 'America/Bogota', 'DD/MM HH24:MI'), '');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    antes := array_remove(ARRAY[OLD.ovem_user_id, OLD.medico_user_id, OLD.auxiliar_user_id], NULL);
    abierto_antes := OLD.etapa IN ('PROGRAMADO', 'CURSO');
  END IF;

  BEGIN
    IF TG_OP = 'UPDATE' AND NEW.etapa = 'CANCELADO' AND abierto_antes THEN
      INSERT INTO avisos_tripulacion (user_id, servicio_id, tipo, texto)
      SELECT DISTINCT u, NEW.id, 'CANCELADO', 'Servicio cancelado: ' || detalle FROM unnest(antes || despues) AS u;
      RETURN NULL;
    END IF;

    IF abierto THEN
      INSERT INTO avisos_tripulacion (user_id, servicio_id, tipo, texto)
      SELECT DISTINCT u, NEW.id, 'ASIGNADO', 'Te asignaron un servicio: ' || detalle
      FROM unnest(despues) AS u WHERE NOT (u = ANY (antes)) AND u IS DISTINCT FROM auth.uid();
    END IF;

    IF abierto_antes THEN
      INSERT INTO avisos_tripulacion (user_id, servicio_id, tipo, texto)
      SELECT DISTINCT u, NEW.id, 'RETIRADO', 'Ya no estás en este servicio: ' || detalle
      FROM unnest(antes) AS u WHERE NOT (u = ANY (despues));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'avisos_tripulacion: no se pudo crear el aviso del servicio %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION fn_medical_services_avisos_tripulacion() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_medical_services_avisos_tripulacion ON medical_services;
CREATE TRIGGER trg_medical_services_avisos_tripulacion
  AFTER INSERT OR UPDATE OF ovem_user_id, medico_user_id, auxiliar_user_id, etapa ON medical_services
  FOR EACH ROW EXECUTE FUNCTION fn_medical_services_avisos_tripulacion();
