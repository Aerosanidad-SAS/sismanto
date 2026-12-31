/**
 * Prueba las migraciones 184 a 187 (cargos de aeropuerto en la captación) contra la base de DATABASE_URL: qué puede y qué no
 * puede hacer cada cargo. Todo va en una transacción que SIEMPRE termina en ROLLBACK, con usuarios y pacientes ficticios.
 *
 * Uso: node scripts/probar-migracion-184.mjs   (DATABASE_URL en el entorno; DATABASE_SSL=off si la base no usa SSL)
 */
import fs from "node:fs";
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("Falta DATABASE_URL");
  process.exit(1);
}
const sinTx = (f) => fs.readFileSync(`scripts/migrations/${f}.sql`, "utf8").replace(/^\s*(BEGIN|COMMIT);\s*$/gm, "");
const MIGRACIONES = ["184_captacion_cargos_aeropuerto", "185_sispro_municipios", "186_auxiliar_con_sede_y_centro_propio", "187_captacion_coordinacion_ado"].map(sinTx);

// t(qué se prueba, resultado esperado, SQL): 'ok' = toca filas, 'nada' = 0 filas, 'error' = rechazado, 'no' = 0 filas o rechazado.
const PRUEBAS = String.raw`
create temp table r(n serial, ok boolean, que text); grant all on r to public; grant usage on sequence r_n_seq to public;
create function pg_temp.soy(p uuid) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, false), set_config('request.jwt.claim.sub', p::text, false) $$;
-- intenta un SQL; espera 'ok' (>0 filas), 'nada' (0 filas) o 'error'
create function pg_temp.t(que text, espera text, s text) returns void language plpgsql as $$
declare n int; res text; begin
  begin execute s; get diagnostics n = row_count; res := case when n>0 then 'ok' else 'nada' end;
  exception when others then res := 'error'; que := que||' ['||sqlerrm||']'; end;
  insert into r(ok,que) values (res = espera or (espera='no' and res in ('nada','error')), que||' -> '||res);
end $$;
grant execute on function pg_temp.t(text,text,text), pg_temp.soy(uuid) to public;
insert into auth.users(id) select ('00000000-0000-4000-8000-00000000000'||g)::uuid from generate_series(1,9) g;
insert into user_profiles(user_id,role_id,nombre_completo,aeropuerto_sede)
select ('00000000-0000-4000-8000-00000000000'||x.g)::uuid,(select id from roles where codigo=x.rol),'P'||x.g,x.sede from (values
 (1,'MEDICO_AEROPUERTO','AEROPUERTO EL CARAÑO'),(2,'AUXILIAR_AEROPUERTO','AEROPUERTO EL CARAÑO'),(3,'OVEM_AEROPUERTO','AEROPUERTO EL CARAÑO'),
 (4,'MEDICO_AEROPUERTO','AEROPUERTO OLAYA HERRERA'),(5,'AUXILIAR_AEROPUERTO',null),(6,'MEDICO',null),(7,'OVEM',null),(8,'ADMIN',null),(9,'AEROPUERTO',null)) x(g,rol,sede);
create function pg_temp.ins(u int, cierre boolean, cie text) returns text language sql as $$ select format(
 $f$insert into captaciones_aeroportuarias(aeropuerto_atencion,tipo_identificacion,numero_identificacion,primer_nombre,primer_apellido,cie10,registrado_por_id,nacionalidad,pais_residencia,pais_procedencia,tipo_usuario,momento_atencion,motivo_consulta,tipo_egreso)
 values ('AEROPUERTO EL CARAÑO','CC','PRUEBA%1$s','A','B',%3$L,'00000000-0000-4000-8000-00000000000%1$s',%2$s)$f$, u, case when cierre then $c$'COLOMBIA','COLOMBIA','COLOMBIA',4,1,4,1$c$ else 'null,null,null,null,null,null,null' end, cie) $$;
grant execute on function pg_temp.ins(int,boolean,text) to public;
set role authenticated;
select pg_temp.soy('00000000-0000-4000-8000-000000000001');
select pg_temp.t('medico crea con cierre','ok',pg_temp.ins(1,true,'Z000'));
select pg_temp.t('medico lee pacientes','nada','select * from patients limit 1');
select pg_temp.t('medico lee servicios','nada','select * from medical_services limit 1');
select pg_temp.t('medico lee paises','ok','select * from sispro_paises limit 1');
select pg_temp.t('medico lee municipios','ok','select * from sispro_municipios limit 1');
select pg_temp.t('medico lee cie10','ok','select * from cie10 limit 1');
select pg_temp.t('medico no crea a nombre de otro','error',pg_temp.ins(2,true,'Z000'));
select pg_temp.t('medico no se cambia la sede','no',$$update user_profiles set aeropuerto_sede='AEROPUERTO OLAYA HERRERA' where user_id=auth.uid()$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000002');
select pg_temp.t('auxiliar crea sin cierre','ok',pg_temp.ins(2,false,'Z000'));
select pg_temp.t('auxiliar crea con un dato suelto del cierre','error',replace(replace(pg_temp.ins(2,false,'Z000'),'(aeropuerto_atencion','(telefono,aeropuerto_atencion'),'values (','values (''300'','));
select pg_temp.t('auxiliar NO crea con cierre','error',pg_temp.ins(2,true,'Z000'));
select pg_temp.t('auxiliar edita la suya','ok',$$update captaciones_aeroportuarias set condicion='PASAJERO' where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('auxiliar NO cierra la suya','no',$$update captaciones_aeroportuarias set nacionalidad='COLOMBIA',pais_residencia='COLOMBIA',pais_procedencia='COLOMBIA',tipo_usuario=4,momento_atencion=1,motivo_consulta=4,tipo_egreso=1 where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('auxiliar NO edita la del medico','no',$$update captaciones_aeroportuarias set condicion='OTRO' where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar agrega procedimiento a la del medico','ok',$$update captaciones_aeroportuarias set procedimientos='["GLUCOMETRIA"]' where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar NO quita procedimientos ajenos','no',$$update captaciones_aeroportuarias set procedimientos='[]' where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar NO elimina','no',$$update captaciones_aeroportuarias set activo=false where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('auxiliar NO cambia el autor','no',$$update captaciones_aeroportuarias set registrado_por_id='00000000-0000-4000-8000-000000000001' where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('auxiliar NO pasa a otro aeropuerto','no',$$update captaciones_aeroportuarias set aeropuerto_atencion='AEROPUERTO OLAYA HERRERA' where numero_identificacion='PRUEBA2'$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000003');
select pg_temp.t('ovem aeropuerto NO crea completa','error',pg_temp.ins(3,false,'Z000'));
select pg_temp.t('ovem crea solo procedimiento','ok',$$insert into captacion_procedimientos(lote,aeropuerto_atencion,procedimiento,cantidad,registrado_por_id,nombre_paciente) values ('00000000-0000-4000-8000-0000000000aa','AEROPUERTO EL CARAÑO','GLUCOMETRIA',1,auth.uid(),'X')$$);
select pg_temp.t('ovem edita su registro','ok',$$select editar_procedimientos_propios('00000000-0000-4000-8000-0000000000aa',jsonb_build_object('fecha_atencion',now(),'nombre_paciente','Y'),'[{"procedimiento":"ELECTROCARDIOGRAMAS","cantidad":2}]')$$);
select pg_temp.t('queda solo la linea nueva','ok',$$select 1 from captacion_procedimientos where lote='00000000-0000-4000-8000-0000000000aa' and activo and nombre_paciente='Y' group by lote having count(*)=1 and max(procedimiento)='ELECTROCARDIOGRAMAS'$$);
select pg_temp.t('ovem NO edita directo la tabla','no',$$update captacion_procedimientos set activo=false where lote='00000000-0000-4000-8000-0000000000aa'$$);
select pg_temp.t('ovem NO edita captacion completa','no',$$update captaciones_aeroportuarias set condicion='OTRO' where numero_identificacion='PRUEBA1'$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000001');
select pg_temp.t('medico NO edita registro del ovem','error',$$select editar_procedimientos_propios('00000000-0000-4000-8000-0000000000aa',jsonb_build_object('fecha_atencion',now()),'[{"procedimiento":"GLUCOMETRIA","cantidad":2}]')$$);
select pg_temp.t('medico NO cambia la parte 2 de la auxiliar','no',$$update captaciones_aeroportuarias set condicion='OTRO' where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('NO cierre a medias','no',$$update captaciones_aeroportuarias set tipo_usuario=4 where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('medico cierra la de la auxiliar','ok',$$update captaciones_aeroportuarias set nacionalidad='COLOMBIA',pais_residencia='COLOMBIA',pais_procedencia='COLOMBIA',tipo_usuario=4,momento_atencion=1,motivo_consulta=4,tipo_egreso=1 where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('queda cerrada con su firma','ok',$$select 1 from captaciones_aeroportuarias where numero_identificacion='PRUEBA2' and not cierre_pendiente and cierre_por_id=auth.uid() and cierre_at is not null$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000004');
select pg_temp.t('medico de otra sede NO cierra','no',$$update captaciones_aeroportuarias set tipo_egreso=2 where numero_identificacion='PRUEBA2'$$);
select pg_temp.t('otra sede NO agrega procedimientos','no',$$update captaciones_aeroportuarias set procedimientos='["GLUCOMETRIA"]' where numero_identificacion='PRUEBA2'$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000005');
select pg_temp.t('sin sede crea','ok',pg_temp.ins(5,false,'Z000'));
select pg_temp.t('sin sede NO edita','no',$$update captaciones_aeroportuarias set condicion='OTRO' where numero_identificacion='PRUEBA5'$$);
select pg_temp.t('sin sede agrega procedimiento a la suya','ok',$$update captaciones_aeroportuarias set procedimientos='["GLUCOMETRIA"]' where numero_identificacion='PRUEBA5'$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000006');
select pg_temp.t('medico CRA crea como antes','ok',pg_temp.ins(6,true,'Z000'));
select pg_temp.t('medico CRA NO edita, como antes','no',$$update captaciones_aeroportuarias set condicion='OTRO' where numero_identificacion='PRUEBA6'$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000007');
select pg_temp.t('ovem normal crea completa','ok',pg_temp.ins(7,true,'Z000'));
select pg_temp.soy('00000000-0000-4000-8000-000000000008');
select pg_temp.t('admin edita','ok',$$update captaciones_aeroportuarias set condicion='OTRO',tipo_egreso=2 where numero_identificacion='PRUEBA7'$$);
select pg_temp.t('admin elimina','ok',$$update captaciones_aeroportuarias set activo=false where numero_identificacion='PRUEBA7'$$);
select pg_temp.soy('00000000-0000-4000-8000-000000000009');
select pg_temp.t('AEROPUERTO generico sigue sin captacion','nada','select * from captaciones_aeroportuarias limit 1');
select pg_temp.t('AEROPUERTO generico sigue sin cie10','nada','select * from cie10 limit 1');
select pg_temp.t('AEROPUERTO generico no busca pacientes','nada',$$select * from buscar_paciente_captacion((select '1'||'000000'))$$);
reset role;
-- Migración 186: auxiliar de CRA con sede = suma los permisos del auxiliar de aeropuerto; coordinación de ADO = solo su centro.
insert into auth.users(id) select ('00000000-0000-4000-8000-00000000000'||g)::uuid from unnest(array['a','b','c','d']) g;
insert into user_profiles(user_id,role_id,nombre_completo,aeropuerto_sede,operational_center_id)
select ('00000000-0000-4000-8000-00000000000'||x.g)::uuid,(select id from roles where codigo=x.rol),'P'||x.g,x.sede,(select id from operational_centers where codigo=x.centro) from (values
 ('a','AUXILIAR_ENFERMERIA','AEROPUERTO EL CARAÑO',null),('b','AUXILIAR_ENFERMERIA',null,null),('c','COORDINACION',null,'ADO'),('d','COORDINACION',null,'CRA_MEDELLIN')) x(g,rol,sede,centro);
insert into captaciones_aeroportuarias(aeropuerto_atencion,tipo_identificacion,numero_identificacion,primer_nombre,primer_apellido,cie10,nacionalidad,pais_residencia,pais_procedencia) values ('AEROPUERTO YARIGUÍES','CC','PRUEBAADO','A','B','Z000',null,null,null);
create temp table esp as select (select array_agg(distinct permiso_codigo order by permiso_codigo) from rol_permisos where role_id in (select id from roles where codigo in ('AUXILIAR_ENFERMERIA','AUXILIAR_AEROPUERTO'))) mixto,
 (select array_agg(permiso_codigo order by permiso_codigo) from rol_permisos where role_id=(select id from roles where codigo='AUXILIAR_ENFERMERIA')) solo; grant select on esp to public;
set role authenticated;
select pg_temp.soy('00000000-0000-4000-8000-00000000000a');
select pg_temp.t('auxiliar con sede tiene exactamente los dos cargos','ok','select 1 from esp where mixto = mis_permisos()');
select pg_temp.t('auxiliar con sede agrega procedimiento a la de otro en su sede','ok',$$update captaciones_aeroportuarias set procedimientos='["GLUCOMETRIA","CURACION"]' where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar con sede NO edita lo ajeno','no',$$update captaciones_aeroportuarias set condicion='OTRO' where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar con sede NO elimina','no',$$update captaciones_aeroportuarias set activo=false where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar con sede NO se cambia la sede','no',$$update user_profiles set aeropuerto_sede='AEROPUERTO OLAYA HERRERA' where user_id=auth.uid()$$);
select pg_temp.soy('00000000-0000-4000-8000-00000000000b');
select pg_temp.t('auxiliar sin sede queda igual','ok','select 1 from esp where solo = mis_permisos()');
select pg_temp.t('auxiliar sin sede NO agrega procedimientos','no',$$update captaciones_aeroportuarias set procedimientos='["GLUCOMETRIA"]' where numero_identificacion='PRUEBA1'$$);
select pg_temp.t('auxiliar sin sede NO se pone sede','no',$$update user_profiles set aeropuerto_sede='AEROPUERTO OLAYA HERRERA' where user_id=auth.uid()$$);
select pg_temp.soy('00000000-0000-4000-8000-00000000000c');
select pg_temp.t('coordinacion ADO NO ve servicios de otros centros ni sin centro','nada','select 1 from medical_services where operational_center_id is distinct from get_user_center() limit 1');
select pg_temp.t('coordinacion ADO tiene sus seis aeropuertos','ok','select 1 where cardinality(mis_aeropuertos_de_coordinacion()) = 6');
select pg_temp.t('coordinacion ADO ve captaciones de sus aeropuertos','ok',$$select 1 from captaciones_aeroportuarias where aeropuerto_atencion='AEROPUERTO YARIGUÍES' limit 1$$);
select pg_temp.t('coordinacion ADO NO ve captaciones de otros','nada',$$select 1 from captaciones_aeroportuarias where aeropuerto_atencion <> all (mis_aeropuertos_de_coordinacion()) limit 1$$);
select pg_temp.t('coordinacion ADO NO ve procedimientos de otros','nada',$$select 1 from captacion_procedimientos where aeropuerto_atencion <> all (mis_aeropuertos_de_coordinacion()) limit 1$$);
select pg_temp.t('coordinacion ADO ve la que ella registra','ok',replace(pg_temp.ins(1,true,'Z000'),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000c')||' returning id');
select pg_temp.soy('00000000-0000-4000-8000-00000000000d');
select pg_temp.t('coordinacion Medellin sigue viendo captaciones de otros aeropuertos','ok',$$select 1 from captaciones_aeroportuarias where aeropuerto_atencion='AEROPUERTO EL CARAÑO' limit 1$$);
select pg_temp.t('coordinacion Medellin ve los suyos','ok','select 1 from medical_services where operational_center_id = get_user_center() limit 1');
select pg_temp.t('coordinacion Medellin NO ve los sin centro de Bogota','nada',$$select 1 from medical_services where operational_center_id is null and ciudad_registro ilike 'bogot%' limit 1$$);
reset role;
`;

const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "off" ? false : { rejectUnauthorized: false },
});
await c.connect();
try {
  await c.query("BEGIN");
  await c.query("SET LOCAL lock_timeout = '3s'");
  // Dos veces: la migración debe poder repetirse.
  for (const m of [...MIGRACIONES, ...MIGRACIONES]) await c.query(m);
  await c.query(PRUEBAS);
  const { rows } = await c.query("select ok, que from r order by n");
  for (const r of rows) console.log(`${r.ok ? "OK  " : "FAIL"} ${r.que}`);
  const mal = rows.filter((r) => !r.ok).length;
  console.log(`${rows.length - mal} bien, ${mal} mal`);
  if (mal || rows.length === 0) process.exitCode = 1;
} finally {
  await c.query("ROLLBACK");
  await c.end();
}
