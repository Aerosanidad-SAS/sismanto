import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparPorVehiculo, contar, restante, urgencia } from "./proximos-mantenimientos";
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
