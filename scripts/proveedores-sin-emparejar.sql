-- Proveedores escritos como texto que la migración 174 NO emparejó con el catálogo (solo lectura).
-- Para que Daniel decida: crear el proveedor que falta, unificar duplicados o corregir el texto. Después, volver a
-- correr la 174 (es idempotente) empareja lo que ya sea inequívoco.
--
-- Uso (solo lectura): psql "$DATABASE_URL" -f scripts/proveedores-sin-emparejar.sql
-- motivo: «Sin proveedor con ese nombre» o «Coincide con N proveedores» (duplicados en el catálogo).
WITH textos AS (
  SELECT 'Mantenimientos' AS origen, proveedor AS texto FROM maintenance_records WHERE supplier_id IS NULL
  UNION ALL
  SELECT 'Equipos biomédicos', proveedor_nombre FROM biomedical_equipment WHERE supplier_id IS NULL
  UNION ALL
  SELECT 'Costos anuales (SOAT, póliza, RTM)', proveedor FROM vehicle_annual_costs WHERE supplier_id IS NULL
),
catalogo AS (
  SELECT nombre_proveedor_normalizado(nombre) AS n, count(*) AS cuantos, string_agg(nombre || ' (#' || id || ')', '; ' ORDER BY id) AS nombres
    FROM suppliers GROUP BY 1
)
SELECT t.origen,
       btrim(t.texto) AS texto,
       count(*)::int AS veces,
       CASE WHEN c.cuantos IS NULL THEN 'Sin proveedor con ese nombre'
            ELSE 'Coincide con ' || c.cuantos || ' proveedores: ' || c.nombres END AS motivo
  FROM textos t
  LEFT JOIN catalogo c ON c.n = nombre_proveedor_normalizado(t.texto)
 WHERE nombre_proveedor_normalizado(t.texto) IS NOT NULL
 GROUP BY t.origen, btrim(t.texto), c.cuantos, c.nombres
 ORDER BY t.origen, count(*) DESC, btrim(t.texto);
