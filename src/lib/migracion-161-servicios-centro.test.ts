import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// La 161 asigna centro a los servicios históricos desde el vehículo (#341). No se puede correr contra la base en CI, así que
// estas pruebas fijan lo que el issue pide de la migración: aditiva, sin TRG540, sin el ruido de la auditoría, registrada.
const ARCHIVO = "161_servicios_historicos_centro_desde_vehiculo.sql";
const sql = readFileSync(`scripts/migrations/${ARCHIVO}`, "utf8");
// Solo el SQL ejecutable, sin los comentarios `--` (que explican y mencionan DELETE, TRG540, etc.).
const codigo = sql
  .split(/\r?\n/)
  .filter((l) => !l.trimStart().startsWith("--"))
  .join("\n");

describe("migración 161: centro de los servicios históricos desde el vehículo", () => {
  it("toma el centro de vehicles.centro_operativo y solo toca servicios sin centro con vehículo", () => {
    assert.match(codigo, /UPDATE medical_services ms\s+SET operational_center_id = oc\.id/);
    assert.match(codigo, /oc\.codigo = v\.centro_operativo::text/);
    assert.match(codigo, /ms\.vehicle_id = v\.id/);
    assert.match(codigo, /ms\.operational_center_id IS NULL/);
  });

  it("excluye el vehículo TRG540 (pendiente de la fecha del traslado, #347)", () => {
    assert.match(codigo, /upper\(btrim\(v\.placa\)\)\s*<>\s*'TRG540'/);
  });

  it("es aditiva: no borra, no cambia el esquema ni las políticas", () => {
    assert.doesNotMatch(codigo, /\b(DELETE|DROP|TRUNCATE)\b/i);
    assert.doesNotMatch(codigo, /\b(CREATE|ALTER)\s+(POLICY|FUNCTION|COLUMN)\b/i);
    assert.doesNotMatch(codigo, /ALTER TABLE medical_services\s+(ADD|DROP|ALTER)\b/i);
  });

  it("no llena la auditoría de FINALIZADO: desactiva el trigger solo en el mismo bloque y lo reactiva", () => {
    const bloque = codigo.slice(codigo.indexOf("DO $$"));
    const off = bloque.indexOf("DISABLE TRIGGER trg_medical_services_audit_finalizado");
    const upd = bloque.indexOf("UPDATE medical_services");
    const on = bloque.indexOf("ENABLE TRIGGER trg_medical_services_audit_finalizado");
    assert.ok(off >= 0 && upd > off && on > upd, "orden esperado: DISABLE, UPDATE, ENABLE");
    assert.equal(codigo.match(/DISABLE TRIGGER/g)?.length, 1);
    assert.equal(codigo.match(/ENABLE TRIGGER/g)?.length, 1);
    assert.doesNotMatch(codigo, /session_replication_role|DISABLE TRIGGER (ALL|USER)/i);
  });

  it("no reescribe updated_at ni otras columnas", () => {
    assert.doesNotMatch(codigo, /updated_at/i);
    const sets = codigo.match(/\bSET\s+[a-z_]+\s*=/gi) ?? [];
    assert.equal(sets.length, 1, "solo debe asignar operational_center_id");
  });

  it("está registrada en apply-database.ts después de la 160, sin repetirse", () => {
    const registro = readFileSync("scripts/apply-database.ts", "utf8");
    const a = registro.indexOf('"scripts/migrations/160_medico_auxiliar_servicios.sql"');
    const b = registro.indexOf(`"scripts/migrations/${ARCHIVO}"`);
    assert.ok(a >= 0 && b > a, "la 161 debe ir registrada justo después de la 160");
    assert.equal(registro.split(`"scripts/migrations/${ARCHIVO}"`).length - 1, 1);
  });
});
