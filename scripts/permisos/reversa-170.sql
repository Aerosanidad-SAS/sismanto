-- ============================================================
-- Reversa de la migración 170: vuelve las reglas de acceso y las funciones exactamente a como estaban en la 169 y
-- borra los permisos. GENERADA por scripts/permisos/generar-170.mjs. Probada por scripts/permisos/verificar-170.mjs.
--
-- No es una migración registrada: se corre a mano (psql -f) solo si hay que deshacer la 170, y después se borra la
-- fila '170_permisos_por_rol.sql' de schema_migrations. Los roles creados después de la 170 se pierden si tienen
-- usuarios: la reversa se detiene antes de borrar nada si hay alguno.
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM roles WHERE NOT es_sistema) THEN
    RAISE EXCEPTION 'Hay roles creados después de la 170: pasa sus usuarios a un rol del sistema y elimínalos primero';
  END IF;
END $$;

ALTER POLICY "airlines_write" ON public."airlines"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "audit_log_select" ON public."audit_log"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "select_biomedical_alerts_log" ON public."biomedical_alerts_log"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_checklists_select" ON public."biomedical_checklists"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying])::text[])));

ALTER POLICY "biomedical_checklists_write" ON public."biomedical_checklists"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "biomedical_equipment_delete" ON public."biomedical_equipment"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "biomedical_equipment_insert" ON public."biomedical_equipment"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_equipment_select" ON public."biomedical_equipment"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying, 'MEDICO'::character varying, 'AUXILIAR_ENFERMERIA'::character varying])::text[])));

ALTER POLICY "biomedical_equipment_update" ON public."biomedical_equipment"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_equipment_write" ON public."biomedical_equipment"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_documents_delete" ON public."biomedical_equipment_documents"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "biomedical_documents_insert" ON public."biomedical_equipment_documents"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_documents_select" ON public."biomedical_equipment_documents"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying])::text[])));

ALTER POLICY "biomedical_maintenance_delete" ON public."biomedical_maintenance"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "biomedical_maintenance_insert" ON public."biomedical_maintenance"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_maintenance_select" ON public."biomedical_maintenance"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying])::text[])));

ALTER POLICY "biomedical_maintenance_update" ON public."biomedical_maintenance"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_maintenance_write" ON public."biomedical_maintenance"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "biomedical_plantillas_select" ON public."biomedical_plantillas_texto"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying])::text[])));

ALTER POLICY "biomedical_plantillas_write" ON public."biomedical_plantillas_texto"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "campos_obligatorios_write" ON public."campos_obligatorios"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "captacion_campos_write" ON public."captacion_campos_obligatorios"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "captacion_procedimientos_delete" ON public."captacion_procedimientos"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "captacion_procedimientos_update" ON public."captacion_procedimientos"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "captaciones_delete" ON public."captaciones_aeroportuarias"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "captaciones_update" ON public."captaciones_aeroportuarias"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "checklist_groups_delete_admin" ON public."checklist_groups"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "checklist_groups_insert_admin" ON public."checklist_groups"
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "checklist_groups_update_admin" ON public."checklist_groups"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "checklist_items_delete_admin" ON public."checklist_items"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "checklist_items_insert_admin" ON public."checklist_items"
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "checklist_items_update_admin" ON public."checklist_items"
  USING (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "cie10_delete" ON public."cie10"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "cie10_insert" ON public."cie10"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "cie10_update" ON public."cie10"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "cie10_write" ON public."cie10"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "clients_delete" ON public."clients"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "clients_insert" ON public."clients"
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])));

ALTER POLICY "clients_select" ON public."clients"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying, 'MEDICO'::character varying, 'AUXILIAR_ENFERMERIA'::character varying, 'VISTA'::character varying])::text[])));

ALTER POLICY "clients_update" ON public."clients"
  USING (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])));

ALTER POLICY "clients_write" ON public."clients"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "company_settings_update" ON public."company_settings"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "cotizaciones_ruta_delete" ON public."cotizaciones_ruta"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "cotizaciones_ruta_insert" ON public."cotizaciones_ruta"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "cotizaciones_ruta_select" ON public."cotizaciones_ruta"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "daily_check_items_insert" ON public."daily_check_items"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND ((((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota))) OR ((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))))));

ALTER POLICY "daily_check_items_select" ON public."daily_check_items"
  USING ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text, ('COORDINACION'::character varying)::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (dc.user_id = ( SELECT auth.uid() AS uid))))))));

ALTER POLICY "daily_check_items_update" ON public."daily_check_items"
  USING ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND ((((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota))) OR ((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((dc.id = daily_check_items.daily_check_id) AND ((((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota))) OR ((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))))));

ALTER POLICY "coord_select_daily_checks" ON public."daily_checks"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "insert_daily_checks" ON public."daily_checks"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (user_id = ( SELECT auth.uid() AS uid)) AND (fecha = ( SELECT hoy_bogota() AS hoy_bogota)) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = daily_checks.vehicle_id)))));

ALTER POLICY "select_daily_checks" ON public."daily_checks"
  USING ((((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text])) OR (((get_user_role())::text = 'OVEM'::text) AND (user_id = auth.uid()))));

ALTER POLICY "update_daily_checks" ON public."daily_checks"
  USING ((((get_user_role())::text = 'OVEM'::text) AND (user_id = auth.uid()) AND (fecha = hoy_bogota())))
  WITH CHECK ((((get_user_role())::text = 'OVEM'::text) AND (user_id = auth.uid()) AND (fecha = hoy_bogota())));

ALTER POLICY "driver_events_select" ON public."driver_events"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'GERENCIAL'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'COORDINACION'::text) AND (centro_operativo_id = ( SELECT get_user_center() AS get_user_center))) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['REGULACION'::character varying, 'MANTENIMIENTO'::character varying])::text[])) AND (reportado_por = auth.uid())) OR ((conductor_id = auth.uid()) AND ((estado)::text = ANY ((ARRAY['REGISTRADO'::character varying, 'EN_DESCARGOS'::character varying, 'CERRADO'::character varying])::text[])))));

ALTER POLICY "eps_delete" ON public."eps"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "eps_insert" ON public."eps"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "eps_update" ON public."eps"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "select_expiry_alerts_log" ON public."expiry_alerts_log"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying])::text[])));

ALTER POLICY "farmacia_conteos_select" ON public."farmacia_conteos"
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying, 'REGULACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "farmacia_item_propiedades_write" ON public."farmacia_item_propiedades"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_items_write" ON public."farmacia_items"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_lista_items_write" ON public."farmacia_lista_items"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_listas_write" ON public."farmacia_listas"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_movimientos_insert" ON public."farmacia_movimientos"
  WITH CHECK ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])) AND (user_id = ( SELECT auth.uid() AS uid))));

ALTER POLICY "farmacia_movimientos_select" ON public."farmacia_movimientos"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying])::text[])) OR farmacia_puede_contar(ubicacion_id)));

ALTER POLICY "farmacia_principios_control_write" ON public."farmacia_principios_control"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_propiedades_write" ON public."farmacia_propiedades"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_ubicacion_responsables_select" ON public."farmacia_ubicacion_responsables"
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[]))));

ALTER POLICY "farmacia_ubicacion_responsables_write" ON public."farmacia_ubicacion_responsables"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "farmacia_ubicaciones_write" ON public."farmacia_ubicaciones"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'FARMACIA'::character varying])::text[])));

ALTER POLICY "fib_insert" ON public."fuel_import_batches"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "fib_select" ON public."fuel_import_batches"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying, 'GERENCIAL'::character varying])::text[])));

ALTER POLICY "coord_select_fuel_logs" ON public."fuel_logs"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "delete_fuel_logs" ON public."fuel_logs"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_fuel_logs" ON public."fuel_logs"
  WITH CHECK ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((get_user_role())::text = 'OVEM'::text) AND (registrado_por = auth.uid()) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = fuel_logs.vehicle_id))))));

ALTER POLICY "select_fuel_logs" ON public."fuel_logs"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text])));

ALTER POLICY "select_fuel_logs_own" ON public."fuel_logs"
  USING ((((get_user_role())::text = 'OVEM'::text) AND (registrado_por = auth.uid())));

ALTER POLICY "update_fuel_logs" ON public."fuel_logs"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "incident_reportes_insert" ON public."incident_reportes"
  WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND ((get_user_role())::text = ANY ((ARRAY['OVEM'::character varying, 'ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'REGULACION'::character varying])::text[])) AND (EXISTS ( SELECT 1
   FROM incidents i
  WHERE ((i.id = incident_reportes.incident_id) AND (i.estado = ANY (ARRAY['ABIERTO'::incident_status, 'EN_PROCESO'::incident_status])))))));

ALTER POLICY "coord_select_incidents" ON public."incidents"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'COORDINACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id))))));

ALTER POLICY "delete_incidents" ON public."incidents"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_incidents" ON public."incidents"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = incidents.vehicle_id)))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "select_incidents" ON public."incidents"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = incidents.vehicle_id)))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "update_incidents" ON public."incidents"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))))
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = incidents.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "inventario_notificaciones_admin" ON public."inventario_notificaciones_config"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "invoice_jobs_select" ON public."invoice_jobs"
  USING ((EXISTS ( SELECT 1
   FROM (user_profiles up
     JOIN roles r ON ((r.id = up.role_id)))
  WHERE ((up.user_id = auth.uid()) AND (up.activo = true) AND ((r.codigo)::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text]))))));

ALTER POLICY "invoice_jobs_update" ON public."invoice_jobs"
  USING ((EXISTS ( SELECT 1
   FROM (user_profiles up
     JOIN roles r ON ((r.id = up.role_id)))
  WHERE ((up.user_id = auth.uid()) AND (up.activo = true) AND ((r.codigo)::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text]))))));

ALTER POLICY "insert_maintenance_categories" ON public."maintenance_categories"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_maintenance_categories" ON public."maintenance_categories"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "update_maintenance_categories" ON public."maintenance_categories"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "maintenance_items_delete" ON public."maintenance_items"
  USING (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[]))));

ALTER POLICY "maintenance_items_insert" ON public."maintenance_items"
  WITH CHECK (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text]))));

ALTER POLICY "maintenance_items_update" ON public."maintenance_items"
  USING (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text]))))
  WITH CHECK (((EXISTS ( SELECT 1
   FROM maintenance_records mr
  WHERE (mr.id_manto = maintenance_items.maintenance_record_id))) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text]))));

ALTER POLICY "maintenance_pending_insert" ON public."maintenance_pending"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text])) AND (created_by = ( SELECT auth.uid() AS uid))));

ALTER POLICY "maintenance_pending_select" ON public."maintenance_pending"
  USING (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text])));

ALTER POLICY "maintenance_pending_update" ON public."maintenance_pending"
  USING (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text])))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text])));

ALTER POLICY "coord_select_mpi" ON public."maintenance_plan_items"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "mpi_delete" ON public."maintenance_plan_items"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "mpi_insert" ON public."maintenance_plan_items"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "mpi_update" ON public."maintenance_plan_items"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "coord_select_maintenance_records" ON public."maintenance_records"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "delete_maintenance_records" ON public."maintenance_records"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_maintenance_records" ON public."maintenance_records"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "select_maintenance_records" ON public."maintenance_records"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "update_maintenance_records" ON public."maintenance_records"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "delete_maintenance_schedule" ON public."maintenance_schedule"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_maintenance_schedule" ON public."maintenance_schedule"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_maintenance_schedule" ON public."maintenance_schedule"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text])));

ALTER POLICY "update_maintenance_schedule" ON public."maintenance_schedule"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "medical_assessments_delete" ON public."medical_assessments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'MEDICO'::text) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))));

ALTER POLICY "medical_assessments_insert" ON public."medical_assessments"
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'MEDICO'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "medical_assessments_select" ON public."medical_assessments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['REGULACION'::character varying, 'COORDINACION'::character varying, 'MEDICO'::character varying, 'AUXILIAR_ENFERMERIA'::character varying])::text[])) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))));

ALTER POLICY "medical_assessments_update" ON public."medical_assessments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'MEDICO'::text) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))))
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'MEDICO'::text) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = medical_assessments.patient_id)))))));

ALTER POLICY "medical_providers_delete" ON public."medical_providers"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "medical_providers_insert" ON public."medical_providers"
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])));

ALTER POLICY "medical_providers_update" ON public."medical_providers"
  USING (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])));

ALTER POLICY "medical_services_delete" ON public."medical_services"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "medical_services_insert" ON public."medical_services"
  WITH CHECK ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[])) AND (((get_user_role())::text <> 'REGULACION'::text) OR servicio_visible_para_mi(operational_center_id, (ciudad_registro)::text))));

ALTER POLICY "medical_services_select" ON public."medical_services"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying, 'GERENCIAL'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['REGULACION'::character varying, 'COORDINACION'::character varying])::text[])) AND ((( SELECT get_user_center() AS get_user_center) IS NULL) OR (operational_center_id = ( SELECT get_user_center() AS get_user_center)) OR ((operational_center_id IS NULL) AND ((( SELECT prefijo_ciudad_de_mi_centro() AS prefijo_ciudad_de_mi_centro) IS NULL) OR ((ciudad_registro)::text ~~* (( SELECT prefijo_ciudad_de_mi_centro() AS prefijo_ciudad_de_mi_centro) || '%'::text)))))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (ovem_user_id = ( SELECT auth.uid() AS uid))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'MEDICO'::text) AND (medico_user_id = ( SELECT auth.uid() AS uid))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'AUXILIAR_ENFERMERIA'::text) AND (auxiliar_user_id = ( SELECT auth.uid() AS uid)))));

ALTER POLICY "medical_services_update" ON public."medical_services"
  USING (
CASE
    WHEN ((etapa)::text = 'FINALIZADO'::text) THEN ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'REGULACION'::character varying])::text[]))
    ELSE (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[])) OR (((get_user_role())::text = 'OVEM'::text) AND (ovem_user_id = auth.uid())) OR (((get_user_role())::text = 'MEDICO'::text) AND (medico_user_id = auth.uid())) OR (((get_user_role())::text = 'AUXILIAR_ENFERMERIA'::text) AND (auxiliar_user_id = auth.uid())))
END)
  WITH CHECK (((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[])) AND (((get_user_role())::text <> 'REGULACION'::text) OR servicio_visible_para_mi(operational_center_id, (ciudad_registro)::text))) OR (((get_user_role())::text = 'OVEM'::text) AND (ovem_user_id = auth.uid())) OR (((get_user_role())::text = 'MEDICO'::text) AND (medico_user_id = auth.uid())) OR (((get_user_role())::text = 'AUXILIAR_ENFERMERIA'::text) AND (auxiliar_user_id = auth.uid()))));

ALTER POLICY "medical_services_audit_log_select" ON public."medical_services_audit_log"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'REGULACION'::character varying])::text[])));

ALTER POLICY "coord_select_mileage_logs" ON public."mileage_logs"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "insert_mileage_logs" ON public."mileage_logs"
  WITH CHECK ((((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])) OR (((get_user_role())::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = mileage_logs.vehicle_id))))));

ALTER POLICY "select_mileage_logs" ON public."mileage_logs"
  USING ((((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])) OR (((get_user_role())::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = mileage_logs.vehicle_id))))));

ALTER POLICY "update_mileage_logs" ON public."mileage_logs"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "notification_log_insert" ON public."notification_log"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'REGULACION'::character varying, 'MEDICO'::character varying, 'AUXILIAR_ENFERMERIA'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "notification_log_select" ON public."notification_log"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "delete_operational_centers" ON public."operational_centers"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_operational_centers" ON public."operational_centers"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_operational_centers" ON public."operational_centers"
  USING ((((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'GERENCIAL'::text, 'REGULACION'::text])) OR (id = get_user_center())));

ALTER POLICY "update_operational_centers" ON public."operational_centers"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "cierres_turno_admin" ON public."ovem_cierres_turno"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "cierres_turno_insert_ovem" ON public."ovem_cierres_turno"
  WITH CHECK ((((get_user_role())::text = 'OVEM'::text) AND (user_id = auth.uid()) AND (fecha = ((now() AT TIME ZONE 'America/Bogota'::text))::date) AND (cerrado_at = now())));

ALTER POLICY "cierres_turno_select" ON public."ovem_cierres_turno"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (user_id = auth.uid())));

ALTER POLICY "patients_delete" ON public."patients"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "patients_insert" ON public."patients"
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'REGULACION'::text, 'MEDICO'::text, 'AUXILIAR_ENFERMERIA'::text, 'ANALISTA'::text])));

ALTER POLICY "patients_select" ON public."patients"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'VISTA'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['REGULACION'::text, 'COORDINACION'::text, 'MEDICO'::text, 'AUXILIAR_ENFERMERIA'::text])) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = patients.id)))))));

ALTER POLICY "patients_update" ON public."patients"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['REGULACION'::text, 'MEDICO'::text, 'AUXILIAR_ENFERMERIA'::text])) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = patients.id)))))))
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['REGULACION'::text, 'MEDICO'::text, 'AUXILIAR_ENFERMERIA'::text])) AND ((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM medical_services ms
  WHERE (ms.patient_id = patients.id)))))));

ALTER POLICY "entregas_turno_insert" ON public."regulacion_entregas_turno"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying])::text[])) AND (entregado_por = ( SELECT auth.uid() AS uid)) AND (NOT (operational_center_id IS DISTINCT FROM ( SELECT get_user_center() AS get_user_center)))));

ALTER POLICY "entregas_turno_leer" ON public."regulacion_entregas_turno"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (leido_at IS NULL) AND (entregado_por <> ( SELECT auth.uid() AS uid)) AND ((( SELECT get_user_center() AS get_user_center) IS NULL) OR (operational_center_id IS NULL) OR (operational_center_id = ( SELECT get_user_center() AS get_user_center)))))
  WITH CHECK ((leido_por = ( SELECT auth.uid() AS uid)));

ALTER POLICY "entregas_turno_select" ON public."regulacion_entregas_turno"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND ((( SELECT get_user_center() AS get_user_center) IS NULL) OR (operational_center_id IS NULL) OR (operational_center_id = ( SELECT get_user_center() AS get_user_center))))));

ALTER POLICY "road_accident_fotos_insert" ON public."road_accident_fotos"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (subido_por = auth.uid()) AND (EXISTS ( SELECT 1
   FROM road_accidents r
  WHERE ((r.id = road_accident_fotos.accident_id) AND (r.reportado_por = auth.uid())))))));

ALTER POLICY "road_accident_fotos_select" ON public."road_accident_fotos"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'GERENCIAL'::text, 'REGULACION'::text, 'COORDINACION'::text, 'MANTENIMIENTO'::text])) OR (subido_por = auth.uid())));

ALTER POLICY "delete_road_accidents" ON public."road_accidents"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_road_accidents" ON public."road_accidents"
  WITH CHECK ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'REGULACION'::character varying])::text[])) OR (((get_user_role())::text = 'OVEM'::text) AND (reportado_por = auth.uid()) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = road_accidents.vehicle_id))))));

ALTER POLICY "select_road_accidents" ON public."road_accidents"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying])::text[])) OR (reportado_por = auth.uid())));

ALTER POLICY "update_road_accidents" ON public."road_accidents"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'REGULACION'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'REGULACION'::character varying])::text[])));

ALTER POLICY "rol_modulo_oculto_write" ON public."rol_modulo_oculto"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "select_roles" ON public."roles"
  USING ((((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('REGULACION'::character varying)::text])) OR (id = ( SELECT user_profiles.role_id
   FROM user_profiles
  WHERE ((user_profiles.user_id = auth.uid()) AND (user_profiles.activo = true))
 LIMIT 1))));

ALTER POLICY "insert_service_types" ON public."service_types"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_service_types" ON public."service_types"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "update_service_types" ON public."service_types"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "servicio_opciones_write" ON public."servicio_opciones_campo"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "sispro_aeropuertos_write" ON public."sispro_aeropuertos"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "sispro_aeropuertos_atencion_write" ON public."sispro_aeropuertos_atencion"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "sispro_ips_write" ON public."sispro_ips"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "sispro_paises_write" ON public."sispro_paises"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "sisres_archivo_select" ON public."sisres_archivo"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "delete_suppliers" ON public."suppliers"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_suppliers" ON public."suppliers"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_suppliers" ON public."suppliers"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "update_suppliers" ON public."suppliers"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "write_supply_check_items" ON public."supply_check_items"
  USING ((EXISTS ( SELECT 1
   FROM supply_checks sc
  WHERE ((sc.id = supply_check_items.supply_check_id) AND (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR ((sc.user_id = auth.uid()) AND (sc.fecha = hoy_bogota())))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM supply_checks sc
  WHERE ((sc.id = supply_check_items.supply_check_id) AND (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR ((sc.user_id = auth.uid()) AND (sc.fecha = hoy_bogota())))))));

ALTER POLICY "insert_supply_checks" ON public."supply_checks"
  WITH CHECK ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((get_user_role())::text = 'AUXILIAR_ENFERMERIA'::text) AND (user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = supply_checks.vehicle_id))))));

ALTER POLICY "select_supply_checks" ON public."supply_checks"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying])::text[])) OR (user_id = auth.uid())));

ALTER POLICY "update_supply_checks" ON public."supply_checks"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR ((user_id = auth.uid()) AND (fecha = hoy_bogota()))))
  WITH CHECK ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR ((user_id = auth.uid()) AND (fecha = hoy_bogota()))));

ALTER POLICY "ti_acta_entrega_select" ON public."ti_acta_entrega"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_acta_entrega_write" ON public."ti_acta_entrega"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_baja_equipo_select" ON public."ti_baja_equipo"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_baja_equipo_write" ON public."ti_baja_equipo"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_diagnostico_select" ON public."ti_diagnostico"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_diagnostico_write" ON public."ti_diagnostico"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_diagnostico_repuestos_select" ON public."ti_diagnostico_repuestos"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_diagnostico_repuestos_write" ON public."ti_diagnostico_repuestos"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_firma_tokens_select" ON public."ti_firma_tokens"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_prestamo_equipo_select" ON public."ti_prestamo_equipo"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ti_prestamo_equipo_write" ON public."ti_prestamo_equipo"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "ticket_areas_select" ON public."ticket_areas"
  USING ((activo OR ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "ticket_areas_write" ON public."ticket_areas"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "ticket_categorias_select" ON public."ticket_categorias"
  USING ((activo OR ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "ticket_categorias_write" ON public."ticket_categorias"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "ticket_config_write" ON public."ticket_config"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "ticket_correos_all" ON public."ticket_correos_gestores"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "ticket_sedes_select" ON public."ticket_sedes"
  USING ((activo OR ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "ticket_sedes_write" ON public."ticket_sedes"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "tickets_delete" ON public."tickets"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "tickets_disp_write" ON public."tickets_disponibilidad_mensual"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "ta_select" ON public."training_assignments"
  USING (((user_id = auth.uid()) OR ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[]))));

ALTER POLICY "ta_write" ON public."training_assignments"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "tqo_write" ON public."training_question_options"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "tq_write" ON public."training_questions"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "tres_select" ON public."training_responses"
  USING (((EXISTS ( SELECT 1
   FROM (training_sessions ts
     JOIN training_assignments ta ON ((ta.id = ts.assignment_id)))
  WHERE ((ts.id = training_responses.session_id) AND (ta.user_id = auth.uid())))) OR ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[]))));

ALTER POLICY "tres_update" ON public."training_responses"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "ts_select" ON public."training_sessions"
  USING (((EXISTS ( SELECT 1
   FROM training_assignments ta
  WHERE ((ta.id = training_sessions.assignment_id) AND (ta.user_id = auth.uid())))) OR ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[]))));

ALTER POLICY "ts_update" ON public."training_sessions"
  USING (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[])))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[])));

ALTER POLICY "tr_select" ON public."trainings"
  USING (((activo = true) OR ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[]))));

ALTER POLICY "tr_write" ON public."trainings"
  USING (((get_user_role())::text = 'ADMIN'::text))
  WITH CHECK (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "user_profile_extra_admin" ON public."user_profile_extra"
  USING (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text))
  WITH CHECK (((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text));

ALTER POLICY "user_profile_extra_select" ON public."user_profile_extra"
  USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text)));

ALTER POLICY "coord_select_user_profiles" ON public."user_profiles"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "insert_user_profiles" ON public."user_profiles"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text) OR (((( SELECT get_user_role() AS get_user_role))::text = 'ANALISTA'::text) AND (role_id <> ( SELECT roles.id
   FROM roles
  WHERE ((roles.codigo)::text = 'ADMIN'::text))))));

ALTER POLICY "select_user_profiles" ON public."user_profiles"
  USING ((((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('REGULACION'::character varying)::text])) OR (auth.uid() = user_id)));

ALTER POLICY "update_user_profiles" ON public."user_profiles"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text) OR (((( SELECT get_user_role() AS get_user_role))::text = 'ANALISTA'::text) AND (role_id <> ( SELECT roles.id
   FROM roles
  WHERE ((roles.codigo)::text = 'ADMIN'::text))))))
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text) OR (((( SELECT get_user_role() AS get_user_role))::text = 'ANALISTA'::text) AND (role_id <> ( SELECT roles.id
   FROM roles
  WHERE ((roles.codigo)::text = 'ADMIN'::text))))));

ALTER POLICY "vac_delete" ON public."vehicle_annual_costs"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "vac_insert" ON public."vehicle_annual_costs"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "vac_select" ON public."vehicle_annual_costs"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying])::text[])));

ALTER POLICY "vac_update" ON public."vehicle_annual_costs"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "coord_select_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'COORDINACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id))))));

ALTER POLICY "delete_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "insert_vehicle_assignments" ON public."vehicle_assignments"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id))))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE (v.id = vehicle_assignments.vehicle_id))))));

ALTER POLICY "select_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (user_id = ( SELECT auth.uid() AS uid))) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "update_vehicle_assignments" ON public."vehicle_assignments"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))))
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_assignments.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "select_vehicle_gps_estado" ON public."vehicle_gps_estado"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'ADMIN'::text) OR (((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['REGULACION'::character varying, 'COORDINACION'::character varying])::text[])) AND (EXISTS ( SELECT 1
   FROM vehicles v
  WHERE ((v.id = vehicle_gps_estado.vehicle_id) AND centro_de_flota_visible(v.centro_operativo_id)))))));

ALTER POLICY "coord_select_vml" ON public."vehicle_maintenance_log"
  USING (((get_user_role())::text = 'COORDINACION'::text));

ALTER POLICY "vml_delete" ON public."vehicle_maintenance_log"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "vml_insert" ON public."vehicle_maintenance_log"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])));

ALTER POLICY "vml_update" ON public."vehicle_maintenance_log"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "vms_delete" ON public."vehicle_model_specs"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "vms_insert" ON public."vehicle_model_specs"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "vms_select" ON public."vehicle_model_specs"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying])::text[])));

ALTER POLICY "vms_update" ON public."vehicle_model_specs"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'MANTENIMIENTO'::character varying])::text[])));

ALTER POLICY "no_apto_insert" ON public."vehicle_no_apto_solicitudes"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'OVEM'::character varying])::text[])) AND (solicitado_por = ( SELECT auth.uid() AS uid)) AND ((estado)::text = 'PENDIENTE'::text)));

ALTER POLICY "no_apto_select" ON public."vehicle_no_apto_solicitudes"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (solicitado_por = ( SELECT auth.uid() AS uid))));

ALTER POLICY "operacion_diaria_select" ON public."vehicle_operacion_diaria"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (user_id = auth.uid())));

ALTER POLICY "operacion_diaria_write" ON public."vehicle_operacion_diaria"
  USING ((((get_user_role())::text = 'ADMIN'::text) OR (((get_user_role())::text = 'REGULACION'::text) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))))
  WITH CHECK ((((get_user_role())::text = 'ADMIN'::text) OR (((get_user_role())::text = 'REGULACION'::text) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))));

ALTER POLICY "operador_cambios_select" ON public."vehicle_operador_cambios"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (user_id = auth.uid())));

ALTER POLICY "operador_cambios_write" ON public."vehicle_operador_cambios"
  USING ((((get_user_role())::text = 'ADMIN'::text) OR (((get_user_role())::text = 'REGULACION'::text) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))))
  WITH CHECK ((((get_user_role())::text = 'ADMIN'::text) OR (((get_user_role())::text = 'REGULACION'::text) AND (fecha >= ((now() AT TIME ZONE 'America/Bogota'::text))::date))));

ALTER POLICY "delete_vehicle_service_revenue" ON public."vehicle_service_revenue"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_vehicle_service_revenue" ON public."vehicle_service_revenue"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_vehicle_service_revenue" ON public."vehicle_service_revenue"
  USING (((get_user_role())::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('GERENCIAL'::character varying)::text])));

ALTER POLICY "update_vehicle_service_revenue" ON public."vehicle_service_revenue"
  USING (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])))
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "solicitud_asignacion_insert" ON public."vehicle_solicitudes_asignacion"
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (user_id = ( SELECT auth.uid() AS uid)) AND ((estado)::text = 'PENDIENTE'::text) AND (fecha = hoy_bogota()) AND (revisado_por IS NULL) AND (revisado_at IS NULL) AND (nota_revision IS NULL)));

ALTER POLICY "solicitud_asignacion_select" ON public."vehicle_solicitudes_asignacion"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'REGULACION'::character varying])::text[])) OR (user_id = ( SELECT auth.uid() AS uid))));

ALTER POLICY "vsh_insert" ON public."vehicle_status_history"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM (user_profiles up
     JOIN roles r ON ((r.id = up.role_id)))
  WHERE ((up.user_id = auth.uid()) AND ((r.codigo)::text = ANY (ARRAY[('ADMIN'::character varying)::text, ('ANALISTA'::character varying)::text, ('REGULACION'::character varying)::text, ('MANTENIMIENTO'::character varying)::text])) AND (up.activo = true)))));

ALTER POLICY "vehicle_titulares_select" ON public."vehicle_titulares"
  USING ((((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'REGULACION'::character varying, 'COORDINACION'::character varying, 'MANTENIMIENTO'::character varying])::text[])) OR (user_id = auth.uid())));

ALTER POLICY "vehicle_titulares_write" ON public."vehicle_titulares"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying])::text[])));

ALTER POLICY "coord_select_vehicles" ON public."vehicles"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = 'COORDINACION'::text) AND centro_de_flota_visible(centro_operativo_id)));

ALTER POLICY "delete_vehicles" ON public."vehicles"
  USING (((get_user_role())::text = 'ADMIN'::text));

ALTER POLICY "insert_vehicles" ON public."vehicles"
  WITH CHECK (((get_user_role())::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text])));

ALTER POLICY "select_vehicles" ON public."vehicles"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying, 'GERENCIAL'::character varying, 'MANTENIMIENTO'::character varying, 'OVEM'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND centro_de_flota_visible(centro_operativo_id))));

ALTER POLICY "update_vehicles" ON public."vehicles"
  USING ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND centro_de_flota_visible(centro_operativo_id))))
  WITH CHECK ((((( SELECT get_user_role() AS get_user_role))::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'REGULACION'::text) AND centro_de_flota_visible(centro_operativo_id))));

ALTER POLICY "wa_recipients_delete" ON public."wa_campaign_recipients"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[])));

ALTER POLICY "wa_recipients_insert" ON public."wa_campaign_recipients"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "wa_recipients_select" ON public."wa_campaign_recipients"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "wa_recipients_update" ON public."wa_campaign_recipients"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "wa_campaigns_delete" ON public."wa_campaigns"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[])));

ALTER POLICY "wa_campaigns_insert" ON public."wa_campaigns"
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "wa_campaigns_select" ON public."wa_campaigns"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "wa_campaigns_update" ON public."wa_campaigns"
  USING (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])))
  WITH CHECK (((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying, 'ANALISTA'::character varying])::text[])));

ALTER POLICY "branding_admin_delete" ON storage."objects"
  USING (((bucket_id = 'branding'::text) AND ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "branding_admin_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'branding'::text) AND ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "branding_admin_update" ON storage."objects"
  USING (((bucket_id = 'branding'::text) AND ((get_user_role())::text = 'ADMIN'::text)))
  WITH CHECK (((bucket_id = 'branding'::text) AND ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "campanas_media_delete" ON storage."objects"
  USING (((bucket_id = 'campanas-media'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[])) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

ALTER POLICY "campanas_media_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'campanas-media'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[])) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

ALTER POLICY "campanas_media_select" ON storage."objects"
  USING (((bucket_id = 'campanas-media'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'COORDINACION'::character varying])::text[]))));

ALTER POLICY "equipos_documentos_delete" ON storage."objects"
  USING (((bucket_id = 'equipos-documentos'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying])::text[]))));

ALTER POLICY "equipos_documentos_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'equipos-documentos'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "equipos_documentos_select" ON storage."objects"
  USING (((bucket_id = 'equipos-documentos'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'MANTENIMIENTO'::character varying, 'COORDINACION'::character varying, 'GERENCIAL'::character varying, 'ANALISTA'::character varying, 'VISTA'::character varying])::text[]))));

ALTER POLICY "equipos_fotos_delete" ON storage."objects"
  USING (((bucket_id = 'equipos-fotos'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text]))));

ALTER POLICY "equipos_fotos_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'equipos-fotos'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text, 'ANALISTA'::text]))));

ALTER POLICY "equipos_fotos_select" ON storage."objects"
  USING (((bucket_id = 'equipos-fotos'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text, 'COORDINACION'::text, 'GERENCIAL'::text, 'ANALISTA'::text, 'VISTA'::text]))));

ALTER POLICY "equipos_fotos_update" ON storage."objects"
  USING (((bucket_id = 'equipos-fotos'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text, 'ANALISTA'::text]))))
  WITH CHECK (((bucket_id = 'equipos-fotos'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'MANTENIMIENTO'::text, 'ANALISTA'::text]))));

ALTER POLICY "formatos_firmas_delete" ON storage."objects"
  USING (((bucket_id = 'formatos-firmas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "formatos_firmas_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'formatos-firmas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "formatos_firmas_select" ON storage."objects"
  USING (((bucket_id = 'formatos-firmas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "formatos_firmas_update" ON storage."objects"
  USING (((bucket_id = 'formatos-firmas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[]))))
  WITH CHECK (((bucket_id = 'formatos-firmas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "mantenimiento_soportes_delete" ON storage."objects"
  USING (((bucket_id = 'mantenimiento-soportes'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'MANTENIMIENTO'::text])) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (NOT (EXISTS ( SELECT 1
   FROM maintenance_records r
  WHERE (r.soporte_path = objects.name))))));

ALTER POLICY "mantenimiento_soportes_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'mantenimiento-soportes'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'MANTENIMIENTO'::text])) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

ALTER POLICY "mantenimiento_soportes_select" ON storage."objects"
  USING (((bucket_id = 'mantenimiento-soportes'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'MANTENIMIENTO'::text]))));

ALTER POLICY "servicios_boletas_delete" ON storage."objects"
  USING (((bucket_id = 'servicios-boletas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "servicios_boletas_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'servicios-boletas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "servicios_boletas_select" ON storage."objects"
  USING (((bucket_id = 'servicios-boletas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "servicios_boletas_update" ON storage."objects"
  USING (((bucket_id = 'servicios-boletas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[]))))
  WITH CHECK (((bucket_id = 'servicios-boletas'::text) AND ((get_user_role())::text = ANY ((ARRAY['ADMIN'::character varying, 'REGULACION'::character varying, 'ANALISTA'::character varying])::text[]))));

ALTER POLICY "siniestros_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'siniestros'::text) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM road_accidents r
  WHERE (((r.id)::text = (storage.foldername(objects.name))[1]) AND (r.reportado_por = auth.uid()))))))));

ALTER POLICY "siniestros_select" ON storage."objects"
  USING (((bucket_id = 'siniestros'::text) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'GERENCIAL'::text, 'REGULACION'::text, 'COORDINACION'::text, 'MANTENIMIENTO'::text])) OR (EXISTS ( SELECT 1
   FROM road_accidents r
  WHERE (((r.id)::text = (storage.foldername(objects.name))[1]) AND (r.reportado_por = auth.uid())))))));

ALTER POLICY "tickets_adjuntos_delete" ON storage."objects"
  USING (((bucket_id = 'tickets-adjuntos'::text) AND ((get_user_role())::text = 'ADMIN'::text)));

ALTER POLICY "vehiculos_fotos_delete" ON storage."objects"
  USING (((bucket_id = 'vehiculos-fotos'::text) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))));

ALTER POLICY "vehiculos_fotos_insert" ON storage."objects"
  WITH CHECK (((bucket_id = 'vehiculos-fotos'::text) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))));

ALTER POLICY "vehiculos_fotos_select" ON storage."objects"
  USING (((bucket_id = 'vehiculos-fotos'::text) AND ((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'GERENCIAL'::text, 'REGULACION'::text, 'MANTENIMIENTO'::text, 'OVEM'::text, 'COORDINACION'::text]))));

ALTER POLICY "vehiculos_fotos_update" ON storage."objects"
  USING (((bucket_id = 'vehiculos-fotos'::text) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))))
  WITH CHECK (((bucket_id = 'vehiculos-fotos'::text) AND (((( SELECT get_user_role() AS get_user_role))::text = ANY (ARRAY['ADMIN'::text, 'ANALISTA'::text, 'REGULACION'::text])) OR (((( SELECT get_user_role() AS get_user_role))::text = 'OVEM'::text) AND (EXISTS ( SELECT 1
   FROM daily_checks dc
  WHERE ((('preoperacional-'::text || (dc.id)::text) = (storage.foldername(objects.name))[1]) AND (dc.user_id = ( SELECT auth.uid() AS uid)) AND (dc.fecha = ( SELECT hoy_bogota() AS hoy_bogota)))))))));

CREATE OR REPLACE FUNCTION public.corregir_lectura_km(p_vehicle_id uuid, p_fecha date, p_km_actual integer, p_km_nuevo integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_filas    INTEGER := 0;
  v_n        INTEGER;
  v_inferior INTEGER;
  v_superior INTEGER;
  v_max_km   INTEGER;
  v_max_fecha DATE;
BEGIN
  IF get_user_role() IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_km_nuevo IS NULL OR p_km_nuevo <= 0 OR p_km_nuevo > 2000000 THEN
    RAISE EXCEPTION 'El kilometraje nuevo debe estar entre 1 y 2.000.000';
  END IF;
  IF p_km_actual IS NULL OR p_km_actual <= 0 OR p_km_actual = p_km_nuevo THEN
    RAISE EXCEPTION 'El kilometraje nuevo debe ser distinto del actual';
  END IF;

  PERFORM 1 FROM vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehículo no encontrado';
  END IF;

  -- Lecturas que NO se corrigen: el resto de la línea de tiempo del vehículo.
  WITH otras AS (
    SELECT fecha, lectura_kilometraje AS km
      FROM mileage_logs
     WHERE vehicle_id = p_vehicle_id AND NOT (fecha = p_fecha AND lectura_kilometraje = p_km_actual)
    UNION ALL
    SELECT fecha, kilometraje
      FROM fuel_logs
     WHERE vehicle_id = p_vehicle_id AND NOT (fecha = p_fecha AND kilometraje = p_km_actual)
    UNION ALL
    SELECT fecha, kilometraje_inicial
      FROM daily_checks
     WHERE vehicle_id = p_vehicle_id AND kilometraje_inicial IS NOT NULL
       AND NOT (fecha = p_fecha AND kilometraje_inicial = p_km_actual)
    UNION ALL
    SELECT fecha, kilometraje_final
      FROM daily_checks
     WHERE vehicle_id = p_vehicle_id AND kilometraje_final IS NOT NULL
       AND NOT (fecha = p_fecha AND kilometraje_final = p_km_actual)
  )
  SELECT max(km) FILTER (WHERE fecha < p_fecha), min(km) FILTER (WHERE fecha > p_fecha)
    INTO v_inferior, v_superior
    FROM otras;

  IF v_inferior IS NOT NULL AND p_km_nuevo < v_inferior THEN
    RAISE EXCEPTION 'El kilometraje nuevo (%) no puede ser menor a la lectura de un día anterior (% km)', p_km_nuevo, v_inferior;
  END IF;
  IF v_superior IS NOT NULL AND p_km_nuevo > v_superior THEN
    RAISE EXCEPTION 'El kilometraje nuevo (%) no puede superar la lectura posterior registrada (% km)', p_km_nuevo, v_superior;
  END IF;

  -- El odómetro se escribe aquí; el sync desde daily_checks se salta mientras dure esta transacción (set_config local).
  PERFORM set_config('app.correccion_km', 'on', true);

  UPDATE mileage_logs
     SET lectura_kilometraje = p_km_nuevo
   WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha AND lectura_kilometraje = p_km_actual;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_filas := v_filas + v_n;

  UPDATE fuel_logs
     SET kilometraje = p_km_nuevo
   WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha AND kilometraje = p_km_actual;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_filas := v_filas + v_n;

  -- Inicial y final en la misma sentencia: trg_validar_km_daily exige final >= inicial.
  UPDATE daily_checks
     SET kilometraje_inicial = CASE WHEN kilometraje_inicial = p_km_actual THEN p_km_nuevo ELSE kilometraje_inicial END,
         kilometraje_final   = CASE WHEN kilometraje_final   = p_km_actual THEN p_km_nuevo ELSE kilometraje_final   END
   WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
     AND (kilometraje_inicial = p_km_actual OR kilometraje_final = p_km_actual);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_filas := v_filas + v_n;

  IF v_filas = 0 THEN
    RAISE EXCEPTION 'No se encontró ninguna lectura de % km el % para ese vehículo (¿ya la corrigió otra persona?)', p_km_actual, p_fecha;
  END IF;

  -- El odómetro del día no puede quedar por debajo de otra lectura del mismo día que sí sobrevive (p. ej. el km final).
  UPDATE mileage_logs m
     SET lectura_kilometraje = GREATEST(
           m.lectura_kilometraje,
           COALESCE((
             SELECT max(km) FROM (
               SELECT kilometraje_inicial AS km FROM daily_checks WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
               UNION ALL
               SELECT kilometraje_final FROM daily_checks WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
               UNION ALL
               SELECT kilometraje FROM fuel_logs WHERE vehicle_id = p_vehicle_id AND fecha = p_fecha
             ) dia
           ), 0)
         )
   WHERE m.vehicle_id = p_vehicle_id AND m.fecha = p_fecha;

  -- km_actual solo sube por trigger: se recalcula desde el odómetro para que baje si hacía falta.
  SELECT lectura_kilometraje, fecha INTO v_max_km, v_max_fecha
    FROM mileage_logs
   WHERE vehicle_id = p_vehicle_id
   ORDER BY lectura_kilometraje DESC, fecha DESC
   LIMIT 1;
  IF FOUND THEN
    UPDATE vehicles SET km_actual = v_max_km, fecha_km_actual = v_max_fecha WHERE id = p_vehicle_id;
  END IF;

  RETURN v_filas;
END;
$function$;

CREATE OR REPLACE FUNCTION public.es_gestor_tickets()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(get_user_role() IN ('ADMIN','ANALISTA','COORDINACION','TECNICO'), false);
$function$;

CREATE OR REPLACE FUNCTION public.es_rol_restringido()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(get_user_role() IN ('TECNICO','AEROPUERTO'), false);
$function$;

CREATE OR REPLACE FUNCTION public.farmacia_puede_contar(p_ubicacion_id bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT get_user_role() IN ('ADMIN', 'FARMACIA') OR EXISTS (
    SELECT 1 FROM farmacia_ubicaciones u
    WHERE u.id = p_ubicacion_id AND u.activo AND (
      (u.tipo = 'VEHICULO' AND EXISTS (
        SELECT 1 FROM vehicle_assignments va
        WHERE va.vehicle_id = u.vehicle_id AND va.user_id = auth.uid() AND va.activo
          AND va.rol_en_turno IN ('AUXILIAR_ENFERMERIA', 'MEDICO')
          AND va.fecha_inicio <= hoy_bogota() AND (va.fecha_fin IS NULL OR va.fecha_fin >= hoy_bogota())))
      OR (u.tipo = 'MALETIN_MEDICO' AND u.user_id = auth.uid())
      OR (u.tipo NOT IN ('VEHICULO', 'MALETIN_MEDICO') AND EXISTS (
        SELECT 1 FROM farmacia_ubicacion_responsables r WHERE r.ubicacion_id = u.id AND r.user_id = auth.uid()))
    ));
$function$;

CREATE OR REPLACE FUNCTION public.fn_medical_services_limpiar_confirmacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_usuario UUID := auth.uid();
  v_puede_confirmar BOOLEAN := TRUE;
BEGIN
  IF v_usuario IS NOT NULL THEN
    v_puede_confirmar := COALESCE(public.get_user_role() IN ('ADMIN','ANALISTA','REGULACION'), FALSE);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_puede_confirmar THEN
      NEW.confirmado_at := NULL;
      NEW.confirmado_por := NULL;
    ELSIF v_usuario IS NOT NULL AND NEW.confirmado_at IS NOT NULL THEN
      NEW.confirmado_por := v_usuario;
    END IF;
    RETURN NEW;
  END IF;

  IF NOT v_puede_confirmar THEN
    NEW.confirmado_at := OLD.confirmado_at;
    NEW.confirmado_por := OLD.confirmado_por;
  ELSIF v_usuario IS NOT NULL
        AND NEW.confirmado_at IS NOT NULL
        AND (NEW.confirmado_at IS DISTINCT FROM OLD.confirmado_at OR NEW.confirmado_por IS DISTINCT FROM OLD.confirmado_por) THEN
    NEW.confirmado_por := v_usuario;
  END IF;

  IF OLD.confirmado_at IS NOT NULL
     AND NEW.confirmado_at IS NOT DISTINCT FROM OLD.confirmado_at
     AND (
       NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
       OR NEW.ovem_user_id IS DISTINCT FROM OLD.ovem_user_id
       OR NEW.medico_user_id IS DISTINCT FROM OLD.medico_user_id
       OR NEW.auxiliar_user_id IS DISTINCT FROM OLD.auxiliar_user_id
     ) THEN
    NEW.confirmado_at := NULL;
    NEW.confirmado_por := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.gestionar_caso_conductor(p_id bigint, p_accion text, p_veredicto text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text, p_aviso text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid       uuid    := auth.uid();
  v_rol       text    := (SELECT get_user_role());
  v_mi_centro integer := (SELECT get_user_center());
  v_motivo    text    := nullif(btrim(coalesce(p_motivo, '')), '');
  v_aviso     text    := nullif(btrim(coalesce(p_aviso, '')), '');
  v_ev        driver_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('ADMIN', 'COORDINACION') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para gestionar casos de conductores.');
  END IF;
  IF p_accion IS NULL OR p_accion NOT IN ('PEDIR_DESCARGOS', 'CERRAR', 'ANULAR') THEN
    RETURN jsonb_build_object('error', 'Acción inválida.');
  END IF;

  SELECT * INTO v_ev FROM driver_events WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR (v_rol = 'COORDINACION' AND (v_mi_centro IS NULL OR v_ev.centro_operativo_id IS DISTINCT FROM v_mi_centro)) THEN
    RETURN jsonb_build_object('error', 'No encontramos el caso en tu centro.');
  END IF;
  IF v_ev.conductor_id = v_uid THEN
    RETURN jsonb_build_object('error', 'No puedes gestionar un caso propio.');
  END IF;

  IF p_accion = 'PEDIR_DESCARGOS' THEN
    IF v_ev.estado <> 'ABIERTO' THEN
      RETURN jsonb_build_object('error', 'El caso ya no está abierto.');
    END IF;
    UPDATE driver_events SET estado = 'EN_DESCARGOS', descargos_vence = public.hoy_bogota() + 5 WHERE id = p_id;

  ELSIF p_accion = 'CERRAR' THEN
    IF v_ev.estado <> 'EN_DESCARGOS' THEN
      RETURN jsonb_build_object('error', 'Primero hay que pedir los descargos.');
    END IF;
    IF v_ev.reportado_por = v_uid THEN
      RETURN jsonb_build_object('error', 'Quien reportó el hecho no puede dar el veredicto.');
    END IF;
    IF p_veredicto IS NULL OR p_veredicto NOT IN ('ATRIBUIBLE', 'COMPARTIDO', 'NO_ATRIBUIBLE', 'NO_CONCLUYENTE') THEN
      RETURN jsonb_build_object('error', 'Elige un veredicto.');
    END IF;
    IF coalesce(length(v_motivo), 0) < 10 THEN
      RETURN jsonb_build_object('error', 'Explica el veredicto (mínimo 10 caracteres).');
    END IF;
    IF v_ev.descargos IS NULL AND (public.hoy_bogota() <= v_ev.descargos_vence OR coalesce(length(v_aviso), 0) < 10) THEN
      RETURN jsonb_build_object('error', 'Sin descargos solo se cierra con el plazo vencido y anotando cómo se le avisó.');
    END IF;
    UPDATE driver_events
       SET estado = 'CERRADO', veredicto = p_veredicto, veredicto_motivo = v_motivo,
           veredicto_por = v_uid, veredicto_at = now(), aviso_nota = v_aviso
     WHERE id = p_id;

  ELSE
    IF v_ev.estado = 'ANULADO' THEN
      RETURN jsonb_build_object('error', 'Este evento ya está anulado.');
    END IF;
    IF coalesce(length(v_motivo), 0) < 10 THEN
      RETURN jsonb_build_object('error', 'Explica por qué lo anulas (mínimo 10 caracteres).');
    END IF;
    UPDATE driver_events SET estado = 'ANULADO', anulado_motivo = v_motivo, anulado_por = v_uid WHERE id = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.guardar_catalogo_ticket(p_tipo text, p_nombres text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tabla   TEXT;
  v_nombres TEXT[];
BEGIN
  IF get_user_role() IS DISTINCT FROM 'ADMIN' THEN RAISE EXCEPTION 'Solo un Administrador puede configurar los catálogos'; END IF;

  v_tabla := CASE p_tipo WHEN 'sedes' THEN 'ticket_sedes' WHEN 'areas' THEN 'ticket_areas' WHEN 'categorias' THEN 'ticket_categorias' END;
  IF v_tabla IS NULL THEN RAISE EXCEPTION 'Catálogo desconocido'; END IF;

  -- Se limpian espacios, se descartan vacíos y se quitan repetidos (sin distinguir mayúsculas).
  SELECT COALESCE(array_agg(n ORDER BY n), '{}')
    INTO v_nombres
    FROM (
      SELECT DISTINCT ON (upper(n)) n
        FROM (SELECT btrim(x) AS n FROM unnest(COALESCE(p_nombres, '{}')) AS x) t
       WHERE n <> ''
       ORDER BY upper(n), n
    ) d;

  IF cardinality(v_nombres) = 0 THEN RAISE EXCEPTION 'El catálogo no puede quedar vacío'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_nombres) AS n WHERE char_length(n) > 100) THEN
    RAISE EXCEPTION 'Cada nombre puede tener máximo 100 caracteres';
  END IF;

  EXECUTE format(
    'INSERT INTO %I (nombre, activo) SELECT n, true FROM unnest($1) AS n
       ON CONFLICT (nombre) DO UPDATE SET activo = true', v_tabla) USING v_nombres;
  EXECUTE format('UPDATE %I SET activo = false WHERE activo AND nombre <> ALL ($1)', v_tabla) USING v_nombres;
END;
$function$;

CREATE OR REPLACE FUNCTION public.puede_adjuntar_caso_conductor(p_event text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM driver_events e
     WHERE e.id = CASE WHEN p_event ~ '^[0-9]{1,18}$' THEN p_event::bigint END   -- usa el índice; texto raro = ningún caso
       AND e.estado IN ('REGISTRADO', 'ABIERTO', 'EN_DESCARGOS')
       AND (
         -- El conductor adjunta mientras escribe sus descargos; después de responder, ya no.
         (e.conductor_id = auth.uid() AND e.estado = 'EN_DESCARGOS' AND e.descargos IS NULL)
         OR (e.conductor_id <> auth.uid() AND (
              e.reportado_por = auth.uid()
              OR (SELECT get_user_role()) = 'ADMIN'
              OR ((SELECT get_user_role()) = 'COORDINACION' AND e.centro_operativo_id = (SELECT get_user_center()))
         ))
       )
  );
$function$;

CREATE OR REPLACE FUNCTION public.puede_captacion()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT get_user_role() IN ('ADMIN','ANALISTA','COORDINACION','REGULACION','MEDICO','AUXILIAR_ENFERMERIA');
$function$;

CREATE OR REPLACE FUNCTION public.registrar_costo_anual(p_vehicle_id uuid, p_tipo text, p_desde date, p_hasta date, p_valor numeric, p_fecha_pago date DEFAULT NULL::date, p_proveedor text DEFAULT NULL::text, p_numero_documento text DEFAULT NULL::text, p_notas text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id BIGINT;
  v_real RECORD;
  r RECORD;
  v_tasa NUMERIC;
BEGIN
  IF get_user_role() IS NULL OR get_user_role() NOT IN ('ADMIN', 'ANALISTA', 'MANTENIMIENTO') THEN
    RAISE EXCEPTION 'No tienes permiso para registrar costos anuales' USING ERRCODE = '42501';
  END IF;
  IF p_tipo NOT IN ('SOAT', 'POLIZA', 'RTM') THEN
    RAISE EXCEPTION 'El tipo debe ser SOAT, POLIZA o RTM (llegó %)', p_tipo;
  END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde THEN
    RAISE EXCEPTION 'La vigencia es inválida: el fin no puede ser anterior al inicio';
  END IF;
  IF p_valor IS NULL OR p_valor < 0 THEN
    RAISE EXCEPTION 'El valor debe ser mayor o igual a cero';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id) THEN
    RAISE EXCEPTION 'El vehículo no existe';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_vehicle_id::text || ':' || p_tipo));

  SELECT c.vigencia_desde, c.vigencia_hasta INTO v_real
    FROM vehicle_annual_costs c
   WHERE c.vehicle_id = p_vehicle_id AND c.tipo = p_tipo AND NOT c.estimado
     AND daterange(c.vigencia_desde, c.vigencia_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Ya hay un % registrado del % al % que se solapa con esas fechas',
      p_tipo, to_char(v_real.vigencia_desde, 'DD/MM/YYYY'), to_char(v_real.vigencia_hasta, 'DD/MM/YYYY');
  END IF;

  FOR r IN
    SELECT * FROM vehicle_annual_costs c
     WHERE c.vehicle_id = p_vehicle_id AND c.tipo = p_tipo AND c.estimado
       AND daterange(c.vigencia_desde, c.vigencia_hasta, '[]') && daterange(p_desde, p_hasta, '[]')
     ORDER BY c.vigencia_desde
  LOOP
    v_tasa := r.valor / (r.vigencia_hasta - r.vigencia_desde + 1);
    DELETE FROM vehicle_annual_costs WHERE id = r.id;
    IF r.vigencia_desde < p_desde THEN
      INSERT INTO vehicle_annual_costs (vehicle_id, tipo, vigencia_desde, vigencia_hasta, valor, estimado, notas, created_by)
      VALUES (r.vehicle_id, r.tipo, r.vigencia_desde, p_desde - 1,
              round(v_tasa * (p_desde - r.vigencia_desde), 2), TRUE, r.notas, r.created_by);
    END IF;
    IF r.vigencia_hasta > p_hasta THEN
      INSERT INTO vehicle_annual_costs (vehicle_id, tipo, vigencia_desde, vigencia_hasta, valor, estimado, notas, created_by)
      VALUES (r.vehicle_id, r.tipo, p_hasta + 1, r.vigencia_hasta,
              round(v_tasa * (r.vigencia_hasta - p_hasta), 2), TRUE, r.notas, r.created_by);
    END IF;
  END LOOP;

  INSERT INTO vehicle_annual_costs
    (vehicle_id, tipo, vigencia_desde, vigencia_hasta, valor, fecha_pago, proveedor, numero_documento, notas, estimado, created_by)
  VALUES
    (p_vehicle_id, p_tipo, p_desde, p_hasta, p_valor, p_fecha_pago,
     NULLIF(btrim(COALESCE(p_proveedor, '')), ''), NULLIF(btrim(COALESCE(p_numero_documento, '')), ''),
     NULLIF(btrim(COALESCE(p_notas, '')), ''), FALSE, auth.uid())
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_evento_conductor(p_conductor uuid, p_tipo integer, p_ocurrido timestamp with time zone, p_descripcion text, p_vehicle uuid DEFAULT NULL::uuid, p_road_accident integer DEFAULT NULL::integer, p_incident integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid        uuid    := auth.uid();
  v_rol        text    := (SELECT get_user_role());
  v_mi_centro  integer := (SELECT get_user_center());
  v_centro     integer;
  v_vehicle    uuid    := p_vehicle;
  v_investiga  boolean;
  v_id         bigint;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('ADMIN', 'COORDINACION', 'REGULACION', 'MANTENIMIENTO') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para registrar eventos de conductores.');
  END IF;
  IF p_conductor = v_uid THEN
    RETURN jsonb_build_object('error', 'No puedes registrar un evento sobre ti.');
  END IF;

  SELECT up.operational_center_id INTO v_centro
    FROM user_profiles up JOIN roles r ON r.id = up.role_id
   WHERE up.user_id = p_conductor AND up.activo AND r.codigo = 'OVEM';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'La persona elegida no es un conductor activo.');
  END IF;

  SELECT requiere_investigacion INTO v_investiga FROM driver_event_types WHERE id = p_tipo AND activo;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Tipo de evento inválido.');
  END IF;
  IF p_ocurrido IS NULL OR p_ocurrido > now() THEN
    RETURN jsonb_build_object('error', 'La fecha del hecho no puede estar en el futuro.');
  END IF;
  IF coalesce(length(btrim(p_descripcion)), 0) < 10 THEN
    RETURN jsonb_build_object('error', 'Describe el hecho (mínimo 10 caracteres).');
  END IF;

  IF p_road_accident IS NOT NULL THEN
    SELECT vehicle_id INTO v_vehicle FROM road_accidents WHERE id = p_road_accident;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', 'No encontramos el siniestro.');
    END IF;
  END IF;

  IF v_rol IN ('COORDINACION', 'REGULACION') AND (v_mi_centro IS NULL OR v_centro IS DISTINCT FROM v_mi_centro) THEN
    RETURN jsonb_build_object('error', 'Solo puedes registrar eventos de tu centro.');
  END IF;

  INSERT INTO driver_events (conductor_id, tipo_id, centro_operativo_id, vehicle_id, ocurrido_at, descripcion,
                             reportado_por, road_accident_id, incident_id, estado)
  VALUES (p_conductor, p_tipo, v_centro, v_vehicle, p_ocurrido, btrim(p_descripcion),
          v_uid, p_road_accident, p_incident, CASE WHEN v_investiga THEN 'ABIERTO' ELSE 'REGISTRADO' END)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('error', 'Ese siniestro ya tiene un caso para este conductor.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_km_cierre_turno(p_vehicle_id uuid, p_km integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  hoy DATE := (now() AT TIME ZONE 'America/Bogota')::date;
BEGIN
  IF p_km IS NULL OR p_km < 0 THEN
    RAISE EXCEPTION 'Kilometraje inválido';
  END IF;

  IF get_user_role() = 'OVEM' THEN
    IF NOT EXISTS (
      SELECT 1 FROM daily_checks dc
      WHERE dc.user_id = auth.uid() AND dc.vehicle_id = p_vehicle_id AND dc.fecha = hoy
    ) THEN
      RAISE EXCEPTION 'Sin preoperacional de hoy en este vehículo';
    END IF;
  ELSIF get_user_role() IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  INSERT INTO mileage_logs (vehicle_id, fecha, lectura_kilometraje)
  VALUES (p_vehicle_id, hoy, p_km)
  ON CONFLICT (vehicle_id, fecha)
  DO UPDATE SET lectura_kilometraje = GREATEST(mileage_logs.lectura_kilometraje, EXCLUDED.lectura_kilometraje);
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolver_solicitud_no_apto(p_id bigint, p_decision text, p_nota text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid      uuid    := auth.uid();
  v_rol      text    := (SELECT get_user_role());
  v_centro   integer := (SELECT get_user_center());
  v_nota     text    := nullif(btrim(coalesce(p_nota, '')), '');
  v_aval     boolean;
  v_sol      vehicle_no_apto_solicitudes%ROWTYPE;
  v_veh      vehicles%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('ADMIN', 'COORDINACION', 'MANTENIMIENTO') THEN
    RETURN jsonb_build_object('error', 'No tienes permiso para resolver solicitudes de NO APTO.');
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('AVALAR', 'RECHAZAR') THEN
    RETURN jsonb_build_object('error', 'Decisión inválida.');
  END IF;
  v_aval := (p_decision = 'AVALAR');

  IF NOT v_aval AND coalesce(length(v_nota), 0) < 5 THEN
    RETURN jsonb_build_object('error', 'Explica por qué rechazas la solicitud (mínimo 5 caracteres).');
  END IF;

  -- Bloquea la solicitud para que dos revisores no la resuelvan a la vez.
  SELECT * INTO v_sol FROM vehicle_no_apto_solicitudes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'No encontramos la solicitud.');
  END IF;
  IF v_sol.estado <> 'PENDIENTE' THEN
    RETURN jsonb_build_object('error', 'Esta solicitud ya fue resuelta.');
  END IF;

  SELECT * INTO v_veh FROM vehicles WHERE id = v_sol.vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'No encontramos el vehículo de la solicitud.');
  END IF;

  -- Coordinación solo resuelve las de su centro (igual que `puedeResolver`: sin centro, o vehículo sin centro, no pasa).
  IF v_rol = 'COORDINACION' AND (v_centro IS NULL OR v_veh.centro_operativo_id IS DISTINCT FROM v_centro) THEN
    RETURN jsonb_build_object('error', 'Solo puedes resolver las solicitudes de tu centro.');
  END IF;

  UPDATE vehicle_no_apto_solicitudes
     SET estado        = CASE WHEN v_aval THEN 'AVALADA' ELSE 'RECHAZADA' END,
         revisado_por  = v_uid,
         revisado_at   = now(),
         nota_revision = v_nota
   WHERE id = p_id;

  -- Avalar deja el vehículo FUERA_DE_SERVICIO, con fecha e historial (igual que el cambio manual de Regulación).
  IF v_aval AND v_veh.estado_actual IS DISTINCT FROM 'FUERA_DE_SERVICIO' THEN
    UPDATE vehicles
       SET estado_actual = 'FUERA_DE_SERVICIO',
           fds_desde     = public.hoy_bogota(),
           updated_at    = now()
     WHERE id = v_veh.id;

    INSERT INTO vehicle_status_history (vehicle_id, estado_nuevo, estado_anterior, registrado_por, fecha_cambio, notas)
    VALUES (
      v_veh.id,
      'FUERA_DE_SERVICIO',
      CASE WHEN v_veh.estado_actual IN ('OPERATIVO', 'FUERA_DE_SERVICIO') THEN v_veh.estado_actual ELSE NULL END,
      v_uid,
      now(),
      'NO APTO avalado' || CASE WHEN v_nota IS NOT NULL THEN ': ' || v_nota ELSE '' END
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'vehicle_id', v_veh.id);
END;
$function$;

DROP TRIGGER IF EXISTS trg_user_profiles_bitacora_rol ON user_profiles;
DROP TRIGGER IF EXISTS trg_roles_bitacora ON roles;
DROP TRIGGER IF EXISTS trg_roles_guardia ON roles;
DROP POLICY IF EXISTS roles_insert ON roles;
DROP POLICY IF EXISTS roles_update ON roles;
DROP POLICY IF EXISTS roles_delete ON roles;
DROP TABLE IF EXISTS rol_permisos;
DROP TABLE IF EXISTS permisos;
DROP FUNCTION IF EXISTS user_profiles_bitacora_rol();
DROP FUNCTION IF EXISTS roles_bitacora();
DROP FUNCTION IF EXISTS roles_guardia();
DROP FUNCTION IF EXISTS rol_permisos_bitacora();
DROP FUNCTION IF EXISTS rol_permisos_guardia();
DROP FUNCTION IF EXISTS permisos_auditar(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS mis_permisos();
DROP FUNCTION IF EXISTS tiene_permiso(TEXT);
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_codigo_formato;
ALTER TABLE roles DROP COLUMN IF EXISTS es_sistema;
