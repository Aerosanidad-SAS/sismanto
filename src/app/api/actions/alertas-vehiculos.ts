"use server";

import { createClient } from "@/lib/supabase/server";
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { centroVisible } from "@/lib/auth-utils";
import { hoyBogota } from "@/lib/fechas";
import { alertasDocumentosVehiculos, type AlertaVehiculo } from "@/lib/alertas-vehiculos";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

/**
 * Documentos de los vehículos (SOAT, técnico-mecánica, pase aeroportuario) vencidos o que vencen en el año, con
 * semáforo. Regulación y Coordinación ven los de su centro; Admin, Analista y Mantenimiento, todos. No usa `requireRole`
 * a propósito: se llama desde el menú de todas las pantallas y un rol sin campana no debe terminar redirigido.
 */
export async function getAlertasDocumentosVehiculos(): Promise<{ visible: boolean; verVehiculos: boolean; alertas: AlertaVehiculo[]; error?: boolean }> {
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("vehiculos.ver.campana_alertas")) return { visible: false, verVehiculos: false, alertas: [] };

  const supabase = createClient();
  const centro = centroVisible(profile);
  // FDC (159): un vendido no tiene alertas de documentos.
  let query = soloEnCirculacion(
    supabase.from("vehicles").select("placa, vencimiento_soat, vencimiento_rtm, vencimiento_tecnicomecanica, fecha_pase_aeroportuario")
  )
    .order("placa")
    .limit(1000);
  if (centro) query = query.eq("centro_operativo", centro.codigo);
  const { data, error } = await query;
  // Un fallo de la base no debe verse como «Sin alertas activas»: se avisa para que la campana conserve lo último que vio.
  if (error) return { visible: true, verVehiculos: (await getMisPermisos()).includes("menu.vehiculos"), alertas: [], error: true };
  return {
    visible: true,
    verVehiculos: (await getMisPermisos()).includes("menu.vehiculos"),
    alertas: alertasDocumentosVehiculos(
      (data ?? []) as { placa: string; vencimiento_soat: string | null; vencimiento_rtm: string | null; vencimiento_tecnicomecanica: string | null; fecha_pase_aeroportuario: string | null }[],
      hoyBogota()
    ),
  };
}
