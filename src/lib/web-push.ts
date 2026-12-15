import { createPrivateKey, sign } from "node:crypto";

/**
 * Web Push sin dependencias: un push SIN contenido firmado con VAPID (RFC 8292, ES256). Al no llevar contenido no hay que
 * cifrar nada (RFC 8291); el service worker (public/sw.js) recibe el empujón y pide los avisos a /api/avisos con la sesión.
 *
 * Llaves: NEXT_PUBLIC_VAPID_PUBLIC_KEY (punto P-256 sin comprimir, 65 bytes, base64url) y VAPID_PRIVATE_KEY (d, 32 bytes,
 * base64url). Se generan con `node scripts/generar-vapid.mjs`.
 */
export interface ConfigVapid {
  publicKey: string;
  privateKey: string;
  /** mailto: o https: de contacto para el servicio de push. */
  subject: string;
}

const b64url = (b: Buffer) => b.toString("base64url");

// Servicios de push de los navegadores (Chrome/Android, Firefox, Edge, Safari/iPhone). El endpoint lo manda el navegador y
// el servidor le hace POST: sin esta lista, un usuario con sesión podría hacer que el servidor golpee cualquier URL.
const HOSTS_PUSH = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];

/** true si el endpoint es https y de un servicio de push conocido. */
export function esEndpointPushValido(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && u.port === "" && HOSTS_PUSH.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** Valor del encabezado Authorization para enviar un push a `endpoint`. */
export function encabezadoVapid(endpoint: string, cfg: ConfigVapid, ahora: Date = new Date()): string {
  const pub = Buffer.from(cfg.publicKey, "base64url");
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("NEXT_PUBLIC_VAPID_PUBLIC_KEY no es un punto P-256 sin comprimir");
  const key = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: cfg.privateKey, x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33)) },
    format: "jwk",
  });
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(
    Buffer.from(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(ahora.getTime() / 1000) + 12 * 3600, sub: cfg.subject })
    )
  );
  const firma = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(firma)}, k=${cfg.publicKey}`;
}

/** Configuración desde el entorno; null si falta alguna variable (el push queda apagado y los avisos siguen en la app). */
export function configVapidDelEntorno(): ConfigVapid | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject && /^(mailto:|https:)/.test(subject) ? { publicKey, privateKey, subject } : null;
}

/**
 * Envía el empujón. Devuelve el status HTTP: 201 = aceptado; 404/410 = la suscripción ya no existe (hay que borrarla).
 */
export async function enviarPushSinContenido(endpoint: string, cfg: ConfigVapid): Promise<number> {
  if (!esEndpointPushValido(endpoint)) return 410;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: encabezadoVapid(endpoint, cfg), TTL: "600", Urgency: "high", "Content-Length": "0" },
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  return res.status;
}
