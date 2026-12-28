// Registro de mantenimiento que cumple el plan preventivo (migración 173): qué trabajos ofrecer, cuándo exigir km y
// cómo se ve la aprobación. Lógica pura: la usan el formulario, el historial y sus pruebas.
import { restante, urgencia, porDias, type Urgencia } from "@/lib/proximos-mantenimientos";
import type { MaintenanceAlert, MaintenancePlanItem } from "@/types";

export type EstadoTrabajo = Urgencia | "SIN_REGISTRO";

export interface TrabajoRegistro {
  plan_item_id: number;
  descripcion: string;
  intervalo_km: number;
  intervalo_dias: number;
  estado: EstadoTrabajo;
  /** «Pasado por 300 km», «Faltan 12 días», «Nunca registrado». */
  detalle: string;
}

const ORDEN: Record<EstadoTrabajo, number> = { VENCIDO: 0, URGENTE: 1, PROXIMO: 2, SIN_REGISTRO: 3, AL_DIA: 4 };

function detalleDe(a: MaintenanceAlert | undefined): string {
  if (!a) return "Nunca registrado";
  const falta = restante(a);
  if (falta == null) return "Sin lectura de km";
  const n = `${Math.abs(falta).toLocaleString("es-CO")} ${porDias(a) ? "días" : "km"}`;
  return falta < 0 ? `Pasado por ${n}` : `Faltan ${n}`;
}

/** Trabajos del plan del vehículo con su estado; lo que pide atención (vencido, urgente, próximo, sin registro) arriba. */
export function trabajosParaRegistro(items: MaintenancePlanItem[], alertas: MaintenanceAlert[]): TrabajoRegistro[] {
  const porItem = new Map(alertas.map((a) => [a.plan_item_id, a]));
  return items
    .map((i) => {
      const a = porItem.get(i.id);
      return {
        plan_item_id: i.id,
        descripcion: i.descripcion,
        intervalo_km: i.intervalo_km,
        intervalo_dias: i.intervalo_dias,
        estado: a ? urgencia(a) : ("SIN_REGISTRO" as const),
        detalle: detalleDe(a),
      };
    })
    .sort((x, y) => ORDEN[x.estado] - ORDEN[y.estado] || x.descripcion.localeCompare(y.descripcion, "es"));
}

/** Lo que el formulario muestra abierto; lo «al día» va plegado. */
export const pideAtencion = (t: Pick<TrabajoRegistro, "estado">) => t.estado !== "AL_DIA";

/** Si algún trabajo marcado va por km, el kilometraje es obligatorio (sin él nunca volvería a avisar). */
export function exigeKm(trabajos: Pick<TrabajoRegistro, "plan_item_id" | "intervalo_km">[], marcados: number[]): boolean {
  return trabajos.some((t) => t.intervalo_km > 0 && marcados.includes(t.plan_item_id));
}

/** De la URL solo quedan los que son del plan de este vehículo. */
export const marcadosValidos = (trabajos: Pick<TrabajoRegistro, "plan_item_id">[], ids: number[]) =>
  ids.filter((id) => trabajos.some((t) => t.plan_item_id === id));

export type EstadoAprobacion = "PENDIENTE" | "APROBADO" | "RECHAZADO";

export const ETIQUETA_APROBACION: Record<EstadoAprobacion, string> = {
  PENDIENTE: "Pendiente de aprobación",
  APROBADO: "Aprobado",
  RECHAZADO: "Rechazado",
};

/** «Sin factura»: ni número, ni factura procesada, ni soporte (spec §4). Derivado: no hay columna. */
export const sinFactura = (r: { numero_factura?: string | null; invoice_job_id?: string | null; soporte_path?: string | null }) =>
  !r.numero_factura?.trim() && !r.invoice_job_id && !r.soporte_path;

/** Motivo de rechazo: lo mismo que exige la base (mr_motivo_rechazo_check). */
export const errorMotivoRechazo = (motivo: string) =>
  motivo.trim().length >= 5 ? null : "Escribe por qué lo rechazas (al menos 5 caracteres).";
