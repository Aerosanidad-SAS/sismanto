-- ============================================================
-- Migración 183: decisiones de programación de trabajos (Daniel, 2026-12-30)
--
-- Sobre una novedad abierta o un trabajo del plan vencido/por vencer, quien administra decide «se hace hoy» o
-- «se aplaza hasta tal día, por tal motivo». Es una bitácora: la última fila de cada trabajo es la vigente; no se edita
-- ni se borra. El trabajo sale de la lista solo cuando se cierra la novedad o se registra el mantenimiento.
--
-- Aditiva e idempotente. Rollback: DROP TABLE maintenance_job_decisions;
--   DELETE FROM rol_permisos WHERE permiso_codigo = 'mantenimiento.gestionar.programacion';
--   DELETE FROM permisos WHERE codigo = 'mantenimiento.gestionar.programacion';
-- ============================================================

INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden, tipo) VALUES
  ('mantenimiento.gestionar.programacion', 'mantenimiento', 'gestionar', 'Decidir qué trabajos se hacen hoy y cuáles se aplazan', false, 1302, 'accion')
ON CONFLICT (codigo) DO UPDATE SET descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo;
INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
  ('mantenimiento.gestionar.programacion', 'ADMIN')
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS maintenance_job_decisions (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id   UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  incident_id  INTEGER REFERENCES incidents(id) ON DELETE CASCADE,
  plan_item_id INTEGER REFERENCES maintenance_plan_items(id) ON DELETE CASCADE,
  decision     TEXT NOT NULL CHECK (decision IN ('HOY', 'APLAZADO')),
  fecha        DATE NOT NULL,
  proveedor    TEXT,
  motivo       TEXT,
  created_by   UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mjd_un_origen CHECK (num_nonnulls(incident_id, plan_item_id) = 1),
  CONSTRAINT mjd_motivo_aplazar CHECK (decision <> 'APLAZADO' OR length(btrim(COALESCE(motivo, ''))) >= 5)
);
CREATE INDEX IF NOT EXISTS idx_mjd_vehiculo ON maintenance_job_decisions (vehicle_id, created_at DESC);

ALTER TABLE maintenance_job_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maintenance_job_decisions FROM anon;
REVOKE UPDATE, DELETE ON maintenance_job_decisions FROM authenticated;

DROP POLICY IF EXISTS maintenance_job_decisions_select ON maintenance_job_decisions;
CREATE POLICY maintenance_job_decisions_select ON maintenance_job_decisions FOR SELECT TO authenticated
  USING ((SELECT tiene_permiso('mantenimiento.pantalla.mantenimientos')));
DROP POLICY IF EXISTS maintenance_job_decisions_insert ON maintenance_job_decisions;
CREATE POLICY maintenance_job_decisions_insert ON maintenance_job_decisions FOR INSERT TO authenticated
  WITH CHECK ((SELECT tiene_permiso('mantenimiento.gestionar.programacion')) AND created_by = (SELECT auth.uid()));

DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM public.aplicar_politica_rol_restringido('maintenance_job_decisions');
  END IF;
END $$;
