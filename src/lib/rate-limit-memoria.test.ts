import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { esPrimerBloqueo, permitirIntento, permitirLogin } from "./rate-limit-memoria";

// Claves únicas por prueba (Date.now()) para que no compartan cupo entre sí.
const clave = (etiqueta: string) => `${etiqueta}:${Date.now()}:${Math.random()}`;

describe("permitirIntento", () => {
  it("permite hasta el máximo y bloquea el siguiente", () => {
    const k = clave("tope");
    assert.equal(permitirIntento(k, 3, 60_000), true);
    assert.equal(permitirIntento(k, 3, 60_000), true);
    assert.equal(permitirIntento(k, 3, 60_000), true);
    assert.equal(permitirIntento(k, 3, 60_000), false);
    assert.equal(permitirIntento(k, 3, 60_000), false);
  });

  it("no mezcla el cupo de claves distintas", () => {
    const a = clave("a");
    const b = clave("b");
    assert.equal(permitirIntento(a, 1, 60_000), true);
    assert.equal(permitirIntento(a, 1, 60_000), false);
    assert.equal(permitirIntento(b, 1, 60_000), true);
  });

  it("reabre el cupo cuando la ventana ya venció", async () => {
    const k = clave("ventana");
    assert.equal(permitirIntento(k, 1, 20), true);
    assert.equal(permitirIntento(k, 1, 20), false);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(permitirIntento(k, 1, 20), true);
  });
});

describe("permitirLogin", () => {
  it("bloquea el intento 11 a una cuenta, aunque se escriba con puntos o espacios", () => {
    const ip = clave("ip");
    for (let i = 0; i < 10; i++) assert.equal(permitirLogin(ip, i % 2 ? "1.020.458" : "1020 458"), true);
    assert.equal(permitirLogin(ip, "1020458"), false);
  });

  it("no bloquea esa cuenta desde otra IP ni otras cuentas de la misma sede", () => {
    const ip = clave("ip");
    for (let i = 0; i < 11; i++) permitirLogin(ip, "1020458");
    assert.equal(permitirLogin(clave("otra"), "1020458"), true);
    for (let i = 0; i < 70; i++) assert.equal(permitirLogin(ip, `usuario${i}`), true);
  });

  it("frena a una IP que recorre muchas cuentas", () => {
    const ip = clave("ip");
    for (let i = 0; i < 200; i++) assert.equal(permitirLogin(ip, `c${i}`), true);
    assert.equal(permitirLogin(ip, "c200"), false);
  });

  it("una IP ya frenada no gasta el cupo de las cuentas que sigue probando", (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const ip = clave("ip");
    for (let i = 0; i < 200; i++) permitirLogin(ip, `c${i}`);
    t.mock.timers.tick(10 * 60_000);
    for (let i = 0; i < 10; i++) assert.equal(permitirLogin(ip, "otra"), false);
    t.mock.timers.tick(5 * 60_000 + 1);
    assert.equal(permitirLogin(ip, "otra"), true);
  });
});

describe("esPrimerBloqueo", () => {
  it("avisa una vez por cuenta bloqueada", () => {
    const ip = clave("ip");
    assert.equal(esPrimerBloqueo(ip, "1.020.458"), true);
    assert.equal(esPrimerBloqueo(ip, "1020458"), false);
    assert.equal(esPrimerBloqueo(ip, "otra"), true);
  });

  it("si la frenada es la IP, avisa una sola vez aunque cambie la cuenta", () => {
    const ip = clave("ip");
    for (let i = 0; i < 200; i++) permitirLogin(ip, `c${i}`);
    assert.equal(esPrimerBloqueo(ip, "a"), true);
    assert.equal(esPrimerBloqueo(ip, "b"), false);
  });
});
