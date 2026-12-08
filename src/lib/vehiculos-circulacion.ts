// Vehículos fuera de circulación (FDC, migración 159): vendidos o retirados de la empresa.
//
// Regla (Daniel, 2026-12-08): su historial se conserva, pero no aparecen en ninguna vista operativa (listas,
// selectores, preoperacional, programación, sala de control, plan preventivo, alertas, KPIs de flota).
// Toda consulta operativa a `vehicles` pasa por `soloEnCirculacion`; lo que viene de otra tabla o vista con
// `vehicle_id` (p. ej. vehicle_maintenance_alerts) se filtra con `idsFueraDeCirculacion` + `quitarFueraDeCirculacion`.
// Historial e informes por id NO se filtran. KPIs con rango de fechas (Daniel, 12-08): un vendido cuenta hasta el día
// anterior a su salida (`enCirculacionElDia(q, desde)` + `ultimoDiaEnCirculacion`).

import { diasDelRango, sumarDias } from "./fechas";

export const COLUMNA_FDC = "fuera_circulacion_desde" as const;

export const MOTIVO_FDC_MIN = 5;
export const MOTIVO_FDC_MAX = 500;

export type ConCirculacion = { fuera_circulacion_desde?: string | null };

/** true si el vehículo sigue en la empresa. Una fila sin la columna (select parcial) se toma como en circulación. */
export function enCirculacion(v: ConCirculacion | null | undefined): boolean {
  return !v?.fuera_circulacion_desde;
}

/**
 * Filtro de consulta: solo vehículos en circulación. Úsalo en toda lista o selector operativo de `vehicles`.
 * `relacion`: para filtrar otra tabla por su vehículo embebido con `!inner` (p. ej. `vehicles!inner(placa)` → "vehicles").
 */
export function soloEnCirculacion<Q extends { is(columna: string, valor: null): Q }>(consulta: Q, relacion?: string): Q {
  return consulta.is(columnaFdc(relacion), null);
}

/**
 * Filtro de consulta para vistas por día (programación de un día pasado): el vehículo estaba en circulación ese día
 * si no es FDC o salió después. `dia` en YYYY-MM-DD.
 */
export function enCirculacionElDia<Q extends { or(filtros: string): Q }>(consulta: Q, dia: string): Q {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error(`Día inválido: ${dia}`);
  return consulta.or(`${COLUMNA_FDC}.is.null,${COLUMNA_FDC}.gt.${dia}`);
}

/** Último día del rango [desde, hasta] en que el vehículo estuvo en la empresa, o null si salió antes de `desde`. */
export function ultimoDiaEnCirculacion(fueraDesde: string | null | undefined, desde: string, hasta: string): string | null {
  if (!fueraDesde) return hasta;
  if (fueraDesde <= desde) return null;
  const anterior = sumarDias(fueraDesde, -1);
  return anterior < hasta ? anterior : hasta;
}

/** Días del rango [desde, hasta] en que el vehículo estuvo en la empresa (0 si ya había salido). */
export function diasEnCirculacionEnRango(fueraDesde: string | null | undefined, desde: string, hasta: string): number {
  const fin = ultimoDiaEnCirculacion(fueraDesde, desde, hasta);
  return fin === null ? 0 : diasDelRango(desde, fin);
}

/** ¿El vehículo estaba en la empresa ese día? (para filas con fecha: novedades, tanqueos, preoperacionales). */
export function enCirculacionEl(v: ConCirculacion | null | undefined, dia: string): boolean {
  return !v?.fuera_circulacion_desde || dia < v.fuera_circulacion_desde;
}

export function columnaFdc(relacion?: string): string {
  return relacion ? `${relacion}.${COLUMNA_FDC}` : COLUMNA_FDC;
}

/** Filtro de consulta inverso, para la vista "Fuera de circulación" de /vehiculos. */
export function soloFueraDeCirculacion<Q extends { not(columna: string, operador: string, valor: null): Q }>(consulta: Q): Q {
  return consulta.not(COLUMNA_FDC, "is", null);
}

/** Quita de `filas` las que apuntan a un vehículo FDC (para vistas y tablas con `vehicle_id`). */
export function quitarFueraDeCirculacion<T extends { vehicle_id?: string | null }>(filas: T[], fdc: ReadonlySet<string>): T[] {
  if (fdc.size === 0) return filas;
  return filas.filter((f) => !f.vehicle_id || !fdc.has(f.vehicle_id));
}

type ClienteMinimo = {
  from(tabla: "vehicles"): {
    select(columnas: string): { not(columna: string, operador: string, valor: null): PromiseLike<{ data: unknown; error: { message: string } | null }> };
  };
};

/**
 * Ids de los vehículos FDC visibles para quien consulta. Si la lectura falla devuelve el error en vez de un conjunto
 * vacío: un vacío silencioso volvería a mostrar los vendidos.
 */
export async function idsFueraDeCirculacion(supabase: unknown): Promise<{ ids: Set<string>; error: string | null }> {
  const { data, error } = await (supabase as ClienteMinimo).from("vehicles").select("id").not(COLUMNA_FDC, "is", null);
  if (error) return { ids: new Set(), error: error.message };
  return { ids: new Set(((data ?? []) as { id: string }[]).map((v) => v.id)), error: null };
}

/** Validación del formulario de ADMIN (la base de datos repite las mismas reglas). */
export function errorMotivoFdc(motivo: string): string | null {
  const m = motivo.trim();
  if (m.length < MOTIVO_FDC_MIN) return `Escribe el motivo (mínimo ${MOTIVO_FDC_MIN} caracteres).`;
  if (m.length > MOTIVO_FDC_MAX) return `El motivo admite máximo ${MOTIVO_FDC_MAX} caracteres.`;
  return null;
}

/** La fecha de salida es un día pasado o de hoy (Bogotá), nunca futuro. `hoy` y `fecha` en YYYY-MM-DD. */
export function errorFechaFdc(fecha: string, hoy: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return "La fecha de salida es obligatoria.";
  if (fecha > hoy) return "La fecha de salida no puede ser futura: marca el vehículo el día que sale.";
  return null;
}

type ClienteLectura = {
  from(tabla: "vehicles"): {
    select(columnas: string): {
      eq(columna: string, valor: string): { maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }> };
    };
  };
};

/**
 * Mensaje de error si el vehículo está fuera de circulación, o null si sigue en la empresa (o no se ve: de eso se
 * encarga quien llama). Para las acciones que crean algo operativo sobre un vehículo; la base de datos lo repite
 * (triggers de la 159), esto solo da un mensaje claro antes de intentarlo.
 */
export async function errorSiFueraDeCirculacion(supabase: unknown, vehicleId: string): Promise<string | null> {
  const { data } = await (supabase as ClienteLectura)
    .from("vehicles")
    .select(`placa, ${COLUMNA_FDC}`)
    .eq("id", vehicleId)
    .maybeSingle();
  const v = data as { placa?: string; fuera_circulacion_desde?: string | null } | null;
  return v && !enCirculacion(v) ? mensajeFueraDeCirculacion(v.placa ?? "") : null;
}

export function mensajeFueraDeCirculacion(placa: string): string {
  return `${placa ? `El vehículo ${placa}` : "Ese vehículo"} está fuera de circulación (ya no está en la empresa): elige otro.`;
}

/**
 * Costos (mantenimiento, facturas, combustible) sobre un vehículo FDC (Daniel, 12-08): solo el ADMIN, como override
 * explícito (botón «Incluir fuera de circulación» en el formulario). Devuelve el error para cualquier otro rol, o
 * `override: true` si es el ADMIN cargando sobre un FDC (quien llama lo deja en la auditoría). La base de datos repite
 * la regla (trg_*_fdc_solo_admin), salvo para la clave de servicio.
 */
export async function revisarCargaSobreFdc(
  supabase: unknown,
  vehicleId: string,
  rol: string | null | undefined
): Promise<{ error: string } | { override: boolean; placa: string | null }> {
  const { data } = await (supabase as ClienteLectura)
    .from("vehicles")
    .select(`placa, ${COLUMNA_FDC}`)
    .eq("id", vehicleId)
    .maybeSingle();
  const v = data as { placa?: string; fuera_circulacion_desde?: string | null } | null;
  if (!v || enCirculacion(v)) return { override: false, placa: v?.placa ?? null };
  if (rol === "ADMIN") return { override: true, placa: v.placa ?? null };
  return { error: mensajeCargaSobreFdc(v.placa ?? "") };
}

export function mensajeCargaSobreFdc(placa: string): string {
  return `${placa ? `El vehículo ${placa}` : "Ese vehículo"} está fuera de circulación: solo el Administrador puede cargarle registros.`;
}

/** Selectores de los formularios de costos: el ADMIN puede pedir que se incluyan los FDC (`?fdc=1`). */
export function incluirFdcEnSelector(rol: string | null | undefined, parametro: string | string[] | undefined): boolean {
  return rol === "ADMIN" && parametro === "1";
}
