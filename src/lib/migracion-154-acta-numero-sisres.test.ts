import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Migración condicional (decisión D-F3): conservar el número de orden impreso en las actas de SISRES.
const sql = () =>
  readFileSync("scripts/migrations/154_acta_entrega_numero_orden_sisres.sql", "utf8")
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

describe("migración 154: número de orden original del acta", () => {
  it("agrega la columna, idempotente y solo aditiva", () => {
    assert.match(sql(), /ALTER TABLE ti_acta_entrega ADD COLUMN IF NOT EXISTS numero_orden_sisres VARCHAR\(20\);/);
    assert.doesNotMatch(sql(), /\b(DROP|DELETE|UPDATE|INSERT|TRUNCATE|GRANT|REVOKE|POLICY|TRIGGER|ALTER COLUMN)\b/i);
  });

  it("no toca el consecutivo propio de SISMANTO", () => {
    assert.doesNotMatch(sql(), /\bnumero_orden\b(?!_sisres)/);
  });

  it("los tipos conocen la columna", () => {
    assert.match(readFileSync("src/lib/supabase/database.types.ts", "utf8"), /numero_orden_sisres: string \| null/);
  });
});
