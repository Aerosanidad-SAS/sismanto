-- 168 · Bitácora: acción CONSULTAR (quién abrió una historia clínica en Goujana y desde qué servicio). Idempotente.
--
-- Es una lectura de datos clínicos: no cabe en INSERTAR/MODIFICAR/… sin disfrazarse. Se amplía la lista de acciones
-- permitidas de `audit_log` conservando las anteriores (082). Debe aplicarse ANTES de desplegar el código.
-- Cambiar el CHECK es DDL: no toca las filas (el trigger de inmutabilidad solo bloquea UPDATE/DELETE/TRUNCATE).

ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check
  CHECK (action IN ('INSERTAR','MODIFICAR','ELIMINAR','LOGIN','LOGOUT','NOTIFICAR','ERROR','EXPORTAR','CONSULTAR'));
