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

  it("sin OVEM guardado usa el nombre escrito y, solo para hoy, el turno del móvil", () => {
    const hoy = "2026-01-02";
    const base = { etapa: "PROGRAMADO", ovem_user_id: null, vehicle_id: "v1", fecha_hora_programacion: "2026-01-02T15:00:00Z" };
    const grupos = agruparPorOvem(
      [
        { ...base, id: 1, ovem: "beatriz" },
        { ...base, id: 2 },
        { ...base, id: 3, fecha_hora_programacion: "2026-01-01T15:00:00Z" },
      ],
      { b: "Beatriz" },
      { v1: { user_id: "b", nombre: "Beatriz" } },
      hoy,
    );
    assert.deepEqual(grupos.map((g) => [g.id, g.servicios.map((s) => [s.id, Boolean(s.porTurno)])]), [
      ["", [[3, false]]],
      ["b", [[1, false], [2, true]]],
    ]);
  });
});
