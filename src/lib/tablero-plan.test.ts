import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparPorTrabajo,
  aQuery,
  filtrarVehiculos,
  leerFiltros,
  leerItemsDeUrl,
  resumen,
  sinRegistroPorVehiculo,
  urlRegistrar,
  type VehiculoTablero,
} from "./tablero-plan";
import type { MaintenanceAlert } from "@/types";

const alerta = (vehicle_id: string, plan_item_id: number, descripcion: string, km_restantes: number, nivel: "ROJA" | "NARANJA" | "OK") =>
  ({ vehicle_id, plan_item_id, descripcion, intervalo_km: 5000, intervalo_dias: 0, km_restantes, dias_restantes: null, nivel_alerta: nivel }) as MaintenanceAlert;
const sr = (plan_item_id: number, descripcion: string) => ({ plan_item_id, descripcion, categoria: null, intervalo_km: 5000, intervalo_dias: 0 });

const flota: VehiculoTablero[] = [
  // Vencido en aceite.
  { id: "a", placa: "ABC123", km_actual: 1, centro_operativo: "MEDELLÍN", items: [alerta("a", 1, "Cambio de Aceite", -50, "ROJA"), alerta("a", 2, "Frenos", 3000, "OK")], vencidos: 1, urgentes: 0, proximos: 0, sinRegistro: [] },
  // Al día, con un trabajo nunca registrado.
  { id: "b", placa: "XYZ987", km_actual: 1, centro_operativo: "BOGOTA", items: [alerta("b", 1, "Cambio de Aceite", 2500, "OK")], vencidos: 0, urgentes: 0, proximos: 0, sinRegistro: [sr(3, "Kit de filtros")] },
  // Sin nada calculado.
  { id: "c", placa: "QQQ111", km_actual: null, centro_operativo: "BOGOTA", items: [], vencidos: 0, urgentes: 0, proximos: 0, sinRegistro: [] },
];
const f = (over: Partial<ReturnType<typeof leerFiltros>> = {}) => ({ ...leerFiltros({}), ...over });

test("los filtros de la URL caen en el predeterminado si no se reconocen, y vuelven a la URL sin ruido", () => {
  assert.deepEqual(leerFiltros({ pestana: "raro", vista: ["trabajo", "x"], placa: " abc " }), { pestana: "todos", vista: "trabajo", placa: "abc", trabajo: "", ciudad: "" });
  assert.equal(aQuery(f()), "");
  assert.equal(aQuery(f({ pestana: "vencidos", ciudad: "BOGOTA" })), "?pestana=vencidos&ciudad=BOGOTA");
});

test("sin registro: lo que aplica y no tiene alerta, por vehículo", () => {
  const catalogo = new Map([[1, sr(1, "Aceite")], [3, sr(3, "Filtros")]]);
  const r = sinRegistroPorVehiculo(
    [{ vehicle_id: "a", plan_item_id: 1 }, { vehicle_id: "a", plan_item_id: 3 }, { vehicle_id: "b", plan_item_id: 9 }],
    [{ vehicle_id: "a", plan_item_id: 1 }],
    catalogo
  );
  assert.deepEqual(Object.keys(r), ["a"]); // el 9 no está en el catálogo (inactivo): no se inventa
  assert.deepEqual(r.a.map((t) => t.plan_item_id), [3]);
});

test("pestañas por vehículo", () => {
  assert.deepEqual(filtrarVehiculos(flota, f({ pestana: "vencidos" })).map((v) => v.id), ["a"]);
  assert.deepEqual(filtrarVehiculos(flota, f({ pestana: "al-dia" })).map((v) => v.id), ["b"]);
  assert.deepEqual(filtrarVehiculos(flota, f({ pestana: "sin-registro" })).map((v) => v.id), ["b"]);
  assert.equal(filtrarVehiculos(flota, f()).length, 3);
});

test("placa y ciudad ignoran mayúsculas y tildes; el trabajo recalcula los conteos", () => {
  assert.deepEqual(filtrarVehiculos(flota, f({ ciudad: "medellin" })).map((v) => v.id), ["a"]);
  assert.deepEqual(filtrarVehiculos(flota, f({ placa: "xyz" })).map((v) => v.id), ["b"]);
  const frenos = filtrarVehiculos(flota, f({ trabajo: "freno" }));
  assert.deepEqual(frenos.map((v) => v.id), ["a"]);
  assert.equal(frenos[0].vencidos, 0); // el vencido era el aceite
  assert.deepEqual(filtrarVehiculos(flota, f({ trabajo: "filtros" })).map((v) => v.id), ["b"]);
  assert.deepEqual(resumen(flota, f({ pestana: "vencidos" })), { vehiculos: 3, conVencidos: 1, alDia: 1, conSinRegistro: 1 });
});

test("vista por trabajo: agrupa, filtra por pestaña y pone lo vencido arriba", () => {
  const todos = agruparPorTrabajo(flota, "todos");
  assert.deepEqual(todos.map((t) => t.plan_item_id), [1, 3, 2]);
  assert.deepEqual(todos[0].vehiculos.map((x) => x.placa), ["ABC123", "XYZ987"]);
  assert.equal(todos[1].sinRegistro, 1);
  assert.deepEqual(agruparPorTrabajo(flota, "vencidos").map((t) => t.plan_item_id), [1]);
  assert.deepEqual(agruparPorTrabajo(flota, "sin-registro").map((t) => t.plan_item_id), [3]);
});

test("enlace al registro con los trabajos marcados, y lectura defensiva", () => {
  assert.equal(urlRegistrar("v1", [3, 1, 3]), "/mantenimientos/nuevo?vehicleId=v1&tipo=PREVENTIVO&items=3%2C1");
  assert.deepEqual(leerItemsDeUrl("3,1,x,-2,1.5,7"), [3, 1, 7]);
  assert.deepEqual(leerItemsDeUrl(null), []);
});
