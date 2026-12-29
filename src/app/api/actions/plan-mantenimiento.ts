"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { z } from "zod";
import { errorKmCumplimiento } from "@/lib/plan-sin-registro";
import type { MaintenanceAlert, MaintenancePlanItem } from "@/types";

// ── Queries ──────────────────────────────────────────────────────────────────

export async function getAlertsForVehicle(
  vehicleId: string
): Promise<MaintenanceAlert[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("vehicle_maintenance_alerts")
    .select("*")
    .eq("vehicle_id", vehicleId)
    .order("nivel_alerta", { ascending: true }) // NARANJA/ROJA first
    .order("descripcion");

  if (error) return [];
  return (data ?? []) as MaintenanceAlert[];
}

export async function getAllAlerts(filters?: {
  centroOperativo?: string;
  nivel?: "ROJA" | "NARANJA" | "OK";
  categoria?: string;
}): Promise<MaintenanceAlert[]> {
  const supabase = createClient();
  let query = supabase
    .from("vehicle_maintenance_alerts")
    .select("*");

  if (filters?.centroOperativo)
    query = query.eq("centro_operativo", filters.centroOperativo);
  if (filters?.nivel)
    query = query.eq("nivel_alerta", filters.nivel);
  if (filters?.categoria)
    query = query.eq("categoria", filters.categoria);

  const { data, error } = await query
    .order("nivel_alerta", { ascending: true })
    .order("placa");

  if (error) return [];
  return (data ?? []) as MaintenanceAlert[];
}

/** Tareas del plan que le tocan a un vehículo. La regla vive en la vista vehicle_plan_items (migración 156). */
export async function getPlanItems(vehicleId: string): Promise<MaintenancePlanItem[]> {
  const supabase = createClient();
  const { data: aplican } = await supabase
    .from("vehicle_plan_items")
    .select("plan_item_id")
    .eq("vehicle_id", vehicleId);

  const { data, error } = await supabase
    .from("maintenance_plan_items")
    .select("*")
    .in("id", ((aplican ?? []) as { plan_item_id: number }[]).map((a) => a.plan_item_id))
    .order("intervalo_km")
    .order("intervalo_dias")
    .order("descripcion");

  if (error) return [];
  return (data ?? []) as MaintenancePlanItem[];
}

// ── Log completion ───────────────────────────────────────────────────────────

const logSchema = z.object({
  vehicle_id: z.string().guid(),
  plan_item_id: z.number().int().positive(),
  fecha_realizado: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  km_realizado: z.number().int().nonnegative().nullable().optional(),
  km_proximo: z.number().int().positive().nullable().optional(),
  maintenance_record_id: z.number().int().positive().nullable().optional(),
  notas: z.string().max(500).nullable().optional(),
});

export type LogPlanItemInput = z.infer<typeof logSchema>;

export async function registrarCumplimiento(input: LogPlanItemInput) {
  const parsed = logSchema.safeParse(input);
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const profile = await getProfile();
  if (!profile) return { error: "No autenticado" };
  if (!(await getMisPermisos()).includes("mantenimiento.crear.cumplimiento_plan"))
    return { error: "Sin permisos" };

  const supabase = createAdminClient();
  const { data: item } = await (supabase as any)
    .from("maintenance_plan_items")
    .select("intervalo_km")
    .eq("id", parsed.data.plan_item_id)
    .maybeSingle();
  if (!item) return { error: "No encontramos ese ítem del plan." };
  const sinKm = errorKmCumplimiento(item.intervalo_km, parsed.data.km_realizado, parsed.data.km_proximo);
  if (sinKm) return { error: sinKm };

  const { error } = await supabase.from("vehicle_maintenance_log").insert({
    ...parsed.data,
    registrado_por: profile.user_id,
  });

  if (error) return { error: error.message };
  await auditar(
    "INSERTAR",
    "mantenimientos",
    parsed.data.vehicle_id,
    `Cumplimiento del plan registrado (ítem ${parsed.data.plan_item_id}, ${parsed.data.fecha_realizado})`
  );
  return { error: null };
}

// ── Ligar una factura preventiva posterior a un ítem del plan (Daniel, 2026-12-09) ──────────────────────────
// El histórico cargó los preventivos como facturas sin decir qué ítems del plan cubrieron, y el plan seguía contando
// desde el último registro viejo. Quien sabe qué se hizo marca qué factura cubrió el ítem; no se adivina por el texto.

export async function ligarPreventivo(input: { vehicle_id: string; plan_item_id: number; maintenance_record_id: number }) {
  const ids = z
    .object({ vehicle_id: z.string().guid(), plan_item_id: z.number().int().positive(), maintenance_record_id: z.number().int().positive() })
    .safeParse(input);
  if (!ids.success) return { error: "Datos inválidos" };
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("mantenimiento.crear.cumplimiento_plan")) return { error: "Sin permisos" };

  const { data: registro } = await (createAdminClient() as any)
    .from("maintenance_records")
    .select("fecha, kilometraje_actual, tipo, vehicle_id")
    .eq("id_manto", ids.data.maintenance_record_id)
    .maybeSingle();
  if (!registro || registro.vehicle_id !== ids.data.vehicle_id || registro.tipo !== "PREVENTIVO")
    return { error: "Ese mantenimiento no es un preventivo de este vehículo." };

  return registrarCumplimiento({
    vehicle_id: ids.data.vehicle_id,
    plan_item_id: ids.data.plan_item_id,
    fecha_realizado: String(registro.fecha).slice(0, 10),
    km_realizado: registro.kilometraje_actual ?? null,
    maintenance_record_id: ids.data.maintenance_record_id,
    notas: "Ligado desde Plan preventivo: esta factura cubrió el ítem.",
  });
}

// ── Una sola intervención que cubre varios ítems del plan (juntar para bajar el tiempo de parada) ───────────

const intervencionSchema = z.object({
  vehicle_id: z.string().guid(),
  plan_item_ids: z.array(z.number().int().positive()).min(1).max(30),
  fecha_realizado: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  km_realizado: z.number().int().nonnegative().nullable().optional(),
  notas: z.string().max(500).nullable().optional(),
});

export async function registrarIntervencion(input: z.infer<typeof intervencionSchema>) {
  const parsed = intervencionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("mantenimiento.crear.cumplimiento_plan")) return { error: "Sin permisos" };

  const supabase = createAdminClient();
  const itemIds = Array.from(new Set(parsed.data.plan_item_ids));
  const { data: items } = await (supabase as any).from("maintenance_plan_items").select("id, intervalo_km").in("id", itemIds);
  if ((items ?? []).length !== itemIds.length) return { error: "Algún ítem del plan no existe." };
  for (const it of items as { intervalo_km: number }[]) {
    const sinKm = errorKmCumplimiento(it.intervalo_km, parsed.data.km_realizado);
    if (sinKm) return { error: sinKm };
  }
  // Un solo INSERT: o quedan todos los ítems registrados o ninguno.
  const { error } = await (supabase as any).from("vehicle_maintenance_log").insert(
    itemIds.map((plan_item_id) => ({
      vehicle_id: parsed.data.vehicle_id,
      plan_item_id,
      fecha_realizado: parsed.data.fecha_realizado,
      km_realizado: parsed.data.km_realizado ?? null,
      notas: parsed.data.notas || "Intervención conjunta (Plan preventivo).",
      registrado_por: profile.user_id,
    }))
  );
  if (error) return { error: error.message };
  await auditar(
    "INSERTAR",
    "mantenimientos",
    parsed.data.vehicle_id,
    `Intervención conjunta del plan (${itemIds.length} ítems, ${parsed.data.fecha_realizado})`
  );
  return { error: null };
}
