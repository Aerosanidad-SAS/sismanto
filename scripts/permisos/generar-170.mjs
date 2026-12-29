/**
 * Genera la migración 170 (permisos por rol) y su reversa a partir de las reglas de acceso vigentes en una base que ya
 * tiene aplicadas las migraciones hasta la 169.
 *
 *   node scripts/permisos/extraer.mjs > politicas-169.json      (o el volcado de cualquier copia vacía de la base)
 *   node scripts/permisos/generar-170.mjs politicas-169.json
 *
 * Escribe scripts/migrations/170_permisos_por_rol.sql y scripts/permisos/reversa-170.sql. Se generan, no se editan a
 * mano: cada condición de rol de una regla (`get_user_role() = ANY (...)`, `= 'X'`, `<> 'X'`, `r.codigo = ANY (...)`)
 * se cambia por `(SELECT tiene_permiso('codigo'))`, y el permiso se siembra exactamente en los roles que hoy la cumplen.
 * El resto de cada regla (ser el dueño del registro, el centro, el estado) queda idéntico.
 */
import fs from "node:fs";
import { MODULOS, MODULO_DE_TABLA, NOMBRE_TABLA } from "./modulos.mjs";
import { PERMISOS_ESPECIALES, CAMBIOS_FUNCIONES } from "./funciones-170.mjs";

export const ROLES = ["ADMIN", "AEROPUERTO", "ANALISTA", "AUXILIAR_ENFERMERIA", "COORDINACION", "FARMACIA", "GERENCIAL",
  "MANTENIMIENTO", "MEDICO", "OVEM", "REGULACION", "TECNICO", "VISTA"];
const SUJETO = String.raw`(?:\(get_user_role\(\)\)|\(\( SELECT get_user_role\(\) AS get_user_role\)\)|\(r\.codigo\))::text`;
const LADO = String.raw`(?:ANY \(ARRAY\[[^\]]*\]\)|ANY \(\(ARRAY\[[^\]]*\]\)::text\[\]\)|'[A-Z_]+'::text)`;
export const FRAGMENTO = new RegExp(`${SUJETO} (=|<>) ${LADO}`, "g");
const LITERAL = /'([A-Z_]+)'/g;
const ACCION = { SELECT: "ver", INSERT: "crear", UPDATE: "editar", DELETE: "eliminar", ALL: "gestionar" };
const VERBO = { ver: "Ver", crear: "Crear", editar: "Editar", eliminar: "Eliminar", gestionar: "Ver y cambiar" };
const VARIANTE = { propios: " (solo los propios)", centro: " (de su centro)", sin_limite_centro: " (sin límite de centro)" };

/** Grupo de paréntesis que contiene [ini, fin), sin contar los que envuelven solo el fragmento. */
function contexto(texto, ini, fin) {
  for (;;) {
    let d = 0, l = -1;
    for (let i = ini - 1; i >= 0; i--) { if (texto[i] === ")") d++; else if (texto[i] === "(") { if (d === 0) { l = i; break; } d--; } }
    if (l < 0) return texto;
    d = 0; let r = texto.length;
    for (let i = fin; i < texto.length; i++) { if (texto[i] === "(") d++; else if (texto[i] === ")") { if (d === 0) { r = i; break; } d--; } }
    if (texto.slice(l + 1, r).trim() !== texto.slice(ini, fin).trim()) return texto.slice(l, r + 1);
    ini = l; fin = r + 1;
  }
}

/** Operadores AND/OR al nivel de afuera del grupo (sin entrar a sus paréntesis). */
function operadores(ctx) {
  const t = ctx.startsWith("(") && ctx.endsWith(")") ? ctx.slice(1, -1) : ctx;
  const ops = new Set();
  let d = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "(") d++; else if (t[i] === ")") d--;
    else if (d === 0) { const m = t.slice(i, i + 5).match(/^ (AND|OR) /); if (m) ops.add(m[1]); }
  }
  return ops;
}

function variante(op, ctx) {
  if (op === "<>") return "sin_limite_centro";
  // El alcance limita al permiso solo si va unido con AND; en un OR es otra vía de acceso, no un límite.
  if (!operadores(ctx).has("AND")) return null;
  if (/auth\.uid\(\)/.test(ctx)) return "propios";
  if (/get_user_center|servicio_visible_para_mi|prefijo_ciudad_de_mi_centro/.test(ctx)) return "centro";
  return null;
}

export function fragmentos(pol) {
  const out = [];
  for (const p of pol) for (const campo of ["qual", "with_check"]) {
    const t = p[campo]; if (!t) continue;
    for (const m of t.matchAll(FRAGMENTO)) {
      const nombrados = [...m[0].matchAll(LITERAL)].map((x) => x[1]);
      const roles = (m[1] === "<>" ? ROLES.filter((r) => !nombrados.includes(r)) : nombrados).sort();
      const tabla = p.schemaname === "storage" ? `bucket ${(/bucket_id\)?(?:::text)? = '([^']+)'/.exec(t) ?? [, "otros"])[1]}` : p.tablename;
      const modulo = p.schemaname === "storage" ? "archivos" : MODULO_DE_TABLA[p.tablename];
      if (!modulo) throw new Error(`Tabla sin módulo en modulos.mjs: ${p.tablename}`);
      out.push({ p, campo, ini: m.index, texto: m[0], roles, tabla, modulo, accion: ACCION[p.cmd],
        variante: variante(m[1], contexto(t, m.index, m.index + m[0].length)) });
    }
  }
  return out;
}

const slug = (s) => s.toLowerCase().replace(/^bucket /, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const clave = (roles) => roles.join(",");

/** Le pone código a cada fragmento: `modulo.accion` para el grupo de roles más común; las excepciones, por tabla. */
export function asignarCodigos(frs) {
  const porBase = Map.groupBy(frs, (f) => `${f.modulo}.${f.accion}`);
  const permisos = new Map(); // codigo -> {modulo, accion, descripcion, roles}
  for (const [base, fs_] of porBase) {
    const cuenta = Map.groupBy(fs_, (f) => clave(f.roles));
    const comun = [...cuenta.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0][0];
    for (const f of fs_) {
      if (clave(f.roles) === comun) { f.codigo = base; continue; }
      let cod = `${base}.${slug(f.tabla)}${f.variante ? "_" + f.variante : ""}`;
      for (let n = 2; permisos.has(cod) && clave(permisos.get(cod).roles) !== clave(f.roles); n++)
        cod = `${base}.${slug(f.tabla)}${f.variante ? "_" + f.variante : ""}_${n}`;
      f.codigo = cod;
      if (!permisos.has(cod)) {
        const nombre = NOMBRE_TABLA[f.tabla] ?? `archivos del ${f.tabla}`;
        // shortcut: las variantes numeradas se distinguen por la regla de la que salen; nombrarlas mejor es trabajo de la pantalla.
        const regla = /_\d+$/.test(cod) ? ` · regla ${f.p.policyname}` : "";
        permisos.set(cod, { modulo: f.modulo, accion: f.accion, descripcion: `${VERBO[f.accion]} ${nombre}${VARIANTE[f.variante] ?? ""}${regla}`, roles: f.roles });
      }
    }
    const f0 = fs_[0];
    permisos.set(base, { modulo: f0.modulo, accion: f0.accion, descripcion: `${VERBO[f0.accion]}: ${MODULOS[f0.modulo].nombre.toLowerCase()}`, roles: comun ? comun.split(",") : [] });
  }
  return permisos;
}

// Las reglas de user_profiles no pueden llevar subconsultas: las de roles consultan user_profiles, y Postgres declara
// recursión infinita al expandir una regla con subconsulta de una tabla que ya está expandiendo. Ahí va la llamada directa
// (se evalúa por fila, pero la tabla es pequeña).
const SIN_SUBCONSULTA = new Set(["user_profiles"]);
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const ident = (s) => `"${s.replace(/"/g, '""')}"`;
const alterPolicy = (p, qual, check) =>
  `ALTER POLICY ${ident(p.policyname)} ON ${p.schemaname}.${ident(p.tablename)}${qual ? `\n  USING (${qual})` : ""}${check ? `\n  WITH CHECK (${check})` : ""};`;

export function generar(dump) {
  const frs = fragmentos(dump.pol);
  const permisos = asignarCodigos(frs);
  for (const [cod, mod, acc, desc, roles] of PERMISOS_ESPECIALES) {
    if (permisos.has(cod)) throw new Error(`Código repetido: ${cod}`);
    permisos.set(cod, { modulo: mod, accion: acc, descripcion: desc, roles });
  }
  // Las reglas, con sus fragmentos reemplazados (de atrás hacia adelante para no mover los índices).
  const nuevas = [];
  for (const p of dump.pol) {
    const propios = frs.filter((f) => f.p === p);
    if (!propios.length) continue;
    const campo = (c) => {
      let t = p[c]; if (!t) return null;
      for (const f of propios.filter((f) => f.campo === c).sort((a, b) => b.ini - a.ini))
        t = t.slice(0, f.ini) + (SIN_SUBCONSULTA.has(p.tablename) ? `tiene_permiso(${lit(f.codigo)})` : `(SELECT tiene_permiso(${lit(f.codigo)}))`) + t.slice(f.ini + f.texto.length);
      return t;
    };
    nuevas.push(alterPolicy(p, campo("qual"), campo("with_check")));
  }
  // Las funciones.
  const fnsNuevas = [], fnsViejas = [];
  for (const nombre of [...new Set(CAMBIOS_FUNCIONES.map((c) => c.fn))]) {
    const f = dump.fn.filter((x) => x.name === nombre);
    if (f.length !== 1) throw new Error(`Función ${nombre}: ${f.length} definiciones`);
    let def = f[0].def;
    for (const c of CAMBIOS_FUNCIONES.filter((c) => c.fn === nombre)) {
      if (def.split(c.de).length !== 2) throw new Error(`${nombre}: «${c.de}» no aparece exactamente una vez`);
      def = def.replace(c.de, c.a);
    }
    fnsNuevas.push(def.trim() + ";");
    fnsViejas.push(f[0].def.trim() + ";");
  }
  const lista = [...permisos.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const valoresPermisos = lista.map(([c, x], i) =>
    `  (${lit(c)}, ${lit(x.modulo)}, ${lit(x.accion)}, ${lit(x.descripcion)}, ${MODULOS[x.modulo].pacientes}, ${i + 1})`).join(",\n");
  const valoresRoles = lista.flatMap(([c, x]) => x.roles.map((r) => `  (${lit(c)}, ${lit(r)})`)).join(",\n");
  return { frs, permisos, nuevas, fnsNuevas, fnsViejas, valoresPermisos, valoresRoles,
    viejas: dump.pol.filter((p) => frs.some((f) => f.p === p)).map((p) => alterPolicy(p, p.qual, p.with_check)) };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("generar-170.mjs")) {
  const dump = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const g = generar(dump);
  const cab = fs.readFileSync(new URL("./plantilla-170.sql", import.meta.url), "utf8");
  const sql = cab
    .replace("--@@PERMISOS@@", () => g.valoresPermisos)
    .replace("--@@ROL_PERMISOS@@", () => g.valoresRoles)
    .replace("--@@POLITICAS@@", () => g.nuevas.join("\n\n"))
    .replace("--@@FUNCIONES@@", () => g.fnsNuevas.join("\n\n"));
  fs.writeFileSync("scripts/migrations/170_permisos_por_rol.sql", sql);
  const rev = fs.readFileSync(new URL("./plantilla-reversa-170.sql", import.meta.url), "utf8")
    .replace("--@@POLITICAS@@", () => g.viejas.join("\n\n"))
    .replace("--@@FUNCIONES@@", () => g.fnsViejas.join("\n\n"));
  fs.writeFileSync("scripts/permisos/reversa-170.sql", rev);
  console.log(`${g.frs.length} condiciones de rol en ${g.nuevas.length} reglas, ${g.fnsNuevas.length} funciones, ${g.permisos.size} permisos`);
}
