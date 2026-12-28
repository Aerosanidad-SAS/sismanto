// Lee las reglas, funciones y tablas de una base para generar-170.mjs. Solo lee.
// Uso: DATABASE_URL=... node scripts/permisos/extraer.mjs salida.json
// La base tiene que estar en la 169 (antes de la 170): el generador parte de las reglas que nombran roles.
import fs from "node:fs";
import pg from "pg";

const salida = process.argv[2];
if (!salida || !process.env.DATABASE_URL) {
  console.error("Uso: DATABASE_URL=... node scripts/permisos/extraer.mjs salida.json");
  process.exit(1);
}
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "off" ? false : { rejectUnauthorized: false } });
await c.connect();
try {
  await c.query("BEGIN READ ONLY");
  const q = async (sql) => (await c.query(sql)).rows;
  const pol = await q(`SELECT schemaname, tablename, policyname, cmd, permissive, roles::text AS roles, qual, with_check
                       FROM pg_policies WHERE schemaname IN ('public', 'storage') ORDER BY schemaname, tablename, policyname`);
  const fn = await q(`SELECT n.nspname AS schema, p.proname AS name, pg_get_function_identity_arguments(p.oid) AS args,
                             p.prosecdef AS secdef, pg_get_functiondef(p.oid) AS def
                      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                      WHERE n.nspname IN ('public', 'storage') AND p.prokind = 'f' ORDER BY 1, 2, 3`);
  const tablas = await q(`SELECT c.relname, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                          WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`);
  if ((await q(`SELECT to_regclass('public.rol_permisos') AS t`))[0].t) throw new Error("Esta base ya tiene la 170: el generador necesita las reglas de antes.");
  fs.writeFileSync(salida, JSON.stringify({ pol, fn, tablas }, null, 1));
  console.log(`${pol.length} reglas, ${fn.length} funciones, ${tablas.length} tablas -> ${salida}`);
} finally {
  await c.query("ROLLBACK");
  await c.end();
}
