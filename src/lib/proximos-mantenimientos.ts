// Tablero y avisos de «próximos mantenimientos»: lógica pura sobre las filas de la vista vehicle_maintenance_alerts.
// Los umbrales (500/200 km, 30/15 días) viven en cada ítem del plan; la vista los traduce a NARANJA/ROJA.
import type { MaintenanceAlert } from "@/types";

export type Urgencia = "VENCIDO" | "URGENTE" | "PROXIMO" | "AL_DIA";

const ORDEN: Record<Urgencia, number> = { VENCIDO: 0, URGENTE: 1, PROXIMO: 2, AL_DIA: 3 };

type Fila = Pick<MaintenanceAlert, "intervalo_km" | "intervalo_dias" | "km_restantes" | "dias_restantes" | "nivel_alerta">;

/** Si el ítem va por km y por tiempo, manda el que tenga consumida una mayor parte de su intervalo. */
export const porDias = (f: Omit<Fila, "nivel_alerta">): boolean =>
  f.intervalo_dias > 0 &&
  (f.intervalo_km <= 0 || f.km_restantes == null || f.dias_restantes! / f.intervalo_dias < f.km_restantes / f.intervalo_km);

/** Lo que falta en la unidad que manda; null si no se puede calcular (vehículo sin lectura de km). */
export const restante = (f: Fila): number | null => (porDias(f) ? f.dias_restantes : f.km_restantes);

/** ROJA incluye lo que ya se pasó y lo que está por pasarse: aquí se separan. */
export function urgencia(f: Fila): Urgencia {
  const falta = restante(f);
  if (falta != null && falta < 0) return "VENCIDO";
  if (f.nivel_alerta === "ROJA") return "URGENTE";
  if (f.nivel_alerta === "NARANJA") return "PROXIMO";
  return "AL_DIA";
}

type FilaTiempo = Omit<Fila, "nivel_alerta"> & Partial<Pick<Fila, "nivel_alerta">>;

/**
 * Días que faltan, pasando los km a días con el promedio diario del vehículo (Daniel, 2026-12-09: una sola lista de
 * menor a mayor tiempo). Si el ítem va por km y por tiempo, el que llegue primero. Null si no se puede estimar.
 */
export function diasEstimados(f: FilaTiempo, kmPorDia: number | null | undefined): number | null {
  const opciones: number[] = [];
  if (f.intervalo_dias > 0 && f.dias_restantes != null) opciones.push(f.dias_restantes);
  if (f.intervalo_km > 0 && f.km_restantes != null && kmPorDia && kmPorDia > 0) opciones.push(Math.round(f.km_restantes / kmPorDia));
  return opciones.length ? Math.min(...opciones) : null;
}

/** Clave de orden por tiempo: sin estimación, lo vencido va arriba y lo demás al final. */
function claveTiempo(f: Fila, kmPorDia: number | null | undefined): number {
  return diasEstimados(f, kmPorDia) ?? (urgencia(f) === "VENCIDO" ? -1 : Number.MAX_SAFE_INTEGER);
}

/** Ventana para sugerir juntar ítems en una sola parada: lo que vence hasta 15 días después del más próximo. */
export const VENTANA_JUNTAR_DIAS = 15;

/**
 * Ítems que conviene hacer en la misma intervención para bajar el tiempo de parada: el más próximo (si ya está en
 * aviso) y los que vencen hasta VENTANA_JUNTAR_DIAS después. Vacío si no hay al menos dos.
 */
export function paraJuntar<T extends Fila>(items: T[], kmPorDia: number | null | undefined): T[] {
  const conDias = items.map((f) => ({ f, d: claveTiempo(f, kmPorDia) })).sort((a, b) => a.d - b.d);
  const primero = conDias[0];
  if (!primero || urgencia(primero.f) === "AL_DIA" || primero.d === Number.MAX_SAFE_INTEGER) return [];
  const limite = Math.max(primero.d, 0) + VENTANA_JUNTAR_DIAS;
  const grupo = conDias.filter((x) => x.d <= limite).map((x) => x.f);
  return grupo.length >= 2 ? grupo : [];
}

export function compararUrgencia(a: Fila, b: Fila): number {
  return (
    ORDEN[urgencia(a)] - ORDEN[urgencia(b)] ||
    // Dentro del mismo nivel: primero km, luego días (no son comparables entre sí), y lo que menos falta arriba.
    Number(porDias(a)) - Number(porDias(b)) ||
    (restante(a) ?? Number.MAX_SAFE_INTEGER) - (restante(b) ?? Number.MAX_SAFE_INTEGER)
  );
}

export interface VehiculoBase {
  id: string;
  placa: string;
  km_actual: number | null;
  centro_operativo: string | null;
}

export interface VehiculoConProximos extends VehiculoBase {
  items: MaintenanceAlert[];
  /** Promedio de km por día de los últimos 120 días; null si no hay lecturas suficientes. */
  kmPorDia?: number | null;
  vencidos: number;
  urgentes: number;
  proximos: number;
}

/** «1 vencido», «3 vencidos». */
export const contar = (n: number, singular: string) => `${n} ${singular}${n === 1 ? "" : "s"}`;

/** Un renglón por vehículo (también los que no tienen plan), el más urgente primero. */
export function agruparPorVehiculo(
  vehiculos: VehiculoBase[],
  alertas: MaintenanceAlert[],
  kmPorDia: Record<string, number> = {}
): VehiculoConProximos[] {
  const clave = (x: VehiculoConProximos) => (x.items[0] ? claveTiempo(x.items[0], kmPorDia[x.id]) : Number.POSITIVE_INFINITY);
  return vehiculos
    .map((v) => {
      // De menor a mayor tiempo restante; a igual tiempo, el más urgente.
      const items = alertas
        .filter((a) => a.vehicle_id === v.id)
        .sort((a, b) => claveTiempo(a, kmPorDia[v.id]) - claveTiempo(b, kmPorDia[v.id]) || compararUrgencia(a, b));
      const cuenta = (u: Urgencia) => items.filter((a) => urgencia(a) === u).length;
      return { ...v, items, kmPorDia: kmPorDia[v.id] ?? null, vencidos: cuenta("VENCIDO"), urgentes: cuenta("URGENTE"), proximos: cuenta("PROXIMO") };
    })
    .sort((a, b) => clave(a) - clave(b) || b.vencidos - a.vencidos || a.placa.localeCompare(b.placa));
}

export interface LecturaKm {
  vehicle_id: string;
  fecha: string;
  lectura_kilometraje: number;
}

/** Promedio de km por día por vehículo: (lectura mayor − menor) / días entre ellas. Exige al menos 7 días y avance. */
export function kmPorDiaDeLecturas(lecturas: LecturaKm[]): Record<string, number> {
  const rango = new Map<string, { min: LecturaKm; max: LecturaKm }>();
  for (const l of lecturas) {
    const r = rango.get(l.vehicle_id);
    if (!r) rango.set(l.vehicle_id, { min: l, max: l });
    else {
      if (l.lectura_kilometraje < r.min.lectura_kilometraje) r.min = l;
      if (l.lectura_kilometraje > r.max.lectura_kilometraje) r.max = l;
    }
  }
  const out: Record<string, number> = {};
  for (const [id, { min, max }] of rango) {
    const dias = (Date.parse(max.fecha.slice(0, 10)) - Date.parse(min.fecha.slice(0, 10))) / 86_400_000;
    const km = max.lectura_kilometraje - min.lectura_kilometraje;
    if (dias >= 7 && km > 0) out[id] = km / dias;
  }
  return out;
}

/** Preventivo registrado como factura, candidato a haber cubierto un ítem del plan. */
export interface PreventivoPosterior {
  id_manto: number;
  vehicle_id: string;
  fecha: string;
  kilometraje_actual: number | null;
  descripcion_trabajo: string | null;
  proveedor: string | null;
}

/** Preventivos del vehículo hechos después del último registro de ese ítem (los que pudieron cubrirlo), más reciente primero. */
export function preventivosPosteriores(item: Pick<MaintenanceAlert, "vehicle_id" | "ultimo_mantenimiento">, registros: PreventivoPosterior[]): PreventivoPosterior[] {
  const desde = item.ultimo_mantenimiento ? item.ultimo_mantenimiento.slice(0, 10) : "";
  return registros
    .filter((r) => r.vehicle_id === item.vehicle_id && r.fecha.slice(0, 10) > desde)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}
