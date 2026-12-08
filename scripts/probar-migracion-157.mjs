/**
 * Prueba la migración 157 (bitácora de conductores) contra la base de DATABASE_URL, por rol, dentro de una
 * transacción que SIEMPRE termina en ROLLBACK: no queda tabla, bucket, evento ni cambio de rol.
 *
 * Usa los usuarios activos que haya (ADMIN, COORDINACION y REGULACION de los centros 1 y 2, OVEM de 1 y 2, GERENCIAL).
 * MANTENIMIENTO se simula cambiando el rol de REGULACION del centro 2 dentro de la misma transacción.
 *
 * Uso: node scripts/probar-migracion-157.mjs   (lee DATABASE_URL de la variable de entorno o de .env.local)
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
  "scripts/migrations/157_bitacora_conductores.sql",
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
  await q("BEGIN");
  // Crear políticas en storage.objects bloquea esa tabla hasta el ROLLBACK: no esperar si está ocupada.
  await q("SET LOCAL lock_timeout = '3s'");
  try {
    await q(MIG);
    await q(MIG);
    ok("aplica dos veces sin error", true);
    const U = {};
    for (const r of await q(
      `select r.codigo, up.operational_center_id centro, up.user_id from user_profiles up join roles r on r.id=up.role_id where up.activo`,
    ))
      U[r.codigo + (r.centro ?? "")] = r.user_id;
    const V1 = (
      await q(`select id from vehicles where centro_operativo_id=1 limit 1`)
    )[0].id;
    const V2 = (
      await q(`select id from vehicles where centro_operativo_id=2 limit 1`)
    )[0].id;
    const T = Object.fromEntries(
      (await q(`select codigo,id from driver_event_types`)).map((r) => [
        r.codigo,
        r.id,
      ]),
    );
    ok("catálogo con 14 tipos", Object.keys(T).length === 14);
    const as = async (uid) => {
      await q("RESET ROLE");
      await q(`select set_config('request.jwt.claims',$1,true)`, [
        JSON.stringify({ sub: uid, role: "authenticated" }),
      ]);
      await q("SET LOCAL ROLE authenticated");
    };
    const root = async () => {
      await q("RESET ROLE");
    };
    const call = async (sql, p) => {
      await q("SAVEPOINT s");
      try {
        const r = (await q(sql, p))[0];
        await q("RELEASE SAVEPOINT s");
        return r ? Object.values(r)[0] : undefined;
      } catch (e) {
        await q("ROLLBACK TO SAVEPOINT s");
        return { sqlerror: e.message };
      }
    };
    const reg = (
      cond,
      tipo,
      veh,
      desc = "Hecho de prueba dentro de rollback",
    ) =>
      call(
        `select registrar_evento_conductor($1,$2,now()-interval '1 hour',$3,$4)`,
        [cond, tipo, desc, veh],
      );
    const gest = (id, acc, ver = null, mot = null, av = null) =>
      call(`select gestionar_caso_conductor($1,$2,$3,$4,$5)`, [
        id,
        acc,
        ver,
        mot,
        av,
      ]);
    const visibles = async (id) =>
      Number(
        (await q(`select count(*) n from driver_events where id=$1`, [id]))[0]
          .n,
      );
    const OV1 = U.OVEM1,
      OV2 = U.OVEM2,
      CO1 = U.COORDINACION1,
      CO2 = U.COORDINACION2,
      RE1 = U.REGULACION1,
      RE2 = U.REGULACION2,
      AD = U.ADMIN,
      GE = U.GERENCIAL;

    // Registro
    await as(CO1);
    let r = await reg(OV1, T.SINIESTRO, V1);
    ok("COORDINACION registra en su centro", r.ok, JSON.stringify(r));
    const E1 = r.id;
    r = await reg(OV2, T.SINIESTRO, V2);
    ok("COORDINACION no registra en otro centro", !!r.error);
    r = await reg(OV2, T.SINIESTRO, V1);
    ok("COORDINACION no registra un conductor de otro centro con un vehículo propio", !!r.error);
    r = await reg(CO1, T.CUBRE_TURNO, V1);
    ok("no registra sobre una persona que no es OVEM", !!r.error);
    r = await reg(OV1, T.SINIESTRO, V1, "corto");
    ok("descripción corta rechazada", !!r.error);
    r = await call(
      `select registrar_evento_conductor($1,$2,now()+interval '1 day','Hecho en el futuro de prueba',$3)`,
      [OV1, T.SINIESTRO, V1],
    );
    ok("fecha futura rechazada", !!r.error);
    await root();
    ok(
      "negativo nace ABIERTO",
      (await q(`select estado from driver_events where id=$1`, [E1]))[0]
        .estado === "ABIERTO",
    );
    await as(OV1);
    r = await reg(OV2, T.CUBRE_TURNO, V2);
    ok("OVEM no registra", !!r.error);
    await as(GE);
    r = await reg(OV1, T.CUBRE_TURNO, V1);
    ok("GERENCIAL no registra", !!r.error);
    await as(RE1);
    r = await reg(OV2, T.PREOP_TARDIO, V2);
    ok("REGULACION no registra en otro centro", !!r.error);
    r = await reg(OV1, T.PREOP_TARDIO, V1);
    ok("REGULACION registra en su centro", r.ok, JSON.stringify(r));
    const E2 = r.id;
    await as(AD);
    r = await reg(OV1, T.CUBRE_TURNO, V1);
    ok("ADMIN registra positivo", r.ok);
    const E3 = r.id;
    await root();
    ok(
      "positivo nace REGISTRADO",
      (await q(`select estado from driver_events where id=$1`, [E3]))[0]
        .estado === "REGISTRADO",
    );

    // Lectura
    await as(CO2);
    ok("COORDINACION de otro centro no ve el caso", (await visibles(E1)) === 0);
    r = await gest(E1, "PEDIR_DESCARGOS");
    ok("COORDINACION de otro centro no gestiona", !!r.error);
    await as(OV1);
    ok("OVEM no ve su caso ABIERTO", (await visibles(E1)) === 0);
    ok("OVEM ve su positivo REGISTRADO", (await visibles(E3)) === 1);
    await as(OV2);
    ok("OVEM no ve eventos de otro", (await visibles(E3)) === 0);
    await as(RE1);
    ok("REGULACION ve lo que registró", (await visibles(E2)) === 1);
    ok("REGULACION no ve lo que no registró", (await visibles(E1)) === 0);
    await as(RE2);
    ok("otra REGULACION no ve", (await visibles(E2)) === 0);
    await as(GE);
    ok(
      "GERENCIAL ve todo",
      (await visibles(E1)) === 1 && (await visibles(E2)) === 1,
    );
    await as(RE1);
    r = await gest(E2, "PEDIR_DESCARGOS");
    ok("REGULACION no gestiona", !!r.error);

    // Escritura directa
    for (const [n, u] of [
      ["ADMIN", AD],
      ["COORDINACION", CO1],
      ["OVEM", OV1],
      ["GERENCIAL", GE],
    ]) {
      await as(u);
      r = await call(
        `update driver_events set veredicto='NO_ATRIBUIBLE', estado='CERRADO' where id=$1 returning id`,
        [E1],
      );
      ok(
        `UPDATE directo sin efecto (${n})`,
        r === undefined || !!r.sqlerror,
        JSON.stringify(r),
      );
      r = await call(`delete from driver_events where id=$1 returning id`, [
        E1,
      ]);
      ok(`DELETE directo sin efecto (${n})`, r === undefined || !!r.sqlerror);
      r = await call(
        `insert into driver_events(conductor_id,tipo_id,ocurrido_at,descripcion,reportado_por,estado) values($1,$2,now(),'insercion directa de prueba',$3,'CERRADO') returning id`,
        [OV2, T.CUBRE_TURNO, u],
      );
      ok(`INSERT directo rechazado (${n})`, !!(r && r.sqlerror));
    }
    await root();
    ok(
      "E1 sigue ABIERTO tras los intentos",
      (await q(`select estado from driver_events where id=$1`, [E1]))[0]
        .estado === "ABIERTO",
    );

    // Flujo con descargos
    await as(AD);
    r = await gest(E1, "CERRAR", "ATRIBUIBLE", "Motivo de prueba suficiente");
    ok("no se cierra sin pedir descargos", !!r.error);
    await as(CO1);
    r = await gest(E1, "PEDIR_DESCARGOS");
    ok("COORDINACION pide descargos", r.ok, JSON.stringify(r));
    r = await gest(E1, "CERRAR", "ATRIBUIBLE", "Motivo de prueba suficiente");
    ok(
      "quien reportó no da veredicto",
      !!r.error && /report/.test(r.error),
      JSON.stringify(r),
    );
    await as(AD);
    r = await gest(
      E1,
      "CERRAR",
      "ATRIBUIBLE",
      "Motivo de prueba suficiente",
      "Aviso de prueba por teléfono",
    );
    ok("no se cierra sin descargos dentro del plazo", !!r.error);
    await as(OV1);
    ok("OVEM ve su caso EN_DESCARGOS", (await visibles(E1)) === 1);
    await as(OV2);
    r = await call(`select responder_descargos_conductor($1,$2)`, [
      E1,
      "Version de otro conductor",
    ]);
    ok("otro OVEM no responde", !!r.error);
    await as(OV1);
    r = await call(`select responder_descargos_conductor($1,$2)`, [
      E1,
      "Mi version de los hechos de prueba",
    ]);
    ok("OVEM responde descargos", r.ok, JSON.stringify(r));
    r = await call(`select responder_descargos_conductor($1,$2)`, [
      E1,
      "Segunda version que no debe entrar",
    ]);
    ok("descargos no se reescriben", !!r.error);
    await as(AD);
    r = await gest(E1, "CERRAR", "INVENTADO", "Motivo de prueba suficiente");
    ok("veredicto inválido rechazado", !!r.error);
    r = await gest(E1, "CERRAR", "ATRIBUIBLE", "corto");
    ok("motivo corto rechazado", !!r.error);
    r = await gest(E1, "CERRAR", "ATRIBUIBLE", "Motivo de prueba suficiente");
    ok("ADMIN cierra con veredicto", r.ok, JSON.stringify(r));
    r = await gest(
      E1,
      "CERRAR",
      "NO_ATRIBUIBLE",
      "Cambio de veredicto de prueba",
    );
    ok("un caso cerrado no se vuelve a cerrar", !!r.error);

    // Plazo vencido
    await as(CO1);
    r = await gest(E2, "PEDIR_DESCARGOS");
    ok("pide descargos de caso de REGULACION", r.ok);
    await root();
    await q(
      `update driver_events set descargos_vence=hoy_bogota()-1 where id=$1`,
      [E2],
    );
    await as(CO1);
    r = await gest(E2, "CERRAR", "COMPARTIDO", "Motivo de prueba suficiente");
    ok("vencido sin nota de aviso rechazado", !!r.error);
    r = await gest(
      E2,
      "CERRAR",
      "COMPARTIDO",
      "Motivo de prueba suficiente",
      "Se le avisó por WhatsApp de prueba",
    );
    ok("vencido con nota de aviso cierra", r.ok, JSON.stringify(r));

    // Anulación
    await as(AD);
    r = await gest(E3, "ANULAR", null, "corto");
    ok("anular exige motivo", !!r.error);
    r = await gest(E3, "ANULAR", null, "Registrado por error en prueba");
    ok("ADMIN anula", r.ok);
    await as(OV1);
    ok("OVEM no ve el anulado", (await visibles(E3)) === 0);
    await as(AD);
    r = await gest(E3, "ANULAR", null, "Registrado por error en prueba");
    ok("no se anula dos veces", !!r.error);

    // MANTENIMIENTO (REGULACION2 convertido solo dentro de la transacción)
    await root();
    await q(
      `update user_profiles set role_id=(select id from roles where codigo='MANTENIMIENTO') where user_id=$1`,
      [RE2],
    );
    await as(RE2);
    r = await reg(OV1, T.DANO_MALA_OPERACION, V1);
    ok("MANTENIMIENTO registra en cualquier centro", r.ok, JSON.stringify(r));
    const E4 = r.id;
    ok("MANTENIMIENTO ve lo suyo", (await visibles(E4)) === 1);
    ok("MANTENIMIENTO no ve lo ajeno", (await visibles(E1)) === 0);
    r = await gest(E4, "PEDIR_DESCARGOS");
    ok("MANTENIMIENTO no gestiona", !!r.error);

    // Siniestro duplicado
    const RA = (await q(`select id from road_accidents limit 1`))[0]?.id;
    if (RA) {
      await as(AD);
      r = await call(
        `select registrar_evento_conductor($1,$2,now()-interval '1 hour','Siniestro vinculado de prueba',null,$3)`,
        [OV1, T.SINIESTRO, RA],
      );
      ok("registra vinculado a siniestro", r.ok, JSON.stringify(r));
      r = await call(
        `select registrar_evento_conductor($1,$2,now()-interval '1 hour','Siniestro vinculado de prueba',null,$3)`,
        [OV1, T.SINIESTRO, RA],
      );
      ok("mismo siniestro y conductor duplicado rechazado", !!r.error);
    }

    // Evidencia: los objetos se simulan como dueño de la base (se van con el ROLLBACK)
    await root();
    for (const p of [E4 + "/a.jpg", E4 + "/c.jpg", E1 + "/d.jpg"])
      await q(`insert into storage.objects(bucket_id,name) values('conductores',$1)`, [p]);
    await as(CO1);
    r = await call(
      `insert into driver_event_files(event_id,storage_path) values($1,$2) returning id`,
      [E4, E4 + "/no-subido.jpg"],
    );
    ok("archivo no subido rechazado", !!(r && r.sqlerror));
    r = await call(
      `insert into driver_event_files(event_id,storage_path) values($1,$2) returning id`,
      [E4, E4 + "/a.jpg"],
    );
    ok(
      "COORDINACION adjunta en su centro",
      typeof r === "number" || typeof r === "string",
      JSON.stringify(r),
    );
    const F1 = r;
    r = await call(
      `insert into driver_event_files(event_id,storage_path) values($1,$2) returning id`,
      [E4, "999/b.jpg"],
    );
    ok("ruta de otro caso rechazada", !!(r && r.sqlerror));
    await as(CO2);
    r = await call(
      `insert into driver_event_files(event_id,storage_path) values($1,$2) returning id`,
      [E4, E4 + "/c.jpg"],
    );
    ok("COORDINACION de otro centro no adjunta", !!(r && r.sqlerror));
    await as(AD);
    r = await call(
      `insert into driver_event_files(event_id,storage_path) values($1,$2) returning id`,
      [E1, E1 + "/d.jpg"],
    );
    ok("no se adjunta a un caso cerrado", !!(r && r.sqlerror));
    await root();
    r = await call(`delete from driver_event_files where id=$1 returning id`, [
      F1,
    ]);
    ok("evidencia no se borra ni como dueño de la base", !!(r && r.sqlerror));

    // anon
    await q("RESET ROLE");
    await q("SET LOCAL ROLE anon");
    r = await call(
      `select registrar_evento_conductor($1,$2,now(),'anonimo intentando',null)`,
      [OV1, T.CUBRE_TURNO],
    );
    ok("anon no ejecuta funciones", !!(r && r.sqlerror));
    await root();
    ok(
      "políticas de rol restringido aplicadas",
      Number(
        (
          await q(
            `select count(*) n from pg_policies where tablename like 'driver_event%'`,
          )
        )[0].n,
      ) >= 5,
    );
  } catch (e) {
    fail++;
    out.push("ERROR " + e.message);
  }
  await q("ROLLBACK");
  const left = (
    await q(
      `select to_regclass('public.driver_events') t,(select count(*) from storage.buckets where id='conductores') b`,
    )
  )[0];
  out.push(`Tras ROLLBACK: tabla=${left.t} bucket=${left.b}`);
  console.log(out.join("\n"));
  console.log(`\n${pass} OK, ${fail} FAIL`);
  await c.end();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
