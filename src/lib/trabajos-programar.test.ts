import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estadoDe, ordenarTrabajos, type Trabajo } from "./trabajos-programar";

const t = (id: number, extra: Partial<Trabajo> = {}): Trabajo => ({
  origen: "NOVEDAD", id, vehicleId: "v", placa: "AAA", titulo: "", detalle: "", riesgo: false, antiguedad: 0, ...extra,
});
const aplazado = (fecha: string) => ({ decision: "APLAZADO" as const, fecha, proveedor: null, motivo: "sin taller" });

describe("trabajos por programar", () => {
  it("ordena por urgencia y antigüedad, y manda lo aplazado al final", () => {
    const orden = ordenarTrabajos(
      [
        t(1, { origen: "PLAN" }),
        t(2),
        t(3, { origen: "PLAN", riesgo: true }),
        t(4, { riesgo: true, decision: aplazado("2026-02-01") }),
        t(5, { riesgo: true, afecta: true }),
        t(7, { riesgo: true }),
        t(6, { antiguedad: 9 }),
      ],
      "2026-01-10",
    ).map((x) => x.id);
    assert.deepEqual(orden, [5, 7, 3, 6, 2, 1, 4]);
  });

  it("vence la decisión: «hoy» de ayer y un aplazamiento cumplido vuelven a estar sin decidir", () => {
    assert.equal(estadoDe(t(1, { decision: { decision: "HOY", fecha: "2026-01-09", proveedor: null, motivo: null } }), "2026-01-10"), "SIN_DECIDIR");
    assert.equal(estadoDe(t(1, { decision: aplazado("2026-01-10") }), "2026-01-10"), "SIN_DECIDIR");
  });
});
