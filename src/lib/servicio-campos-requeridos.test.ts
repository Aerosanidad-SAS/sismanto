import assert from "node:assert/strict";
import { test } from "node:test";

import { CAMPOS_SERVICIO, TIPOS_SERVICIO, camposDeTipo, camposFaltantesParaFinalizar, mensajeCamposParaFinalizar, moduloDeTipo, quienLlena } from "./servicio-campos-requeridos";

test("el módulo de cada tipo cabe en campos_obligatorios ([a-z_], 40 caracteres) y no se repite", () => {
  const modulos = TIPOS_SERVICIO.map(moduloDeTipo);
  for (const m of modulos) assert.match(m, /^[a-z_]{1,40}$/);
  assert.equal(new Set(modulos).size, modulos.length);
  assert.equal(moduloDeTipo("TAB SIMPLE"), "servicio_tab_simple");
});

test("cada tipo solo ofrece los campos que su formulario muestra", () => {
  const tele = camposDeTipo("TELEMEDICINA").map((c) => c.campo);
  assert.ok(!tele.includes("cie_codigo") && !tele.includes("direccion_origen") && tele.includes("medico_user_id"));
  const tab = camposDeTipo("TAB DOBLE").map((c) => c.campo);
  assert.ok(tab.includes("direccion_intermedia") && tab.includes("cie_codigo"));
  assert.ok(!camposDeTipo("MEDICINA DOMICILIARIA").some((c) => c.campo === "auxiliar_user_id"));
  assert.equal(new Set(CAMPOS_SERVICIO.map((c) => c.campo)).size, CAMPOS_SERVICIO.length);
});

test("faltan los requeridos vacíos del tipo; un requerido que el tipo no muestra no bloquea", () => {
  const datos = { cie_codigo: "  ", autorizacion: "123", valor_servicio: null };
  assert.deepEqual(camposFaltantesParaFinalizar("TAB SIMPLE", datos, ["cie_codigo", "autorizacion", "valor_servicio"]), ["Código CIE-10", "Valor del servicio"]);
  assert.deepEqual(camposFaltantesParaFinalizar("TELEMEDICINA", datos, ["cie_codigo"]), []);
  assert.equal(mensajeCamposParaFinalizar([]), null);
  assert.match(mensajeCamposParaFinalizar(["Código CIE-10"]) ?? "", /Código CIE-10/);
});

test("cada quien ve solo lo que le falta a él", () => {
  const datos = { cie_codigo: null, vehicle_id: null, autorizacion: "" };
  const req = ["cie_codigo", "vehicle_id", "autorizacion"];
  assert.deepEqual(camposFaltantesParaFinalizar("TAB SIMPLE", datos, req, "TRIPULACION"), ["Código CIE-10"]);
  assert.deepEqual(camposFaltantesParaFinalizar("TAB SIMPLE", datos, req, "OVEM"), ["Móvil"]);
  assert.deepEqual(camposFaltantesParaFinalizar("TAB SIMPLE", datos, req, "REGULACION"), ["Autorización"]);
  assert.equal(quienLlena("observaciones"), "TRIPULACION");
});
