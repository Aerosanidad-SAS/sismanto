import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COLUMNAS_OPCION_PUBLICAS, seleccionOpciones } from "./capacitaciones-opciones";

describe("clave de respuestas de las capacitaciones", () => {


  it("quien rinde la evaluación pide solo columnas públicas, sin es_correcta", () => {
    assert.equal(seleccionOpciones(false), COLUMNAS_OPCION_PUBLICAS);
    assert.ok(!COLUMNAS_OPCION_PUBLICAS.includes("es_correcta"));
    assert.ok(!COLUMNAS_OPCION_PUBLICAS.includes("*"));
    assert.equal(seleccionOpciones(true), "*");
  });
});
