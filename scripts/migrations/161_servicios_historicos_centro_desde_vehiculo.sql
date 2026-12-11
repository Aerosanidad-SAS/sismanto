-- ============================================================
-- Migración 161: centro operativo de los servicios históricos, tomado del vehículo (issue #341)
--
-- ~41.500 servicios del histórico de SISRES quedaron sin `operational_center_id`. La política de lectura de la 127 los recorta
-- por `ciudad_registro`, pero esa ciudad no siempre es la de quien operó el servicio (48 servicios «MEDELLÍN» los atendieron
-- móviles de Bogotá). El parche de la aplicación (#329, `servicios-centro-servidor.ts`) los esconde en pantalla, pero la
-- base seguía devolviéndolos a quien llamara a la API con su sesión.
--
-- Esta migración asigna a cada servicio sin centro y con vehículo el centro del vehículo (`vehicles.centro_operativo`, enum
-- cuyos valores coinciden con `operational_centers.codigo`; es la misma regla de la 059 para los servicios nuevos). Desde ahí
-- la lectura va por `operational_center_id = get_user_center()` y ya no depende de `ciudad_registro`.
--
-- EXCLUYE el vehículo TRG540: cambió de ciudad y lo anterior al traslado es de Bogotá; con la regla del centro ACTUAL quedaría
-- todo mal asignado. Sigue sin centro hasta que Daniel dé la fecha exacta del traslado (#347) y se asigne por tramos.
--
-- Qué NO toca: servicios sin vehículo (conservan la regla de la 127 por ciudad de registro), servicios que ya tienen centro,
-- vehículos sin centro o con un centro que no existe en `operational_centers`. No borra nada ni cambia el esquema ni la política
-- de la 127 (tras esta migración, lo que le queda sin centro y con móvil es solo TRG540).
--
-- Triggers de `medical_services`: ninguno reescribe `updated_at` (la tabla no tiene ese disparador). El único que actuaría es
-- `trg_medical_services_audit_finalizado` (055): casi todo el histórico está FINALIZADO y escribiría ~40.000 filas de auditoría
-- con `changed_by` nulo, como si alguien hubiera editado cada servicio. Esta es una corrección de datos, no una edición de un
-- usuario, así que ese trigger se desactiva SOLO durante este UPDATE y se vuelve a activar en la misma sentencia. El candado de
-- FINALIZADO es una política RLS (no aplica al dueño de la tabla que corre la migración) y el trigger de la 145 solo reacciona si
-- cambia el vehículo, la tripulación o la confirmación. Si el UPDATE falla, la transacción deshace también el DISABLE.
--
-- Idempotente (solo toca filas con `operational_center_id IS NULL`). No destructiva.
--
-- Contar antes de aplicar (lo que cambia):
--   SELECT count(*) FROM medical_services ms JOIN vehicles v ON v.id = ms.vehicle_id
--     JOIN operational_centers oc ON oc.codigo = v.centro_operativo::text
--    WHERE ms.operational_center_id IS NULL AND upper(btrim(v.placa)) <> 'TRG540';
--
-- Rollback: la columna no guarda quién asignó el centro, así que para deshacer hay que guardar antes los ids (la misma consulta
-- de arriba con `SELECT ms.id`) y después `UPDATE medical_services SET operational_center_id = NULL WHERE id IN (<ids>);`.
-- ============================================================

-- Todo en un solo bloque DO: es una sola sentencia, así que el DISABLE/ENABLE del trigger y el UPDATE son atómicos aunque
-- quien la corra no use una transacción (si el UPDATE falla, el trigger vuelve a quedar activo).
DO $$
DECLARE
  asignados integer;
  pendientes_con_movil integer;
BEGIN
  ALTER TABLE medical_services DISABLE TRIGGER trg_medical_services_audit_finalizado;

  UPDATE medical_services ms
  SET operational_center_id = oc.id
  FROM vehicles v
  JOIN operational_centers oc ON oc.codigo = v.centro_operativo::text
  WHERE ms.vehicle_id = v.id
    AND ms.operational_center_id IS NULL
    AND upper(btrim(v.placa)) <> 'TRG540';
  GET DIAGNOSTICS asignados = ROW_COUNT;

  ALTER TABLE medical_services ENABLE TRIGGER trg_medical_services_audit_finalizado;

  SELECT count(*) INTO pendientes_con_movil
    FROM medical_services WHERE operational_center_id IS NULL AND vehicle_id IS NOT NULL;
  RAISE NOTICE '161: % servicios históricos con centro asignado desde su vehículo; % siguen sin centro con vehículo (TRG540 y vehículos sin centro válido)',
    asignados, pendientes_con_movil;
END
$$;
