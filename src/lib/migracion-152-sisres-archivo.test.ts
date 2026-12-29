import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Migración condicional (decisión D-A1). La tabla guarda datos sensibles: RLS, solo lectura de ADMIN y nada de escritura.
const sql = () =>
  readFileSync("scripts/migrations/152_sisres_archivo.sql", "utf8")
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");

describe("migración 152: sisres_archivo", () => {
  it("es idempotente y única por tabla y clave de origen", () => {
    assert.match(sql(), /CREATE TABLE IF NOT EXISTS public\.sisres_archivo/);
    assert.match(sql(), /UNIQUE \(tabla, clave\)/);
    assert.match(sql(), /DROP POLICY IF EXISTS sisres_archivo_select/);
  });

  it("activa RLS, deja leer solo a ADMIN y no permite escribir desde la aplicación", () => {
    assert.match(sql(), /ENABLE ROW LEVEL SECURITY/);
    assert.match(sql(), /REVOKE ALL ON public\.sisres_archivo FROM anon, authenticated;/);
    assert.match(sql(), /REVOKE ALL ON SEQUENCE public\.sisres_archivo_id_seq FROM anon, authenticated;/);
    assert.match(sql(), /PERFORM public\.aplicar_politica_rol_restringido\('sisres_archivo'\);/);
    assert.deepEqual(sql().match(/\bGRANT [^;]+;/gi), ["GRANT SELECT ON public.sisres_archivo TO authenticated;"]);
    assert.equal(sql().match(/CREATE POLICY/g)?.length, 1);
    assert.match(sql(), /FOR SELECT TO authenticated\s+USING \(\(SELECT get_user_role\(\)\) = 'ADMIN'\)/);
  });

  it("no borra ni modifica nada existente", () => {
    assert.doesNotMatch(sql(), /\b(DROP TABLE|DROP COLUMN|DELETE FROM|UPDATE |INSERT INTO|TRUNCATE|ALTER COLUMN)\b/i);
  });

  it("los tipos conocen la tabla", () => {
    assert.match(readFileSync("src/lib/supabase/database.types.ts", "utf8"), / {6}sisres_archivo: \{/);
  });
});
