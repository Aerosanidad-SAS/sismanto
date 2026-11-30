"use server";

import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/app/api/actions/auth";
import { centroVisible } from "@/lib/auth-utils";
import { rolesDeRuta } from "@/lib/navegacion";
import { agruparPorVehiculo, type VehiculoBase, type VehiculoConProximos } from "@/lib/proximos-mantenimientos";
import type { MaintenanceAlert } from "@/types";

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
  let flota = supabase.from("vehicles").select("id, placa, km_actual, centro_operativo");
  // shortcut: sin paginar (hoy ~220 filas); paginar si el plan pasa de 1.000 filas vehículo-ítem.
  let alertas = supabase.from("vehicle_maintenance_alerts").select("*").limit(1000);
  if (centro) {
    flota = flota.eq("centro_operativo", centro.codigo);
    alertas = alertas.eq("centro_operativo", centro.codigo);
  }
  const [v, a] = await Promise.all([flota, alertas]);
  if (v.error || a.error) {
    console.error("[proximos-mantenimientos]", v.error?.message ?? a.error?.message);
    return { visible: true, vehiculos: [], error: "No se pudo cargar el plan de mantenimiento. Inténtalo de nuevo." };
  }
  return { visible: true, vehiculos: agruparPorVehiculo(v.data as VehiculoBase[], a.data as MaintenanceAlert[]) };
}
