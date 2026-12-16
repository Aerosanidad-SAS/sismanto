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
