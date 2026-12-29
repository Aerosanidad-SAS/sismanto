import { inicioDeTurno, inventarioCerradoEnTurno } from "@/lib/farmacia";
import { createAdminClient } from "@/lib/supabase/admin";

// Tipado laxo a propósito: el cliente de Supabase colapsa a `never` en este repo (ver CLAUDE.md).
type Fila = Record<string, any>;

/**
 * Para cada cierre del OVEM, si la auxiliar cerró el inventario del mismo turno. El turno es la ventana entre
 * preoperacionales del vehículo (SUPUESTO del PRD §6.8, no el día). Se lee con la clave de servicio: COORDINACION ve los
 * cierres pero no los conteos de farmacia, y aquí solo salen instantes, no cantidades. Si la lectura falla, devuelve
 * undefined (sin dato) en vez de marcar turnos como no cerrados.
 */
export async function inventarioDeCierres(
  cierres: Fila[],
): Promise<
  (vehicleId: string, cerradoAt: string) => boolean | null | undefined
> {
  const vehiculos = [...new Set(cierres.map((c) => String(c.vehicle_id)))];
  if (vehiculos.length === 0) return () => null;
  try {
    const admin = createAdminClient() as any;
    const desde = new Date(Date.now() - 3 * 86400000).toISOString();
    const { data: ubic, error: e1 } = await admin
      .from("farmacia_ubicaciones")
      .select("id, vehicle_id")
      .eq("activo", true)
      .in("vehicle_id", vehiculos);
    if (e1) throw e1;
    const ubicDe = new Map(
      ((ubic ?? []) as Fila[]).map((u) => [String(u.vehicle_id), Number(u.id)]),
    );
    const [{ data: preops, error: e2 }, { data: conteos, error: e3 }] =
      await Promise.all([
        admin
          .from("daily_checks")
          .select("vehicle_id, created_at")
          .in("vehicle_id", vehiculos)
          .gte("created_at", desde),
        ubicDe.size
          ? admin
              .from("farmacia_conteos")
              .select("ubicacion_id, created_at")
              .in("ubicacion_id", [...ubicDe.values()])
              .gte("created_at", desde)
          : Promise.resolve({ data: [], error: null }),
      ]);
    if (e2 || e3) throw e2 ?? e3;
    return (vehicleId, cerradoAt) => {
      const ub = ubicDe.get(vehicleId);
      if (ub === undefined) return null;
      const turno = inicioDeTurno(
        cerradoAt,
        ((preops ?? []) as Fila[])
          .filter((p) => String(p.vehicle_id) === vehicleId)
          .map((p) => String(p.created_at)),
      );
      if (!turno) return false;
      const deUb = ((conteos ?? []) as Fila[])
        .filter((c) => Number(c.ubicacion_id) === ub)
        .map((c) => String(c.created_at));
      return inventarioCerradoEnTurno(turno.inicio, turno.siguiente, deUb);
    };
  } catch (e) {
    console.error(
      "[cierre-turno] no se pudo leer el inventario de los cierres:",
      e instanceof Error ? e.message : e,
    );
    return () => undefined;
  }
}
