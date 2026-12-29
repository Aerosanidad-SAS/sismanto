import { test } from "node:test";
import assert from "node:assert/strict";
import { revisarCambioPlaca } from "./vehiculo-placa";

test("placa: sin cambio pasa para cualquier rol, aunque venga en minúsculas o con guion", () => {
  assert.deepEqual(revisarCambioPlaca("ABC123", "abc-123", false, undefined), { cambia: false });
});

test("placa: solo ADMIN la corrige, y con motivo", () => {
  assert.ok("error" in revisarCambioPlaca("ABC123", "ABC124", false, "motivo suficiente"));
  assert.ok("error" in revisarCambioPlaca("ABC123", "ABC124", true, "corto"));
  assert.deepEqual(revisarCambioPlaca("ABC123", "abc 124", true, "se digitó mal al crearlo"), { cambia: true, anterior: "ABC123", nueva: "ABC124" });
});
