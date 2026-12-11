import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// La migración 149 no se puede probar contra Postgres en CI: esto vigila en el texto que sea solo aditiva y que dé la
// identidad de origen que permite cargar dos veces el historial de tickets de SISRES sin duplicarlo.
const sql = () =>
  readFileSync("scripts/migrations/149_ticket_historial_sisres_id.sql", "utf8")
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

describe("migración 149: identidad de origen del historial de tickets", () => {
  it("agrega ticket_historial.sisres_id, único e idempotente", () => {
    assert.match(sql(), /ALTER TABLE ticket_historial ADD COLUMN IF NOT EXISTS sisres_id INTEGER UNIQUE;/);
  });

  it("es solo aditiva: no borra, no modifica filas y no toca permisos ni políticas", () => {
    assert.doesNotMatch(sql(), /\b(DROP|DELETE|UPDATE|INSERT|TRUNCATE|GRANT|REVOKE|POLICY|TRIGGER|ALTER COLUMN)\b/i);
  });

  it("los tipos generados conocen la columna", () => {
    const tipos = readFileSync("src/lib/supabase/database.types.ts", "utf8");
    const inicio = tipos.indexOf("      ticket_historial: {");
    const bloque = tipos.slice(inicio, tipos.indexOf("Relationships", inicio));
    assert.equal(bloque.match(/sisres_id\??: number \| null/g)?.length, 3);
  });
});
