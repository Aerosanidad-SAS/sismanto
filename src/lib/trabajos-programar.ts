export interface Decision {
  decision: "HOY" | "APLAZADO";
  fecha: string;
  proveedor: string | null;
  motivo: string | null;
}

export interface Trabajo {
  origen: "NOVEDAD" | "PLAN";
  /** id de la novedad o del ítem del plan */
  id: number;
  vehicleId: string;
  placa: string;
  titulo: string;
  detalle: string;
  /** Afecta la operatividad, es de severidad alta o el plan ya está en rojo: aplazarlo pide confirmación. */
  riesgo: boolean;
  afecta?: boolean;
  /** Días abierta la novedad, o días de vencido el plan: más es antes. */
  antiguedad: number;
  decision?: Decision;
}

/** Vigente hoy: «hoy» solo vale el mismo día; un aplazamiento, hasta su fecha. */
export function estadoDe(t: Trabajo, hoy: string): "HOY" | "APLAZADO" | "SIN_DECIDIR" {
  if (t.decision?.decision === "HOY" && t.decision.fecha === hoy) return "HOY";
  if (t.decision?.decision === "APLAZADO" && t.decision.fecha > hoy) return "APLAZADO";
  return "SIN_DECIDIR";
}

// Novedad que afecta la operación, novedad grave, plan en rojo, demás novedades, plan en naranja.
const urgencia = (t: Trabajo) => (t.origen === "NOVEDAD" ? (t.afecta ? 0 : t.riesgo ? 1 : 3) : t.riesgo ? 2 : 4);

/** Lo aplazado va al final; lo demás por urgencia y, a igual urgencia, lo que más lleva esperando. */
export function ordenarTrabajos(trabajos: Trabajo[], hoy: string): Trabajo[] {
  const aplazado = (t: Trabajo) => Number(estadoDe(t, hoy) === "APLAZADO");
  return [...trabajos].sort(
    (a, b) => aplazado(a) - aplazado(b) || urgencia(a) - urgencia(b) || b.antiguedad - a.antiguedad || a.placa.localeCompare(b.placa),
  );
}
