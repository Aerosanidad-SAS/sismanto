import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atribuirRegistros } from "./protrack";
import { calcularDetenidoDesde, construirFila, estadoAlDia, imeiGpsValido, UMBRAL_DETENIDO_KMH } from "./estado";

const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 12, min));
const previo = (velocidadKmh: number | null, min: number | null, detenidoMin: number | null) => ({
  velocidadKmh,
  leidoAt: min === null ? null : t(min),
  detenidoDesde: detenidoMin === null ? null : t(detenidoMin),
});

describe("calcularDetenidoDesde", () => {
  it("fija al detenerse: venía en movimiento y baja del umbral", () => {
    assert.deepEqual(calcularDetenidoDesde(previo(40, 0, null), { velocidadKmh: 0, leidoAt: t(5) }, t(6)), t(5));
  });

  it("sin lectura previa y detenido: fija con la hora del GPS", () => {
    assert.deepEqual(calcularDetenidoDesde(null, { velocidadKmh: 0, leidoAt: t(5) }, t(6)), t(5));
  });

  it("usa la hora de la consulta si el GPS no trae hora", () => {
    assert.deepEqual(calcularDetenidoDesde(null, { velocidadKmh: 0, leidoAt: null }, t(6)), t(6));
  });

  it("conserva el instante mientras siga detenido", () => {
    assert.deepEqual(calcularDetenidoDesde(previo(0, 5, 5), { velocidadKmh: 2, leidoAt: t(10) }, t(11)), t(5));
  });

  it("el ruido por debajo del umbral cuenta como detenido; justo en el umbral ya es movimiento", () => {
    assert.deepEqual(calcularDetenidoDesde(null, { velocidadKmh: UMBRAL_DETENIDO_KMH - 0.1, leidoAt: t(1) }, t(2)), t(1));
    assert.equal(calcularDetenidoDesde(previo(0, 0, 0), { velocidadKmh: UMBRAL_DETENIDO_KMH, leidoAt: t(5) }, t(6)), null);
  });

  it("borra al moverse", () => {
    assert.equal(calcularDetenidoDesde(previo(0, 5, 5), { velocidadKmh: 35, leidoAt: t(10) }, t(11)), null);
  });

  it("sin velocidad conserva lo que había", () => {
    assert.deepEqual(calcularDetenidoDesde(previo(0, 5, 5), { velocidadKmh: null, leidoAt: t(10) }, t(11)), t(5));
    assert.equal(calcularDetenidoDesde(previo(40, 5, null), { velocidadKmh: null, leidoAt: t(10) }, t(11)), null);
  });

  it("una lectura que no es más nueva que la guardada no cambia nada", () => {
    assert.deepEqual(calcularDetenidoDesde(previo(0, 10, 5), { velocidadKmh: 50, leidoAt: t(10) }, t(15)), t(5));
    assert.equal(calcularDetenidoDesde(previo(50, 10, null), { velocidadKmh: 0, leidoAt: t(8) }, t(15)), null);
  });

  it("respeta un umbral distinto", () => {
    assert.equal(calcularDetenidoDesde(null, { velocidadKmh: 5, leidoAt: t(1) }, t(2), 5), null);
    assert.deepEqual(calcularDetenidoDesde(null, { velocidadKmh: 5, leidoAt: t(1) }, t(2), 6), t(1));
  });
});

describe("imeiGpsValido", () => {
  it("omite vacío, nulo y los IMEI «0» que vienen de SISRES", () => {
    for (const v of [null, undefined, "", "0", "000000000000000", " 0 ", "abc", "1234567"]) assert.equal(imeiGpsValido(v), null);
  });
  it("acepta un IMEI de dígitos", () => {
    assert.equal(imeiGpsValido("860123456789012"), "860123456789012");
  });
});

describe("construirFila", () => {
  it("arma la fila con ISO y deja encendido sin determinar", () => {
    const fila = construirFila("v-1", null, { velocidadKmh: 0, leidoAt: t(5), latitud: 6.2, longitud: -75.5 }, t(6));
    assert.deepEqual(fila, {
      vehicle_id: "v-1",
      encendido: null,
      velocidad_kmh: 0,
      lat: 6.2,
      lng: -75.5,
      leido_at: t(5).toISOString(),
      detenido_desde: t(5).toISOString(),
      consultado_at: t(6).toISOString(),
    });
  });
});

describe("estadoAlDia", () => {
  it("distingue un estado reciente de uno que quedó viejo porque la API falló", () => {
    assert.equal(estadoAlDia(t(0), t(10)), true);
    assert.equal(estadoAlDia(t(0), t(16)), false);
    assert.equal(estadoAlDia(null, t(1)), false);
  });
});

describe("atribuirRegistros", () => {
  const reg = (imei: string | undefined, lat = 6.2) => ({ imei, latitude: lat, longitude: -75.5, speed: 10, gpstime: 1759248000 });

  it("atribuye cada registro por su imei e ignora los que no pidió", () => {
    const r = atribuirRegistros(["111111111111111", "222222222222222"], [reg("222222222222222"), reg("999999999999999"), reg("111111111111111", 4.6)]);
    assert.deepEqual(r?.map((x) => [x.imei, x.posicion.latitud]), [["222222222222222", 6.2], ["111111111111111", 4.6]]);
  });

  it("sin imei en el registro: lo atribuye solo si el lote es de uno; si no, devuelve null para repetir uno a uno", () => {
    assert.equal(atribuirRegistros(["111111111111111", "222222222222222"], [reg(undefined)]), null);
    assert.deepEqual(atribuirRegistros(["111111111111111"], [reg(undefined)])?.map((x) => x.imei), ["111111111111111"]);
  });

  it("descarta registros sin coordenadas válidas", () => {
    assert.deepEqual(atribuirRegistros(["111111111111111"], [{ imei: "111111111111111", latitude: 0, longitude: 0 }]), []);
  });
});
