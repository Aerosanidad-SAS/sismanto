// Genera el par de llaves VAPID para el push web (migración 165). Uso: node scripts/generar-vapid.mjs
// Copia las dos líneas a las variables de entorno del proyecto (Vercel). NO las guardes en el repositorio.
import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = publicKey.export({ format: "jwk" });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${pub.toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey.export({ format: "jwk" }).d}`);
