/**
 * Prueba la migración 180 (placa del móvil para la tripulación + ubicación de farmacia por ambulancia) contra la base de
 * DATABASE_URL, dentro de una transacción que SIEMPRE termina en ROLLBACK: no queda vehículo, servicio ni ubicación.
 *
 * Uso: node scripts/probar-migracion-180.mjs   (lee DATABASE_URL de la variable de entorno o de .env.local)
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
const MIG = fs.readFileSync(
  "scripts/migrations/180_tripulacion_placa_y_ubicacion_farmacia.sql",
  "utf8",
);
const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === "off" ? false : { rejectUnauthorized: false },
});
let pass = 0,
  fail = 0;
const out = [];
const ok = (name, cond, extra = "") => {
  cond ? pass++ : fail++;
  out.push(
    `${cond ? "OK  " : "FAIL"} ${name}${extra ? "  [" + extra + "]" : ""}`,
  );
};
(async () => {
  await c.connect();
  const q = async (s, p) => (await c.query(s, p)).rows;
  const one = async (s, p) => (await q(s, p))[0];
  await q("BEGIN");
  await q("SET LOCAL lock_timeout = '3s'");
  try {
    // La migración trae su propio BEGIN/COMMIT: se quitan para que todo quede dentro del ROLLBACK de la prueba.
    const sinTx = MIG.replace(/^\s*BEGIN;\s*$/m, "").replace(
      /^\s*COMMIT;\s*$/m,
      "",
    );
    await q(sinTx);
    await q(sinTx);
    ok("aplica dos veces sin error", true);
    const n = async (sql, p) => Number(Object.values(await one(sql, p))[0]);
    ok(
      "una ubicación por ambulancia TAB/TAM",
      (await n(
        `select count(*) from farmacia_ubicaciones u join vehicles v on v.id=u.vehicle_id where v.tipo_vehiculo in ('AMBULANCIA_TAB','AMBULANCIA_TAM')`,
      )) ===
        (await n(
          `select count(*) from vehicles where tipo_vehiculo in ('AMBULANCIA_TAB','AMBULANCIA_TAM')`,
        )),
    );

    const v = (
      await one(
        `insert into vehicles (placa, tipo_vehiculo, centro_operativo_id, centro_operativo)
         select 'TST180', 'AMBULANCIA_TAB', centro_operativo_id, centro_operativo from vehicles where centro_operativo is not null limit 1
         returning id`,
      )
    ).id;
    const ubic = () =>
      one(
        `select lista, nombre, activo from farmacia_ubicaciones where vehicle_id=$1`,
        [v],
      );
    let u = await ubic();
    ok(
      "ambulancia nueva recibe su ubicación",
      u?.lista === "AMBULANCIA_TAB" && u.nombre === "TST180" && u.activo,
    );
    await q(
      `update vehicles set tipo_vehiculo='AMBULANCIA_TAM', placa='TST181' where id=$1`,
      [v],
    );
    u = await ubic();
    ok(
      "cambio de tipo y de placa se refleja",
      u.lista === "AMBULANCIA_TAM" && u.nombre === "TST181",
    );
    await q(`update vehicles set tipo_vehiculo='VAN' where id=$1`, [v]);
    ok("deja de ser ambulancia: se apaga", (await ubic()).activo === false);
    await q(`update vehicles set tipo_vehiculo='AMBULANCIA_TAB' where id=$1`, [
      v,
    ]);
    ok("vuelve a ser ambulancia: se prende", (await ubic()).activo === true);

    const placa = async (id) =>
      (await one(`select movil_placa from medical_services where id=$1`, [id]))
        .movil_placa;
    const s = (
      await one(
        `insert into medical_services (nombre_completo, tipo_servicio, vehicle_id) values ('TEST-','TAB SIMPLE',$1) returning id`,
        [v],
      )
    ).id;
    ok(
      "servicio nuevo con móvil lleva la placa",
      (await placa(s)) === "TST181",
    );
    await q(`update medical_services set observaciones='x' where id=$1`, [s]);
    ok("editar otro campo no toca la placa", (await placa(s)) === "TST181");
    await q(`update medical_services set vehicle_id=null where id=$1`, [s]);
    ok("quitar el móvil borra la placa", (await placa(s)) === null);
    const h = (
      await one(
        `insert into medical_services (nombre_completo, tipo_servicio, movil_placa) values ('TEST- SISRES','TAB SIMPLE','ABC123') returning id`,
      )
    ).id;
    await q(
      `update medical_services set vehicle_id=null, observaciones='y' where id=$1`,
      [h],
    );
    ok(
      "servicio de SISRES sin móvil conserva su placa de texto",
      (await placa(h)) === "ABC123",
    );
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
