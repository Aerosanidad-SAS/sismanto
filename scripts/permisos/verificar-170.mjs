/**
 * Prueba de la migración 170 con lecturas y escrituras reales por rol: siembra datos de prueba en dos centros y sin
 * centro, mira qué puede leer, crear, editar y eliminar cada usuario de prueba en cada tabla, aplica la 170, lo mira otra
 * vez, aplica la reversa y lo mira una tercera vez. Las tres fotos tienen que ser idénticas. Además compara, rol por rol,
 * cada condición que cambió dentro de una función (scripts/permisos/funciones-170.mjs).
 *
 * Todo ocurre en UNA transacción que siempre termina en ROLLBACK: no queda ningún dato, usuario, permiso ni cambio.
 * Corre contra una base que esté en la 169 (la anónima de dev, nunca la de producción):
 *
 *   DATABASE_URL=... node scripts/permisos/verificar-170.mjs
 *
 * La lógica está en verificar(q), que recibe una función q(sql, params) => filas; así la misma prueba corre sobre pg o
 * sobre una copia local de la base.
 */
import fs from "node:fs";
import { CAMBIOS_FUNCIONES } from "./funciones-170.mjs";

export const ROLES = ["ADMIN", "AEROPUERTO", "ANALISTA", "AUXILIAR_ENFERMERIA", "COORDINACION", "FARMACIA", "GERENCIAL",
  "MANTENIMIENTO", "MEDICO", "OVEM", "REGULACION", "TECNICO", "VISTA"];
const DUENO = /^(user_id|usuario_id|created_by|creado_por|registrado_por|reportado_por|conductor_id|responsable_id|solicitado_por|ovem_user_id|medico_user_id|auxiliar_user_id|owner|asignado_a|gestor_id|autor_id|resuelto_por|aprobado_por)$/;
const CENTRO = /^(operational_center_id|centro_operativo_id|centro_id|center_id)$/;
const CIUDAD = /^(ciudad|ciudad_registro|ciudad_origen|sede)$/;

async function esquema(q) {
  const cols = await q(`
    SELECT n.nspname s, c.relname t, a.attname col, format_type(a.atttypid, a.atttypmod) typ, ty.typtype tt, a.atttypid tid,
           a.attnotnull nn, a.atthasdef def, a.attidentity <> '' ident, a.attgenerated <> '' gen, a.attnum
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type ty ON ty.oid = a.atttypid
    WHERE c.relkind = 'r' AND c.relrowsecurity AND (n.nspname = 'public' OR (n.nspname = 'storage' AND c.relname = 'objects'))
      AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1, 2, a.attnum`);
  const fks = await q(`
    SELECT n.nspname s, c.relname t, a.attname col, rn.nspname rs, rc.relname rt, ra.attname rcol
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_class rc ON rc.oid = k.confrelid JOIN pg_namespace rn ON rn.oid = rc.relnamespace
    JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
    JOIN pg_attribute ra ON ra.attrelid = k.confrelid AND ra.attnum = k.confkey[1]
    WHERE k.contype = 'f' AND array_length(k.conkey, 1) = 1`);
  const checks = await q(`
    SELECT n.nspname s, c.relname t, k.conname, pg_get_constraintdef(k.oid) def,
           (SELECT array_agg(a.attname::text) FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)) cols
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE k.contype IN ('c', 'u', 'p') AND n.nspname IN ('public', 'storage')`);
  const enums = await q(`SELECT enumtypid tid, array_agg(enumlabel::text ORDER BY enumsortorder) labels FROM pg_enum GROUP BY 1`);
  return { cols, fks, checks, enums };
}

const literales = (def) => [...def.matchAll(/'((?:[^']|'')*)'::/g)].map((m) => m[1].replace(/''/g, "'"));

/** Valores candidatos de una columna, el primero el más probable. */
function candidatos(c, checksCol, n) {
  const lits = checksCol.flatMap((k) => literales(k.def));
  const t = c.typ;
  if (/^(integer|bigint|smallint)$/.test(t)) return [String(n), "1", "0"];
  if (/^numeric|^double|^real/.test(t)) return ["1", "0", String(n)];
  if (t === "boolean") return ["true", "false"];
  if (t === "date") return ["2026-12-01", "2026-12-28"];
  if (/^timestamp/.test(t)) return ["2026-12-01 10:00:00-05", "2026-12-28 10:00:00-05"];
  if (/^time/.test(t)) return ["08:00"];
  if (t === "uuid") return [crypto.randomUUID()];
  if (/^jsonb?$/.test(t)) return ["{}", "[]"];
  if (t.endsWith("[]")) return ["{}"];
  if (t === "interval") return ["1 hour"];
  if (t === "inet") return ["127.0.0.1"];
  if (t === "tid") return ["(0,1)"];
  return [...lits, `PRUEBA${n}`, `prueba-${n}`, `ABC${String.fromCharCode(65 + (n % 26))}`, "123456", `p${n}@prueba.test`, "ABC123", "x"];
}

export async function verificar(q, { migracion, reversa, log = console.log, transaccion = true }) {
  // transaccion: todo dentro de la transacción de quien llama (puntos de guardado). Sin ella (copia local desechable),
  // cada paso es su propia transacción: una sola con miles de puntos de guardado agota los candados de PGlite.
  const ex = async (sql, p) => q(sql, p);
  const [ini, ok, mal] = transaccion ? ["SAVEPOINT p", "RELEASE SAVEPOINT p", "ROLLBACK TO SAVEPOINT p"] : ["BEGIN", "COMMIT", "ROLLBACK"];
  /** Corre fn y conserva lo que hizo si no falla. */
  const sp = async (fn) => {
    await ex(ini);
    try { const r = await fn(); await ex(ok); return { ok: true, r }; }
    catch (e) { await ex(mal); return { ok: false, e }; }
  };
  /** Corre fn y deshace siempre lo que hizo (incluidos el rol y la sesión de prueba). */
  const deshacer = async (fn) => {
    await ex(ini);
    try { const r = await fn(); await ex(mal); return { ok: true, r }; }
    catch (e) { await ex(mal); return { ok: false, e }; }
  };
  const { cols, fks, checks, enums } = await esquema(q);
  const enumDe = new Map(enums.map((e) => [String(e.tid), e.labels]));
  const tablas = [...new Set(cols.map((c) => `${c.s}.${c.t}`))];
  const colsDe = (st) => cols.filter((c) => `${c.s}.${c.t}` === st);
  const fkDe = (st, col) => fks.find((f) => `${f.s}.${f.t}` === st && f.col === col);

  // ── Centros y usuarios de prueba ──
  const centro = async (codigo, nombre) => {
    const r = await ex(`SELECT id FROM operational_centers WHERE codigo = $1`, [codigo]);
    if (r.length) return r[0].id;
    return (await ex(`INSERT INTO operational_centers (codigo, nombre) VALUES ($1, $2) RETURNING id`, [codigo, nombre]))[0].id;
  };
  const centros = [
    { id: await centro("CRA_BOGOTA", "Bogotá"), ciudad: "Bogotá" },
    { id: await centro("CRA_MEDELLIN", "Medellín"), ciudad: "Medellín" },
    { id: null, ciudad: "Cali" },
  ];
  const rolId = Object.fromEntries((await ex(`SELECT codigo, id FROM roles`)).map((r) => [r.codigo, r.id]));
  const conAuth = !!fkDe("public.user_profiles", "user_id");
  const usuarios = [];
  const crearUsuario = async (rol, c, activo = true) => {
    const id = crypto.randomUUID();
    if (conAuth) await ex(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, `${id.slice(0, 8)}@prueba-170.test`]);
    if (rol) await ex(`INSERT INTO user_profiles (user_id, role_id, nombre_completo, email, activo, operational_center_id)
                       VALUES ($1, $2, $3, $4, $5, $6)`, [id, rolId[rol], `Prueba ${rol}`, `${id.slice(0, 8)}@prueba-170.test`, activo, c?.id ?? null]);
    const u = { id, rol: rol ?? "(sin perfil)", centro: c?.id ?? null, activo, etiqueta: `${rol ?? "SIN_PERFIL"}@${c?.ciudad ?? "-"}${activo ? "" : " inactivo"}` };
    usuarios.push(u); return u;
  };
  for (const rol of ROLES) for (const c of centros) await crearUsuario(rol, c);
  await crearUsuario(null, null);
  await crearUsuario("ADMIN", centros[0], false);
  const perfilId = Object.fromEntries((await ex(`SELECT user_id, id FROM user_profiles`)).map((r) => [r.user_id, r.id]));

  // ── Filas de prueba: por cada tabla, una por (dueño de cada rol × centro) y una sin dueño ni centro ──
  const variantes = [...usuarios.filter((u) => u.activo && u.rol !== "(sin perfil)").map((u) => ({ dueno: u, c: centros.find((c) => c.id === u.centro) })),
    { dueno: null, c: centros[2] }];
  const filasDe = new Map(); // tabla -> [{v, ctid}]
  // roles no se siembra: la reversa se niega si quedan roles que no son del sistema. En roles solo se prueba crear.
  const pendientes = new Set(tablas.filter((t) => t !== "public.schema_migrations" && t !== "public.roles"));
  const depende = (st) => colsDe(st).map((c) => fkDe(st, c.col)).filter((f) => f && `${f.rs}.${f.rt}` !== st && pendientes.has(`${f.rs}.${f.rt}`));
  let n = 1;
  const valoresFila = (st, v, propio) => {
    const out = [];
    for (const c of colsDe(st)) {
      if (c.gen || c.ident) continue;
      const fk = fkDe(st, c.col);
      const ck = checks.filter((k) => `${k.s}.${k.t}` === st && k.cols?.length === 1 && k.cols[0] === c.col);
      let vals = null;
      if (st === "storage.objects" && c.col === "name") vals = [`${v.dueno?.id ?? "otros"}/prueba-${n}.jpg`, `${v.c?.id ?? "x"}/prueba-${n}.jpg`];
      else if (DUENO.test(c.col) && c.typ === "uuid") vals = [v.dueno?.id ?? null];
      else if (fk && fk.rs === "auth" && fk.rt === "users") vals = [v.dueno?.id ?? null];
      else if (fk && fk.rt === "user_profiles") vals = [v.dueno ? String(fk.rcol === "user_id" ? v.dueno.id : perfilId[v.dueno.id]) : null];
      else if (CENTRO.test(c.col) || (fk && fk.rt === "operational_centers")) vals = [v.c?.id == null ? null : String(v.c.id)];
      else if (fk && fk.rt === "roles") vals = [String(rolId[v.dueno?.rol ?? "OVEM"])];
      else if (fk) {
        const padres = filasDe.get(`${fk.rs}.${fk.rt}`) ?? [];
        const p = padres.find((x) => x.v === v) ?? padres[0];
        vals = p ? [p.ref[fk.rcol]] : (c.nn ? null : [null]);
        if (vals === null) return null;
      }
      else if (CIUDAD.test(c.col)) vals = [v.c?.ciudad ?? "Cali"];
      else if (enumDe.has(String(c.tid))) vals = enumDe.get(String(c.tid));
      else if (!c.nn && !propio) continue;
      else if (c.def) continue;
      else vals = candidatos(c, ck, n++);
      out.push({ c, vals });
    }
    return out;
  };
  const insertar = async (st, vf) => {
    // Prueba combinaciones: el primer candidato de cada columna; si una restricción falla, el siguiente de esa columna.
    const idx = vf.map(() => 0);
    for (let intento = 0; intento < 25; intento++) {
      const usados = vf.map((x, i) => x.vals[Math.min(idx[i], x.vals.length - 1)]);
      const sql = `INSERT INTO ${st} (${vf.map((x) => `"${x.c.col}"`).join(", ")}) VALUES (${vf.map((x, i) => `$${i + 1}::${x.c.typ}`).join(", ")})
                   RETURNING ctid::text AS ctid, to_jsonb(${st.split(".")[1]}.*) AS ref`;
      const r = await sp(() => ex(sql, usados));
      if (r.ok) return r.r[0];
      const m = /constraint "([^"]+)"|column "([^"]+)"/.exec(r.e.message);
      const culpable = m && (checks.find((k) => k.conname === m[1])?.cols?.[0] ?? m[2]);
      const i = vf.findIndex((x) => x.c.col === culpable);
      if (i < 0 || idx[i] >= vf[i].vals.length - 1) return { error: r.e.message };
      idx[i]++;
    }
    return { error: "demasiados intentos" };
  };
  for (let vuelta = 0; vuelta < 4 && pendientes.size; vuelta++) {
    for (const st of [...pendientes]) {
      if (vuelta < 3 && depende(st).length) continue;
      const filas = [];
      let error = null;
      for (const v of variantes) {
        const vf = valoresFila(st, v, false);
        if (!vf) { error = "sin fila padre"; continue; }
        const r = await insertar(st, vf);
        if (r.ctid) filas.push({ v, ctid: r.ctid, ref: r.ref }); else error = r.error;
      }
      filasDe.set(st, filas);
      if (!filas.length) log(`  sin filas de prueba en ${st}: ${error}`);
      pendientes.delete(st);
    }
  }
  const sembradas = [...filasDe.values()].reduce((a, f) => a + f.length, 0);
  const conFilas = [...filasDe.values()].filter((f) => f.length).length;
  log(`Sembradas ${sembradas} filas en ${conFilas} de ${tablas.length - 1} tablas; ${usuarios.length} usuarios de prueba.`);

  // ── La foto: qué ve y qué cambia cada usuario en cada tabla ──
  const como = async (u) => {
    await ex(`SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true),
                     set_config('request.jwt.claim.role', 'authenticated', true)`, [u.id, JSON.stringify({ sub: u.id, role: "authenticated" })]);
    await ex(`SET LOCAL ROLE authenticated`);
  };
  let nFoto;
  const foto = async () => {
    // Cada foto genera las mismas filas de prueba: si el contador siguiera, un número podría salirse del rango de la columna.
    nFoto ??= n;
    n = nFoto;
    const res = new Map();
    for (const u of usuarios) for (const st of tablas) {
      const filas = filasDe.get(st) ?? [];
      const t = st.split(".")[1];
      const ctids = `ARRAY[${filas.map((f) => `'${f.ctid}'`).join(",")}]::tid[]`;
      const editable = colsDe(st).find((c) => !c.gen && !c.ident && !/^(id|created_at)$/.test(c.col)) ?? colsDe(st)[0];
      const k = `${u.etiqueta} | ${st}`;
      const r = {};
      const corre = async (nombre, sql, params) => {
        const x = await deshacer(async () => { await como(u); return ex(sql, params); });
        r[nombre] = x.ok ? x.r.map((y) => y.c).sort().join(",") : `error ${x.e.code ?? ""}`;
      };
      if (filas.length) {
        await corre("ver", `SELECT ctid::text c FROM ${st} WHERE ctid = ANY (${ctids})`);
        await corre("editar", `UPDATE ${st} SET "${editable.col}" = "${editable.col}" WHERE ctid = ANY (${ctids}) RETURNING '1' c`);
        await corre("eliminar", `DELETE FROM ${st} WHERE ctid = ANY (${ctids}) RETURNING '1' c`);
        // El editar y eliminar se cuentan por fila visible: el ctid cambia al editar, así que se cuenta cuántas.
        r.editar = String(r.editar.split(",").filter(Boolean).length || r.editar);
        r.eliminar = String(r.eliminar.split(",").filter(Boolean).length || r.eliminar);
      }
      const dueno = u.activo && u.rol !== "(sin perfil)" ? u : null;
      const vf = valoresFila(st, { dueno, c: centros.find((c) => c.id === u.centro) ?? centros[2] }, false);
      if (vf) {
        const vals = vf.map((x) => x.vals[0]);
        await corre("crear", `INSERT INTO ${st} (${vf.map((x) => `"${x.c.col}"`).join(", ")}) VALUES (${vf.map((x, i) => `$${i + 1}::${x.c.typ}`).join(", ")}) RETURNING 'ok' c`, vals);
      }
      res.set(k, JSON.stringify(r));
    }
    return res;
  };
  // El único cambio buscado: quien tiene usuarios.gestionar_permisos (hoy ADMIN activo) crea, cambia y elimina roles.
  const buscada = (k, a, b) => {
    if (!/^ADMIN@\S+ \| public\.roles$/.test(k)) return false;
    const x = JSON.parse(a), y = JSON.parse(b);
    return x.ver === y.ver;
  };
  const comparar = (a, b, nombre) => {
    const todas = [...a.keys()].filter((k) => a.get(k) !== b.get(k));
    const difs = todas.filter((k) => !buscada(k, a.get(k), b.get(k)));
    const extra = todas.length - difs.length ? ` (más ${todas.length - difs.length} buscadas: ADMIN ahora administra roles)` : "";
    log(`${nombre}: ${difs.length ? difs.length + " diferencias" : "idéntico"} en ${a.size} combinaciones usuario × tabla${extra}`);
    for (const k of difs.slice(0, 200)) log(`  ${k}\n    antes:   ${a.get(k)}\n    después: ${b.get(k)}`);
    return difs.length;
  };

  const antes = await foto();
  const resumen = { ver: 0, crear: 0, editar: 0, eliminar: 0 };
  for (const v of antes.values()) for (const [op, x] of Object.entries(JSON.parse(v))) if (x && !String(x).startsWith("error") && x !== "0" && x !== "") resumen[op]++;
  log(`Combinaciones con acceso hoy (de ${antes.size}): ${JSON.stringify(resumen)}`);
  await ex(migracion);
  const despues = await foto();
  let fallas = comparar(antes, despues, "Antes vs después de la 170");

  // Las condiciones que cambiaron dentro de funciones, rol por rol, dentro de su guarda.
  let fnFallas = 0;
  for (const u of usuarios) {
    const x = await deshacer(async () => {
      await como(u);
      const out = [];
      for (const c of CAMBIOS_FUNCIONES) {
        const g = c.guarda ?? "true";
        const [y] = await ex(`SELECT COALESCE((${g}), false) AS g, (${c.antes}) IS NOT DISTINCT FROM (${c.despues}) AS igual, (${c.antes})::text AS a, (${c.despues})::text AS d`);
        if (y.g && !y.igual) out.push(`  función ${c.fn} como ${u.etiqueta}: antes ${y.a}, después ${y.d}`);
      }
      return out;
    });
    if (!x.ok) { fnFallas++; log(`  funciones como ${u.etiqueta}: ${x.e.message}`); continue; }
    fnFallas += x.r.length;
    for (const l of x.r) log(l);
  }
  log(`Funciones: ${fnFallas ? fnFallas + " diferencias" : "idénticas"} (${CAMBIOS_FUNCIONES.length} condiciones × ${usuarios.length} usuarios)`);
  fallas += fnFallas;

  if (reversa) {
    await ex(reversa);
    fallas += comparar(antes, await foto(), "Antes vs después de la reversa");
  }
  return { fallas, sembradas, conFilas, tablas: tablas.length - 1 };
}

if (process.argv[1]?.endsWith("verificar-170.mjs")) {
  const { default: pg } = await import("pg");
  if (!process.env.DATABASE_URL) { console.error("Falta DATABASE_URL (la base anónima de dev, en la 169)"); process.exit(1); }
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "off" ? false : { rejectUnauthorized: false } });
  await c.connect();
  await c.query("BEGIN");
  let r;
  try {
    r = await verificar(async (s, p) => (await c.query(s, p)).rows, {
      migracion: fs.readFileSync("scripts/migrations/170_permisos_por_rol.sql", "utf8"),
      reversa: fs.readFileSync("scripts/permisos/reversa-170.sql", "utf8"),
    });
  } finally { await c.query("ROLLBACK"); await c.end(); }
  console.log(r.fallas ? `\nFALLA: ${r.fallas} diferencias` : "\nOK: nadie gana ni pierde acceso");
  process.exit(r.fallas ? 1 : 0);
}
