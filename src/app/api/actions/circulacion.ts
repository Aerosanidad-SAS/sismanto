"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditar } from "@/lib/auditoria";
import { hoyBogota } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";
import { errorFechaFdc, errorMotivoFdc, MOTIVO_FDC_MAX } from "@/lib/vehiculos-circulacion";
import { requirePermiso } from "./auth";

/**
 * Fuera de circulación (FDC, migración 159): solo el ADMIN marca o revierte. Todo el cambio ocurre en una función SQL
 * (una transacción) que valida el rol con get_user_role(), por eso se llama con la sesión del ADMIN y no con la clave
 * de servicio.
 */

const RUTAS_OPERATIVAS = ["/vehiculos", "/programacion", "/regulacion", "/ovem", "/servicios", "/proximos-mantenimientos", "/kpis", "/gerencial", "/"];

function revalidar(vehicleId: string) {
  revalidatePath(`/vehiculos/${vehicleId}`);
  for (const ruta of RUTAS_OPERATIVAS) revalidatePath(ruta);
}

const marcarSchema = z.object({
  vehicleId: z.string().uuid("Vehículo inválido"),
  fecha: z.string(),
  motivo: z.string().max(MOTIVO_FDC_MAX),
});

/** Los RAISE EXCEPTION de las funciones (P0001) están escritos para el usuario; el resto va genérico. */
function mensajeDeLaBase(error: { code?: string; message: string }, generico: string): string {
  if (error.code === "P0001") return error.message;
  if (error.code === "42501") return "Solo el Administrador puede hacer este cambio.";
  return generico;
}

export async function marcarFueraDeCirculacion(input: { vehicleId: string; fecha: string; motivo: string }) {
  await requirePermiso("vehiculos.gestionar.circulacion");
  const parsed = marcarSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const { vehicleId, fecha } = parsed.data;
  const motivo = parsed.data.motivo.trim();
  const invalido = errorFechaFdc(fecha, hoyBogota()) ?? errorMotivoFdc(motivo);
  if (invalido) return { error: invalido };

  const supabase = createClient() as any;
  const { data, error } = await supabase.rpc("marcar_fuera_de_circulacion", {
    p_vehicle_id: vehicleId,
    p_fecha: fecha,
    p_motivo: motivo,
  });
  if (error) {
    console.error("[circulacion] la base rechazó el retiro:", error.code, error.message);
    return { error: mensajeDeLaBase(error, "No se pudo marcar el vehículo fuera de circulación. Inténtalo de nuevo.") };
  }
  const r = (data ?? {}) as Record<string, number>;
  await auditar(
    "MODIFICAR",
    "vehiculos",
    vehicleId,
    `Fuera de circulación desde ${fecha}. Motivo: ${motivo}. Titulares cerrados: ${r.titulares_cerrados ?? 0}; ` +
      `días de programación borrados: ${r.programacion_borrada ?? 0}; solicitudes rechazadas: ` +
      `${(r.solicitudes_asignacion_rechazadas ?? 0) + (r.solicitudes_no_apto_rechazadas ?? 0)}.`
  );
  revalidar(vehicleId);
  return { ok: true as const, efectos: r };
}

const reintegrarSchema = z.object({
  vehicleId: z.string().uuid("Vehículo inválido"),
  motivo: z.string().max(MOTIVO_FDC_MAX),
});

export async function reintegrarACirculacion(input: { vehicleId: string; motivo: string }) {
  await requirePermiso("vehiculos.gestionar.circulacion");
  const parsed = reintegrarSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const { vehicleId } = parsed.data;
  const motivo = parsed.data.motivo.trim();
  const invalido = errorMotivoFdc(motivo);
  if (invalido) return { error: invalido };

  const supabase = createClient() as any;
  const { error } = await supabase.rpc("reintegrar_a_circulacion", { p_vehicle_id: vehicleId, p_motivo: motivo });
  if (error) {
    console.error("[circulacion] la base rechazó el reintegro:", error.code, error.message);
    return { error: mensajeDeLaBase(error, "No se pudo reintegrar el vehículo. Inténtalo de nuevo.") };
  }
  await auditar("MODIFICAR", "vehiculos", vehicleId, `Reintegrado a circulación. Motivo: ${motivo}`);
  revalidar(vehicleId);
  return { ok: true as const };
}

export interface MovimientoCirculacion {
  id: number;
  accion: "RETIRO" | "REINTEGRO";
  fecha: string;
  motivo: string;
  created_at: string;
}

/** Bitácora de retiros y reintegros del vehículo (la RLS decide quién la lee). */
export async function getHistorialCirculacion(vehicleId: string): Promise<MovimientoCirculacion[]> {
  const id = z.string().uuid().safeParse(vehicleId);
  if (!id.success) return [];
  const { data, error } = await (createClient() as any)
    .from("vehicle_circulacion_historial")
    .select("id, accion, fecha, motivo, created_at")
    .eq("vehicle_id", id.data)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    console.error("[circulacion] no se pudo leer el historial:", error.code, error.message);
    return [];
  }
  return (data ?? []) as MovimientoCirculacion[];
}
