import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ACM_FILA_MM,
  ACM_SEPARACION_MM,
  altoTarjetaAcm,
  distribuirTarjetas,
  nombreArchivoPdf,
  parsearInformePdf,
  periodoInforme,
  sumaCantidad,
  sumaHmt,
  validarParametrosPdf,
} from "./informes-captacion-pdf";

describe("parsearInformePdf", () => {
  it("acepta los cuatro informes sin importar mayúsculas y rechaza lo demás", () => {
    assert.equal(parsearInformePdf("ACM"), "acm");
    assert.equal(parsearInformePdf(" aerocivil "), "aerocivil");
    assert.equal(parsearInformePdf("sispro"), null);
    assert.equal(parsearInformePdf("acm,pae"), null);
    assert.equal(parsearInformePdf(null), null);
  });
});

describe("validarParametrosPdf", () => {
  it("exige informe válido y un rango de días en orden", () => {
    assert.equal(validarParametrosPdf("pme", "2026-11-01", "2026-11-30"), null);
    assert.match(validarParametrosPdf("xls", "2026-11-01", "2026-11-30") ?? "", /Informe inválido/);
    assert.match(validarParametrosPdf("pme", "2026-11-31", "2026-12-01") ?? "", /Fechas inválidas/);
    assert.match(validarParametrosPdf("pme", "2026-12-01", "2026-11-01") ?? "", /posterior/);
  });
});

describe("periodoInforme", () => {
  it("rotula como mes el rango que cubre un mes calendario completo (como SISRES)", () => {
    const p = periodoInforme("2026-11-01", "2026-11-30");
    assert.equal(p.mes, "NOVIEMBRE");
    assert.equal(p.anio, 2026);
    assert.equal(p.etiqueta, "NOVIEMBRE");
    assert.equal(p.rango, "Del 01/11/2026 al 30/11/2026");
  });

  it("febrero bisiesto completo también es mes", () => {
    assert.equal(periodoInforme("2028-02-01", "2028-02-29").mes, "FEBRERO");
    assert.equal(periodoInforme("2028-02-01", "2028-02-28").mes, null);
  });

  it("un rango parcial o de varios meses muestra las fechas, no un mes", () => {
    assert.equal(periodoInforme("2026-11-01", "2026-11-29").mes, null);
    assert.equal(periodoInforme("2026-11-02", "2026-11-30").etiqueta, "02/11/2026 a 30/11/2026");
    assert.equal(periodoInforme("2026-10-01", "2026-11-30").mes, null);
    assert.equal(periodoInforme("2025-11-01", "2026-11-30").mes, null);
  });
});

describe("nombreArchivoPdf", () => {
  it("usa los nombres de SISRES", () => {
    assert.equal(nombreArchivoPdf("aerocivil", "2026-11-01", "2026-11-30"), "Informe_Aerocivil_2026_11.pdf");
    assert.equal(nombreArchivoPdf("pae", "2026-01-01", "2026-01-31"), "Informe_PAE_2026_01.pdf");
    assert.equal(nombreArchivoPdf("acm", "2026-11-03", "2026-11-20"), "Informe_ACM_2026-11-03_a_2026-11-20.pdf");
  });
});

describe("sumas de los totales", () => {
  it("sumaHmt suma H, M y T por separado (T incluye a quien no tiene sexo)", () => {
    assert.deepEqual(sumaHmt({ A: { H: 1, M: 2, T: 4 }, B: { H: 0, M: 3, T: 3 } }), { H: 1, M: 5, T: 7 });
    assert.deepEqual(sumaHmt({}), { H: 0, M: 0, T: 0 });
  });
  it("sumaCantidad", () => {
    assert.equal(sumaCantidad({ A: 2, B: 0, C: 5 }), 7);
  });
});

describe("altoTarjetaAcm", () => {
  it("en modo hmt suma cabecera H/M/T, extras y TOTAL; en modo cantidad solo las filas (como SISRES)", () => {
    const hmt = { A: { H: 0, M: 0, T: 0 }, B: { H: 0, M: 0, T: 0 } };
    assert.equal(altoTarjetaAcm({ modo: "hmt", filas: hmt }), ACM_FILA_MM + 0.6 + 4 * ACM_FILA_MM);
    assert.equal(altoTarjetaAcm({ modo: "hmt", filas: hmt, extra: { X: { H: 0, M: 0, T: 0 } } }), ACM_FILA_MM + 0.6 + 5 * ACM_FILA_MM);
    assert.equal(altoTarjetaAcm({ modo: "cantidad", filas: { A: 1, B: 2, C: 3 } }), ACM_FILA_MM + 0.6 + 3 * ACM_FILA_MM);
  });
});

describe("distribuirTarjetas", () => {
  it("pone cada tarjeta en la columna más baja", () => {
    const paginas = distribuirTarjetas([50, 10, 10, 10, 10], 4, 200);
    assert.equal(paginas.length, 1);
    // 0→col0 (50), 1→col1, 2→col2, 3→col3, 4→col1 (la más baja empatada, la primera).
    assert.deepEqual(paginas[0], [[0], [1, 4], [2], [3]]);
  });

  it("si no cabe abre página nueva con todas las columnas vacías", () => {
    const paginas = distribuirTarjetas([100, 100, 100], 2, 150);
    assert.equal(paginas.length, 2);
    assert.deepEqual(paginas[0], [[0], [1]]);
    assert.deepEqual(paginas[1], [[2], []]);
  });

  it("una tarjeta más alta que la página no deja páginas vacías", () => {
    const paginas = distribuirTarjetas([300], 4, 150);
    assert.equal(paginas.length, 1);
    assert.deepEqual(paginas[0][0], [0]);
  });

  it("toda tarjeta queda colocada exactamente una vez", () => {
    const altos = Array.from({ length: 30 }, (_, i) => 10 + (i % 7) * 9);
    const colocadas = distribuirTarjetas(altos, 4, 174).flat(2).sort((a, b) => a - b);
    assert.deepEqual(colocadas, altos.map((_, i) => i));
  });

  it("la separación entre tarjetas cuenta para la altura", () => {
    // Dos de 70 + separación caben en 150 solo si 70 + 3 + 70 ≤ 150.
    assert.equal(distribuirTarjetas([70, 70], 1, 70 + ACM_SEPARACION_MM + 70).length, 1);
    assert.equal(distribuirTarjetas([70, 70], 1, 70 + ACM_SEPARACION_MM + 69).length, 2);
  });
});
