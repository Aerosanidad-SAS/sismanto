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
  const hoy = new Map(MODULOS.map((m) => [m.href, [...m.roles].sort()]));
  assert.equal(foto.length, hoy.size);
  for (const f of foto) {
    assert.equal(f.codigo, `menu.${claveDeRuta(f.href)}`);
    assert.deepEqual(f.roles, hoy.get(f.href), f.href);
  }
});

test("respaldo: el inicio del rol si lo sigue viendo; si no, su primer módulo visible", () => {
  assert.equal(rutaDeRespaldo([...ocultosDeRol("MEDICO"), "/servicios"], "/pacientes"), "/pacientes");
  const r = rutaDeRespaldo([...ocultosDeRol("MEDICO"), "/pacientes"], "/pacientes");
  assert.ok(r !== null && r !== "/pacientes");
  const todosDeVista = MODULOS.filter((m) => m.roles.includes("VISTA")).map((m) => m.href);
  assert.equal(rutaDeRespaldo([...ocultosDeRol("VISTA"), ...todosDeVista], "/servicios"), null);
});
