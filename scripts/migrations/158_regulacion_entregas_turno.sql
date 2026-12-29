-- ============================================================
-- Migración 158: entrega de turno de Regulación
--
-- Pedido de Daniel (2026-12-08): quien sale deja las notas del turno y quien recibe tiene que marcarlas «Leído».
-- No depende de horarios de turno: una entrega queda pendiente hasta que otro regulador del mismo centro la lee.
--
--   · Ver: ADMIN y REGULACION (con centro, solo las de su centro).
--   · Entregar: ADMIN y REGULACION, siempre a su nombre y en su centro (los permisos de columna no dejan fijar autor ni fechas).
--   · Marcar leída: solo REGULACION, una vez y nunca la propia. Quién y cuándo los pone el trigger.
--   · Nadie edita ni borra una entrega desde la aplicación.
-- Aditiva e idempotente.
-- ============================================================

CREATE TABLE IF NOT EXISTS regulacion_entregas_turno (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operational_center_id INTEGER REFERENCES operational_centers(id) ON DELETE RESTRICT,
  notas                 TEXT NOT NULL CHECK (char_length(btrim(notas)) BETWEEN 1 AND 4000),
  -- Sin NOT NULL y con SET NULL: borrar una cuenta no borra las notas del turno; solo deja el autor en blanco.
  entregado_por         UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  entregado_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  leido_por             UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  leido_at              TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_entregas_turno_centro ON regulacion_entregas_turno (operational_center_id, entregado_at DESC);

ALTER TABLE regulacion_entregas_turno ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON regulacion_entregas_turno FROM anon, authenticated;
GRANT SELECT, INSERT (operational_center_id, notas), UPDATE (leido_at) ON regulacion_entregas_turno TO authenticated;

DROP POLICY IF EXISTS entregas_turno_select ON regulacion_entregas_turno;
CREATE POLICY entregas_turno_select ON regulacion_entregas_turno
  FOR SELECT TO authenticated
  USING (
    (SELECT get_user_role()) = 'ADMIN'
    OR ((SELECT get_user_role()) = 'REGULACION'
        AND ((SELECT get_user_center()) IS NULL OR operational_center_id IS NULL OR operational_center_id = (SELECT get_user_center())))
  );

DROP POLICY IF EXISTS entregas_turno_insert ON regulacion_entregas_turno;
CREATE POLICY entregas_turno_insert ON regulacion_entregas_turno
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT get_user_role()) IN ('ADMIN', 'REGULACION')
    AND entregado_por = (SELECT auth.uid())
    AND operational_center_id IS NOT DISTINCT FROM (SELECT get_user_center())
  );

DROP POLICY IF EXISTS entregas_turno_leer ON regulacion_entregas_turno;
CREATE POLICY entregas_turno_leer ON regulacion_entregas_turno
  FOR UPDATE TO authenticated
  USING (
    (SELECT get_user_role()) = 'REGULACION'
    AND leido_at IS NULL
    AND entregado_por <> (SELECT auth.uid())
    AND ((SELECT get_user_center()) IS NULL OR operational_center_id IS NULL OR operational_center_id = (SELECT get_user_center()))
  )
  WITH CHECK (leido_por = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION fn_entregas_turno_firmar_lectura()
RETURNS TRIGGER AS $$
BEGIN
  NEW.leido_at := now();
  NEW.leido_por := auth.uid();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER trg_entregas_turno_firmar_lectura
  BEFORE UPDATE ON regulacion_entregas_turno
  FOR EACH ROW
  EXECUTE FUNCTION fn_entregas_turno_firmar_lectura();
