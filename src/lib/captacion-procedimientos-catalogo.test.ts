import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PROCEDIMIENTOS, validarProcedimientos } from "./captacion";

describe("validarProcedimientos", () => {
  it("acepta los procedimientos del catálogo y la lista vacía", () => {
    assert.deepEqual(validarProcedimientos([]), { valores: [], rechazados: [] });
    assert.deepEqual(validarProcedimientos([...PROCEDIMIENTOS]), { valores: [...PROCEDIMIENTOS], rechazados: [] });
  });

  it("rechaza lo que no está en el catálogo", () => {
    const r = validarProcedimientos(["GLUCOMETRIA", "PROCEDIMIENTO INVENTADO", "glucometria"]);
    assert.deepEqual(r.valores, ["GLUCOMETRIA"]);
    assert.deepEqual(r.rechazados, ["PROCEDIMIENTO INVENTADO", "glucometria"]);
  });

  it("descarta duplicados y vacíos, y recorta espacios en los extremos", () => {
    assert.deepEqual(validarProcedimientos(["GLUCOMETRIA", " GLUCOMETRIA ", "", "   ", "ELECTROCARDIOGRAMAS"]), {
      valores: ["GLUCOMETRIA", "ELECTROCARDIOGRAMAS"],
      rechazados: [],
    });
    assert.deepEqual(validarProcedimientos(["OTRO", "OTRO"]).rechazados, ["OTRO"]);
  });

  it("al editar conserva los valores históricos que el registro ya tenía, y solo esos", () => {
    const guardados = ["VALOR ANTIGUO ", "GLUCOMETRIA"];
    assert.deepEqual(validarProcedimientos(["VALOR ANTIGUO", "GLUCOMETRIA", "VALOR NUEVO"], guardados), {
      valores: ["VALOR ANTIGUO", "GLUCOMETRIA"],
      rechazados: ["VALOR NUEVO"],
    });
  });
});
