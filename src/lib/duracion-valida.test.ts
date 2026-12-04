import { test } from "node:test";
import assert from "node:assert/strict";
import { esDuracionValida } from "./duracion-valida";

test("cuenta cero y positivos, descarta vacíos y negativos", () => {
  assert.equal(esDuracionValida(0), true);
  assert.equal(esDuracionValida("12.5"), true);
  assert.equal(esDuracionValida(null), false);
  assert.equal(esDuracionValida(undefined), false);
  assert.equal(esDuracionValida(-94669642), false);
});
