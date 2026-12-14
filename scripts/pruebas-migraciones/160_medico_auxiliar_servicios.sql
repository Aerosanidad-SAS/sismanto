-- Prueba de la migración 160 contra la base, sin dejar cambios: todo corre dentro de BEGIN … ROLLBACK.
-- Uso: aplicar el contenido de 160 y luego este archivo en la misma transacción (ver la descripción del PR).
-- Falla con una excepción si algún rol puede más o menos de lo esperado.
DO $prueba$
DECLARE
  caso record;
  uid uuid;
  centros int;
  puede_crear boolean;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('MEDICO', false), ('AUXILIAR_ENFERMERIA', false), ('REGULACION', true), ('ANALISTA', true), ('ADMIN', true)
    ) AS t(rol, crea)
  LOOP
    SELECT up.user_id INTO uid
      FROM user_profiles up JOIN roles r ON r.id = up.role_id
     WHERE r.codigo = caso.rol AND up.activo
       AND (caso.rol NOT IN ('MEDICO','AUXILIAR_ENFERMERIA','REGULACION') OR up.operational_center_id IS NOT NULL)
     LIMIT 1;
    IF uid IS NULL THEN RAISE NOTICE '% sin usuario activo: omitido', caso.rol; CONTINUE; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;

    SELECT count(*) INTO centros FROM operational_centers;
    IF caso.rol IN ('MEDICO','AUXILIAR_ENFERMERIA','REGULACION') AND centros < 1 THEN
      RAISE EXCEPTION '% no lee su propio centro', caso.rol;
    END IF;

    BEGIN
      INSERT INTO medical_services (nombre_completo, tipo_servicio, operational_center_id, ciudad_registro)
      SELECT 'TEST-160', 'TAB SIMPLE', up.operational_center_id,
             CASE oc.codigo WHEN 'CRA_BOGOTA' THEN 'BOGOTA' ELSE 'MEDELLIN' END
        FROM user_profiles up LEFT JOIN operational_centers oc ON oc.id = up.operational_center_id
       WHERE up.user_id = uid;
      puede_crear := true;
      RAISE EXCEPTION USING errcode = 'P0999';  -- deshace el insert de este caso
    EXCEPTION
      WHEN sqlstate 'P0999' THEN NULL;
      WHEN insufficient_privilege THEN puede_crear := false;
    END;

    RESET ROLE;
    IF puede_crear IS DISTINCT FROM caso.crea THEN
      RAISE EXCEPTION '% crear servicio: esperado %, obtenido %', caso.rol, caso.crea, puede_crear;
    END IF;
    RAISE NOTICE '% ok: centros visibles %, crea servicio %', caso.rol, centros, puede_crear;
    puede_crear := NULL;
  END LOOP;
END
$prueba$;
