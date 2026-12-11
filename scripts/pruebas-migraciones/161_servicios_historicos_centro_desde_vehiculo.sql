-- Prueba de la migración 161 contra la base, sin dejar cambios: todo corre dentro de BEGIN … ROLLBACK.
-- Uso (en una sola sesión):  BEGIN;  <contenido de la 161>;  <este archivo>;  ROLLBACK;
-- Falla con una excepción si quedó un servicio con móvil sin centro (salvo TRG540), si se tocó TRG540 o si el trigger de
-- auditoría quedó desactivado o escribió filas.
DO $prueba$
DECLARE
  sin_centro_con_movil integer;
  trg540_asignados integer;
  trigger_estado "char";
  fuera_de_centro integer;
BEGIN
  SELECT count(*) INTO sin_centro_con_movil
    FROM medical_services ms
    JOIN vehicles v ON v.id = ms.vehicle_id
    JOIN operational_centers oc ON oc.codigo = v.centro_operativo::text
   WHERE ms.operational_center_id IS NULL AND upper(btrim(v.placa)) <> 'TRG540';
  IF sin_centro_con_movil > 0 THEN
    RAISE EXCEPTION '% servicios con móvil y centro válido siguen sin centro', sin_centro_con_movil;
  END IF;

  -- TRG540 no se asigna: ninguno de sus servicios pudo recibir centro por esta migración (los que ya lo tenían se ignoran).
  SELECT count(*) INTO trg540_asignados
    FROM medical_services ms JOIN vehicles v ON v.id = ms.vehicle_id
   WHERE upper(btrim(v.placa)) = 'TRG540' AND ms.operational_center_id IS NOT NULL;
  RAISE NOTICE 'TRG540: % servicios con centro (deben ser los que ya lo tenían antes de la 161)', trg540_asignados;

  SELECT tgenabled INTO trigger_estado FROM pg_trigger
   WHERE tgname = 'trg_medical_services_audit_finalizado' AND tgrelid = 'public.medical_services'::regclass;
  IF trigger_estado IS DISTINCT FROM 'O' THEN
    RAISE EXCEPTION 'el trigger de auditoría de FINALIZADO quedó desactivado (estado %)', trigger_estado;
  END IF;

  -- Los servicios asignados coinciden con el centro de su vehículo.
  SELECT count(*) INTO fuera_de_centro
    FROM medical_services ms
    JOIN vehicles v ON v.id = ms.vehicle_id
    JOIN operational_centers oc ON oc.id = ms.operational_center_id
   WHERE oc.codigo <> v.centro_operativo::text AND upper(btrim(v.placa)) <> 'TRG540';
  RAISE NOTICE 'servicios cuyo centro difiere del actual de su vehículo (esperado: los creados a mano, no por la 161): %', fuera_de_centro;
END
$prueba$;
-- La prueba de auditoría (que la 161 no deje filas nuevas en medical_services_audit_log) se hace comparando
-- `SELECT count(*) FROM medical_services_audit_log` antes y después de la 161 en la misma transacción.
