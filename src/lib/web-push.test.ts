import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";

import { encabezadoVapid, esEndpointPushValido } from "./web-push";

function llaves() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]);
  return { publicKey: pub.toString("base64url"), privateKey: privateKey.export({ format: "jwk" }).d!, jwk };
}

test("el JWT VAPID va firmado con la llave y apunta al origen del endpoint", () => {
  const k = llaves();
  const ahora = new Date("2026-12-15T15:00:00Z");
  const h = encabezadoVapid("https://fcm.googleapis.com/fcm/send/abc", { ...k, subject: "mailto:x@y.co" }, ahora);
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  assert.ok(m, h);
  assert.equal(m[4], k.publicKey);
  const claims = JSON.parse(Buffer.from(m[2], "base64url").toString());
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "mailto:x@y.co");
  assert.equal(claims.exp, Math.floor(ahora.getTime() / 1000) + 12 * 3600);
  const ok = verify(
    "sha256",
    Buffer.from(`${m[1]}.${m[2]}`),
    { key: createPublicKey({ key: k.jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" },
    Buffer.from(m[3], "base64url")
  );
  assert.equal(ok, true);
});

test("rechaza una llave pública mal formada", () => {
  const k = llaves();
  assert.throws(() => encabezadoVapid("https://x.y/z", { ...k, publicKey: "abc", subject: "mailto:x@y.co" }), /P-256/);
});

test("solo se aceptan endpoints https de servicios de push conocidos", () => {
  assert.equal(esEndpointPushValido("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(esEndpointPushValido("https://web.push.apple.com/QGx"), true);
  assert.equal(esEndpointPushValido("https://updates.push.services.mozilla.com/wpush/v2/x"), true);
  assert.equal(esEndpointPushValido("https://wns2-bl2p.notify.windows.com/w/?token=x"), true);
  assert.equal(esEndpointPushValido("http://fcm.googleapis.com/x"), false);
  assert.equal(esEndpointPushValido("https://evil.com/fcm.googleapis.com"), false);
  assert.equal(esEndpointPushValido("https://fcm.googleapis.com.evil.com/x"), false);
  assert.equal(esEndpointPushValido("https://169.254.169.254/latest"), false);
  assert.equal(esEndpointPushValido("https://fcm.googleapis.com:8443/x"), false);
});
