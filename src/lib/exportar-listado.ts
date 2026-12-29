// Exportación a Excel de los listados (paridad con los permisos `act_exportar_*` de SISRES). Puro, para probarlo:
// la sesión y la bitácora las conecta `exportar-listado-servidor.ts`.
import { celdaExcelSegura } from "@/lib/servicios-lista";

/**
 * Permiso que exporta cada listado (paridad con `act_exportar_*` de SISRES, sembrado solo en ADMIN por la 172). El botón
 * y la acción del servidor leen este mapa y cada listado sigue exigiendo poder verlo (RLS). `null` = aún sin exportación:
 * al construirla, crea su permiso en `scripts/permisos/interfaz-172.json`.
 */
export const PERMISO_EXPORTAR = {
  clientes: "clientes.especial.exportar_clientes",
  proveedores: "pacientes.especial.exportar_prestadores",
  aerolineas: "captacion.especial.exportar_aerolineas",
  aeropuertos: "captacion.especial.exportar_aeropuertos",
  vehiculos: "vehiculos.especial.exportar_vehiculos",
  usuarios: null,
  "mis-tickets": null,
  tickets: null,
  valoraciones: null,
  captaciones: null,
  bitacora: null,
} as const satisfies Record<string, string | null>;

export type Listado = keyof typeof PERMISO_EXPORTAR;

/** Módulo con el que cada exportación queda en la bitácora. */
export const ENTIDAD_DE_LISTADO: Record<Listado, string> = {
  clientes: "clientes",
  proveedores: "proveedores",
  aerolineas: "valoraciones",
  aeropuertos: "valoraciones",
  vehiculos: "vehiculos",
  usuarios: "usuarios",
  "mis-tickets": "tickets",
  tickets: "tickets",
  valoraciones: "valoraciones",
  captaciones: "captacion",
  bitacora: "bitacora",
};

export function puedeExportar(permisos: readonly string[], listado: Listado): boolean {
  const codigo: string | null = PERMISO_EXPORTAR[listado];
  return codigo !== null && permisos.includes(codigo);
}

/**
 * Topes por archivo. Las filas viajan en la respuesta de una acción de servidor y Vercel la limita a 4,5 MB: se corta
 * por número de filas y por tamaño (textos largos), y entonces hay que aplicar filtros.
 */
export const EXPORT_LISTADO_MAX_FILAS = 10_000;
export const EXPORT_LISTADO_MAX_CARACTERES = 3_000_000;
/** Máximo de caracteres de una celda de Excel. */
const MAX_CARACTERES_CELDA = 32_767;
/** PostgREST devuelve como máximo 1000 filas por consulta. */
const LOTE = 1000;

export interface ColumnaExport<F> {
  titulo: string;
  valor: (fila: F) => unknown;
}

export type Matriz = (string | number)[][];

function celda(valor: unknown): string | number {
  const v = celdaExcelSegura(valor);
  return typeof v === "string" && v.length > MAX_CARACTERES_CELDA ? v.slice(0, MAX_CARACTERES_CELDA) : v;
}

/** Encabezados + filas, con las celdas que Excel leería como fórmula neutralizadas. */
export function armarMatriz<F>(columnas: readonly ColumnaExport<F>[], filas: readonly F[]): Matriz {
  return [columnas.map((c) => c.titulo), ...filas.map((f) => columnas.map((c) => celda(c.valor(f))))];
}

/** Deja las primeras filas que caben en el tope de tamaño (el encabezado siempre va). */
function recortarPorTamano(matriz: Matriz): Matriz {
  let total = 0;
  const corte = matriz.findIndex((fila, i) => {
    total += JSON.stringify(fila).length + 1;
    return i > 0 && total > EXPORT_LISTADO_MAX_CARACTERES;
  });
  return corte === -1 ? matriz : matriz.slice(0, corte);
}

export interface Lectura<F> {
  filas: F[];
  truncado: boolean;
}

/** Lee por lotes hasta `max` filas; pide una de más para saber si quedó algo por fuera. Lanza si la base da error. */
export async function leerPorLotes<F>(
  consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>,
  max: number = EXPORT_LISTADO_MAX_FILAS
): Promise<Lectura<F>> {
  const filas: F[] = [];
  for (let desde = 0; desde <= max; desde += LOTE) {
    const { data, error } = await consulta(desde, desde + LOTE - 1);
    if (error) throw new Error(`Error de lectura ${error.code ?? ""}`.trim());
    const lote = (data ?? []) as F[];
    filas.push(...lote);
    if (lote.length < LOTE) break;
  }
  return { filas: filas.slice(0, max), truncado: filas.length > max };
}

export type ResultadoExportacion =
  | { error: string }
  | { listado: Listado; archivo: string; matriz: Matriz; filas: number; truncado: boolean };

export interface DependenciasExportacion {
  /** Permisos de quien exporta (`mis_permisos()`), nunca un parámetro del cliente. */
  permisos: readonly string[];
  /** Deja la fila EXPORTAR en la bitácora: solo el conteo, nunca el contenido ni lo que se buscó. */
  auditar: (listado: Listado, detalle: string) => Promise<void>;
}

/** Comprueba el permiso, lee, aplica el tope, arma la hoja y deja constancia. `leer` solo se llama si tiene el permiso. */
export async function exportarCon<F>(
  deps: DependenciasExportacion,
  listado: Listado,
  columnas: readonly ColumnaExport<F>[],
  leer: () => Promise<Lectura<F>>
): Promise<ResultadoExportacion> {
  if (!puedeExportar(deps.permisos, listado)) return { error: "Sin permisos" };
  let lectura: Lectura<F>;
  try {
    lectura = await leer();
  } catch (e) {
    // El mensaje de `leerPorLotes` solo lleva el código del error: nada de filas ni de filtros en el registro.
    console.error(`[exportar] ${listado}:`, e instanceof Error ? e.message : "error");
    return { error: "No se pudo exportar. Intenta de nuevo." };
  }
  const matriz = recortarPorTamano(armarMatriz(columnas, lectura.filas.slice(0, EXPORT_LISTADO_MAX_FILAS)));
  const filas = matriz.length - 1;
  const truncado = lectura.truncado || lectura.filas.length > filas;
  await deps.auditar(listado, `Exportación de ${listado} (${filas} filas${truncado ? ", truncada" : ""})`);
  return { listado, archivo: listado, matriz, filas, truncado };
}
