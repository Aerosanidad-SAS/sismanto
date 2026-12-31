import assert from "node:assert/strict";
import { test } from "node:test";

import { readFileSync } from "node:fs";
import { MODULOS, moduloDeRuta, ocultosDeRol, rutaDeRespaldo, rutaOculta, rutasSinPermiso } from "./permisos";
import { claveDeRuta } from "./navegacion";

test("cada ruta pertenece al módulo del menú más largo que la contiene", () => {
  assert.equal(moduloDeRuta("/servicios"), "/servicios");
  assert.equal(moduloDeRuta("/servicios/configuracion"), "/servicios");
  assert.equal(moduloDeRuta("/soporte/gestion/12"), "/soporte/gestion");
  assert.equal(moduloDeRuta("/soporte"), "/soporte");
  assert.equal(moduloDeRuta("/"), "/");
  // Un prefijo de texto no es un módulo: /serviciosx no es Servicios.
  assert.equal(moduloDeRuta("/serviciosx"), null);
  assert.equal(moduloDeRuta("/cambiar-password"), null);
});

test("ocultar el Dashboard no oculta todo lo demás", () => {
  assert.equal(rutaOculta("/", ["/"]), true);
  assert.equal(rutaOculta("/servicios", ["/"]), false);
  assert.equal(rutaOculta("/soporte/gestion", ["/soporte"]), false);
  assert.equal(rutaOculta("/servicios/123", ["/servicios"]), true);
});

test("sin permisos menu.* no se ve nada; con todos, todo", () => {
  assert.equal(rutasSinPermiso([]).length, MODULOS.length);
  assert.deepEqual(rutasSinPermiso(MODULOS.map((m) => `menu.${claveDeRuta(m.href)}`)), []);
});

test("la migración 172 siembra el menú con los roles que hoy tiene cada ruta", () => {
  // Si cambias los roles de una ruta en navegacion.ts, hace falta una migración nueva que mueva el permiso menu.*.
  const foto: { href: string; codigo: string; roles: string[] }[] = JSON.parse(readFileSync("scripts/permisos/menu-172.json", "utf8"));
  // La 184 suma el menú de captación al OVEM y el de captación y soporte a los cargos de aeropuerto.
  const sql184 = readFileSync("scripts/migrations/184_captacion_cargos_aeropuerto.sql", "utf8");
  const sumados = (codigo: string) => [...sql184.matchAll(/^\s+\('([a-z_.0-9]+)', '([A-Z_]+)'\)/gm)].filter((m) => m[1] === codigo).map((m) => m[2]);
  const hoy = new Map(MODULOS.map((m) => [m.href, [...m.roles].sort()]));
  assert.equal(foto.length, hoy.size);
  for (const f of foto) {
    assert.equal(f.codigo, `menu.${claveDeRuta(f.href)}`);
    assert.deepEqual([...f.roles, ...sumados(f.codigo)].sort(), hoy.get(f.href), f.href);
  }
});

test("respaldo: el inicio del rol si lo sigue viendo; si no, su primer módulo visible", () => {
  assert.equal(rutaDeRespaldo([...ocultosDeRol("MEDICO"), "/servicios"], "/pacientes"), "/pacientes");
  const r = rutaDeRespaldo([...ocultosDeRol("MEDICO"), "/pacientes"], "/pacientes");
  assert.ok(r !== null && r !== "/pacientes");
  const todosDeVista = MODULOS.filter((m) => m.roles.includes("VISTA")).map((m) => m.href);
  assert.equal(rutaDeRespaldo([...ocultosDeRol("VISTA"), ...todosDeVista], "/servicios"), null);
});
