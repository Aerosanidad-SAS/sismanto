/**
 * Prueba de aislamiento por rol contra la base real (RLS). Para cada rol y para un visitante sin sesión intenta leer y
 * actualizar una fila de cada tabla, y falla si alguno puede más de lo que dice scripts/aislamiento-permitido.json.
 *
 * No deja cambios: cada rol corre en una transacción que SIEMPRE termina en ROLLBACK, con un usuario ficticio creado
 * dentro de ella.
 *
 * Uso: DATABASE_URL=... node scripts/check-aislamiento.mjs
 * Un acceso nuevo a propósito se agrega al JSON en el mismo PR que la migración que lo concede.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { evaluar } from "./lib/aislamiento.mjs";

// shortcut: prueba una sola fila por tabla (la primera visible) para no bloquear la base compartida; las reglas por
// fila (p. ej. «solo mi centro») necesitan pruebas propias.
// Corre dentro de la base (una llamada por rol). Cada intento se deshace lanzando P0999 dentro de su propio bloque.
const SONDA = `
do $sonda$
declare t record; col text; n int; lee boolean; escribe boolean; salida text := '';
begin
  for t in select c.oid, c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind = 'r' order by c.relname loop
    lee := false; escribe := false;
    begin
      execute format('select count(*) from (select 1 from public.%I limit 1) x', t.relname) into n;
      lee := n > 0;
      if lee then
        select quote_ident(attname) into col from pg_attribute
         where attrelid = t.oid and attnum > 0 and not attisdropped and attgenerated = '' and attidentity <> 'a'
         order by attnum desc limit 1;
        execute format('update public.%I set %s = %s where ctid in (select ctid from public.%I limit 1)', t.relname, col, col, t.relname);
        get diagnostics n = row_count;
        escribe := n > 0;
      end if;
      raise exception using errcode = 'P0999';
    exception
      when sqlstate 'P0999' then null;
      when insufficient_privilege then null; -- sin permiso: la respuesta esperada
      when others then salida := salida || t.relname || '|error|' || sqlstate || chr(10);
    end;
    if lee or escribe then salida := salida || t.relname || '|' || lee::int || escribe::int || chr(10); end if;
  end loop;
  perform set_config('sonda.resultado', salida, true);
end
$sonda$`;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL.");
  process.exit(1);
}
const permitido = JSON.parse(fs.readFileSync(new URL("./aislamiento-permitido.json", import.meta.url), "utf8"));
const client = new pg.Client({ connectionString: url, ssl: process.env.DATABASE_SSL === "off" ? false : { rejectUnauthorized: false } });
const q = (sql, params) => client.query(sql, params);

await client.connect();
try {
  const roles = (await q("select id, codigo from roles order by codigo")).rows;
  // Usuario ficticio, creado y deshecho en cada transacción: sin historial, para que las políticas de «mis propias
  // filas» no se confundan con permisos del rol. Hereda el centro de un OVEM para las políticas por centro.
  const usuario = randomUUID();
  const centro = (
    await q("select p.operational_center_id c from user_profiles p join roles r on r.id = p.role_id where p.activo and r.codigo = 'OVEM' and p.operational_center_id is not null order by p.created_at limit 1")
  ).rows[0]?.c ?? null;

  const observado = [];
  const sinProbar = [];
  for (const rol of [{ codigo: "anon" }, ...roles]) {
    await q("BEGIN");
    try {
      await q("SET LOCAL lock_timeout = '1s'");
      await q("SET LOCAL statement_timeout = '120s'");
      if (rol.id) {
        await q("insert into auth.users (id) values ($1)", [usuario]);
        // id negativo para no consumir la secuencia (nextval no se deshace con ROLLBACK).
        await q("insert into user_profiles (id, user_id, role_id, operational_center_id) values (-1, $1, $2, $3)", [usuario, rol.id, centro]);
        await q("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [
          JSON.stringify({ sub: usuario, role: "authenticated" }),
          usuario,
        ]);
      }
      await q(`SET LOCAL ROLE ${rol.id ? "authenticated" : "anon"}`);
      await q(SONDA);
      const { rows } = await q("select current_setting('sonda.resultado') r");
      for (const linea of rows[0].r.split("\n").filter(Boolean)) {
        const [tabla, tipo, valor] = linea.split("|");
        if (tipo === "error") sinProbar.push(`${rol.codigo} · ${tabla} (${valor})`);
        else observado.push({ tabla, rol: rol.codigo, lee: tipo[0] === "1", escribe: tipo[1] === "1" });
      }
    } finally {
      await q("ROLLBACK");
    }
  }

  // --medir imprime lo observado con el formato del JSON, para revisar y actualizar las reglas.
  if (process.argv.includes("--medir")) {
    const medido = {};
    for (const o of observado) {
      const regla = (medido[o.tabla] ??= {});
      if (o.lee) (regla.R ??= []).push(o.rol);
      if (o.escribe) (regla.W ??= []).push(o.rol);
    }
    console.log(JSON.stringify(medido));
  }
  const { fallos, sinDefinir } = evaluar(permitido, observado);
  console.log(`${roles.length} roles + visitante.`);
  if (sinDefinir.length) console.log(`⚠ Con datos y sin regla en aislamiento-permitido.json: ${sinDefinir.join(", ")}`);
  if (sinProbar.length) console.log(`⚠ Sin poder probar:\n  ${sinProbar.join("\n  ")}`);
  if (fallos.length) {
    console.error(`❌ Acceso de más:\n  ${fallos.join("\n  ")}`);
    process.exitCode = 1;
  } else {
    console.log("✔ Ningún rol puede más de lo permitido.");
  }
} finally {
  await client.end();
}
