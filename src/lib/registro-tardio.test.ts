import assert from "node:assert/strict";
import { test } from "node:test";

import { errorMotivoRegistroTardio, esRegistroTardio } from "./registro-tardio";

// 2026-12-15 10:00 en Colombia
const AHORA = new Date("2026-12-15T10:00:00-05:00");

test("servicio futuro o reciente no es tardío", () => {
  assert.equal(esRegistroTardio({ fecha_hora_programacion: "2026-12-15T14:00" }, "PROGRAMADO", AHORA), false);
  assert.equal(esRegistroTardio({ fecha_hora_programacion: "2026-12-15T09:30" }, "PROGRAMADO", AHORA), false);
  assert.equal(esRegistroTardio({}, "PROGRAMADO", AHORA), false);
});

test("programación o paso de más de una hora atrás es tardío (texto local o con zona)", () => {
  assert.equal(esRegistroTardio({ fecha_hora_programacion: "2026-12-15T08:30" }, "PROGRAMADO", AHORA), true);
  assert.equal(esRegistroTardio({ fecha_hora_llegada_origen: "2026-12-15T08:00:00-05:00" }, "CURSO", AHORA), true);
  // 14:30 UTC = 09:30 Colombia: dentro del umbral
  assert.equal(esRegistroTardio({ fecha_hora_inicio_desplazamiento: "2026-12-15T14:30:00Z" }, "CURSO", AHORA), false);
});

test("crear directamente FINALIZADO siempre es tardío", () => {
  assert.equal(esRegistroTardio({}, "FINALIZADO", AHORA), true);
});

test("motivo: mínimo 5 y máximo 200 caracteres", () => {
  assert.match(errorMotivoRegistroTardio("  luz ") ?? "", /mínimo 5/);
  assert.equal(errorMotivoRegistroTardio("Se fue la luz en la central"), null);
  assert.match(errorMotivoRegistroTardio("x".repeat(201)) ?? "", /máximo 200/);
});
