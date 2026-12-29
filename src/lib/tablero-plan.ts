// Tablero del plan preventivo (/proximos-mantenimientos): filtros de la URL, pestañas y vista por trabajo.
// Lógica pura sobre lo que arma getProximosMantenimientos; la pantalla solo pinta.
import { urgencia, type Urgencia, type VehiculoConProximos } from "@/lib/proximos-mantenimientos";
import type { MaintenanceAlert } from "@/types";

export const PESTANAS = ["todos", "vencidos", "al-dia", "sin-registro"] as const;
export type PestanaPlan = (typeof PESTANAS)[number];
export const VISTAS = ["vehiculo", "trabajo"] as const;
export type VistaPlan = (typeof VISTAS)[number];

export interface FiltrosPlan {
  pestana: PestanaPlan;
  vista: VistaPlan;
  placa: string;
  trabajo: string;
  ciudad: string;
}

/** Trabajo del plan que le toca al vehículo y nunca se ha registrado (la vista de alertas no lo trae). */
export interface TrabajoSinRegistro {
  plan_item_id: number;
  descripcion: string;
  categoria: string | null;
  intervalo_km: number;
  intervalo_dias: number;
}

export interface VehiculoTablero extends VehiculoConProximos {
  sinRegistro: TrabajoSinRegistro[];
}

type Params = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Filtros desde searchParams; un valor desconocido cae en el predeterminado. */
export function leerFiltros(sp: Params): FiltrosPlan {
  const pestana = uno(sp.pestana) as PestanaPlan;
  const vista = uno(sp.vista) as VistaPlan;
  return {
    pestana: PESTANAS.includes(pestana) ? pestana : "todos",
    vista: VISTAS.includes(vista) ? vista : "vehiculo",
    placa: uno(sp.placa),
    trabajo: uno(sp.trabajo),
    ciudad: uno(sp.ciudad),
  };
}

/** Query string de los filtros, sin los predeterminados (URL corta y compartible). */
export function aQuery(f: FiltrosPlan): string {
  const qs = new URLSearchParams();
  if (f.pestana !== "todos") qs.set("pestana", f.pestana);
  if (f.vista !== "vehiculo") qs.set("vista", f.vista);
  if (f.placa) qs.set("placa", f.placa);
  if (f.trabajo) qs.set("trabajo", f.trabajo);
  if (f.ciudad) qs.set("ciudad", f.ciudad);
  const s = qs.toString();
  return s ? `?${s}` : "";
}

/** Minúsculas y sin tildes, para buscar «aceite» en «Cambio de Aceite» o «medellin» en «MEDELLÍN». */
export const normalizar = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Trabajos sin registro por vehículo: los que le aplican (vista vehicle_plan_items) y no tienen fila en las alertas.
 * `catalogo` son los ítems activos del plan por id.
 */
export function sinRegistroPorVehiculo(
  aplican: { vehicle_id: string; plan_item_id: number }[],
  alertas: Pick<MaintenanceAlert, "vehicle_id" | "plan_item_id">[],
  catalogo: Map<number, TrabajoSinRegistro>
): Record<string, TrabajoSinRegistro[]> {
  const conRegistro = new Set(alertas.map((a) => `${a.vehicle_id}|${a.plan_item_id}`));
  const out: Record<string, TrabajoSinRegistro[]> = {};
  for (const x of aplican) {
    const item = catalogo.get(x.plan_item_id);
    if (!item || conRegistro.has(`${x.vehicle_id}|${x.plan_item_id}`)) continue;
    (out[x.vehicle_id] ??= []).push(item);
  }
  for (const l of Object.values(out)) l.sort((a, b) => a.descripcion.localeCompare(b.descripcion, "es"));
  return out;
}

const cuenta = (items: MaintenanceAlert[], u: Urgencia) => items.filter((a) => urgencia(a) === u).length;

/** Sin vencidos ni urgentes (lo «próximo» sigue al día: aún no toca). */
export const estaAlDia = (v: Pick<VehiculoConProximos, "vencidos" | "urgentes">) => v.vencidos === 0 && v.urgentes === 0;

/**
 * Aplica placa, ciudad (centro operativo) y trabajo, y luego la pestaña. El filtro de trabajo deja solo los trabajos que
 * coinciden y recalcula los conteos, así «lo más urgente» de cada fila es lo más urgente de lo buscado.
 */
export function filtrarVehiculos(vehiculos: VehiculoTablero[], f: FiltrosPlan): VehiculoTablero[] {
  const placa = normalizar(f.placa);
  const ciudad = normalizar(f.ciudad);
  const trabajo = normalizar(f.trabajo);
  return vehiculos
    .filter((v) => (!placa || normalizar(v.placa).includes(placa)) && (!ciudad || normalizar(v.centro_operativo) === ciudad))
    .map((v) => {
      if (!trabajo) return v;
      const items = v.items.filter((a) => normalizar(a.descripcion).includes(trabajo));
      const sinRegistro = v.sinRegistro.filter((t) => normalizar(t.descripcion).includes(trabajo));
      return { ...v, items, sinRegistro, vencidos: cuenta(items, "VENCIDO"), urgentes: cuenta(items, "URGENTE"), proximos: cuenta(items, "PROXIMO") };
    })
    .filter((v) => !trabajo || v.items.length > 0 || v.sinRegistro.length > 0)
    .filter((v) => {
      switch (f.pestana) {
        case "vencidos":
          return v.vencidos > 0;
        case "al-dia":
          return v.items.length > 0 && estaAlDia(v);
        case "sin-registro":
          return v.sinRegistro.length > 0;
        default:
          return true;
      }
    });
}

export interface Resumen {
  vehiculos: number;
  conVencidos: number;
  alDia: number;
  conSinRegistro: number;
}

/** Conteos para las pestañas (sobre lo ya filtrado por placa, ciudad y trabajo, sin la pestaña). */
export function resumen(vehiculos: VehiculoTablero[], f: FiltrosPlan): Resumen {
  const base = filtrarVehiculos(vehiculos, { ...f, pestana: "todos" });
  return {
    vehiculos: base.length,
    conVencidos: base.filter((v) => v.vencidos > 0).length,
    alDia: base.filter((v) => v.items.length > 0 && estaAlDia(v)).length,
    conSinRegistro: base.filter((v) => v.sinRegistro.length > 0).length,
  };
}

/** Un vehículo dentro de la vista por trabajo: su alerta de ese trabajo, o null si nunca se registró. */
export interface VehiculoDeTrabajo {
  vehicle_id: string;
  placa: string;
  centro_operativo: string | null;
  kmPorDia: number | null | undefined;
  alerta: MaintenanceAlert | null;
}

export interface FilaTrabajo {
  plan_item_id: number;
  descripcion: string;
  vencidos: number;
  urgentes: number;
  sinRegistro: number;
  vehiculos: VehiculoDeTrabajo[];
}

const ORDEN_VEHICULO: Record<Urgencia | "SIN_REGISTRO", number> = { VENCIDO: 0, URGENTE: 1, SIN_REGISTRO: 2, PROXIMO: 3, AL_DIA: 4 };
const estadoDe = (x: VehiculoDeTrabajo) => (x.alerta ? urgencia(x.alerta) : "SIN_REGISTRO");

/**
 * Vista por trabajo: una fila por ítem del plan con los vehículos a los que les toca. La pestaña filtra los vehículos de
 * cada trabajo (vencidos, al día o sin registro) y quita los trabajos que se quedan vacíos.
 */
export function agruparPorTrabajo(vehiculos: VehiculoTablero[], pestana: PestanaPlan): FilaTrabajo[] {
  const filas = new Map<number, FilaTrabajo>();
  const fila = (id: number, descripcion: string) => {
    let f = filas.get(id);
    if (!f) filas.set(id, (f = { plan_item_id: id, descripcion, vencidos: 0, urgentes: 0, sinRegistro: 0, vehiculos: [] }));
    return f;
  };
  const base = (v: VehiculoTablero) => ({ vehicle_id: v.id, placa: v.placa, centro_operativo: v.centro_operativo, kmPorDia: v.kmPorDia });
  for (const v of vehiculos) {
    for (const a of v.items) fila(a.plan_item_id, a.descripcion).vehiculos.push({ ...base(v), alerta: a });
    for (const t of v.sinRegistro) fila(t.plan_item_id, t.descripcion).vehiculos.push({ ...base(v), alerta: null });
  }
  const pasa = (x: VehiculoDeTrabajo) => {
    const e = estadoDe(x);
    if (pestana === "vencidos") return e === "VENCIDO";
    if (pestana === "al-dia") return e === "AL_DIA" || e === "PROXIMO";
    if (pestana === "sin-registro") return e === "SIN_REGISTRO";
    return true;
  };
  return Array.from(filas.values())
    .map((f) => {
      const vs = f.vehiculos.filter(pasa).sort((a, b) => ORDEN_VEHICULO[estadoDe(a)] - ORDEN_VEHICULO[estadoDe(b)] || a.placa.localeCompare(b.placa));
      return {
        ...f,
        vehiculos: vs,
        vencidos: vs.filter((x) => estadoDe(x) === "VENCIDO").length,
        urgentes: vs.filter((x) => estadoDe(x) === "URGENTE").length,
        sinRegistro: vs.filter((x) => estadoDe(x) === "SIN_REGISTRO").length,
      };
    })
    .filter((f) => f.vehiculos.length > 0)
    .sort((a, b) => b.vencidos - a.vencidos || b.urgentes - a.urgentes || b.sinRegistro - a.sinRegistro || a.descripcion.localeCompare(b.descripcion, "es"));
}

/** Enlace al registro de mantenimiento con el vehículo y los trabajos del plan ya marcados. */
export function urlRegistrar(vehicleId: string, planItemIds: number[]): string {
  const qs = new URLSearchParams({ vehicleId, tipo: "PREVENTIVO" });
  if (planItemIds.length) qs.set("items", Array.from(new Set(planItemIds)).join(","));
  return `/mantenimientos/nuevo?${qs.toString()}`;
}

/** `items=1,2,3` de la URL del registro; ignora lo que no sea entero positivo. */
export function leerItemsDeUrl(v: string | null | undefined): number[] {
  return Array.from(new Set((v ?? "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0)));
}
