import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparPorVehiculo, contar, urgencia } from "./proximos-mantenimientos";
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
