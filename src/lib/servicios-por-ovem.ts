import { diaEnBogota } from "@/lib/fechas";

interface Fila {
  etapa: string;
  ovem_user_id?: string | null;
  /** Nombre escrito en el servicio: es lo único que traen los importados de SISRES. */
  ovem?: string | null;
  vehicle_id?: string | null;
  fecha_hora_programacion?: string | null;
}

export type TurnoPorVehiculo = Record<string, { user_id: string; nombre: string }>;

/**
 * Servicios programados y en curso, agrupados por OVEM. Primero los que no tienen OVEM: son los que hay que resolver.
 * Si el servicio de hoy no lo guarda, se toma el del turno del móvil y se marca `porTurno`.
 */
export function agruparPorOvem<T extends Fila>(servicios: T[], nombres: Record<string, string>, turno: TurnoPorVehiculo = {}, hoy = "") {
  const idPorNombre = new Map(Object.entries(nombres).map(([id, n]) => [n.toLowerCase(), id]));
  const grupos = new Map<string, { nombre: string; servicios: (T & { porTurno?: boolean })[] }>();
  const agregar = (id: string, nombre: string, s: T & { porTurno?: boolean }) => {
    const g = grupos.get(id) ?? { nombre, servicios: [] };
    g.servicios.push(s);
    grupos.set(id, g);
  };
  for (const s of servicios) {
    if (s.etapa !== "PROGRAMADO" && s.etapa !== "CURSO") continue;
    const escrito = s.ovem?.trim();
    // El turno es el de hoy: a un servicio de otro día no se le puede atribuir.
    const delTurno = s.vehicle_id && s.fecha_hora_programacion && diaEnBogota(s.fecha_hora_programacion) === hoy ? turno[s.vehicle_id] : undefined;
    if (s.ovem_user_id) agregar(s.ovem_user_id, nombres[s.ovem_user_id] ?? "OVEM sin nombre", s);
    else if (escrito) agregar(idPorNombre.get(escrito.toLowerCase()) ?? `texto:${escrito.toLowerCase()}`, escrito, s);
    else if (delTurno) agregar(delTurno.user_id, delTurno.nombre, { ...s, porTurno: true });
    else agregar("", "Sin OVEM asignado", s);
  }
  const cuando = (s: Fila) => s.fecha_hora_programacion ?? "9999";
  return [...grupos]
    .map(([id, g]) => ({ id, nombre: g.nombre, servicios: g.servicios.sort((a, b) => cuando(a).localeCompare(cuando(b))) }))
    .sort((a, b) => Number(Boolean(a.id)) - Number(Boolean(b.id)) || a.nombre.localeCompare(b.nombre, "es"));
}

export const nombresPorUsuario = (usuarios: { user_id: string; nombre_completo: string | null; email: string | null }[]) =>
  Object.fromEntries(usuarios.map((u) => [u.user_id, u.nombre_completo || u.email || "OVEM"]));

/** OVEM del turno activo de cada vehículo, desde la flota con asignaciones. */
export const turnoPorVehiculo = (
  flota: { id: string; assignments?: { rol_en_turno: string; driver?: { user_id: string; nombre_completo: string | null; email: string | null } | null }[] | null }[],
): TurnoPorVehiculo =>
  Object.fromEntries(
    flota.flatMap((v) => {
      const d = v.assignments?.find((a) => a.rol_en_turno === "OVEM")?.driver;
      return d ? [[v.id, { user_id: d.user_id, nombre: d.nombre_completo || d.email || "OVEM" }]] : [];
    }),
  );
