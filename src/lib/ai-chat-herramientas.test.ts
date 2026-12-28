import assert from "node:assert/strict";
import { test } from "node:test";

import { errorDeHerramienta } from "./ai-chat-herramientas";

test("la redirección de requireRole se lee como falta de permiso, no como NEXT_REDIRECT", () => {
  const redireccion = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/;307;" });
  assert.equal(errorDeHerramienta("register_mantenimiento", redireccion), "Tu rol no puede registrar mantenimientos");
  assert.equal(errorDeHerramienta("get_vehiculos", redireccion), "Tu rol no tiene permiso para esta consulta");
});

test("los demás errores conservan su mensaje", () => {
  assert.equal(errorDeHerramienta("register_mantenimiento", new Error("Kilometraje inválido")), "Kilometraje inválido");
  assert.equal(errorDeHerramienta("get_vehiculos", "x"), "Error inesperado");
});
