import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Las migraciones 150 y 151 (datos de SISRES, sin condición) no se pueden probar contra Postgres en CI: esto vigila en
// el texto que sean solo aditivas e idempotentes y que los tipos las conozcan.
const sql = (archivo: string) =>
  readFileSync(`scripts/migrations/${archivo}`, "utf8")
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
const SOLO_ADITIVA = /\b(DROP|DELETE|UPDATE|INSERT|TRUNCATE|GRANT|REVOKE|POLICY|TRIGGER|ALTER COLUMN)\b/i;
const tipos = () => readFileSync("src/lib/supabase/database.types.ts", "utf8");

describe("migración 150: registro profesional del usuario", () => {
  const m = () => sql("150_user_profile_extra_registro.sql");

  it("agrega la columna del mismo tamaño que en SISRES, idempotente y solo aditiva", () => {
    assert.match(m(), /ALTER TABLE public\.user_profile_extra ADD COLUMN IF NOT EXISTS registro_profesional VARCHAR\(15\);/);
    assert.doesNotMatch(m(), SOLO_ADITIVA);
  });
});

describe("migración 151: evidencia de mantenimiento biomédico", () => {
  const m = () => sql("151_biomedical_maintenance_evidencia.sql");

  it("agrega la ruta y un índice único parcial, ambos idempotentes", () => {
    assert.match(m(), /ADD COLUMN IF NOT EXISTS evidencia_ruta TEXT;/);
    assert.match(m(), /CREATE UNIQUE INDEX IF NOT EXISTS uq_biomedical_maintenance_evidencia_ruta[\s\S]*WHERE evidencia_ruta IS NOT NULL;/);
    assert.doesNotMatch(m(), SOLO_ADITIVA);
  });

  it("no crea ni cambia buckets: usa el privado de la 099", () => {
    assert.doesNotMatch(m(), /storage\./);
  });

  it("los tipos conocen la columna", () => {
    assert.equal(tipos().match(/evidencia_ruta\??: string \| null/g)?.length, 3);
  });
});
