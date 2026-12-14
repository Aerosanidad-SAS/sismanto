-- ============================================================
-- Migración 155: trabajos anotados a la espera de factura (pedido de Daniel, 2026-12-04)
--
-- Anotación ligera (placa + qué se hizo) para no depender de que llegue la factura. Va aparte de maintenance_records:
-- no tiene costo ni factura y no debe sumar en historial ni reportes. Se cierra al asociar el registro completo
-- (maintenance_record_id) o a mano. Sin DELETE: cerrar deja rastro.
--
-- Aditiva e idempotente. Rollback: DROP TABLE maintenance_pending;
-- ============================================================

CREATE TABLE IF NOT EXISTS maintenance_pending (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id            UUID NOT NULL REFERENCES vehicles(id),
  fecha                 DATE NOT NULL,
  descripcion           TEXT NOT NULL CHECK (length(btrim(descripcion)) >= 3),
  kilometraje           INTEGER CHECK (kilometraje > 0),
  proveedor             TEXT,
  created_by            UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  cerrado_at            TIMESTAMPTZ,
  maintenance_record_id INTEGER REFERENCES maintenance_records(id_manto) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_maintenance_pending_abiertos ON maintenance_pending (fecha) WHERE cerrado_at IS NULL;

ALTER TABLE maintenance_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maintenance_pending FROM anon;

DROP POLICY IF EXISTS maintenance_pending_select ON maintenance_pending;
CREATE POLICY maintenance_pending_select ON maintenance_pending
  FOR SELECT TO authenticated USING ((SELECT get_user_role())::text IN ('ADMIN', 'MANTENIMIENTO'));

DROP POLICY IF EXISTS maintenance_pending_insert ON maintenance_pending;
CREATE POLICY maintenance_pending_insert ON maintenance_pending
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT get_user_role())::text IN ('ADMIN', 'MANTENIMIENTO') AND created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS maintenance_pending_update ON maintenance_pending;
CREATE POLICY maintenance_pending_update ON maintenance_pending
  FOR UPDATE TO authenticated
  USING ((SELECT get_user_role())::text IN ('ADMIN', 'MANTENIMIENTO'))
  WITH CHECK ((SELECT get_user_role())::text IN ('ADMIN', 'MANTENIMIENTO'));

DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM public.aplicar_politica_rol_restringido('maintenance_pending');
  END IF;
END $$;
