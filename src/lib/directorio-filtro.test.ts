import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filtrarClientes, filtrarDirectorio } from "./directorio-filtro";

// Datos inventados.
const FILAS = [
  { nombre: "Prestador Alfa", ciudad: "Ciudad Uno", estado: "ACTIVO", oculto: "zeta" },
  { nombre: "Prestador Beta", ciudad: "Ciudad Dos", estado: "INACTIVO", oculto: "" },
];

describe("filtrarDirectorio (lo mismo que muestra la tabla)", () => {
  it("combina los filtros exactos con la búsqueda sobre las columnas visibles", () => {
    assert.equal(filtrarDirectorio(FILAS, ["nombre", "ciudad"], "", {}).length, 2);
    assert.deepEqual(filtrarDirectorio(FILAS, ["nombre"], " alfa ", { estado: "ACTIVO" }).map((f) => f.nombre), ["Prestador Alfa"]);
    assert.equal(filtrarDirectorio(FILAS, ["nombre"], "alfa", { estado: "INACTIVO" }).length, 0);
    assert.equal(filtrarDirectorio(FILAS, ["nombre"], "zeta", {}).length, 0);
    assert.equal(filtrarDirectorio(FILAS, ["nombre"], "", { ciudad: "" }).length, 2);
  });
});

describe("filtrarClientes (lo mismo que muestra la pestaña de clientes)", () => {
  const clientes = [
    { nombre: "Cliente Alfa", numero: "900000001", ciudad: "Ciudad Uno" },
    { nombre: "Cliente Beta", numero: "900000002", ciudad: null },
  ];
  it("busca por nombre o número y filtra por ciudad", () => {
    assert.equal(filtrarClientes(clientes, "", "").length, 2);
    assert.deepEqual(filtrarClientes(clientes, "0002", "").map((c) => c.nombre), ["Cliente Beta"]);
    assert.deepEqual(filtrarClientes(clientes, "cliente", "Ciudad Uno").map((c) => c.nombre), ["Cliente Alfa"]);
  });
});
