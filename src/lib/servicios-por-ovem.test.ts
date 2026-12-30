import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { agruparPorOvem } from "./servicios-por-ovem";

describe("agruparPorOvem", () => {
  it("deja fuera lo cerrado, pone primero lo sin OVEM y ordena por hora", () => {
    const grupos = agruparPorOvem(
      [
        { id: 1, etapa: "PROGRAMADO", ovem_user_id: "b", fecha_hora_programacion: "2026-01-02T10:00:00Z" },
        { id: 2, etapa: "CURSO", ovem_user_id: "b", fecha_hora_programacion: "2026-01-02T08:00:00Z" },
        { id: 3, etapa: "PROGRAMADO", ovem_user_id: null },
        { id: 4, etapa: "FINALIZADO", ovem_user_id: "a" },
      ],
      { b: "Beatriz" },
    );
    assert.deepEqual(grupos.map((g) => [g.nombre, g.servicios.map((s) => s.id)]), [
      ["Sin OVEM asignado", [3]],
      ["Beatriz", [2, 1]],
    ]);
  });
});
