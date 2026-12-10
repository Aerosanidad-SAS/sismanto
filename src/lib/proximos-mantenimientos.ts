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
  vencidos: number;
  urgentes: number;
  proximos: number;
}

/** «1 vencido», «3 vencidos». */
export const contar = (n: number, singular: string) => `${n} ${singular}${n === 1 ? "" : "s"}`;

/** Un renglón por vehículo (también los que no tienen plan), el más urgente primero. */
export function agruparPorVehiculo(vehiculos: VehiculoBase[], alertas: MaintenanceAlert[]): VehiculoConProximos[] {
  return vehiculos
    .map((v) => {
      const items = alertas.filter((a) => a.vehicle_id === v.id).sort(compararUrgencia);
      const cuenta = (u: Urgencia) => items.filter((a) => urgencia(a) === u).length;
      return { ...v, items, vencidos: cuenta("VENCIDO"), urgentes: cuenta("URGENTE"), proximos: cuenta("PROXIMO") };
    })
    .sort(
      (a, b) =>
        b.vencidos - a.vencidos || b.urgentes - a.urgentes || b.proximos - a.proximos || a.placa.localeCompare(b.placa)
    );
}
