import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// La migración 172 cambió cada requireRole([...]) por requirePermiso("codigo"). servidor-172.json guarda, por permiso,
// los roles que pasaban la verificación antes del cambio; estas pruebas atan el código, el catálogo y el SQL.
type Permiso = { codigo: string; roles: string[]; usos: { archivo: string; funcion: string; roles: string[] }[] };
const servidor: Permiso[] = JSON.parse(readFileSync("scripts/permisos/servidor-172.json", "utf8"));
// interfaz-172.json: permisos de botones y filtros que antes comparaban el rol dentro de la página o la acción.
const interfaz: Permiso[] = JSON.parse(readFileSync("scripts/permisos/interfaz-172.json", "utf8"));
const catalogo = [...servidor, ...interfaz];
const sql172 = readFileSync("scripts/migrations/172_permisos_servidor_y_menu.sql", "utf8");
// Catálogo de la 170 más los permisos que agregan migraciones posteriores a la 172 (174, 175…).
const sql170 = ["170_permisos_por_rol.sql", "174_categorias_proveedores.sql", "175_registro_cumple_plan.sql", "183_programacion_trabajos.sql", "184_captacion_cargos_aeropuerto.sql"]
  .map((f) => readFileSync(`scripts/migrations/${f}`, "utf8")).join("\n");

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

test("cada permiso del servidor conserva los roles de su requireRole original", () => {
  for (const p of catalogo) for (const u of p.usos) assert.deepEqual(u.roles, p.roles, `${p.codigo} en ${u.archivo}`);
});

test("cada uso del catálogo sigue en su archivo y cada requirePermiso del código está en un catálogo", () => {
  const menu: { codigo: string }[] = JSON.parse(readFileSync("scripts/permisos/menu-172.json", "utf8"));
  const codigos = new Set([...catalogo.map((p) => p.codigo), ...menu.map((m) => m.codigo),
    ...[...sql170.matchAll(/^\s+\('([a-z_.0-9]+)', '/gm)].map((m) => m[1])]);
  for (const p of catalogo) for (const u of p.usos) {
    const uso = servidor.includes(p) ? `requirePermiso("${p.codigo}")` : `"${p.codigo}"`;
    assert.ok(readFileSync(u.archivo, "utf8").includes(uso), `${u.archivo} ya no usa ${p.codigo}`);
  }
  for (const f of archivos("src")) {
    for (const m of readFileSync(f, "utf8").matchAll(/(?:requirePermiso\(|includes\()"((?:menu|[a-z_]+)\.[a-z_.0-9]+)"\)/g)) {
      assert.ok(codigos.has(m[1]), `${f}: ${m[1]} no existe en las migraciones 170 ni 172`);
    }
  }
});

test("la migración 172 otorga cada permiso exactamente a sus roles", () => {
  const otorgados = new Map<string, string[]>();
  for (const m of sql172.matchAll(/^\s+\('([a-z_.0-9]+)', '([A-Z_]+)'\)/gm)) {
    otorgados.set(m[1], [...(otorgados.get(m[1]) ?? []), m[2]]);
  }
  for (const p of catalogo) assert.deepEqual((otorgados.get(p.codigo) ?? []).sort(), [...p.roles].sort(), p.codigo);
});
