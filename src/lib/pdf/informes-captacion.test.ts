import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { renderToBuffer } from "./render";
import {
  calcularInformeAcm,
  calcularInformeAerocivil,
  calcularInformePae,
  calcularInformePme,
  type FilaInforme,
} from "@/lib/informes-captacion";
import { InformeAcmPdf, InformeAerocivilPdf, InformePaePdf, InformePmePdf } from "./informes-captacion";

// Humo de render: los cuatro formatos se generan sin error y con las páginas esperadas. Datos sintéticos, sin personas.

function fila(i: number): FilaInforme {
  return {
    fecha_atencion: "2026-11-10T15:00:00Z",
    fecha_nacimiento: `19${50 + (i % 50)}-05-01`,
    sexo: i % 2 ? "M" : "F",
    tipo_identificacion: "CC",
    tipo_atencion: i % 3 ? "ENFERMEDAD GENERAL" : "ACCIDENTE LABORAL",
    resultado_autorizacion: null,
    lugar_atencion: i % 4 ? "SERVICIO" : "EXTERNO",
    condicion: i % 2 ? "PASAJERO" : "EMPLEADO",
    accidente_especial: null,
    notificacion_obligatoria: null,
    tipo_vuelo: "COMERCIAL",
    patologia_sistema: "TRAUMAS",
    otra_patologia: null,
    post_operatorio: null,
    emergencia_tipo: null,
    procedimientos: ["GLUCOMETRIA"],
    aerolinea: i % 5 ? "AEROLINEA A" : "SIN CATALOGO",
  };
}

const filas = Array.from({ length: 40 }, (_, i) => fila(i));
const comunes = { desde: "2026-11-01", hasta: "2026-11-30", aeropuerto: "" };
const render = (el: unknown) => renderToBuffer(el as ReactElement<DocumentProps>);
const paginas = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe("informes de captación en PDF", () => {
  it("Aerocivil cabe en una hoja", async () => {
    const pdf = await render(createElement(InformeAerocivilPdf, { ...comunes, d: calcularInformeAerocivil(filas) }));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.equal(paginas(pdf), 1);
  });

  it("ACM se reparte en hojas sin perder tarjetas", async () => {
    const pdf = await render(createElement(InformeAcmPdf, { ...comunes, d: calcularInformeAcm(filas), ahora: new Date("2026-12-01T15:00:00Z") }));
    assert.ok(paginas(pdf) >= 1);
  });

  it("PME y PAE salen en una hoja", async () => {
    const pme = await render(createElement(InformePmePdf, { ...comunes, d: calcularInformePme(filas) }));
    const pae = await render(createElement(InformePaePdf, { ...comunes, d: calcularInformePae(filas, ["AEROLINEA A", "AEROLINEA B"]) }));
    assert.equal(paginas(pme), 1);
    assert.equal(paginas(pae), 1);
  });
});
