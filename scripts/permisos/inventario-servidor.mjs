// Inventario de los requireRole(...) del servidor: archivo, función, módulo y roles resueltos. Base de la migración 172,
// que convierte cada llamada en un permiso con exactamente los mismos roles (nadie gana ni pierde acceso).
// Uso: node scripts/permisos/inventario-servidor.mjs [salida.json]
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const RAIZ = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SRC = join(RAIZ, "src");

function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

const todos = archivos(SRC).map((p) => ({ p, rel: relative(RAIZ, p).split(sep).join("/"), txt: readFileSync(p, "utf8") }));

// Constantes de listas de roles: `const X(: T)? = [ "A", ...OTRA ](as const)?`
const RX_CONST = /(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*\[([^\]]*)\]/g;
const constantes = new Map(); // nombre -> [{rel, cuerpo}]
for (const f of todos) {
  for (const m of f.txt.matchAll(RX_CONST)) {
    if (!constantes.has(m[1])) constantes.set(m[1], []);
    constantes.get(m[1]).push({ rel: f.rel, cuerpo: m[2] });
  }
  // Alias: `const A = B as (...)[]`
  for (const m of f.txt.matchAll(/(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*([A-Z][A-Z0-9_]*)\b/g)) {
    if (!constantes.has(m[1])) constantes.set(m[1], []);
    constantes.get(m[1]).push({ rel: f.rel, cuerpo: `...${m[2]}` });
  }
}

function resolverLista(cuerpo, rel, pila = []) {
  const roles = new Set();
  for (const tok of cuerpo.split(",").map((s) => s.trim()).filter(Boolean)) {
    const lit = tok.match(/^["']([A-Z_]+)["']$/);
    if (lit) { roles.add(lit[1]); continue; }
    const spr = tok.match(/^\.\.\.([A-Z][A-Z0-9_]*)$/);
    if (spr) { for (const r of resolverNombre(spr[1], rel, pila)) roles.add(r); continue; }
    throw new Error(`${rel}: elemento de lista no resuelto: ${tok}`);
  }
  return [...roles];
}

function resolverNombre(nombre, rel, pila = []) {
  if (pila.includes(nombre)) throw new Error(`ciclo en ${nombre}`);
  const defs = constantes.get(nombre) ?? [];
  const propia = defs.find((d) => d.rel === rel);
  const def = propia ?? (defs.length === 1 ? defs[0] : null);
  if (!def) throw new Error(`${rel}: constante ${nombre} sin definición única (${defs.map((d) => d.rel).join(", ")})`);
  return resolverLista(def.cuerpo, def.rel, [...pila, nombre]);
}

function funcionQueContiene(txt, idx) {
  const antes = txt.slice(0, idx);
  const rx = /(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z0-9_]+)|(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*(?:cache\()?async/g;
  let ult = null;
  for (const m of antes.matchAll(rx)) ult = m[1] ?? m[2];
  return ult ?? "(anónima)";
}

export function inventario() {
const salida = [];
for (const f of todos) {
  if (f.rel === "src/lib/navegacion.ts") continue;
  for (const m of f.txt.matchAll(/(?<!function )requireRole\(/g)) {
    // Argumento hasta el paréntesis que cierra.
    let i = m.index + m[0].length, prof = 1;
    while (prof > 0 && i < f.txt.length) { const c = f.txt[i++]; if (c === "(") prof++; else if (c === ")") prof--; }
    const arg = f.txt.slice(m.index + m[0].length, i - 1).trim();
    const linea = f.txt.slice(0, m.index).split("\n").length;
    const fn = funcionQueContiene(f.txt, m.index);
    let roles = null, ruta = null;
    const rr = arg.match(/^rolesDeRuta\(["']([^"']+)["']\)$/);
    if (rr) ruta = rr[1];
    else if (arg.startsWith("[")) roles = resolverLista(arg.slice(1, -1), f.rel);
    else if (/^[A-Z][A-Z0-9_]*$/.test(arg)) roles = resolverNombre(arg, f.rel);
    else throw new Error(`${f.rel}:${linea}: argumento no reconocido: ${arg}`);
    salida.push({ archivo: f.rel, linea, funcion: fn, arg, ruta, roles: roles && roles.sort() });
  }
}
return salida;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/").replace(/^\//, "")}`) {
const salida = inventario();

const destino = process.argv[2];
if (destino) writeFileSync(destino, JSON.stringify(salida, null, 2));
console.log(`${salida.length} llamadas; ${salida.filter((s) => s.ruta).length} por ruta del menú`);
if (!destino) for (const s of salida) console.log(`${s.archivo}:${s.linea} ${s.funcion} ${s.ruta ?? s.roles.join(",")}`);
}
