import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparPorVehiculo, contar, diasEstimados, paraJuntar, restante, urgencia } from "./proximos-mantenimientos";
import type { MaintenanceAlert } from "@/types";

const km = (vehicle_id: string, km_restantes: number | null, nivel_alerta: "ROJA" | "NARANJA" | "OK") =>
  ({ vehicle_id, intervalo_km: 10000, km_restantes, dias_restantes: null, nivel_alerta }) as MaintenanceAlert;
const v = (id: string) => ({ id, placa: id, km_actual: 1, centro_operativo: null });

test("plurales", () => {
  assert.equal(contar(1, "vencido"), "1 vencido");
  assert.equal(contar(3, "urgente"), "3 urgentes");
});

test("separa lo vencido de lo urgente", () => {
  assert.equal(urgencia(km("a", -1, "ROJA")), "VENCIDO");
  assert.equal(urgencia(km("a", 150, "ROJA")), "URGENTE");
  assert.equal(urgencia(km("a", 400, "NARANJA")), "PROXIMO");
  assert.equal(urgencia(km("a", null, "OK")), "AL_DIA");
});

test("el vehículo con algo vencido va primero y sus ítems ordenados; uno sin plan también aparece", () => {
  const r = agruparPorVehiculo([v("A"), v("B"), v("C")], [km("A", 400, "NARANJA"), km("B", 900, "OK"), km("B", -50, "ROJA")]);
  assert.deepEqual(r.map((x) => x.placa), ["B", "A", "C"]);
  assert.deepEqual(r[0].items.map((i) => i.km_restantes), [-50, 900]);
  assert.equal(r[2].items.length, 0);
});

test("por km o por tiempo: manda lo que llegue primero", () => {
  const ambos = (km_restantes: number | null, dias_restantes: number) =>
    ({ intervalo_km: 10000, intervalo_dias: 180, km_restantes, dias_restantes, nivel_alerta: "ROJA" }) as MaintenanceAlert;
  assert.equal(urgencia(ambos(8000, -3)), "VENCIDO");
  assert.equal(urgencia(ambos(-10, 90)), "VENCIDO");
  assert.equal(restante(ambos(9000, 10)), 10);
  assert.equal(restante(ambos(100, 170)), 100);
  assert.equal(restante(ambos(null, 40)), 40);
});

test("los km pasan a días con el promedio del vehículo y todo se ordena por tiempo", () => {
  const dias = (vehicle_id: string, dias_restantes: number) =>
    ({ vehicle_id, intervalo_km: 0, intervalo_dias: 180, km_restantes: null, dias_restantes, nivel_alerta: "NARANJA" }) as MaintenanceAlert;
  // 2.000 km a 100 km/día = 20 días: va después de lo que vence en 10 días y antes de lo que vence en 25.
  const r = agruparPorVehiculo([v("A")], [dias("A", 25), km("A", 2000, "OK"), dias("A", 10)], { A: 100 });
  assert.deepEqual(r[0].items.map((i) => diasEstimados(i, 100)), [10, 20, 25]);
  assert.equal(diasEstimados(km("A", 500, "NARANJA"), null), null);
  // Vehículo con algo en 5 días va antes que uno con algo en 20.
  const f = agruparPorVehiculo([v("X"), v("Y")], [dias("X", 20), dias("Y", 5)]);
  assert.deepEqual(f.map((x) => x.placa), ["Y", "X"]);
});

test("sugiere juntar lo que vence cerca del más próximo (aceite a 200 km y frenos a 300 km)", () => {
  const aceite = km("A", 200, "ROJA");
  const frenos = km("A", 300, "NARANJA");
  const llantas = km("A", 9000, "OK");
  assert.deepEqual(paraJuntar([llantas, frenos, aceite], 50), [aceite, frenos]);
  assert.deepEqual(paraJuntar([aceite, llantas], 50), []);
  assert.deepEqual(paraJuntar([km("A", 8000, "OK"), km("A", 8100, "OK")], 50), []);
});

test("km por día y preventivos posteriores", async () => {
  const { kmPorDiaDeLecturas, preventivosPosteriores } = await import("./proximos-mantenimientos");
  const l = (vehicle_id: string, fecha: string, lectura_kilometraje: number) => ({ vehicle_id, fecha, lectura_kilometraje });
  const r = kmPorDiaDeLecturas([l("A", "2026-11-01", 1000), l("A", "2026-11-11", 2000), l("B", "2026-11-10", 5), l("B", "2026-11-12", 50)]);
  assert.equal(r.A, 100);
  assert.equal(r.B, undefined); // menos de 7 días: no se estima
  const p = (id_manto: number, fecha: string) => ({ id_manto, vehicle_id: "A", fecha, kilometraje_actual: null, descripcion_trabajo: null, proveedor: null });
  const out = preventivosPosteriores({ vehicle_id: "A", ultimo_mantenimiento: "2026-01-29" }, [p(1, "2026-01-29"), p(2, "2026-03-01"), p(3, "2026-06-01")]);
  assert.deepEqual(out.map((x) => x.id_manto), [3, 2]);
});
