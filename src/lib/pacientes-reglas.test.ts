import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cedulaPacienteValida } from "./pacientes-reglas";

describe("cedulaPacienteValida", () => {
  it("exige mínimo 5 caracteres, sin contar espacios de los bordes", () => {
    assert.equal(cedulaPacienteValida("1234"), false);
    assert.equal(cedulaPacienteValida("12345"), true);
    assert.equal(cedulaPacienteValida("  1234  "), false);
    assert.equal(cedulaPacienteValida(""), false);
  });
});

