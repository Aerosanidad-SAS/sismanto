"use server";

import { createClient } from "@/lib/supabase/server";
import { getProfile, getMisPermisos } from "@/app/api/actions/auth";
import { centroVisible } from "@/lib/auth-utils";
import { leerTodo } from "@/lib/leer-todo";
import { hoyBogota, sumarDias } from "@/lib/fechas";
import {
  agruparPorVehiculo,
  kmPorDiaDeLecturas,
  urgencia,
  type LecturaKm,
  type PreventivoPosterior,
  type VehiculoBase,
} from "@/lib/proximos-mantenimientos";
import { sinRegistroPorVehiculo, type TrabajoSinRegistro, type VehiculoTablero } from "@/lib/tablero-plan";
import type { MaintenanceAlert } from "@/types";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

/**
 * Próximos mantenimientos por vehículo. Los reciben los roles del menú (Administrador y Mantenimiento: toda la flota;
 * Regulación y Coordinación: solo su centro). `visible: false` para los demás, sin redirigir: también lo consulta la campana.
 */
export async function getProximosMantenimientos({ detalle = false }: { detalle?: boolean } = {}): Promise<{
  visible: boolean;
  /** `sinRegistro` (trabajos del plan nunca registrados) solo se calcula con `detalle`; sin él va vacío. */
  vehiculos: VehiculoTablero[];
  /** Preventivos (facturas) posteriores al último registro de algún ítem en aviso. Solo para quien puede ligarlos. */
  posteriores?: PreventivoPosterior[];
  error?: string;
}> {
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("menu.proximos_mantenimientos")) return { visible: false, vehiculos: [] };

  const centro = centroVisible(profile);
  const supabase = createClient() as any;
  // Fuera de circulación (159): un vendido no tiene plan preventivo; sus filas de la vista quedan sin vehículo y se descartan.
  let flota = soloEnCirculacion(supabase.from("vehicles").select("id, placa, km_actual, centro_operativo"));
  if (centro) flota = flota.eq("centro_operativo", centro.codigo);
  // Paginado: un tope silencioso escondería vencidos. `leerTodo` ignora errores, así que se capturan aquí.
  let falla: { message: string } | null = null;
  const [v, filas] = await Promise.all([
    flota,
    leerTodo<MaintenanceAlert>(async (desde, hasta) => {
      let q = supabase.from("vehicle_maintenance_alerts").select("*");
      if (centro) q = q.eq("centro_operativo", centro.codigo);
      const r = await q.order("vehicle_id").order("plan_item_id").range(desde, hasta);
      falla ??= r.error;
      return r;
    }),
  ]);
  const a = { error: falla as { message: string } | null };
  if (v.error || a.error) {
    console.error("[proximos-mantenimientos]", v.error?.message ?? a.error?.message);
    return { visible: true, vehiculos: [], error: "No se pudo cargar el plan de mantenimiento. Inténtalo de nuevo." };
  }

  // La campana solo cuenta: el orden por tiempo y los preventivos posteriores son para la pantalla.
  if (!detalle)
    return { visible: true, vehiculos: agruparPorVehiculo(v.data as VehiculoBase[], filas).map((x) => ({ ...x, sinRegistro: [] })) };

  // Promedio de km por día (últimos 120 días) para ordenar todo por tiempo. Si falla, se ordena sin estimar los km.
  const lecturas = await leerTodo<LecturaKm>((desde, hasta) =>
    supabase
      .from("mileage_logs")
      .select("vehicle_id, fecha, lectura_kilometraje")
      .gte("fecha", sumarDias(hoyBogota(), -120))
      .order("id")
      .range(desde, hasta)
  );
  const agrupados = agruparPorVehiculo(v.data as VehiculoBase[], filas, kmPorDiaDeLecturas(lecturas));

  // Trabajos que le aplican al vehículo y nunca se registraron: la vista de alertas los esconde (JOIN al último registro).
  // Se calculan aquí y no cambiando la vista, que leen también la campana, el tablero de inicio, Regulación y el cron.
  const flotaIds = new Set((v.data as VehiculoBase[]).map((x) => x.id));
  const [aplican, catalogo] = await Promise.all([
    leerTodo<{ vehicle_id: string; plan_item_id: number }>((d, h) =>
      supabase.from("vehicle_plan_items").select("vehicle_id, plan_item_id").order("vehicle_id").order("plan_item_id").range(d, h)
    ),
    leerTodo<TrabajoSinRegistro>((d, h) =>
      supabase
        .from("maintenance_plan_items")
        .select("id, descripcion, categoria, intervalo_km, intervalo_dias")
        .eq("activo", true)
        .order("id")
        .range(d, h)
    ),
  ]);
  const sinRegistro = sinRegistroPorVehiculo(
    aplican.filter((x) => flotaIds.has(x.vehicle_id)),
    filas,
    new Map(catalogo.map((c: any) => [c.id, { ...c, plan_item_id: c.id }]))
  );
  const vehiculos: VehiculoTablero[] = agrupados.map((x) => ({ ...x, sinRegistro: sinRegistro[x.id] ?? [] }));

  // Para «ligar en un clic» (solo quien registra el plan): facturas preventivas posteriores al último registro.
  let posteriores: PreventivoPosterior[] = [];
  const enAviso = filas.filter((f) => urgencia(f) !== "AL_DIA" && f.ultimo_mantenimiento);
  if ((await getMisPermisos()).includes("mantenimiento.crear.cumplimiento_plan") && enAviso.length) {
    const desde = enAviso.map((f) => f.ultimo_mantenimiento.slice(0, 10)).sort()[0];
    const ids = Array.from(new Set(enAviso.map((f) => f.vehicle_id)));
    posteriores = await leerTodo<PreventivoPosterior>((d, h) =>
      supabase
        .from("maintenance_records")
        .select("id_manto, vehicle_id, fecha, kilometraje_actual, descripcion_trabajo, proveedor")
        .eq("tipo", "PREVENTIVO")
        .in("vehicle_id", ids)
        .gt("fecha", desde)
        .order("id_manto")
        .range(d, h)
    );
  }
  return { visible: true, vehiculos, posteriores };
}

