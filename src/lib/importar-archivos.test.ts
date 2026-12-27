import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";
import { filaProveedorImportSchema, filaVehiculoImportSchema } from "./validations";

describe("importar archivos", () => {
  it("una fila sin columnas obligatorias da los mensajes en español, no los de la librería", () => {
    for (const [esquema, esperado] of [
      [filaProveedorImportSchema, "Nombre debe tener al menos 3 caracteres"],
      [filaVehiculoImportSchema, "Placa debe tener entre 5 y 10 caracteres"],
    ] as const) {
      const r = esquema.safeParse({});
      assert.equal(r.success, false);
      const mensajes = r.error!.issues.map((i) => i.message);
      assert.ok(mensajes.includes(esperado), mensajes.join(" | "));
      assert.ok(!mensajes.some((m) => m.startsWith("Invalid")), mensajes.join(" | "));
    }
  });

  // xlsx 0.18.5 leía 2026-12-27 como 2026-12-26 en la hora de Colombia.
  it("la fecha de un CSV no se corre un día en ninguna zona horaria", () => {
    const libro = XLSX.read("fecha\n2026-12-27", { type: "string", cellDates: true });
    const filas = XLSX.utils.sheet_to_json<{ fecha: string }>(libro.Sheets[libro.SheetNames[0]], { raw: false, dateNF: "yyyy-mm-dd" });
    assert.equal(filas[0].fecha, "2026-12-27");
  });
});
