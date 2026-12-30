/** Una visita al taller: los registros del mismo vehículo, día, factura y proveedor. */
export interface RegistroDeVisita {
  id_manto: number;
  fecha: string;
  vehicle_id: string;
  numero_factura: string | null;
  proveedor: string | null;
  valor: number | null;
  estado_aprobacion?: string | null;
}

export interface Visita<T extends RegistroDeVisita> {
  clave: string;
  registros: T[];
  /** Suma de lo que cuenta como costo: un registro rechazado no suma. */
  total: number;
}

export function agruparVisitas<T extends RegistroDeVisita>(registros: T[]): Visita<T>[] {
  const porClave = new Map<string, Visita<T>>();
  for (const r of registros) {
    const clave = [r.fecha, r.vehicle_id, (r.numero_factura ?? "").trim().toUpperCase(), (r.proveedor ?? "").trim().toUpperCase()].join("|");
    let v = porClave.get(clave);
    if (!v) porClave.set(clave, (v = { clave, registros: [], total: 0 }));
    v.registros.push(r);
    if (r.estado_aprobacion !== "RECHAZADO") v.total += Number(r.valor ?? 0);
  }
  return [...porClave.values()];
}

/** Parámetros de la URL que filtran el historial. */
export type Filtros = Partial<Record<"mPlaca" | "mDesde" | "mHasta" | "mCat" | "mTipo" | "mProv" | "mFac" | "mSoporte" | "mEstado" | "mSinFac", string>>;

export function urlHistorial(f: Filtros, pagina = 1): string {
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v?.trim()) as [string, string][]);
  if (pagina > 1) qs.set("mPagina", String(pagina));
  return `/mantenimientos${qs.toString() ? `?${qs}` : ""}`;
}
