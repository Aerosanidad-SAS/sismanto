-- ============================================================
-- Migración 152: archivo de las tablas de SISRES sin función en SISMANTO (`sisres_archivo`)
--
-- Decisión D-A1 del dueño (plan de migración de datos): aprobada el 2026-12-01.
--
-- Una fila de SISRES = una fila aquí, tal cual (JSON), para no perder historia que ningún módulo usa. La escribe
-- scripts/etl-archivo-sisres.ts, que excluye contraseñas, hashes, tokens, claves de integraciones y las copias de
-- respaldo. Trae datos personales y clínicos: SOLO ADMIN puede leer y desde la aplicación NADIE escribe, cambia ni borra
-- (no hay política de escritura y se revocan los privilegios).
--
-- Aditiva e idempotente. Rollback: DROP TABLE IF EXISTS public.sisres_archivo;
-- ============================================================

CREATE TABLE IF NOT EXISTS public.sisres_archivo (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tabla      TEXT NOT NULL,
  clave      TEXT NOT NULL,
  fila       JSONB NOT NULL,
  cargado_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tabla, clave)
);

COMMENT ON TABLE public.sisres_archivo IS
  'Filas de SISRES sin módulo en SISMANTO, íntegras y sin secretos. Datos sensibles: solo lectura para ADMIN.';

ALTER TABLE public.sisres_archivo ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.sisres_archivo FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.sisres_archivo_id_seq FROM anon, authenticated;
GRANT SELECT ON public.sisres_archivo TO authenticated;

DROP POLICY IF EXISTS sisres_archivo_select ON public.sisres_archivo;
CREATE POLICY sisres_archivo_select ON public.sisres_archivo
  FOR SELECT TO authenticated
  USING ((SELECT get_user_role()) = 'ADMIN');

-- Igual que las demás tablas nuevas: que la política restrictiva de TECNICO/AEROPUERTO (076) también la cubra.
DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM public.aplicar_politica_rol_restringido('sisres_archivo');
  END IF;
END $$;
