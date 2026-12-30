import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparVisitas, type RegistroDeVisita } from "./visitas-mantenimiento";

const r = (id: number, x: Partial<RegistroDeVisita> = {}): RegistroDeVisita => ({
  id_manto: id, fecha: "2026-11-18", vehicle_id: "a", numero_factura: "CTA 450", proveedor: "Taller", valor: 100, ...x,
});

test("junta los registros de una misma visita y conserva el orden", () => {
  const v = agruparVisitas([r(1), r(2, { fecha: "2026-11-17" }), r(3, { numero_factura: " cta 450 " })]);
  assert.deepEqual(v.map((x) => x.registros.map((y) => y.id_manto)), [[1, 3], [2]]);
  assert.equal(v[0].total, 200);
});

test("separa por vehículo, proveedor y factura", () => {
  assert.equal(agruparVisitas([r(1), r(2, { vehicle_id: "b" }), r(3, { proveedor: "Otro" }), r(4, { numero_factura: null })]).length, 4);
});

test("un registro rechazado no suma al total", () => {
  assert.equal(agruparVisitas([r(1), r(2, { estado_aprobacion: "RECHAZADO" })])[0].total, 100);
});
