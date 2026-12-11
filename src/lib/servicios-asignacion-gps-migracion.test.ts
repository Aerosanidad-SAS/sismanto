import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// La migración 161 no se puede probar contra Postgres en CI: esto vigila en el texto lo que protege los datos (#338).
const sql = readFileSync("scripts/migrations/161_servicios_asignacion_y_marcas_gps.sql", "utf8")
  .split(/\r?\n/)
  .filter((l) => !l.trimStart().startsWith("--"))
  .join("\n");

const COLUMNAS_GPS = [
  "gps_inicio_desplazamiento_at",
  "gps_llegada_origen_at",
  "gps_salida_origen_at",
  "gps_llegada_destino_at",
];

describe("migración 161: asignación y marcas del GPS", () => {
  it("solo agrega columnas nullable, sin valor por defecto (no reescribe las ~41.500 filas)", () => {
    for (const c of ["asignado_at", ...COLUMNAS_GPS]) {
      assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS ${c} TIMESTAMPTZ;`));
    }
    assert.doesNotMatch(sql, /\b(DROP (TABLE|COLUMN)|ALTER COLUMN|UPDATE medical_services|DELETE FROM)\b/i);
    assert.doesNotMatch(sql, /ADD COLUMN[^;]*\b(DEFAULT|NOT NULL)\b/i);
  });

  it("un trigger fija asignado_at al insertar y al cambiar vehículo u OVEM", () => {
    assert.match(sql, /CREATE OR REPLACE TRIGGER trg_medical_services_asignado_at\s+BEFORE INSERT OR UPDATE ON medical_services/);
    assert.match(sql, /NEW\.vehicle_id IS DISTINCT FROM OLD\.vehicle_id OR NEW\.ovem_user_id IS DISTINCT FROM OLD\.ovem_user_id/);
    assert.match(sql, /NEW\.asignado_at := OLD\.asignado_at/);
  });

  it("no sella los servicios FINALIZADO", () => {
    assert.match(sql, /NEW\.etapa IS DISTINCT FROM 'FINALIZADO'/);
  });

  it("las marcas gps_* quedan en solo lectura para toda sesión de usuario", () => {
    assert.match(sql, /CREATE OR REPLACE TRIGGER trg_medical_services_gps_solo_servicio\s+BEFORE INSERT OR UPDATE ON medical_services/);
    assert.match(sql, /IF auth\.uid\(\) IS NULL THEN\s+RETURN NEW;/);
    for (const c of COLUMNAS_GPS) {
      assert.match(sql, new RegExp(`NEW\\.${c} := NULL;`));
      assert.match(sql, new RegExp(`NEW\\.${c} := OLD\\.${c};`));
    }
  });

  it("no toca las columnas que marca el OVEM", () => {
    for (const c of ["fecha_hora_inicio_desplazamiento", "fecha_hora_llegada_origen", "fecha_hora_salida_origen", "fecha_hora_llegada_destino"]) {
      assert.doesNotMatch(sql, new RegExp(`NEW\\.${c}\\b`));
    }
  });
});
