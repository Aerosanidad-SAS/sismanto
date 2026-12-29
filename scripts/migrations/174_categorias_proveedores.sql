-- ============================================================
-- Migración 171: categorías de proveedores y proveedor elegido de la lista (no texto libre)
--
--   · supplier_categories: catálogo editable por ADMIN (Configuración → Proveedores). Las sembradas llevan `codigo`
--     fijo para que la app filtre por él aunque ADMIN cambie el nombre; las que cree ADMIN van sin código.
--     No se borran: se desactivan.
--   · suppliers.categoria_id obligatorio. Los proveedores que ya existen eran los talleres de flota (058): quedan en
--     «Mantenimiento vehículos».
--   · supplier_id en biomedical_equipment, vehicle_annual_costs y fuel_import_batches (maintenance_records ya lo tenía,
--     002). El texto que ya estaba escrito se conserva (proveedor_nombre, proveedor): el id va al lado.
--   · Emparejamiento del texto existente: SOLO cuando el nombre normalizado (sin mayúsculas, tildes, espacios ni
--     puntuación) coincide con UN proveedor. Lo demás no se adivina: lo lista scripts/proveedores-sin-emparejar.sql.
--     Volver a correr esta migración vuelve a emparejar (útil después de crear los proveedores que falten).
--
-- Aditiva e idempotente. Rollback al final.
-- ============================================================

CREATE TABLE IF NOT EXISTS supplier_categories (
  id         SERIAL PRIMARY KEY,
  codigo     TEXT UNIQUE,
  nombre     VARCHAR(80) NOT NULL CHECK (length(btrim(nombre)) >= 3),
  activo     BOOLEAN NOT NULL DEFAULT true,
  orden      INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supplier_categories_nombre ON supplier_categories (lower(btrim(nombre)));

INSERT INTO supplier_categories (codigo, nombre, orden) VALUES
  ('MANTENIMIENTO_VEHICULOS', 'Mantenimiento vehículos', 10),
  ('BIOMEDICA',               'Biomédica',               20),
  ('FARMACEUTICA',            'Farmacéutica',            30),
  ('COMBUSTIBLES',            'Combustibles',            40),
  ('DOTACION',                'Dotación',                50),
  ('SEGUROS',                 'Seguros',                 60),
  ('RTM',                     'Revisión técnico-mecánica', 70)
ON CONFLICT (codigo) DO NOTHING;

ALTER TABLE supplier_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON supplier_categories FROM anon;

-- Permiso nuevo (catálogo de la 170/172): se siembra en ADMIN, el único rol que hoy lo cumple.
INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden, tipo) VALUES
  ('mantenimiento.gestionar.categorias_proveedor', 'mantenimiento', 'gestionar', 'Crear y editar las categorías de proveedores', false, 1300, 'accion')
ON CONFLICT (codigo) DO UPDATE SET descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo;
INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
  ('mantenimiento.gestionar.categorias_proveedor', 'ADMIN')
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

REVOKE DELETE ON supplier_categories FROM authenticated;

-- Leen quienes leen proveedores (mantenimiento.ver.suppliers); crea y edita quien tenga categorias_proveedor (hoy ADMIN). Sin DELETE: se desactiva.
DROP POLICY IF EXISTS supplier_categories_select ON supplier_categories;
CREATE POLICY supplier_categories_select ON supplier_categories FOR SELECT TO authenticated
  USING ((SELECT tiene_permiso('mantenimiento.ver.suppliers')));
DROP POLICY IF EXISTS supplier_categories_insert ON supplier_categories;
CREATE POLICY supplier_categories_insert ON supplier_categories FOR INSERT TO authenticated
  WITH CHECK ((SELECT tiene_permiso('mantenimiento.gestionar.categorias_proveedor')));
DROP POLICY IF EXISTS supplier_categories_update ON supplier_categories;
CREATE POLICY supplier_categories_update ON supplier_categories FOR UPDATE TO authenticated
  USING ((SELECT tiene_permiso('mantenimiento.gestionar.categorias_proveedor')))
  WITH CHECK ((SELECT tiene_permiso('mantenimiento.gestionar.categorias_proveedor')));

DO $$
BEGIN
  IF to_regprocedure('public.aplicar_politica_rol_restringido(text)') IS NOT NULL THEN
    PERFORM public.aplicar_politica_rol_restringido('supplier_categories');
  END IF;
END $$;

-- El código de las sembradas no cambia (la app filtra por él).
CREATE OR REPLACE FUNCTION public.supplier_categories_codigo_fijo()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.codigo IS DISTINCT FROM OLD.codigo THEN
    RAISE EXCEPTION 'El código de una categoría no cambia' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_supplier_categories_codigo_fijo ON supplier_categories;
CREATE TRIGGER trg_supplier_categories_codigo_fijo BEFORE UPDATE ON supplier_categories
  FOR EACH ROW EXECUTE FUNCTION public.supplier_categories_codigo_fijo();

-- ─── Categoría obligatoria en cada proveedor ────────────────────────────────────────────────────────────────────
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS categoria_id INTEGER REFERENCES supplier_categories(id);
UPDATE suppliers SET categoria_id = (SELECT id FROM supplier_categories WHERE codigo = 'MANTENIMIENTO_VEHICULOS')
 WHERE categoria_id IS NULL;
ALTER TABLE suppliers ALTER COLUMN categoria_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_suppliers_categoria ON suppliers (categoria_id) WHERE activo;

-- ─── Proveedor elegido de la lista, al lado del texto de siempre ────────────────────────────────────────────────
ALTER TABLE biomedical_equipment ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE vehicle_annual_costs ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE fuel_import_batches  ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;

-- Nombre comparable: minúsculas, sin tildes, solo letras y dígitos («Taller Ñandú S.A.S.» → «tallernandusas»).
CREATE OR REPLACE FUNCTION public.nombre_proveedor_normalizado(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $$
  SELECT NULLIF(regexp_replace(translate(lower(btrim(COALESCE(p, ''))), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc'), '[^a-z0-9]+', '', 'g'), '')
$$;
GRANT EXECUTE ON FUNCTION public.nombre_proveedor_normalizado(TEXT) TO authenticated;

-- Emparejar solo lo inequívoco: un único proveedor con ese nombre normalizado.
WITH unico AS (
  SELECT nombre_proveedor_normalizado(nombre) AS n, min(id) AS id
    FROM suppliers GROUP BY 1 HAVING count(*) = 1
)
UPDATE maintenance_records m SET supplier_id = u.id
  FROM unico u
 WHERE m.supplier_id IS NULL AND u.n = nombre_proveedor_normalizado(m.proveedor);

WITH unico AS (
  SELECT nombre_proveedor_normalizado(nombre) AS n, min(id) AS id
    FROM suppliers GROUP BY 1 HAVING count(*) = 1
)
UPDATE biomedical_equipment b SET supplier_id = u.id
  FROM unico u
 WHERE b.supplier_id IS NULL AND u.n = nombre_proveedor_normalizado(b.proveedor_nombre);

WITH unico AS (
  SELECT nombre_proveedor_normalizado(nombre) AS n, min(id) AS id
    FROM suppliers GROUP BY 1 HAVING count(*) = 1
)
UPDATE vehicle_annual_costs c SET supplier_id = u.id
  FROM unico u
 WHERE c.supplier_id IS NULL AND u.n = nombre_proveedor_normalizado(c.proveedor);

-- Rollback:
-- ALTER TABLE fuel_import_batches DROP COLUMN IF EXISTS supplier_id;
-- ALTER TABLE vehicle_annual_costs DROP COLUMN IF EXISTS supplier_id;
-- ALTER TABLE biomedical_equipment DROP COLUMN IF EXISTS supplier_id;
-- ALTER TABLE suppliers DROP COLUMN IF EXISTS categoria_id;
-- DROP FUNCTION IF EXISTS public.nombre_proveedor_normalizado(TEXT);
-- DROP TABLE IF EXISTS supplier_categories; DROP FUNCTION IF EXISTS public.supplier_categories_codigo_fijo();
-- (maintenance_records.supplier_id es de la 002: no se toca; los ids emparejados quedan.)
