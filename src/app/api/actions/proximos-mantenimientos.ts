"use server";

import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/app/api/actions/auth";
import { centroVisible } from "@/lib/auth-utils";
import { leerTodo } from "@/lib/leer-todo";
import { rolesDeRuta } from "@/lib/navegacion";
import { agruparPorVehiculo, type VehiculoBase, type VehiculoConProximos } from "@/lib/proximos-mantenimientos";
import type { MaintenanceAlert } from "@/types";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

/**
 * Próximos mantenimientos por vehículo. Los reciben los roles del menú (Administrador y Mantenimiento: toda la flota;
 * Regulación: solo su centro). `visible: false` para los demás, sin redirigir: también lo consulta la campana.
 */
export async function getProximosMantenimientos(): Promise<{
  visible: boolean;
  vehiculos: VehiculoConProximos[];
  error?: string;
}> {
  const profile = await getProfile();
  if (!profile || !rolesDeRuta("/proximos-mantenimientos").includes(profile.role_codigo)) return { visible: false, vehiculos: [] };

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
  return { visible: true, vehiculos: agruparPorVehiculo(v.data as VehiculoBase[], filas) };
}
