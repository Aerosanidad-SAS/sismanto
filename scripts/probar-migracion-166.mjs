/**
 * Prueba la migración 166 (inventario de farmacia) contra la base de DATABASE_URL, por rol, dentro de una transacción que
 * SIEMPRE termina en ROLLBACK: no queda tabla, rol, asignación, conteo ni cambio de Dotación.
 *
 * Usa usuarios activos que haya (AUXILIAR_ENFERMERIA, MEDICO, OVEM, REGULACION); FARMACIA se simula cambiando el rol de un
 * usuario GERENCIAL dentro de la misma transacción, y la asignación del auxiliar a una ambulancia se crea en ella.
 *
 * Uso: node scripts/probar-migracion-166.mjs   (lee DATABASE_URL de la variable de entorno o de .env.local)
 */
import fs from "node:fs";
import pg from "pg";

if (!process.env.DATABASE_URL && fs.existsSync(".env.local")) {
  const m = fs.readFileSync(".env.local", "utf8").match(/^DATABASE_URL=(.*)$/m);
  if (m) process.env.DATABASE_URL = m[1].trim().replace(/^["']|["']$/g, "");
}
if (!process.env.DATABASE_URL) {
  console.error("Falta DATABASE_URL");
  process.exit(1);
}
const MIG = fs.readFileSync("scripts/migrations/166_farmacia_inventario.sql", "utf8");
const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "off" ? false : { rejectUnauthorized: false },
});
let pass = 0,
  fail = 0;
const out = [];
const ok = (name, cond, extra = "") => {
  cond ? pass++ : fail++;
  out.push(`${cond ? "OK  " : "FAIL"} ${name}${extra ? "  [" + extra + "]" : ""}`);
};
(async () => {
  await c.connect();
  const q = async (s, p) => (await c.query(s, p)).rows;
  await q("BEGIN");
  await q("SET LOCAL lock_timeout = '3s'");
  try {
    await q(MIG);
    await q(MIG);
    ok("aplica dos veces sin error", true);
    const n = async (sql, p) => Number(Object.values((await q(sql, p))[0])[0]);

    ok("rol FARMACIA", (await n(`select count(*) from roles where codigo='FARMACIA'`)) === 1);
    ok("187 ítems", (await n(`select count(*) from farmacia_items`)) === 187);
    const L = Object.fromEntries((await q(`select lista, count(*)::int n from farmacia_lista_items group by lista`)).map((r) => [r.lista, r.n]));
    ok("listas TAB 104, TAM 171, domiciliaria 35", L.AMBULANCIA_TAB === 104 && L.AMBULANCIA_TAM === 171 && L.DOMICILIARIA === 35, JSON.stringify(L));
    ok("47 principios de control", (await n(`select count(*) from farmacia_principios_control`)) === 47);
    const ctl = (await q(`select i.clave from farmacia_item_propiedades p join farmacia_items i on i.id=p.item_id where p.propiedad='CONTROL' order by 1`)).map((r) => r.clave);
    ok("5 ítems de control (tramadol, diazepam, midazolam x2, clonazepam)", ctl.length === 5, ctl.join(" · "));
    ok(
      "una ubicación por ambulancia TAB/TAM",
      (await n(`select count(*) from farmacia_ubicaciones where tipo='VEHICULO'`)) ===
        (await n(`select count(*) from vehicles where tipo_vehiculo in ('AMBULANCIA_TAB','AMBULANCIA_TAM')`)),
    );
    ok("Dotación inactiva", (await n(`select count(*) from checklist_items where lista='DOTACION' and activo`)) === 0);

    const U = {};
    for (const r of await q(`select r.codigo, up.user_id from user_profiles up join roles r on r.id=up.role_id where up.activo order by up.created_at`))
      (U[r.codigo] ??= []).push(r.user_id);
    const AUX = U.AUXILIAR_ENFERMERIA?.[0], MED = U.MEDICO?.[0], MED2 = U.MEDICO?.[1], OV = U.OVEM?.[0], RE = U.REGULACION?.[0], FA = U.GERENCIAL?.[0];
    ok("hay usuarios para probar", !!(AUX && MED && OV && RE && FA), JSON.stringify({ AUX: !!AUX, MED: !!MED, OV: !!OV, RE: !!RE, FA: !!FA }));
    await q(`update user_profiles set role_id=(select id from roles where codigo='FARMACIA') where user_id=$1`, [FA]);

    const [U1, U2] = await q(`select u.id, u.lista from farmacia_ubicaciones u where u.tipo='VEHICULO' and u.lista='AMBULANCIA_TAB' order by u.id limit 2`);
    await q(
      `insert into vehicle_assignments (user_id, vehicle_id, fecha_inicio, activo, rol_en_turno)
       select $1, vehicle_id, hoy_bogota(), true, 'AUXILIAR_ENFERMERIA' from farmacia_ubicaciones where id=$2`,
      [AUX, U1.id],
    );
    const items = (await q(`select item_id from farmacia_lista_items where lista='AMBULANCIA_TAB' order by orden`)).map((r) => r.item_id);
    const conteo = (cant) => JSON.stringify(items.map((item_id) => ({ item_id, cantidad: cant })));

    const as = async (uid) => {
      await q("RESET ROLE");
      await q(`select set_config('request.jwt.claims',$1,true)`, [JSON.stringify({ sub: uid, role: "authenticated" })]);
      await q("SET LOCAL ROLE authenticated");
    };
    const call = async (sql, p) => {
      await q("SAVEPOINT s");
      try {
        const r = (await q(sql, p))[0];
        await q("RELEASE SAVEPOINT s");
        return r ? Object.values(r)[0] : null;
    
    // Reportes sobre una novedad abierta
    await q("RESET ROLE");
    const INC = (await q(`insert into incidents (vehicle_id, descripcion, severidad, reportado_por, estado) select vehicle_id, 'Novedad de prueba en rollback', 'BAJA', 'prueba', 'ABIERTO' from farmacia_ubicaciones where id=$1 returning id`, [U1.id]))[0].id;
    await as(OV);
    r = await call(`insert into incident_reportes (incident_id, nota) values ($1,'Sigue igual') returning id`, [INC]);
    ok("OVEM reporta sobre una novedad abierta", !r?.sqlerror, JSON.stringify(r));
    r = await call(`update incident_reportes set nota='otra' returning 1`);
    ok("reporte de novedad no se edita", r === null || !!r?.sqlerror);
    await as(AUX);
    r = await call(`insert into incident_reportes (incident_id, nota) values ($1,'No me toca') returning id`, [INC]);
    ok("auxiliar no reporta novedades", !!r?.sqlerror);
    await q("RESET ROLE");
    await q(`update incidents set estado='CERRADO' where id=$1`, [INC]);
    await as(OV);
    r = await call(`insert into incident_reportes (incident_id, nota) values ($1,'Ya cerrada') returning id`, [INC]);
    ok("no se reporta sobre una novedad cerrada", !!r?.sqlerror);
  } catch (e) {
        await q("ROLLBACK TO SAVEPOINT s");
        return { sqlerror: e.message };
      }
    };
    const contar = (ub, json, cierre = false) => call(`select farmacia_registrar_conteo($1,$2::jsonb,null,$3)`, [ub, json, cierre]);

    // Auxiliar asignado
    await as(AUX);
    let r = await contar(U1.id, JSON.stringify(items.slice(1).map((item_id) => ({ item_id, cantidad: 1 }))));
    ok("conteo incompleto rechazado", !!r?.sqlerror, r?.sqlerror);
    r = await contar(U1.id, JSON.stringify([...items.map((item_id) => ({ item_id, cantidad: 1 })), { item_id: 999999999, cantidad: 1 }]));
    ok("ítem de otra lista rechazado", !!r?.sqlerror);
    r = await contar(U1.id, JSON.stringify(items.map((item_id, i) => ({ item_id, cantidad: i === 0 ? -1 : 1 }))));
    ok("cantidad negativa rechazada", !!r?.sqlerror);
    const C1 = await contar(U1.id, conteo(1));
    ok("auxiliar asignado cuenta su ambulancia", typeof C1 === "string" || typeof C1 === "number", JSON.stringify(C1));
    ok("primer conteo sin esperado", (await n(`select count(*) from farmacia_conteo_items where conteo_id=$1 and esperado is null`, [C1])) === items.length);
    r = await contar(U2.id, conteo(1));
    ok("auxiliar no cuenta una ambulancia que no tiene asignada", !!r?.sqlerror);
    r = await call(`insert into farmacia_conteos (ubicacion_id, user_id) values ($1, auth.uid()) returning id`, [U1.id]);
    ok("insert directo de conteo rechazado", !!r?.sqlerror);
    r = await call(`update farmacia_conteo_items set cantidad=9 where conteo_id=$1 returning 1`, [C1]);
    ok("conteo no se puede editar", r === null || !!r?.sqlerror);
    r = await call(`update farmacia_lista_items set minimo=99 where lista='AMBULANCIA_TAB' returning 1`);
    ok("auxiliar no cambia mínimos", r === null || !!r?.sqlerror);
    r = await call(`insert into farmacia_movimientos (ubicacion_id, item_id, tipo, cantidad) values ($1,$2,'REPOSICION',2) returning id`, [U1.id, items[0]]);
    ok("auxiliar no registra movimientos", !!r?.sqlerror);

    // FARMACIA
    await as(FA);
    ok("FARMACIA ve el conteo del auxiliar", (await n(`select count(*) from farmacia_conteos where id=$1`, [C1])) === 1);
    r = await call(`update farmacia_lista_items set minimo=3 where lista='AMBULANCIA_TAB' and item_id=$1 returning minimo`, [items[0]]);
    ok("FARMACIA cambia un mínimo", r === 3);
    r = await call(`insert into farmacia_movimientos (ubicacion_id, item_id, tipo, cantidad) values ($1,$2,'REPOSICION',2) returning id`, [U1.id, items[0]]);
    ok("FARMACIA registra una reposición", !r?.sqlerror, r?.sqlerror);
    r = await call(`insert into farmacia_movimientos (ubicacion_id, item_id, tipo, cantidad) values ($1,$2,'CONSUMO',2) returning id`, [U1.id, items[0]]);
    ok("consumo con signo positivo rechazado", !!r?.sqlerror);
    ok("saldo = conteo + reposición", (await n(`select saldo from farmacia_saldos where ubicacion_id=$1 and item_id=$2`, [U1.id, items[0]])) === 3);
    r = await call(`update farmacia_movimientos set cantidad=5 returning 1`);
    ok("movimientos no se editan", r === null || !!r?.sqlerror);

    await as(AUX);
    const C2 = await contar(U1.id, conteo(1), true);
    ok("segundo conteo (al cierre) registrado", !C2?.sqlerror, JSON.stringify(C2));
    ok("esperado del segundo conteo = saldo vivo", (await n(`select esperado from farmacia_conteo_items where conteo_id=$1 and item_id=$2`, [C2, items[0]])) === 3);
    ok("al_cierre guardado", (await q(`select al_cierre from farmacia_conteos where id=$1`, [C2]))[0].al_cierre === true);

    // OVEM y Regulación
    await as(OV);
    r = await contar(U1.id, conteo(1));
    ok("OVEM no cuenta", !!r?.sqlerror);
    ok("OVEM no ve conteos ajenos", (await n(`select count(*) from farmacia_conteos`)) === 0);
    await as(RE);
    ok("REGULACION ve los conteos", (await n(`select count(*) from farmacia_conteos where id in ($1,$2)`, [C1, C2])) === 2);
    r = await contar(U1.id, conteo(1));
    ok("REGULACION no cuenta", !!r?.sqlerror);

    // Maletín del médico y responsables
    await q("RESET ROLE");
    const M1 = (await q(`insert into farmacia_ubicaciones (tipo, nombre, lista, user_id) values ('MALETIN_MEDICO','Maletín prueba','DOMICILIARIA',$1) returning id`, [MED]))[0].id;
    const domi = (await q(`select item_id from farmacia_lista_items where lista='DOMICILIARIA'`)).map((x) => x.item_id);
    const conteoDomi = JSON.stringify(domi.map((item_id) => ({ item_id, cantidad: 2 })));
    await as(MED);
    r = await contar(M1, conteoDomi);
    ok("el médico cuenta su maletín", !r?.sqlerror, JSON.stringify(r));
    if (MED2) {
      await as(MED2);
      r = await contar(M1, conteoDomi);
      ok("otro médico no cuenta ese maletín", !!r?.sqlerror);
    }
    await q("RESET ROLE");
    const A1 = (await q(`insert into farmacia_ubicaciones (tipo, nombre, lista) values ('SERVICIO_AEROPUERTO','Aeropuerto prueba','AEROPUERTO') returning id`))[0].id;
    await as(FA);
    r = await call(`insert into farmacia_ubicacion_responsables (ubicacion_id, user_id) values ($1,$2) returning 1`, [A1, AUX]);
    ok("FARMACIA asigna responsables", r === 1, JSON.stringify(r));
    await as(AUX);
    r = await contar(A1, "[]");
    ok("lista vacía (aeropuerto sin lista) rechazada", !!r?.sqlerror && /todavía no tiene/.test(r.sqlerror), r?.sqlerror);
    await q("RESET ROLE");
    await q(`update farmacia_ubicaciones set lista='AMBULANCIA_TAB' where id=$1`, [A1]);
    await as(AUX);
    r = await contar(A1, conteo(0));
    ok("responsable cuenta el aeropuerto", !r?.sqlerror, JSON.stringify(r));
    r = await call(`insert into farmacia_ubicacion_responsables (ubicacion_id, user_id) values ($1,$2) returning 1`, [A1, OV]);
    ok("auxiliar no asigna responsables", !!r?.sqlerror);
  } catch (e) {
    ok("sin excepción inesperada", false, e.message);
  } finally {
    await q("ROLLBACK").catch(() => {});
    await c.end();
  }
  console.log(out.join("\n"));
  console.log(`\n${pass} OK, ${fail} FAIL (todo en ROLLBACK)`);
  process.exit(fail ? 1 : 0);
})();
