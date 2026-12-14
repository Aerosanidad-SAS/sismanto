import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Migración condicional (decisión D-W1): identidad de origen del historial de campañas.
const sql = () =>
  readFileSync("scripts/migrations/153_campanas_sisres_id.sql", "utf8")
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

describe("migración 153: sisres_id en campañas y destinatarios", () => {
  it("agrega las dos columnas únicas e idempotentes", () => {
    assert.match(sql(), /ALTER TABLE wa_campaigns ADD COLUMN IF NOT EXISTS sisres_id INTEGER UNIQUE;/);
    assert.match(sql(), /ALTER TABLE wa_campaign_recipients ADD COLUMN IF NOT EXISTS sisres_id INTEGER UNIQUE;/);
  });

  it("es solo aditiva", () => {
    assert.doesNotMatch(sql(), /\b(DROP|DELETE|UPDATE|INSERT|TRUNCATE|GRANT|REVOKE|POLICY|TRIGGER|ALTER COLUMN)\b/i);
  });

  it("los tipos conocen las columnas", () => {
    const tipos = readFileSync("src/lib/supabase/database.types.ts", "utf8");
    for (const tabla of ["wa_campaigns", "wa_campaign_recipients"]) {
      const inicio = tipos.indexOf(`      ${tabla}: {`);
      assert.equal(tipos.slice(inicio, tipos.indexOf("Relationships", inicio)).match(/sisres_id\??: number \| null/g)?.length, 3, tabla);
    }
  });
});
