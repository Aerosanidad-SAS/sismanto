"use server";

import { createClient } from "@/lib/supabase/server";
import { auditar } from "@/lib/auditoria";
import { revalidatePath } from "next/cache";
import type { MaintenanceFormData } from "@/lib/validations";
import { maintenanceSchema } from "@/lib/validations";
import { requirePermiso, getMisPermisos } from "@/app/api/actions/auth";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { diaEnBogota } from "@/lib/fechas";
import { getAlertsForVehicle, getPlanItems } from "@/app/api/actions/plan-mantenimiento";
import { errorMotivoRechazo, trabajosParaRegistro, type TrabajoRegistro } from "@/lib/registro-plan";
import {
  esRutaSoporteDe,
  rutaSoporte,
  SOPORTE_BUCKET,
  SOPORTE_FORMATOS,
  SOPORTE_TAMANO_MAXIMO,
  tipoSoportePorContenido,
} from "@/lib/soporte-mantenimiento";
import { revisarCargaSobreFdc } from "@/lib/vehiculos-circulacion";

async function getUltimoKilometraje(vehicleId: string): Promise<number> {
  const supabase = createClient();
  const { data } = await supabase
    .from("mileage_logs")
    .select("lectura_kilometraje")
    .eq("vehicle_id", vehicleId)
    .order("fecha", { ascending: false })
    .limit(1)
    .single();

  return data?.lectura_kilometraje || 0;
}

async function countNovedadesAbiertas(vehicleId: string): Promise<number> {
  const supabase = createClient();
  const { count } = await supabase
    .from("incidents")
    .select("*", { count: "exact", head: true })
    .eq("vehicle_id", vehicleId)
    .eq("estado", "ABIERTO");

  return count || 0;
}

export async function crearMantenimiento(formData: MaintenanceFormData) {
  const perfil = await requirePermiso("mantenimiento.crear.mantenimiento");
  const parsed = maintenanceSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const payload = parsed.data;
  // El soporte ya está subido (ver `subirSoporteMantenimiento`): si el registro no se completa, se quita para no dejar huérfanos.
  if (payload.soportePath && !esRutaSoporteDe(perfil.user_id, payload.soportePath)) return { error: "Soporte inválido. Súbelo de nuevo." };
  const quitarSoporte = async () => {
    if (payload.soportePath) await supabase.storage.from(SOPORTE_BUCKET).remove([payload.soportePath]);
  };
  // La ruta debe corresponder a un archivo realmente subido: sin esto se podría marcar «con soporte» una ruta inventada.
  if (payload.soportePath) {
    const [carpeta, nombre] = payload.soportePath.split("/");
    const { data: existente } = await supabase.storage.from(SOPORTE_BUCKET).list(carpeta, { search: nombre, limit: 1 });
    if (!existente?.some((o) => o.name === nombre)) return { error: "Soporte inválido. Súbelo de nuevo." };
  }

  // FDC (159): sobre un vendido solo carga el ADMIN (override con el botón del formulario), y queda en la auditoría.
  const fdc = await revisarCargaSobreFdc(supabase, payload.vehicleId, (await getMisPermisos()).includes("vehiculos.gestionar.circulacion"));
  if ("error" in fdc) {
    await quitarSoporte();
    return { error: fdc.error };
  }
  if (fdc.override) await auditar("MODIFICAR", "vehiculos", payload.vehicleId, `Override de Administrador: mantenimiento sobre ${fdc.placa ?? "un vehículo"} fuera de circulación`);

  try {
    // 1. Validar que el kilometraje sea >= al último registrado
    const ultimoKm = await getUltimoKilometraje(payload.vehicleId);
    if (payload.kilometrajeActual < ultimoKm) {
      await quitarSoporte();
      return {
        error: `Kilometraje inválido. Último registrado: ${ultimoKm}`,
      };
    }

    // 2. Registro + cumplimiento de los trabajos del plan marcados, en una sola transacción (migración 175).
    const fecha = diaEnBogota(payload.fecha);
    const { data: idManto, error } = await (supabase as any).rpc("registrar_mantenimiento", {
      p_record: {
        vehicle_id: payload.vehicleId,
        fecha,
        kilometraje_actual: payload.kilometrajeActual,
        tipo: payload.tipo,
        categoria_id: payload.categoriaId,
        descripcion_trabajo: payload.descripcionTrabajo,
        proveedor: payload.proveedor,
        supplier_id: payload.supplierId || null,
        valor: payload.valor,
        numero_factura: payload.numeroFactura || null,
        tiempo_fuera_servicio_horas: payload.tiempoFueraServicioHoras || 0,
        notas_adicionales: payload.notasAdicionales || null,
        incident_id: payload.incidentId || null,
        soporte_path: payload.soportePath || null,
        // Regla de Airplan: un correctivo se puede guardar sin soporte, pero queda marcado «sin soporte».
        requiere_soporte: payload.tipo === "CORRECTIVO",
      },
      p_plan_item_ids: payload.planItemIds ?? [],
    });

    if (error) {
      await quitarSoporte();
      return { error: error.message };
    }
    const manto = { id_manto: idManto as number };

    // 3. Si cierra una novedad, actualizar incident
    if (payload.incidentId) {
      await supabase
        .from("incidents")
        .update({
          estado: "CERRADO",
          fecha_cierre: new Date().toISOString(),
          mantenimiento_cierre_id: manto.id_manto,
        })
        .eq("id", payload.incidentId);
    }

    // 4. Registrar el kilometraje en mileage_logs
    await supabase.from("mileage_logs").upsert(
      {
        vehicle_id: payload.vehicleId,
        fecha,
        lectura_kilometraje: payload.kilometrajeActual,
      },
      { onConflict: "vehicle_id,fecha" }
    );

    // 5. Si el vehículo estaba fuera de servicio, evaluar si debe volver a operativo
    if (payload.incidentId) {
      const novedadesAbiertas = await countNovedadesAbiertas(payload.vehicleId);
      if (novedadesAbiertas === 0) {
        await supabase
          .from("vehicles")
          .update({ estado_actual: "OPERATIVO" })
          .eq("id", payload.vehicleId);
      }
    }

    await auditar("INSERTAR", "mantenimientos", payload.vehicleId, "Mantenimiento registrado");
    revalidatePath("/mantenimientos");
    revalidatePath(`/vehiculos/${payload.vehicleId}`);
    revalidatePath("/proximos-mantenimientos");
    revalidatePath("/");
    revalidatePath("/novedades");

    return { success: true, data: manto, cumplidos: (payload.planItemIds ?? []).length };
  } catch (error) {
    await quitarSoporte();
    return {
      error: error instanceof Error ? error.message : "Error desconocido",
    };
  }
}
/**
 * Sube el soporte de un mantenimiento (factura, orden de trabajo o foto) al bucket privado. El tipo se valida por el contenido
 * del archivo, no por su nombre; el nombre lo genera el servidor y va en la carpeta del usuario. Devuelve la ruta para pasarla
 * a `crearMantenimiento`.
 */
export async function subirSoporteMantenimiento(formData: FormData): Promise<{ path: string } | { error: string }> {
  const perfil = await requirePermiso("mantenimiento.crear.mantenimiento");
  const archivo = formData.get("soporte");
  if (!(archivo instanceof File) || archivo.size === 0) return { error: "Elige un archivo" };
  if (archivo.size > SOPORTE_TAMANO_MAXIMO) return { error: "El soporte no puede pesar más de 8 MB" };
  const tipo = tipoSoportePorContenido(new Uint8Array(await archivo.slice(0, 16).arrayBuffer()));
  if (!tipo) return { error: `El soporte debe ser un archivo ${SOPORTE_FORMATOS}` };

  const path = rutaSoporte(perfil.user_id, randomUUID(), tipo);
  const { error } = await createClient()
    .storage.from(SOPORTE_BUCKET)
    .upload(path, archivo, { contentType: tipo.mime, cacheControl: "3600", upsert: false });
  if (error) return { error: "No se pudo subir el soporte: " + error.message };
  return { path };
}

/** URL firmada (1 hora) para abrir el soporte de un mantenimiento; el bucket es privado. */
export async function urlSoporteMantenimiento(idManto: number): Promise<{ url: string } | { error: string }> {
  await requirePermiso("mantenimiento.ver.soporte_mantenimiento");
  if (!Number.isInteger(idManto) || idManto <= 0) return { error: "ID inválido" };
  const supabase = createClient();
  const { data } = await supabase.from("maintenance_records").select("soporte_path").eq("id_manto", idManto).maybeSingle();
  const ruta = (data as { soporte_path: string | null } | null)?.soporte_path;
  if (!ruta) return { error: "Este mantenimiento no tiene soporte" };
  const firmada = await supabase.storage.from(SOPORTE_BUCKET).createSignedUrl(ruta, 3600);
  if (firmada.error || !firmada.data?.signedUrl) return { error: "No se pudo abrir el soporte" };
  return { url: firmada.data.signedUrl };
}

export async function getUltimoKilometrajeVehiculo(vehicleId: string) {
  return await getUltimoKilometraje(vehicleId);
}

export async function actualizarMantenimientoCampo(
  idManto: number,
  campos: {
    tipo?: "PREVENTIVO" | "CORRECTIVO";
    categoriaId?: number | null;
    descripcionTrabajo?: string;
  }
): Promise<{ success?: boolean; error?: string }> {
  await requirePermiso("mantenimiento.editar.factura_mantenimiento");

  if (!idManto) return { error: "ID inválido" };

  const payload: Record<string, unknown> = {};
  if (campos.tipo !== undefined) payload.tipo = campos.tipo;
  if (campos.categoriaId !== undefined) payload.categoria_id = campos.categoriaId;
  if (campos.descripcionTrabajo !== undefined) {
    if (campos.descripcionTrabajo.trim().length < 3) return { error: "Descripción muy corta" };
    payload.descripcion_trabajo = campos.descripcionTrabajo.trim();
  }

  if (Object.keys(payload).length === 0) return { error: "Sin campos para actualizar" };

  const supabase = createClient();
  const { error } = await supabase
    .from("maintenance_records")
    .update(payload)
    .eq("id_manto", idManto);

  if (error) return { error: error.message };

  await auditar("MODIFICAR", "mantenimientos", idManto, "Mantenimiento actualizado");
  revalidatePath("/mantenimientos");
  revalidatePath("/");
  return { success: true };
}

export async function getNovedadesAbiertasPorVehiculo(vehicleId: string) {
  const supabase = createClient();
  const { data } = await supabase
    .from("incidents")
    .select("id, descripcion, severidad, fecha_reporte")
    .eq("vehicle_id", vehicleId)
    .eq("estado", "ABIERTO")
    .order("fecha_reporte", { ascending: false });

  return data || [];
}

// ── Plan preventivo en el registro (migración 175) ─────────────────────────────────────────────────────────────

/** Trabajos del plan del vehículo con su estado, para las casillas del registro. Vacío si no tiene plan. */
export async function getTrabajosPlan(vehicleId: string): Promise<TrabajoRegistro[]> {
  await requirePermiso("mantenimiento.crear.mantenimiento");
  if (!z.string().guid().safeParse(vehicleId).success) return [];
  const [items, alertas] = await Promise.all([getPlanItems(vehicleId), getAlertsForVehicle(vehicleId)]);
  return trabajosParaRegistro(items, alertas);
}

const idMantoSchema = z.number().int().positive();

/** Trabajos del plan del vehículo del registro y los que ese registro cumplió. */
export async function getCumplimientoRegistro(
  idManto: number
): Promise<{ trabajos: TrabajoRegistro[]; marcados: number[] } | { error: string }> {
  await requirePermiso("mantenimiento.crear.mantenimiento");
  if (!idMantoSchema.safeParse(idManto).success) return { error: "ID inválido" };
  const supabase = createClient() as any;
  const [{ data: registro }, { data: logs }] = await Promise.all([
    supabase.from("maintenance_records").select("vehicle_id").eq("id_manto", idManto).maybeSingle(),
    supabase.from("vehicle_maintenance_log").select("plan_item_id").eq("maintenance_record_id", idManto),
  ]);
  if (!registro) return { error: "No encontramos ese mantenimiento." };
  const [items, alertas] = await Promise.all([getPlanItems(registro.vehicle_id), getAlertsForVehicle(registro.vehicle_id)]);
  return {
    trabajos: trabajosParaRegistro(items, alertas),
    marcados: ((logs ?? []) as { plan_item_id: number }[]).map((l) => l.plan_item_id),
  };
}

/** Corrige qué trabajos del plan cubrió un registro: agrega o quita cumplimientos (RPC, en una transacción). */
export async function corregirCumplimiento(idManto: number, planItemIds: number[]): Promise<{ error: string | null }> {
  await requirePermiso("mantenimiento.crear.mantenimiento");
  const ok = z.object({ id: idMantoSchema, ids: z.array(z.number().int().positive()).max(50) }).safeParse({ id: idManto, ids: planItemIds });
  if (!ok.success) return { error: "Datos inválidos" };
  const supabase = createClient() as any;
  const { error } = await supabase.rpc("actualizar_cumplimiento_registro", { p_id_manto: idManto, p_plan_item_ids: ok.data.ids });
  if (error) return { error: error.message };
  await auditar("MODIFICAR", "mantenimientos", idManto, `Cumplimiento del plan corregido (${ok.data.ids.length} trabajos)`);
  revalidatePath("/mantenimientos");
  revalidatePath("/proximos-mantenimientos");
  return { error: null };
}

/**
 * Aprobar o rechazar un registro (solo ADMIN; el trigger de la 175 también lo exige). Aprobar suma el costo;
 * rechazar lo saca de costos y borra el cumplimiento del plan que había hecho.
 */
export async function aprobarMantenimiento(idManto: number, aprobar: boolean, motivo = ""): Promise<{ error: string | null }> {
  await requirePermiso("mantenimiento.gestionar.aprobacion");
  if (!idMantoSchema.safeParse(idManto).success) return { error: "ID inválido" };
  if (!aprobar) {
    const sinMotivo = errorMotivoRechazo(motivo);
    if (sinMotivo) return { error: sinMotivo };
  }
  const supabase = createClient() as any;
  const { data, error } = await supabase
    .from("maintenance_records")
    .update(aprobar ? { estado_aprobacion: "APROBADO", motivo_rechazo: null } : { estado_aprobacion: "RECHAZADO", motivo_rechazo: motivo.trim() })
    .eq("id_manto", idManto)
    .eq("estado_aprobacion", "PENDIENTE")
    .select("id_manto");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Ese mantenimiento ya no está pendiente. Recarga la página." };
  await auditar("MODIFICAR", "mantenimientos", idManto, aprobar ? "Mantenimiento aprobado" : `Mantenimiento rechazado: ${motivo.trim()}`);
  revalidatePath("/mantenimientos");
  revalidatePath("/proximos-mantenimientos");
  revalidatePath("/");
  return { error: null };
}
