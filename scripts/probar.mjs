/**
 * Corre todas las pruebas en este computador y resume el resultado. Solo lectura sobre la base.
 *
 * Uso: npm run probar            (claves en .env.local y .env.e2e.local de esta carpeta)
 *      ENV_DIR=C:\dev\sismanto npm run probar   (claves en otra carpeta, p. ej. desde un worktree)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dir = process.env.ENV_DIR ?? process.cwd();
for (const archivo of [".env.local", ".env.e2e.local"]) {
  const ruta = path.join(dir, archivo);
  if (fs.existsSync(ruta)) process.loadEnvFile(ruta);
  else console.warn(`⚠ Falta ${ruta}: lo que dependa de él fallará o se omitirá.`);
}

const pasos = [
  ["Unitarias", "npm test"],
  ["Permisos por rol", "npm run check:aislamiento"],
  ["Pantallas (solo lectura)", "npm run e2e:smoke"],
];

// Un paso que falla no detiene los demás: el resumen debe mostrar todo.
const resumen = pasos.map(([nombre, comando]) => {
  console.log(`\n=== ${nombre} ===`);
  const { status } = spawnSync(comando, { stdio: "inherit", shell: true });
  return [nombre, status === 0];
});

console.log("\n=== Resumen ===");
for (const [nombre, ok] of resumen) console.log(`${ok ? "✔" : "❌"} ${nombre}`);
process.exit(resumen.every(([, ok]) => ok) ? 0 : 1);
