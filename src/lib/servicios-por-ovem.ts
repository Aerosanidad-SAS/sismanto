interface Fila {
  etapa: string;
  ovem_user_id?: string | null;
  fecha_hora_programacion?: string | null;
}

/** Servicios programados y en curso, agrupados por OVEM. Primero los que no tienen OVEM: son los que hay que resolver. */
export function agruparPorOvem<T extends Fila>(servicios: T[], nombres: Record<string, string>) {
  const grupos = new Map<string, T[]>();
  for (const s of servicios) {
    if (s.etapa !== "PROGRAMADO" && s.etapa !== "CURSO") continue;
    const id = s.ovem_user_id ?? "";
    grupos.set(id, [...(grupos.get(id) ?? []), s]);
  }
  const cuando = (s: Fila) => s.fecha_hora_programacion ?? "9999";
  return [...grupos]
    .map(([id, filas]) => ({
      id,
      nombre: id ? (nombres[id] ?? "OVEM sin nombre") : "Sin OVEM asignado",
      servicios: filas.sort((a, b) => cuando(a).localeCompare(cuando(b))),
    }))
    .sort((a, b) => Number(Boolean(a.id)) - Number(Boolean(b.id)) || a.nombre.localeCompare(b.nombre, "es"));
}

export const nombresPorUsuario = (usuarios: { user_id: string; nombre_completo: string | null; email: string | null }[]) =>
  Object.fromEntries(usuarios.map((u) => [u.user_id, u.nombre_completo || u.email || "OVEM"]));
