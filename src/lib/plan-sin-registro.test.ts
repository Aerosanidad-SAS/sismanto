import { test } from "node:test";
import assert from "node:assert/strict";
import { errorKmCumplimiento } from "./plan-sin-registro";

test("un ítem por kilómetros no se registra sin kilometraje; uno por días sí", () => {
  assert.match(errorKmCumplimiento(5000, null)!, /kilometraje/);
  assert.match(errorKmCumplimiento(5000, undefined)!, /kilometraje/);
  assert.equal(errorKmCumplimiento(5000, 0), null);
  assert.equal(errorKmCumplimiento(0, null), null);
});

test("el próximo cambio declarado va después del km realizado", () => {
  assert.match(errorKmCumplimiento(10000, 66667, 66667)!, /mayor/);
  assert.equal(errorKmCumplimiento(10000, 66667, 71667), null);
});
