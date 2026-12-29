"use server";

import { createClient } from "@/lib/supabase/server";
import { auditar } from "@/lib/auditoria";
import { revalidatePath } from "next/cache";
import type { VehicleFormData } from "@/lib/validations";
import {
  vehicleSchema,
  vehicleSpecsSchema,
  vehicleGeneralSchema,
  type VehicleSpecsFormData,
  type VehicleGeneralFormData,
} from "@/lib/validations";
import { z } from "zod";
import { revisarCambioPlaca } from "@/lib/vehiculo-placa";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { centroVisible } from "@/lib/auth-utils";
import { errorSiVehiculoDeOtroCentro } from "@/lib/vehiculo-centro";

const fechaKmRegex = z
  .string()
  .min(1)
  .refine((s) => !Number.isNaN(Date.parse(s)), "Fecha inválida");

const registrarKmVehSchema = z.object({
  vehicleId: z.string().guid("ID de vehículo inválido"),
  fecha: fechaKmRegex,
  lecturaKilometraje: z.number().int().positive("El kilometraje debe ser mayor a cero"),
});

export async function registrarKilometrajeVehiculo(input: z.infer<typeof registrarKmVehSchema>) {
  const profile = await requirePermiso("vehiculos.crear.kilometraje_vehiculo");
  const parsed = registrarKmVehSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const { vehicleId: vid, fecha: fechaVal, lecturaKilometraje: kmVal } = parsed.data;
  const supabase = createClient();
  const otroCentro = await errorSiVehiculoDeOtroCentro(supabase, profile, vid);
  if (otroCentro) return { error: otroCentro };

  const { data: ultimo } = await supabase
    .from("mileage_logs")
    .select("lectura_kilometraje")
    .eq("vehicle_id", vid)
    .order("fecha", { ascending: false })
    .limit(1)
    .maybeSingle();

  const ultimoKm = ultimo?.lectura_kilometraje ?? 0;
  if (kmVal < ultimoKm) {
    return { error: `El kilometraje no puede ser menor al último registrado (${ultimoKm})` };
  }

  const { error } = await supabase.from("mileage_logs").upsert(
    {
      vehicle_id: vid,
      fecha: fechaVal,
      lectura_kilometraje: kmVal,
    },
    { onConflict: "vehicle_id,fecha" }
  );

  if (error) return { error: error.message };
  await auditar("MODIFICAR", "vehiculos", vid, `Kilometraje registrado: ${kmVal} km (${fechaVal})`);
  revalidatePath("/vehiculos");
  revalidatePath(`/vehiculos/${vid}`);
  revalidatePath("/");
  return { success: true };
}

export async function getVehiculos() {
  const supabase = createClient();
  const { data } = await supabase
    .from("vehicles")
    .select(`*, operational_centers(id, nombre, codigo)`)
    .order("placa");
  return data || [];
}

export async function getVehiculoPorId(id: string) {
  const supabase = createClient();
  const { data } = await supabase
    .from("vehicles")
    .select(`*, operational_centers(id, nombre, codigo)`)
    .eq("id", id)
    .single();
  return data;
}

export async function crearVehiculo(formData: VehicleFormData) {
  await requirePermiso("vehiculos.crear.vehiculo");
  const parsed = vehicleSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();

  // Obtener el codigo del centro para guardar en centro_operativo (compatibilidad)
  const fd = parsed.data;

  const { data: centro } = await supabase
    .from("operational_centers")
    .select("codigo, nombre")
    .eq("id", fd.centro_operativo_id)
    .single();

  const { data: nuevo, error } = await supabase.from("vehicles").insert({
    placa: fd.placa.toUpperCase(),
    marca: fd.marca || null,
    modelo: fd.modelo || null,
    linea: fd.linea || null,
    tipo_combustible: fd.tipo_combustible || null,
    tipo_llantas: fd.tipo_llantas || null,
    tipo_bombillos: fd.tipo_bombillos || null,
    bombilleria_farolas: fd.bombilleria_farolas || null,
    bombilleria_stops: fd.bombilleria_stops || null,
    bombilleria_direccionales: fd.bombilleria_direccionales || null,
    tipo_refrigerante: fd.tipo_refrigerante || null,
    aceite_usado: fd.aceite_usado || null,
    ref_filtro_aire_motor: fd.ref_filtro_aire_motor || null,
    ref_filtro_aceite: fd.ref_filtro_aceite || null,
    ref_filtro_combustible: fd.ref_filtro_combustible || null,
    bateria_principal: fd.bateria_principal || null,
    bateria_auxiliar: fd.bateria_auxiliar || null,
    notas: fd.notas || null,
    vencimiento_soat: fd.vencimiento_soat || null,
    vencimiento_tecnicomecanica: fd.vencimiento_tecnicomecanica || null,
    costo_soat_anual: fd.costo_soat_anual ?? null,
    costo_tecnomecanica_anual: fd.costo_tecnomecanica_anual ?? null,
    costo_poliza_anual: fd.costo_poliza_anual ?? null,
    centro_operativo: centro?.codigo || "OTRO",
    centro_operativo_id: fd.centro_operativo_id,
    tipo_plan: fd.tipo_plan ?? "KM",
    tipo_vehiculo: fd.tipo_vehiculo ?? null,
    estado_actual: "OPERATIVO",
  }).select("id").single();

  if (error) return { error: error.message };
  await auditar("INSERTAR", "vehiculos", (nuevo as { id: string } | null)?.id ?? "", "Vehículo creado");
  revalidatePath("/configuracion");
  revalidatePath("/vehiculos");
  return { success: true, vehicleId: (nuevo as { id: string } | null)?.id ?? null };
}

export async function actualizarVehiculo(id: string, formData: VehicleFormData, motivoPlaca?: string) {
  const profile = await requirePermiso("vehiculos.editar.vehiculo");
  const idParsed = z.string().guid("ID de vehículo inválido").safeParse(id);
  if (!idParsed.success) return { error: idParsed.error.issues[0]?.message ?? "Datos inválidos" };

  const parsed = vehicleSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const fd = parsed.data;

  const otroCentro = await errorSiVehiculoDeOtroCentro(supabase, profile, idParsed.data);
  if (otroCentro) return { error: otroCentro };
  const centroPropio = centroVisible(profile);
  if (centroPropio && fd.centro_operativo_id !== centroPropio.id) {
    return { error: "No puedes cambiar el centro operativo de un vehículo." };
  }

  const { data: actual } = await supabase.from("vehicles").select("placa").eq("id", idParsed.data).single();
  if (!actual) return { error: "Vehículo no encontrado" };
  const placaActual = (actual as { placa: string }).placa;
  const permisos = await getMisPermisos();
  const cambio = revisarCambioPlaca(placaActual, fd.placa, permisos.includes("vehiculos.editar.placa"), motivoPlaca);
  if ("error" in cambio) return { error: cambio.error };
  if (cambio.cambia) {
    const { data: otro } = await supabase.from("vehicles").select("id").eq("placa", cambio.nueva).neq("id", idParsed.data).maybeSingle();
    if (otro) return { error: `Ya existe otro vehículo con la placa ${cambio.nueva}.` };
  }

  const { data: centro } = await supabase
    .from("operational_centers")
    .select("codigo")
    .eq("id", fd.centro_operativo_id)
    .single();

  const { error } = await supabase
    .from("vehicles")
    .update({
      // Antes el servidor aceptaba cualquier placa que llegara; ahora solo cambia con la regla de revisarCambioPlaca.
      placa: cambio.cambia ? cambio.nueva : placaActual,
      marca: fd.marca || null,
      modelo: fd.modelo || null,
      linea: fd.linea || null,
      tipo_combustible: fd.tipo_combustible || null,
      // El tipo decide el preoperacional y la lista de farmacia: lo cambia quien ya lo puede cargar por hoja de vida.
      ...(fd.tipo_vehiculo !== undefined && permisos.includes("vehiculos.crear.vehiculo") ? { tipo_vehiculo: fd.tipo_vehiculo } : {}),
      tipo_llantas: fd.tipo_llantas || null,
      tipo_bombillos: fd.tipo_bombillos || null,
      bombilleria_farolas: fd.bombilleria_farolas || null,
      bombilleria_stops: fd.bombilleria_stops || null,
      bombilleria_direccionales: fd.bombilleria_direccionales || null,
      tipo_refrigerante: fd.tipo_refrigerante || null,
      aceite_usado: fd.aceite_usado || null,
      ref_filtro_aire_motor: fd.ref_filtro_aire_motor || null,
      ref_filtro_aceite: fd.ref_filtro_aceite || null,
      ref_filtro_combustible: fd.ref_filtro_combustible || null,
      bateria_principal: fd.bateria_principal || null,
      bateria_auxiliar: fd.bateria_auxiliar || null,
      notas: fd.notas || null,
      vencimiento_soat: fd.vencimiento_soat || null,
      vencimiento_tecnicomecanica: fd.vencimiento_tecnicomecanica || null,
      // Los costos anuales y el tipo de plan no los toca quien está limitado a su centro (Regulación).
      ...(centroPropio
        ? {}
        : {
            tipo_plan: fd.tipo_plan,
            costo_soat_anual: fd.costo_soat_anual ?? null,
            costo_tecnomecanica_anual: fd.costo_tecnomecanica_anual ?? null,
            costo_poliza_anual: fd.costo_poliza_anual ?? null,
          }),
      centro_operativo: centro?.codigo || "OTRO",
      centro_operativo_id: fd.centro_operativo_id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", idParsed.data);

  if (error) {
    if (error.code === "23505") return { error: `Ya existe otro vehículo con la placa ${fd.placa.toUpperCase()}.` };
    return { error: error.message };
  }
  if (cambio.cambia) {
    // Los ítems del plan que aplican a una sola placa la guardan como texto: se mueven con ella.
    const { error: errPlan } = await (supabase as any)
      .from("maintenance_plan_items")
      .update({ aplica_a: cambio.nueva })
      .eq("aplica_a", cambio.anterior);
    await auditar(
      "MODIFICAR",
      "vehiculos",
      idParsed.data,
      `Placa corregida de ${cambio.anterior} a ${cambio.nueva}. Motivo: ${motivoPlaca!.trim()}`
    );
    if (errPlan) {
      console.error("[vehiculos] no se movieron los ítems del plan de la placa anterior:", errPlan.code, errPlan.message);
      // La placa ya quedó guardada: las páginas que la muestran deben refrescarse antes de avisar del error.
      revalidatePath("/configuracion");
      revalidatePath("/vehiculos");
      revalidatePath(`/vehiculos/${idParsed.data}`);
      return { error: `La placa quedó corregida, pero los ítems del plan de mantenimiento que decían ${cambio.anterior} no se actualizaron. Avisa a soporte.` };
    }
  }
  await auditar("MODIFICAR", "vehiculos", idParsed.data, "Vehículo actualizado");
  revalidatePath("/configuracion");
  revalidatePath("/vehiculos");
  revalidatePath(`/vehiculos/${idParsed.data}`);
  return { success: true };
}

export async function actualizarEspecificacionesVehiculo(formData: VehicleSpecsFormData) {
  const profile = await requirePermiso("vehiculos.editar.especificaciones_vehiculo");
  const parsed = vehicleSpecsSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const fd = parsed.data;
  const otroCentro = await errorSiVehiculoDeOtroCentro(supabase, profile, fd.vehicleId);
  if (otroCentro) return { error: otroCentro };
  const { error } = await supabase
    .from("vehicles")
    .update({
      tipo_llantas: fd.tipo_llantas.trim(),
      aceite_usado: fd.aceite_usado.trim(),
      ref_filtro_aceite: fd.ref_filtro_aceite.trim(),
      ref_filtro_aire_motor: fd.ref_filtro_aire_motor.trim(),
      bombilleria_farolas: fd.bombilleria_farolas.trim(),
      bombilleria_stops: fd.bombilleria_stops.trim(),
      bombilleria_direccionales: fd.bombilleria_direccionales.trim(),
      tipo_refrigerante: fd.tipo_refrigerante.trim(),
      bateria_principal: fd.bateria_principal.trim(),
      bateria_auxiliar: fd.bateria_auxiliar.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", fd.vehicleId);

  if (error) return { error: error.message };
  await auditar("MODIFICAR", "vehiculos", fd.vehicleId, "Especificaciones del vehículo actualizadas");
  revalidatePath(`/vehiculos/${fd.vehicleId}`);
  revalidatePath("/vehiculos");
  revalidatePath("/");
  return { success: true };
}

export async function actualizarInformacionGeneralVehiculo(formData: VehicleGeneralFormData) {
  const profile = await requirePermiso("vehiculos.editar.especificaciones_vehiculo");
  const parsed = vehicleGeneralSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const fd = parsed.data;
  const otroCentro = await errorSiVehiculoDeOtroCentro(supabase, profile, fd.vehicleId);
  if (otroCentro) return { error: otroCentro };
  const centroPropio = centroVisible(profile);
  if (centroPropio && fd.centro_operativo_id !== centroPropio.id) {
    return { error: "No puedes cambiar el centro operativo de un vehículo." };
  }
  const { data: centro } = await supabase
    .from("operational_centers")
    .select("codigo")
    .eq("id", fd.centro_operativo_id)
    .single();
  const cambiaTipo = fd.tipo_vehiculo !== undefined && (await getMisPermisos()).includes("vehiculos.crear.vehiculo");

  const { error } = await supabase
    .from("vehicles")
    .update({
      ...(cambiaTipo ? { tipo_vehiculo: fd.tipo_vehiculo } : {}),
      marca: fd.marca || null,
      modelo: fd.modelo || null,
      linea: fd.linea || null,
      tipo_combustible: fd.tipo_combustible || null,
      combustible: fd.tipo_combustible || null,
      centro_operativo: centro?.codigo || "OTRO",
      centro_operativo_id: fd.centro_operativo_id,
      vencimiento_soat: fd.vencimiento_soat || null,
      vencimiento_rtm: fd.vencimiento_rtm || null,
      vencimiento_tecnicomecanica: fd.vencimiento_tecnicomecanica || null,
      // Los costos anuales no los toca quien está limitado a su centro (Regulación).
      ...(centroPropio
        ? {}
        : {
            costo_soat_anual: fd.costo_soat_anual ?? null,
            costo_tecnomecanica_anual: fd.costo_tecnomecanica_anual ?? null,
            costo_poliza_anual: fd.costo_poliza_anual ?? null,
          }),
      updated_at: new Date().toISOString(),
    })
    .eq("id", fd.vehicleId);

  if (error) return { error: error.message };
  await auditar("MODIFICAR", "vehiculos", fd.vehicleId, "Información general del vehículo actualizada");
  revalidatePath(`/vehiculos/${fd.vehicleId}`);
  revalidatePath("/vehiculos");
  revalidatePath("/");
  return { success: true };
}

export async function eliminarVehiculo(id: string) {
  await requirePermiso("vehiculos.eliminar.vehiculo");
  const idParsed = z.string().guid("ID de vehículo inválido").safeParse(id);
  if (!idParsed.success) return { error: idParsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();

  // Verificar si tiene mantenimientos
  const { count } = await supabase
    .from("maintenance_records")
    .select("*", { count: "exact", head: true })
    .eq("vehicle_id", idParsed.data);

  if (count && count > 0) {
    return {
      error: `No se puede eliminar: el vehículo tiene ${count} registro(s) de mantenimiento.`,
    };
  }

  // FDC (159): un vehículo que salió de la empresa conserva su rastro; no se borra (la FK de la bitácora lo impide).
  const { count: movimientosCirculacion } = await (supabase as any)
    .from("vehicle_circulacion_historial")
    .select("id", { count: "exact", head: true })
    .eq("vehicle_id", idParsed.data);
  if (movimientosCirculacion && movimientosCirculacion > 0) {
    return { error: "No se puede eliminar: el vehículo tiene historial de circulación (retiros o reintegros)." };
  }

  const { error } = await supabase.from("vehicles").delete().eq("id", idParsed.data);
  if (error) return { error: error.message };
  await auditar("ELIMINAR", "vehiculos", idParsed.data, "Vehículo eliminado");
  revalidatePath("/configuracion");
  revalidatePath("/vehiculos");
  return { success: true };
}
