-- La lista de servicios ordena por fecha de registro descendente con los vacíos al final. El índice anterior
-- (idx_medical_services_fecha, ascendente) no sirve para ese orden: cada página leía y ordenaba la tabla entera.
-- Solo agrega un índice; es seguro repetirla.
-- Si otra escritura larga tiene la tabla, falla a los 5 s (y se relanza) en vez de dejar encoladas las nuevas.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS idx_medical_services_lista
  ON medical_services (fecha_hora_registro DESC NULLS LAST, id DESC);
COMMIT;
