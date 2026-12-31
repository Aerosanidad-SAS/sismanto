import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { CotizacionRutaPdf, type CotizacionPdfDatos } from "./cotizacion-ruta";
import { renderToBuffer } from "./render";

it("el PDF de la cotización se genera sin mapa ni logo", async () => {
  const c = {
    numero: "COT-000001",
    created_at: "2026-12-31T04:30:00Z",
    cliente_nombre: "CLIENTE DE PRUEBA",
    origen: "Origen",
    intermedio: null,
    destino: "Destino",
    distancia_m: 12500,
    duracion_s: 1500,
    duracion_trafico_s: 1900,
    valor_km: 8000,
    valor_adicional: 0,
    total: 100000,
    tramos: [{ desde: "Origen", hasta: "Destino", distancia_m: 12500, duracion_s: 1500, duracion_trafico_s: 1900 }],
    notas: null,
  } satisfies CotizacionPdfDatos;
  const pdf = await renderToBuffer(createElement(CotizacionRutaPdf, { c }) as unknown as ReactElement<DocumentProps>);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});
