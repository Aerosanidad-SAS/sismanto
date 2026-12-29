import { test } from "node:test";
import assert from "node:assert/strict";
import { errorMotivoRechazo, exigeKm, marcadosValidos, pideAtencion, sinFactura, trabajosParaRegistro } from "./registro-plan";
import type { MaintenanceAlert, MaintenancePlanItem } from "@/types";

const item = (id: number, descripcion: string, intervalo_km = 5000, intervalo_dias = 0) => ({ id, descripcion, intervalo_km, intervalo_dias }) as MaintenancePlanItem;
const alerta = (plan_item_id: number, km_restantes: number, nivel_alerta: "ROJA" | "NARANJA" | "OK") =>
  ({ plan_item_id, intervalo_km: 5000, intervalo_dias: 0, km_restantes, dias_restantes: null, nivel_alerta }) as MaintenanceAlert;

test("ordena lo que pide atención arriba y marca lo nunca registrado", () => {
  const t = trabajosParaRegistro(
    [item(1, "Aceite"), item(2, "Frenos"), item(3, "Correa"), item(4, "Filtros")],
    [alerta(1, 3000, "OK"), alerta(2, -300, "ROJA"), alerta(4, 150, "ROJA")]
  );
  assert.deepEqual(t.map((x) => [x.plan_item_id, x.estado]), [[2, "VENCIDO"], [4, "URGENTE"], [3, "SIN_REGISTRO"], [1, "AL_DIA"]]);
  assert.equal(t[0].detalle, "Pasado por 300 km");
  assert.equal(t[2].detalle, "Nunca registrado");
  assert.deepEqual(t.filter(pideAtencion).map((x) => x.plan_item_id), [2, 4, 3]);
});

test("km obligatorio solo si se marca un trabajo por km", () => {
  const t = [{ plan_item_id: 1, intervalo_km: 5000 }, { plan_item_id: 2, intervalo_km: 0 }];
  assert.equal(exigeKm(t, [2]), false);
  assert.equal(exigeKm(t, [1, 2]), true);
  assert.equal(exigeKm(t, []), false);
});

test("de la URL solo se marcan trabajos del plan del vehículo", () => {
  assert.deepEqual(marcadosValidos([{ plan_item_id: 1 }, { plan_item_id: 2 }], [2, 9]), [2]);
});

test("sin factura y motivo de rechazo", () => {
  assert.equal(sinFactura({ numero_factura: null, invoice_job_id: null, soporte_path: null }), true);
  assert.equal(sinFactura({ numero_factura: "  " }), true);
  assert.equal(sinFactura({ numero_factura: "FE-1" }), false);
  assert.equal(sinFactura({ soporte_path: "u/x.pdf" }), false);
  assert.ok(errorMotivoRechazo("no"));
  assert.equal(errorMotivoRechazo("Factura de otro vehículo"), null);
});
