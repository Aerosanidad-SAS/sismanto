import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  COLUMNA_FDC,
  columnaFdc,
  enCirculacion,
  enCirculacionElDia,
  errorFechaFdc,
  errorMotivoFdc,
  diasEnCirculacionEnRango,
  enCirculacionEl,
  incluirFdcEnSelector,
  mensajeCargaSobreFdc,
  mensajeFueraDeCirculacion,
  ultimoDiaEnCirculacion,
  quitarFueraDeCirculacion,
  soloEnCirculacion,
  soloFueraDeCirculacion,
} from "./vehiculos-circulacion";

/** Constructor de consultas falso: registra las llamadas encadenadas. */
function consultaFalsa() {
  const llamadas: unknown[][] = [];
  const q = {
    llamadas,
    is(columna: string, valor: null) {
      llamadas.push(["is", columna, valor]);
      return q;
    },
    not(columna: string, operador: string, valor: null) {
      llamadas.push(["not", columna, operador, valor]);
      return q;
    },
    or(filtros: string) {
      llamadas.push(["or", filtros]);
      return q;
    },
  };
  return q;
}

test("enCirculacion: sin fecha de salida = en la empresa", () => {
  assert.equal(enCirculacion({ fuera_circulacion_desde: null }), true);
  assert.equal(enCirculacion({}), true);
  assert.equal(enCirculacion(null), true);
  assert.equal(enCirculacion({ fuera_circulacion_desde: "2026-12-01" }), false);
});

test("soloEnCirculacion / soloFueraDeCirculacion filtran por la columna de la 159", () => {
  assert.deepEqual(soloEnCirculacion(consultaFalsa()).llamadas, [["is", COLUMNA_FDC, null]]);
  assert.deepEqual(soloEnCirculacion(consultaFalsa(), "vehicles").llamadas, [["is", "vehicles.fuera_circulacion_desde", null]]);
  assert.deepEqual(soloFueraDeCirculacion(consultaFalsa()).llamadas, [["not", COLUMNA_FDC, "is", null]]);
  assert.equal(columnaFdc(), "fuera_circulacion_desde");
});

test("enCirculacionElDia: el vehículo cuenta los días anteriores a su salida", () => {
  assert.deepEqual(enCirculacionElDia(consultaFalsa(), "2026-12-08").llamadas, [
    ["or", "fuera_circulacion_desde.is.null,fuera_circulacion_desde.gt.2026-12-08"],
  ]);
  // Un día mal formado no se interpola en el filtro de PostgREST.
  assert.throws(() => enCirculacionElDia(consultaFalsa(), "2026-12-08,id.neq.x"));
});

test("quitarFueraDeCirculacion descarta solo las filas de vehículos FDC", () => {
  const filas = [{ vehicle_id: "a" }, { vehicle_id: "b" }, { vehicle_id: null }];
  assert.deepEqual(quitarFueraDeCirculacion(filas, new Set(["a"])), [{ vehicle_id: "b" }, { vehicle_id: null }]);
  assert.equal(quitarFueraDeCirculacion(filas, new Set()), filas);
});

test("errorMotivoFdc: 5 a 500 caracteres, sin contar espacios de los bordes", () => {
  assert.match(errorMotivoFdc("   ab   ") ?? "", /mínimo 5/);
  assert.equal(errorMotivoFdc("Vendido"), null);
  assert.match(errorMotivoFdc("x".repeat(501)) ?? "", /máximo 500/);
});

test("errorFechaFdc: obligatoria y nunca futura", () => {
  assert.match(errorFechaFdc("", "2026-12-08") ?? "", /obligatoria/);
  assert.match(errorFechaFdc("08/12/2026", "2026-12-08") ?? "", /obligatoria/);
  assert.match(errorFechaFdc("2026-12-09", "2026-12-08") ?? "", /futura/);
  assert.equal(errorFechaFdc("2026-12-08", "2026-12-08"), null);
  assert.equal(errorFechaFdc("2024-01-31", "2026-12-08"), null);
});

test("mensajeFueraDeCirculacion nombra la placa", () => {
  assert.match(mensajeFueraDeCirculacion("KOS929"), /KOS929 está fuera de circulación/);
  assert.match(mensajeFueraDeCirculacion(""), /^Ese vehículo/);
});

test("KPIs con rango: un vendido cuenta hasta el día anterior a su salida (Daniel, 12-08)", () => {
  assert.equal(ultimoDiaEnCirculacion(null, "2026-11-01", "2026-11-30"), "2026-11-30");
  assert.equal(ultimoDiaEnCirculacion("2026-11-16", "2026-11-01", "2026-11-30"), "2026-11-15");
  assert.equal(ultimoDiaEnCirculacion("2026-12-05", "2026-11-01", "2026-11-30"), "2026-11-30");
  assert.equal(ultimoDiaEnCirculacion("2026-11-01", "2026-11-01", "2026-11-30"), null);
  assert.equal(diasEnCirculacionEnRango(null, "2026-11-01", "2026-11-30"), 30);
  assert.equal(diasEnCirculacionEnRango("2026-11-16", "2026-11-01", "2026-11-30"), 15);
  assert.equal(diasEnCirculacionEnRango("2026-10-01", "2026-11-01", "2026-11-30"), 0);
  // Cruce de mes y año bisiesto, sin zona horaria de por medio.
  assert.equal(diasEnCirculacionEnRango("2028-03-01", "2028-02-01", "2028-03-31"), 29);
});

test("enCirculacionEl: una fila cuenta si es de antes de la salida", () => {
  assert.equal(enCirculacionEl({ fuera_circulacion_desde: "2026-11-16" }, "2026-11-15"), true);
  assert.equal(enCirculacionEl({ fuera_circulacion_desde: "2026-11-16" }, "2026-11-16"), false);
  assert.equal(enCirculacionEl({ fuera_circulacion_desde: null }, "2030-01-01"), true);
});

test("override de costos: solo el ADMIN puede pedir los FDC en el selector", () => {
  assert.equal(incluirFdcEnSelector("ADMIN", "1"), true);
  assert.equal(incluirFdcEnSelector("MANTENIMIENTO", "1"), false);
  assert.equal(incluirFdcEnSelector("ANALISTA", "1"), false);
  assert.equal(incluirFdcEnSelector("ADMIN", undefined), false);
  assert.equal(incluirFdcEnSelector("ADMIN", ["1"]), false);
  assert.match(mensajeCargaSobreFdc("KOS929"), /KOS929 está fuera de circulación: solo el Administrador/);
});

// Red de seguridad: toda consulta nueva a `vehicles` decide si es operativa (filtra FDC) o histórica (no filtra).
// Si agregas un archivo que lee `vehicles`, usa el helper o añádelo aquí con el motivo.
const SIN_FILTRO_A_PROPOSITO: Record<string, string> = {
  "src/app/api/actions/correccion-km.ts": "lectura por id del ADMIN",
  "src/app/api/actions/vehiculos.ts": "CRUD y ficha por id",
  "src/app/api/actions/centros.ts": "cuenta vehículos para impedir borrar un centro",
  "src/app/api/actions/consumo.ts": "informe de consumo histórico; registrarCombustible usa revisarCargaSobreFdc",
  "src/app/api/actions/cierre-turno.ts": "lectura de km por id",
  "src/app/api/actions/vehiculo-fotos.ts": "fotos de la ficha por id",
  "src/app/api/actions/hoja-de-vida.ts": "importación de hoja de vida por placa",
  "src/app/(dashboard)/combustible/page.tsx": "informe de consumo histórico (filtro, no registra)",
  "src/app/(dashboard)/vehiculos/[id]/page.tsx": "ficha por id (muestra el aviso FDC)",
  "src/app/(dashboard)/mantenimientos/page.tsx": "historial de mantenimientos",
  "src/lib/vehiculo-centro.ts": "centro de un vehículo por id",
  "src/lib/servicios-centro-servidor.ts": "centro de un vehículo por id",
  "src/lib/preoperacional-hallazgos.ts": "lectura por id dentro de un preop ya validado",
  "src/lib/kilometraje-servidor.ts": "km por id",
  "src/lib/notifications/alerta-no-apto.ts": "datos del vehículo de una alerta ya emitida",
};

function archivosTs(dir: string): string[] {
  const out: string[] = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) out.push(...archivosTs(ruta));
    else if (/\.tsx?$/.test(nombre) && !nombre.endsWith(".test.ts")) out.push(ruta.split("\\").join("/"));
  }
  return out;
}

test("cada archivo que lee `vehicles` filtra FDC o está en la lista de históricos con su motivo", () => {
  const usaHelper = /soloEnCirculacion|soloFueraDeCirculacion|enCirculacionElDia|errorSiFueraDeCirculacion|idsFueraDeCirculacion|revisarCargaSobreFdc|enCirculacion\(/;
  const leeVehicles = /from\(\s*["']vehicles["']\s*\)/;
  const archivos = archivosTs("src");
  assert.ok(archivos.length > 100, "no se encontraron archivos: ¿se corre desde la raíz del repo?");
  const sinDecidir = archivos.filter(
    (f) => f !== "src/lib/vehiculos-circulacion.ts" && leeVehicles.test(readFileSync(f, "utf8")) && !usaHelper.test(readFileSync(f, "utf8")) && !(f in SIN_FILTRO_A_PROPOSITO)
  );
  assert.deepEqual(sinDecidir, [], `Filtra FDC con soloEnCirculacion o justifica en SIN_FILTRO_A_PROPOSITO: ${sinDecidir.join(", ")}`);
  const sobran = Object.keys(SIN_FILTRO_A_PROPOSITO).filter((f) => !archivos.includes(f));
  assert.deepEqual(sobran, [], `Quita de SIN_FILTRO_A_PROPOSITO los archivos que ya no existen: ${sobran.join(", ")}`);
});
