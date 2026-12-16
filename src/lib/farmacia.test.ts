import assert from "node:assert/strict";
import { test } from "node:test";

import { diferenciasDeConteo, faltantesDeConteo, textoAvisoFaltantes, type ItemContado } from "./farmacia";

const it = (p: Partial<ItemContado>): ItemContado => ({ item_id: 1, nombre: "Gasa", cantidad: 5, minimo: 5, esperado: null, propiedades: [], ...p });

test("faltante solo bajo el mínimo definido y contable", () => {
  const f = faltantesDeConteo([
    it({ item_id: 1, cantidad: 4 }),
    it({ item_id: 2, cantidad: 5 }),
    it({ item_id: 3, cantidad: 0, minimo: null }),
    it({ item_id: 4, cantidad: 0, propiedades: ["NO_CONTABLE"] }),
    it({ item_id: 5, cantidad: 1, minimo: 2, propiedades: ["CONTROL", "REPOSICION_INMEDIATA"] }),
  ]);
  assert.deepEqual(f.map((x) => x.item_id), [1, 5]);
  assert.equal(f[0].urgente, false);
  assert.equal(f[1].urgente, true);
  assert.equal(f[1].control, true);
});

test("diferencia contra lo esperado, ignorando el primer conteo", () => {
  const d = diferenciasDeConteo([it({ item_id: 1, cantidad: 3, esperado: 5 }), it({ item_id: 2, esperado: 5 }), it({ item_id: 3 })]);
  assert.deepEqual(d.map((x) => [x.item_id, x.diferencia]), [[1, -2]]);
});

test("texto del aviso corta en tres ítems", () => {
  const f = faltantesDeConteo([1, 2, 3, 4].map((n) => it({ item_id: n, nombre: `I${n}`, cantidad: 0 })));
  assert.equal(textoAvisoFaltantes("TRG540", f), "TRG540: I1 (0/5), I2 (0/5), I3 (0/5) y 1 más.");
});
