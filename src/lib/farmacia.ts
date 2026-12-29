/**
 * Reglas puras del inventario de farmacia (migración 166). Sin dependencias de Next ni de Supabase para poder probarlas.
 */

export interface ItemContado {
  item_id: number;
  nombre: string;
  cantidad: number;
  minimo: number | null;
  esperado: number | null;
  propiedades: string[];
}

export interface Faltante {
  item_id: number;
  nombre: string;
  cantidad: number;
  minimo: number;
  /** REPOSICION_INMEDIATA o VITAL: avisa como urgente. */
  urgente: boolean;
  control: boolean;
}

/** Ítems por debajo de su mínimo. Un mínimo sin definir (NULL) no genera faltante; tampoco lo que no se cuenta. */
export function faltantesDeConteo(items: ItemContado[]): Faltante[] {
  return items
    .filter((it) => it.minimo !== null && !it.propiedades.includes("NO_CONTABLE") && it.cantidad < it.minimo)
    .map((it) => ({
      item_id: it.item_id,
      nombre: it.nombre,
      cantidad: it.cantidad,
      minimo: it.minimo as number,
      urgente: it.propiedades.includes("REPOSICION_INMEDIATA") || it.propiedades.includes("VITAL"),
      control: it.propiedades.includes("CONTROL"),
    }));
}

/** Ítems cuyo conteo no cuadra con el saldo esperado (último conteo + movimientos). Sin conteo anterior no hay diferencia. */
export function diferenciasDeConteo(items: ItemContado[]): (ItemContado & { diferencia: number })[] {
  return items
    .filter((it) => it.esperado !== null && it.cantidad !== it.esperado)
    .map((it) => ({ ...it, diferencia: it.cantidad - (it.esperado as number) }));
}

/** Texto del aviso a farmacia: corto, sin datos de pacientes (sale en la pantalla bloqueada). */
export function textoAvisoFaltantes(ubicacion: string, faltantes: Faltante[]): string {
  const nombres = faltantes.slice(0, 3).map((f) => `${f.nombre} (${f.cantidad}/${f.minimo})`);
  const resto = faltantes.length - nombres.length;
  return `${ubicacion}: ${nombres.join(", ")}${resto > 0 ? ` y ${resto} más` : ""}.`;
}

/**
 * ¿La ubicación de la ambulancia tiene conteo en este turno? SUPUESTO mientras no exista el módulo de turnos (PRD §6.8):
 * el turno va desde el preoperacional que lo abre hasta el preoperacional siguiente del mismo vehículo (o hasta ahora).
 * Así sirve para turnos que cruzan medianoche y para dos turnos en el mismo día. Instantes en ISO.
 */
export function inventarioCerradoEnTurno(inicioTurno: string, siguienteInicio: string | null, conteos: string[]): boolean {
  const desde = Date.parse(inicioTurno);
  const hasta = siguienteInicio ? Date.parse(siguienteInicio) : Infinity;
  return conteos.some((c) => {
    const t = Date.parse(c);
    return t >= desde && t < hasta;
  });
}

/** Inicio del turno al que pertenece un instante: el último preoperacional del vehículo antes de él. */
export function inicioDeTurno(instante: string, preoperacionales: string[]): { inicio: string; siguiente: string | null } | null {
  const t = Date.parse(instante);
  const orden = [...preoperacionales].sort((a, b) => Date.parse(a) - Date.parse(b));
  let idx = -1;
  for (let i = 0; i < orden.length; i++) if (Date.parse(orden[i]) <= t) idx = i;
  return idx < 0 ? null : { inicio: orden[idx], siguiente: orden[idx + 1] ?? null };
}

/**
 * Ubicaciones de vehículos fuera de circulación (FDC): se ocultan, salvo que les quede saldo; esas salen marcadas para
 * que alguien traslade los insumos y registre el conteo en cero.
 */
export function filtrarRetiradas<T extends { id: number; vehicle_id?: string | null }>(
  ubicaciones: T[],
  fdc: ReadonlySet<string>,
  conSaldo: ReadonlySet<number>,
): (T & { retirada: boolean })[] {
  return ubicaciones
    .map((u) => ({ ...u, retirada: !!u.vehicle_id && fdc.has(u.vehicle_id) }))
    .filter((u) => !u.retirada || conSaldo.has(u.id));
}
