-- ============================================================
-- Migración 181: permisos de «fuera de circulación» en las bases que ya tenían la 172
--
-- La 172 se regeneró con estos dos permisos cuando dev ya la había aplicado, así que allí nunca entraron
-- y ni el ADMIN veía los botones de FDC (159). Donde la 172 entra por primera vez, esto no cambia nada.
-- Rollback: no hace falta; son las mismas filas de la 172.
-- ============================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden, tipo) VALUES
  ('vehiculos.gestionar.circulacion', 'vehiculos', 'gestionar', 'Marcar o reintegrar un vehículo fuera de circulación y cargarle costos (override)', false, 1112, 'accion'),
  ('vehiculos.ver.circulacion', 'vehiculos', 'ver', 'Ver la bitácora de retiros y reintegros de circulación de un vehículo', false, 1113, 'accion')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
  ('vehiculos.gestionar.circulacion', 'ADMIN'),
  ('vehiculos.ver.circulacion', 'ADMIN'),
  ('vehiculos.ver.circulacion', 'ANALISTA'),
  ('vehiculos.ver.circulacion', 'COORDINACION'),
  ('vehiculos.ver.circulacion', 'GERENCIAL'),
  ('vehiculos.ver.circulacion', 'MANTENIMIENTO'),
  ('vehiculos.ver.circulacion', 'REGULACION')
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

COMMIT;
