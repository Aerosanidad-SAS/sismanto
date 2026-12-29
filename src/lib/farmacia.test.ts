import assert from "node:assert/strict";
import { test } from "node:test";

import {
  diferenciasDeConteo,
  faltantesDeConteo,
  filtrarRetiradas,
  inicioDeTurno,
  inventarioCerradoEnTurno,
  textoAvisoFaltantes,
  type ItemContado,
} from "./farmacia";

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

test("turno = ventana entre preoperacionales, aunque cruce medianoche", () => {
  // N1: preoperacional a las 18:05 del 20, cierre a las 05:50 del 21 (hora Bogotá = UTC-5).
  const preops = ["2026-12-20T23:05:00Z", "2026-12-21T11:10:00Z"];
  const t = inicioDeTurno("2026-12-21T10:50:00Z", preops);
  assert.deepEqual(t, { inicio: "2026-12-20T23:05:00Z", siguiente: "2026-12-21T11:10:00Z" });
  // Conteo a la 01:00 del 21: es del turno N1, no del día siguiente.
  assert.equal(inventarioCerradoEnTurno(t!.inicio, t!.siguiente, ["2026-12-21T06:00:00Z"]), true);
  // Conteo del turno siguiente no cierra este.
  assert.equal(inventarioCerradoEnTurno(t!.inicio, t!.siguiente, ["2026-12-21T12:00:00Z"]), false);
  assert.equal(inicioDeTurno("2026-12-20T10:00:00Z", preops), null);
});

test("una ambulancia fuera de circulación solo sigue en Farmacia si le quedan insumos", () => {
  const u = [{ id: 1, vehicle_id: "v1" }, { id: 2, vehicle_id: "v2" }, { id: 3, vehicle_id: "v3" }, { id: 4, vehicle_id: null }];
  const r = filtrarRetiradas(u, new Set(["v2", "v3"]), new Set([3]));
  assert.deepEqual(r.map((x) => [x.id, x.retirada]), [[1, false], [3, true], [4, false]]);
});
