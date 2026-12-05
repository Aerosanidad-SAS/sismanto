import { test } from "node:test";
import assert from "node:assert/strict";
import { esPaginaFueraDeRango, mensajeErrorLista } from "./errores-lista";

test("una página más allá del final se reconoce con o sin error de rango", () => {
  assert.equal(esPaginaFueraDeRango(999, 0, { code: "PGRST103" }), true);
  assert.equal(esPaginaFueraDeRango(222, 0, null), true);
});

test("la primera página vacía y un fallo distinto no redirigen", () => {
  assert.equal(esPaginaFueraDeRango(1, 0, null), false);
  assert.equal(esPaginaFueraDeRango(5, 0, { code: "57014" }), false);
  assert.equal(esPaginaFueraDeRango(5, 100, null), false);
});

test("el tiempo agotado se explica sin el texto de la base", () => {
  assert.doesNotMatch(mensajeErrorLista({ code: "57014", message: "canceling statement due to statement timeout" }), /statement/);
  assert.equal(mensajeErrorLista({ message: "otro fallo" }), "otro fallo");
});
