"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermiso } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { hoyBogota } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";

const ROLES = ["ADMIN", "MANTENIMIENTO"] as const;

export interface PendienteFactura {
  id: number;
  vehicle_id: string;
  placa: string;
  fecha: string;
  descripcion: string;
  kilometraje: number | null;
  proveedor: string | null;
  motivo: "FACTURA_POR_LLEGAR" | "TRABAJO_PROPIO";
}

/** Registro con factura al que se puede asociar una anotación del mismo vehículo. */
export interface RegistroFacturado {
  id_manto: number;
  vehicle_id: string;
  fecha: string;
  numero_factura: string;
  proveedor: string | null;
  descripcion_trabajo: string | null;
}

export async function listarPendientesFactura(): Promise<{ pendientes: PendienteFactura[]; facturados: RegistroFacturado[]; error?: string }> {
  await requirePermiso("mantenimiento.ver.pendientes_factura");
  const { data, error } = await (createClient() as any)
    .from("maintenance_pending")
    .select("id, vehicle_id, fecha, descripcion, kilometraje, proveedor, motivo, vehicles(placa)")
    .is("cerrado_at", null)
    .order("fecha")
    .order("id")
    .limit(500);
  if (error) {
    console.error("[pendientes-factura] listar:", error.message);
    return { pendientes: [], facturados: [], error: "No se pudieron leer los pendientes." };
  }
  const pendientes: PendienteFactura[] = (data ?? []).map((p: any) => ({ ...p, placa: p.vehicles?.placa ?? "" }));
  if (pendientes.length === 0) return { pendientes, facturados: [] };

  const { data: facturados, error: errFacturados } = await createClient()
    .from("maintenance_records")
    .select("id_manto, vehicle_id, fecha, numero_factura, proveedor, descripcion_trabajo")
    .in("vehicle_id", [...new Set(pendientes.map((p) => p.vehicle_id))])
    .not("numero_factura", "is", null)
    .neq("numero_factura", "")
    .order("fecha", { ascending: false })
    // shortcut: las 500 más recientes entre los vehículos con anotaciones; buscar por número si se quedan cortas.
    .limit(500);
  if (errFacturados) console.error("[pendientes-factura] facturados:", errFacturados.message);
  return { pendientes, facturados: (facturados ?? []) as unknown as RegistroFacturado[] };
}

const nuevoSchema = z.object({
  vehicleId: z.string().guid("Elige el vehículo"),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  descripcion: z.string().trim().min(3, "Escribe qué se hizo").max(500),
  kilometraje: z.number().int().positive("El kilometraje debe ser mayor a cero").max(2_000_000).nullable(),
  proveedor: z.string().trim().max(120).nullable(),
  motivo: z.enum(["FACTURA_POR_LLEGAR", "TRABAJO_PROPIO"]),
});

export async function anotarPendienteFactura(input: z.infer<typeof nuevoSchema>): Promise<{ id?: number; error?: string }> {
  await requirePermiso("mantenimiento.crear.pendiente_factura");
  const parsed = nuevoSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const p = parsed.data;
  if (p.fecha > hoyBogota()) return { error: "La fecha no puede ser futura" };

  const { data, error } = await (createClient() as any)
    .from("maintenance_pending")
    .insert({ vehicle_id: p.vehicleId, fecha: p.fecha, descripcion: p.descripcion, kilometraje: p.kilometraje, proveedor: p.proveedor || null, motivo: p.motivo })
    .select("id")
    .single();
  if (error) return { error: "No se pudo guardar: " + error.message };
  await auditar("INSERTAR", "mantenimientos", p.vehicleId, `Trabajo sin factura anotado (${p.motivo === "TRABAJO_PROPIO" ? "propio" : "factura por llegar"}, ${p.fecha})`);
  revalidatePath("/mantenimientos/pendientes");
  return { id: data.id };
}

/** Cierra pendientes. Con `idManto` quedan enlazados al registro completo; sin él es un cierre a mano. */
export async function cerrarPendientesFactura(ids: number[], idManto?: number): Promise<{ error?: string }> {
  await requirePermiso("mantenimiento.editar.pendientes_factura");
  const parsed = z.array(z.number().int().positive()).min(1).max(50).safeParse(ids);
  if (!parsed.success) return { error: "Pendiente inválido" };

  const db = createClient() as any;
  let cierre = db
    .from("maintenance_pending")
    .update({ cerrado_at: new Date().toISOString(), maintenance_record_id: idManto ?? null })
    .in("id", parsed.data)
    .is("cerrado_at", null);
  if (idManto !== undefined) {
    // Una anotación solo se asocia a un registro de su mismo vehículo.
    const { data: registro, error: errRegistro } = await db.from("maintenance_records").select("vehicle_id").eq("id_manto", idManto).maybeSingle();
    if (errRegistro || !registro) return { error: "No encontramos ese mantenimiento." };
    cierre = cierre.eq("vehicle_id", registro.vehicle_id);
  }
  const { data, error } = await cierre.select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Ese pendiente ya estaba cerrado." };
  await auditar("MODIFICAR", "mantenimientos", idManto ?? parsed.data[0], `Pendiente(s) de factura cerrado(s): ${parsed.data.join(", ")}`);
  revalidatePath("/mantenimientos/pendientes");
  revalidatePath("/mantenimientos/cargar-facturas");
  return {};
}
