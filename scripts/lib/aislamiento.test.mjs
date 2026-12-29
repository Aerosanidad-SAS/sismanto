import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluar } from "./aislamiento.mjs";

const permitido = { patients: { R: ["ADMIN"], W: ["ADMIN"] } };
const fila = (tabla, rol, lee, escribe = false) => ({ tabla, rol, lee, escribe });

test("acceso permitido o ausente no falla", () => {
  assert.deepEqual(evaluar(permitido, [fila("patients", "ADMIN", true, true), fila("patients", "OVEM", false)]).fallos, []);
});

test("acceso de más falla, en lectura y escritura", () => {
  assert.deepEqual(evaluar(permitido, [fila("patients", "OVEM", true, true)]).fallos, ["OVEM puede LEER patients", "OVEM puede ESCRIBIR patients"]);
});

test("tabla sin regla se avisa, salvo para el visitante sin sesión", () => {
  const r = evaluar(permitido, [fila("nueva", "ADMIN", true), fila("nueva", "anon", true)]);
  assert.deepEqual(r.sinDefinir, ["nueva"]);
  assert.deepEqual(r.fallos, ["anon puede LEER nueva"]);
});
