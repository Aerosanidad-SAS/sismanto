import { test } from "node:test";
import assert from "node:assert/strict";
import { categoriaDeCostoAnual, nombreNormalizado, resolverCategoria } from "./categorias-proveedor";

const cats = [
  { id: 1, codigo: "BIOMEDICA", nombre: "Biomédica", activo: true, orden: 1 },
  { id: 2, codigo: null, nombre: "Llantas y rines", activo: true, orden: 2 },
  { id: 3, codigo: "DOTACION", nombre: "Dotación", activo: false, orden: 3 },
];

test("normaliza como la función SQL de la 171", () => {
  assert.equal(nombreNormalizado("Taller Ñandú S.A.S."), "tallernandusas");
  assert.equal(nombreNormalizado(null), "");
});

test("la categoría de la carga masiva se reconoce por nombre o código; las inactivas no", () => {
  assert.equal(resolverCategoria("biomedica", cats)?.id, 1);
  assert.equal(resolverCategoria(" LLANTAS Y RINES ", cats)?.id, 2);
  assert.equal(resolverCategoria("BIOMEDICA", cats)?.id, 1);
  assert.equal(resolverCategoria("Dotación", cats), null);
  assert.equal(resolverCategoria("", cats), null);
  assert.equal(resolverCategoria(undefined, cats), null);
});

test("costos anuales: aseguradora o centro de diagnóstico", () => {
  assert.equal(categoriaDeCostoAnual("SOAT"), "SEGUROS");
  assert.equal(categoriaDeCostoAnual("RTM"), "RTM");
});

test("la factura propone el proveedor solo si el nombre coincide con uno", async () => {
  const { emparejarProveedor } = await import("./categorias-proveedor");
  const lista = [{ id: 1, nombre: "Taller Ñandú S.A.S." }, { id: 2, nombre: "Dup" }, { id: 3, nombre: "dup." }];
  assert.equal(emparejarProveedor("TALLER NANDU SAS", lista)?.id, 1);
  assert.equal(emparejarProveedor("Dup", lista), null);
  assert.equal(emparejarProveedor("Otro", lista), null);
});
