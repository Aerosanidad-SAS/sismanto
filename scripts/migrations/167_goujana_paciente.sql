-- ============================================================
-- Migración 167: caché cédula -> id de paciente en Goujana (botón «Gestionar HC en Goujana»)
--
-- SISRES: sql/goujana_paciente_2026-10-27.sql. Un goujana_id NULL significa «Goujana no lo tiene» (se vuelve a
-- preguntar a los 15 min). Trae cédulas: solo la clave de servicio la lee y escribe; sin políticas RLS para nadie más.
--
-- Aditiva e idempotente. Rollback: DROP TABLE IF EXISTS public.goujana_paciente;
-- ============================================================

CREATE TABLE IF NOT EXISTS public.goujana_paciente (
  documento     TEXT PRIMARY KEY CHECK (char_length(documento) <= 20),
  goujana_id    INTEGER NULL CHECK (goujana_id > 0),
  consultado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.goujana_paciente IS
  'Caché cédula -> id de paciente en Goujana. Datos personales: solo la clave de servicio.';

ALTER TABLE public.goujana_paciente ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.goujana_paciente FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.goujana_paciente TO service_role;

-- Igual que las demás tablas nuevas: que la política restrictiva de TECNICO/AEROPUERTO (076) también la cubra.
DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM public.aplicar_politica_rol_restringido('goujana_paciente');
  END IF;
END $$;
