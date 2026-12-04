-- ============================================================
-- Migración 147: anticipación de los avisos por tiempo (decisión de Daniel, 2026-11-30)
--
-- Los ítems del plan por días avisan faltando 1 mes y otra vez faltando 15 días (antes 30/7). Los ítems por km ya
-- avisaban faltando 500 y 200 km. Se excluyen los de intervalo de 30 días o menos: con 30 días de anticipación
-- quedarían siempre en alerta.
--
-- Idempotente. Rollback: UPDATE maintenance_plan_items SET alerta_roja_dias = 7 WHERE COALESCE(intervalo_km, 0) = 0 AND intervalo_dias > 30;
-- ============================================================

UPDATE maintenance_plan_items
   SET alerta_naranja_dias = 30,
       alerta_roja_dias = 15
 WHERE COALESCE(intervalo_km, 0) = 0
   AND intervalo_dias > 30;
