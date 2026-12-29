"use server";

import { createClient } from "@/lib/supabase/server";
import { auditar } from "@/lib/auditoria";
import { revalidatePath } from "next/cache";
import type { IncidentFormData } from "@/lib/validations";
import { incidentSchema, updateIncidentPrioridadSchema } from "@/lib/validations";
import { getProfile, requirePermiso } from "@/app/api/actions/auth";
import { descripcionCritica } from "@/lib/hallazgos-criticos";
import { avisarVehiculoNoApto } from "@/lib/notifications/alerta-no-apto";
import { z } from "zod";

const ROLES_CIERRE = ["ADMIN", "ANALISTA", "REGULACION", "MANTENIMIENTO"] as const;

export async function createIncident(data: IncidentFormData) {
  const parsed = incidentSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();

  try {
    const payload = parsed.data;
    // Lo crítico lo decide el hallazgo elegido (lista cerrada, validada por el esquema), no el texto de la descripción.
    const hallazgo = payload.hallazgoCritico;
    const descripcion = hallazgo ? descripcionCritica(hallazgo, payload.descripcion) : payload.descripcion;
    const severidad = hallazgo ? "ALTA" : (payload.severidad ?? "MEDIA");
    // El OVEM no decide a criterio sacar un vehículo de servicio: solo un hallazgo crítico de la lista cerrada del
    // sistema lo hace (y avisa de inmediato). Cualquier otra cosa queda como novedad para que Regulación o
    // Mantenimiento decidan. Los demás roles conservan su criterio.
    const perfil = await getProfile();
    // Quien reporta lo fija la sesión, no el formulario: el campo es editable en el cliente y se podría firmar a nombre de otro.
    const reportadoPor = perfil?.nombre_completo || perfil?.email || payload.reportadoPor;
    const afectaOperatividad = hallazgo ? true : perfil?.role_codigo === "OVEM" ? false : payload.afectaOperatividad;
    const { data: incident, error } = await supabase
      .from("incidents")
      .insert({
        vehicle_id: payload.vehicleId,
        descripcion,
        severidad,
        reportado_por: reportadoPor,
        afecta_operatividad: afectaOperatividad,
        estado: "ABIERTO",
      })
      .select()
      .single();

    if (error) {
      return { error: error.message };
    }

    // El trigger de la BD actualizará el estado del vehículo si afecta_operatividad = true
    if (afectaOperatividad) {
      await avisarVehiculoNoApto(supabase, { vehicleId: payload.vehicleId, hallazgos: [descripcion], reportadoPor });
    }

    await auditar("INSERTAR", "novedades", (incident as unknown as { id: number }).id, `Novedad reportada (severidad ${severidad})`);
    revalidatePath("/");
    revalidatePath("/novedades");
    revalidatePath(`/vehiculos/${payload.vehicleId}`);

    return { success: true, data: incident };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Error desconocido",
    };
  }
}

/** Prioridad operativa BAJA/MEDIA/ALTA: solo administradores. */
export async function updateIncidentPrioridad(incidentId: number, prioridad: "BAJA" | "MEDIA" | "ALTA" | null) {
  await requirePermiso("novedades.editar.incident_prioridad");
  const parsed = updateIncidentPrioridadSchema.safeParse({ incidentId, prioridad });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const { error } = await supabase
    .from("incidents")
    .update({ prioridad: parsed.data.prioridad })
    .eq("id", parsed.data.incidentId);

  if (error) return { error: error.message };
  await auditar("MODIFICAR", "novedades", incidentId, `Prioridad de la novedad: ${parsed.data.prioridad ?? "sin prioridad"}`);
  revalidatePath("/novedades");
  revalidatePath("/");
  revalidatePath("/vehiculos");
  return { success: true };
}

/**
 * Cierre manual de una novedad — botón "Cerrar" en /novedades.
 * Dos caminos, decididos por el usuario en el diálogo:
 *  - Ligada a un mantenimiento ya registrado (mantenimientoId existente).
 *  - Sin mantenimiento: requiere una nota explicando por qué se cierra.
 * (El tercer camino, "registrar un mantenimiento nuevo", no pasa por acá:
 * usa el flujo ya existente de crearMantenimiento con incidentId, que ya
 * cierra la novedad como parte de esa transacción.)
 */
export async function closeIncident(
  incidentId: number,
  payload: { mantenimientoId: number } | { notaCierre: string }
) {
  const profile = await requirePermiso("novedades.editar.incident");

  const idParsed = z.number().int().positive().safeParse(incidentId);
  if (!idParsed.success) return { error: "ID inválido" };

  const supabase = createClient();
  const base = {
    estado: "CERRADO" as const,
    fecha_cierre: new Date().toISOString(),
    cerrado_por: profile.user_id,
  };

  const { data: novedad } = await supabase.from("incidents").select("estado, vehicle_id").eq("id", idParsed.data).maybeSingle();
  if (!novedad) return { error: "Novedad no encontrada" };
  if ((novedad as { estado: string }).estado !== "ABIERTO") return { error: "Esta novedad ya está cerrada" };

  if ("mantenimientoId" in payload) {
    const mantParsed = z.number().int().positive().safeParse(payload.mantenimientoId);
    if (!mantParsed.success) return { error: "Mantenimiento inválido" };

    const { data: mant } = await supabase.from("maintenance_records").select("vehicle_id").eq("id_manto", mantParsed.data).maybeSingle();
    if (!mant || (mant as { vehicle_id: string }).vehicle_id !== (novedad as { vehicle_id: string }).vehicle_id) {
      return { error: "Ese mantenimiento no es del mismo vehículo de la novedad" };
    }

    const { error } = await supabase
      .from("incidents")
      .update({ ...base, mantenimiento_cierre_id: mantParsed.data })
      .eq("id", idParsed.data)
      .eq("estado", "ABIERTO");
    if (error) return { error: error.message };
  } else {
    const nota = payload.notaCierre.trim();
    if (nota.length < 5) return { error: "La nota de cierre debe tener al menos 5 caracteres" };

    const { error } = await supabase
      .from("incidents")
      .update({ ...base, nota_cierre: nota })
      .eq("id", idParsed.data)
      .eq("estado", "ABIERTO");
    if (error) return { error: error.message };
  }

  await auditar("MODIFICAR", "novedades", idParsed.data, "Novedad cerrada");
  revalidatePath("/novedades");
  revalidatePath("/");
  revalidatePath("/vehiculos");
  return { success: true };
}

/** Mantenimientos existentes de un vehículo — para ligar el cierre de una novedad a uno ya registrado. */
export async function getMantenimientosPorVehiculo(vehicleId: string) {
  const idParsed = z.string().guid().safeParse(vehicleId);
  if (!idParsed.success) return [];

  const supabase = createClient();
  const { data } = await supabase
    .from("maintenance_records")
    .select("id_manto, fecha, tipo, descripcion_trabajo")
    .eq("vehicle_id", idParsed.data)
    .order("fecha", { ascending: false })
    .limit(50);
  return data || [];
}
