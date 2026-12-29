"use server";

import { hoyBogota } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";
import { auditar } from "@/lib/auditoria";
import { requirePermiso, getMisPermisos } from "./auth";
import { revalidatePath } from "next/cache";
import {
  dailyCheckSchema,
  ovemFuelLogSchema,
  roadAccidentSchema,
  supplyCheckSchema,
  updateKilometrajeOdometerSchema,
} from "@/lib/validations";
import type { RoadAccidentFormData } from "@/lib/validations";
import { catalogoSinSeveridad, itemsEvaluados, validarPreoperacional, type ItemCatalogo } from "@/lib/preoperacional";
import { mensajeErrorGuardado } from "@/lib/errores-guardado";
import { validarKmContraHistorial, ultimoKmHastaFecha } from "@/lib/kilometraje-servidor";
import { faltaConfirmarSalto } from "@/lib/ovem-portal";
import { resumenSiFallaElMotor } from "@/lib/preoperacional-alertas";
import { registrarHallazgosPreoperacional } from "@/lib/preoperacional-hallazgos";
import { abogadoDeclarado, MIN_FOTOS_DOCUMENTOS, normalizarCedula, normalizarPlaca } from "@/lib/siniestro-datos";
import { siniestroPideNoApto } from "@/lib/solicitud-no-apto";
import { crearSolicitudNoApto, tieneNoAptoPendiente } from "./solicitudes-no-apto";
import { errorSiFueraDeCirculacion, revisarCargaSobreFdc } from "@/lib/vehiculos-circulacion";

/** Día de Colombia, igual que daily_checks y supply_checks. Las políticas RLS lo comparan con `hoy_bogota()` (migración 088), no con CURRENT_DATE (UTC). */
function hoyOvem() {
  return hoyBogota();
}

export async function getChecklistItemsActivos(lista: "PREOPERACIONAL" | "DOTACION" = "PREOPERACIONAL") {
  const supabase = createClient();
  // `severidad_falla` (094) decide qué falla es CRÍTICA y saca el vehículo de servicio: si no se pide aquí, el motor de
  // alertas la recibe vacía y toda falla queda como MEDIA.
  // Con la migración 131 el ítem trae su grupo configurable; un grupo desactivado oculta sus ítems.
  const conGrupo = await supabase
    .from("checklist_items")
    .select(
      "id, categoria, descripcion, cantidad_esperada, orden, activo, tipos_vehiculo, severidad_falla, group_id, es_inventario, checklist_groups(nombre, orden, activo)"
    )
    .eq("activo", true)
    .eq("lista", lista)
    .order("orden", { ascending: true });
  if (!conGrupo.error) {
    return ((conGrupo.data ?? []) as any[]).filter((it) => it.checklist_groups?.activo !== false);
  }
  console.error("[checklist] consulta con grupos falló (¿migración 131 sin aplicar?), se usa la de siempre:", conGrupo.error.message);

  const { data, error } = await supabase
    .from("checklist_items")
    .select("id, categoria, descripcion, cantidad_esperada, orden, activo, tipos_vehiculo, severidad_falla")
    .eq("activo", true)
    .eq("lista", lista)
    .order("orden", { ascending: true });
  if (!error) return data || [];

  // Sin la migración 096 no existe `tipos_vehiculo` o sin la 094 `severidad_falla`: se intenta sin ellas.
  console.error("[checklist] consulta completa falló, se reintenta con menos columnas:", error.message);
  const { data: sinSeveridad, error: errorSinSeveridad } = await supabase
    .from("checklist_items")
    .select("id, categoria, descripcion, cantidad_esperada, orden, activo, tipos_vehiculo")
    .eq("activo", true)
    .eq("lista", lista)
    .order("orden", { ascending: true });
  if (!errorSinSeveridad) return sinSeveridad || [];

  // Sin la migración 060 no existe `lista`: el preoperacional sigue funcionando
  // con el catálogo completo (antes de 060 todo era preoperacional).
  if (lista === "DOTACION") return [];
  const { data: legacy } = await supabase
    .from("checklist_items")
    .select("id, categoria, descripcion, cantidad_esperada, orden, activo")
    .eq("activo", true)
    .order("orden", { ascending: true });
  return legacy || [];
}

export async function getAssignedVehicles(userId: string) {
  const supabase = createClient();
  const hoy = hoyBogota();

  const { data } = await supabase
    .from("vehicle_assignments")
    .select(`
      id,
      vehicle_id,
      fecha_inicio,
      fecha_fin,
      vehicles(id, placa, marca, modelo, estado_actual)
    `)
    .eq("user_id", userId)
    .eq("activo", true)
    .lte("fecha_inicio", hoy)
    .or(`fecha_fin.is.null,fecha_fin.gte.${hoy}`);

  return (data || []).map((a: any) => ({
    ...a.vehicles,
    assignment_id: a.id,
  }));
}

export async function getVehiculoPorOVEM(userId: string, vehicleId: string) {
  const vehicles = await getAssignedVehicles(userId);
  return vehicles.find((v: any) => v.id === vehicleId) || null;
}

export async function submitDailyCheck(data: {
  userId: string;
  vehicleId: string;
  fecha: string;
  kilometrajeInicial: number;
  kilometrajeFinal?: number;
  saltoKmConfirmado?: number;
  observaciones?: string;
  items?: Array<{
    checklistItemId: number;
    estado: "OK" | "FALLA" | "NO_APLICA";
    cantidadOk?: number;
    observacion?: string;
  }>;
}) {
  const parsed = dailyCheckSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const row = parsed.data;

  // Solo el OVEM registra su propio preoperacional (la política insert_daily_checks tampoco deja a otro rol).
  const profile = await requirePermiso("ovem.crear.daily_check");
  if (profile.user_id !== row.userId) return { error: "No autorizado" };

  // Bloqueo provisional (migración 113): mientras una solicitud de NO APTO espera aval, el OVEM no opera ese
  // vehículo — ni siquiera para registrar el preoperacional del día. No hay vuelta circular: una solicitud de
  // NO APTO solo nace de un siniestro (reportRoadAccident), nunca de este propio envío.
  if (await tieneNoAptoPendiente(row.vehicleId)) {
    return { error: "Este vehículo tiene una solicitud de NO APTO pendiente de aval — no se puede operar hasta que se resuelva." };
  }
  // FDC (159): un vehículo vendido no tiene preoperacional (la base de datos también lo rechaza).
  const fdc = await errorSiFueraDeCirculacion(createClient(), row.vehicleId);
  if (fdc) return { error: fdc };

  // El día lo pone el servidor: un preoperacional es de hoy, no de la fecha que mande el navegador (migración 090).
  const fecha = hoyOvem();

  const catalogo = await getChecklistItemsActivos("PREOPERACIONAL");
  // Si el ADMIN desactivó o eliminó un ítem mientras el OVEM llenaba la lista, esa respuesta se ignora en vez de rechazar todo el
  // envío (en el celular, sin señal, sería peor que perder una respuesta). Los ítems que FALTAN sí se siguen exigiendo.
  const idsActivos = new Set((catalogo as Array<{ id: number }>).map((c) => c.id));
  const itemsEnviados = (row.items ?? []).filter((it) => idsActivos.has(it.checklistItemId));
  const errorChecklist = validarPreoperacional(catalogo, itemsEnviados);
  if (errorChecklist) return { error: errorChecklist };

  // El km solo se queda igual o aumenta frente a TODO lo registrado (odómetro, tanqueos, preoperacionales).
  // El km inicial es la primera lectura del día: lo posterior de hoy (un tanqueo) no lo limita, pero tampoco puede bajar
  // de lo que este mismo OVEM ya registró hoy (el odómetro solo avanza; corregirlo es cosa del Administrador).
  const errorKm = await validarKmContraHistorial(row.vehicleId, fecha, row.kilometrajeInicial, { mismoDiaCuenta: false });
  if (errorKm) return { error: `Kilometraje: ${errorKm}` };

  // Un salto grande suele ser un dígito de más, y como el km solo avanza dejaría el vehículo bloqueado: se confirma.
  let ultimoKm: number | null;
  try {
    ultimoKm = await ultimoKmHastaFecha(row.vehicleId, fecha);
  } catch (e) {
    console.error("[preoperacional] no se pudo leer el último km:", e instanceof Error ? e.message : e);
    return { error: "No se pudo verificar el kilometraje contra el historial del vehículo. Inténtalo de nuevo en un momento." };
  }
  const salto = faltaConfirmarSalto(row.kilometrajeInicial, ultimoKm, row.saltoKmConfirmado);
  if (salto) return { error: `Kilometraje: ${salto}`, saltoKm: salto };

  const supabase = createClient();
  const { data: propioHoy } = await (supabase as any)
    .from("daily_checks")
    .select("kilometraje_inicial")
    .eq("user_id", profile.user_id)
    .eq("vehicle_id", row.vehicleId)
    .eq("fecha", fecha)
    .maybeSingle();
  const kmPropioHoy = Number(propioHoy?.kilometraje_inicial);
  if (Number.isFinite(kmPropioHoy) && row.kilometrajeInicial < kmPropioHoy) {
    return {
      error: `Kilometraje: hoy ya registraste ${kmPropioHoy.toLocaleString("es-CO")} km en este vehículo y no puede bajar. Si te equivocaste al digitar, pide al Administrador que lo corrija.`,
    };
  }

  // Tras cerrar el turno el preoperacional de hoy queda como estaba: reenviarlo pisaría el km final del cierre.
  const { data: cierreHoy } = await (supabase as any)
    .from("ovem_cierres_turno")
    .select("id")
    .eq("user_id", profile.user_id)
    .eq("vehicle_id", row.vehicleId)
    .eq("fecha", fecha)
    .maybeSingle();
  if (cierreHoy) return { error: "Ya cerraste el turno de este vehículo hoy: el preoperacional de hoy no se puede modificar." };

  const { data: checkRow, error: checkError } = await supabase
    .from("daily_checks")
    .upsert(
      {
        user_id: profile.user_id,
        vehicle_id: row.vehicleId,
        fecha,
        kilometraje_inicial: row.kilometrajeInicial,
        kilometraje_final: row.kilometrajeFinal ?? null,
        checklist_ok: false,
        observaciones: row.observaciones ?? null,
      },
      { onConflict: "user_id,vehicle_id,fecha" }
    )
    .select("id")
    .single();

  if (checkError) {
    console.error("[preoperacional] no se pudo guardar el encabezado:", checkError.code, checkError.message);
    return { error: mensajeErrorGuardado(checkError, "el preoperacional") };
  }

  // checklist_ok lo recalcula el trigger trg_actualizar_checklist_ok (migración 005) al escribir los ítems.
  // El estado que se guarda es el evaluado: un equipo contado incompleto queda OK con su cantidad (faltante), igual que
  // en la novedad; así lo guardado y lo reportado no se contradicen aunque llegue FALLA de un borrador o un cliente viejo.
  const evaluados = itemsEvaluados(catalogo as ItemCatalogo[], itemsEnviados);
  const payload = itemsEnviados.map((it, i) => ({
    daily_check_id: checkRow.id,
    checklist_item_id: it.checklistItemId,
    estado: evaluados[i].estado,
    cantidad_ok: it.cantidadOk ?? null,
    observacion: it.observacion?.trim() || null,
  }));
  const { error: itemsErr } = await supabase
    .from("daily_check_items")
    .upsert(payload, { onConflict: "daily_check_id,checklist_item_id" });
  if (itemsErr) {
    console.error("[preoperacional] no se pudieron guardar los ítems:", itemsErr.code, itemsErr.message);
    return { error: mensajeErrorGuardado(itemsErr, "el preoperacional") };
  }

  // Motor de alertas: las fallas y los documentos vencidos se vuelven novedades; las críticas sacan el vehículo de
  // servicio. Un fallo aquí no debe perder el preoperacional que ya quedó guardado.
  if (catalogoSinSeveridad(catalogo as ItemCatalogo[])) {
    console.error("[preoperacional] el catálogo no trae severidad_falla: ninguna falla se tratará como crítica");
  }
  let hallazgos: Awaited<ReturnType<typeof registrarHallazgosPreoperacional>> | null = null;
  try {
    hallazgos = await registrarHallazgosPreoperacional(supabase, {
      vehicleId: row.vehicleId,
      reportadoPor: profile.nombre_completo || profile.email || "OVEM",
      hoy: fecha,
      items: evaluados,
    });
  } catch (e) {
    console.error("[preoperacional] no se pudieron registrar los hallazgos:", e instanceof Error ? e.message : e);
    // El motor falló entero y no se sabe qué alcanzó a guardar: el OVEM no debe ver «completado correctamente» (ni cuando
    // marcó fallas ni cuando todo está bien, porque tampoco se revisaron los documentos del vehículo).
    hallazgos = { ...resumenSiFallaElMotor(evaluados, fecha), novedadesCreadas: 0 };
  }

  revalidatePath("/ovem");
  revalidatePath("/novedades");
  revalidatePath("/regulacion");
  revalidatePath("/vehiculos");
  return { success: true, hallazgos, dailyCheckId: checkRow.id as number };
}

export async function updateKilometrajeOdometer(
  userId: string,
  vehicleId: string,
  fecha: string,
  kilometraje: number
) {
  const parsed = updateKilometrajeOdometerSchema.safeParse({
    userId,
    vehicleId,
    fecha,
    kilometraje,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const { userId: uid, vehicleId: vid, fecha: fechaVal, kilometraje: kmVal } = parsed.data;

  const profile = await requirePermiso("ovem.editar.kilometraje_odometer");
  const supabase = createClient();
  if (profile.role_codigo === "OVEM") {
    const { data: v } = await supabase.from("vehicles").select("id").eq("id", vid).maybeSingle();
    if (!v) return { error: "Vehículo no encontrado" };
    const fdc = await errorSiFueraDeCirculacion(supabase, vid);
    if (fdc) return { error: fdc };
  }
  const { data: ultimo } = await supabase
    .from("mileage_logs")
    .select("lectura_kilometraje")
    .eq("vehicle_id", vid)
    .order("fecha", { ascending: false })
    .limit(1)
    .single();

  const ultimoKm = ultimo?.lectura_kilometraje || 0;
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
  revalidatePath("/ovem");
  return { success: true };
}

/**
 * Preoperacional de hoy de un vehículo. Sin `userId`: el de ADMIN/COORDINACION/REGULACION/ANALISTA/GERENCIAL
 * supervisando (quién lo hizo no importa — la RLS de `daily_checks` ya les deja ver cualquier fila; si dos OVEM
 * distintos registraron el mismo vehículo el mismo día, se toma el más reciente). Con `userId`: el del propio OVEM,
 * exacto — así nunca ve por error el de otro si el vehículo cambió de conductor en el día.
 */
export async function getDailyCheckForToday(vehicleId: string, userId?: string) {
  const supabase = createClient();
  const hoy = hoyBogota();
  let query = supabase.from("daily_checks").select("*").eq("vehicle_id", vehicleId).eq("fecha", hoy);
  if (userId) query = query.eq("user_id", userId);
  const { data } = await query.order("id", { ascending: false }).limit(1).maybeSingle();
  return data;
}

export async function getDailyCheckItemsForToday(vehicleId: string, userId?: string) {
  const supabase = createClient();
  const hoy = hoyBogota();

  let checkQuery = supabase.from("daily_checks").select("id").eq("vehicle_id", vehicleId).eq("fecha", hoy);
  if (userId) checkQuery = checkQuery.eq("user_id", userId);
  const { data: check } = await checkQuery.order("id", { ascending: false }).limit(1).maybeSingle();

  if (!check?.id) return [];

  const { data, error } = await supabase
    .from("daily_check_items")
    .select("checklist_item_id, estado, observacion, cantidad_ok")
    .eq("daily_check_id", check.id);

  if (error) return [];
  return data || [];
}

// ─── Dotación e insumos ──────────────────────────────────────────────────────

const ROLES_DOTACION = ["AUXILIAR_ENFERMERIA", "ADMIN", "ANALISTA"] as const;

export async function getSupplyCheckForToday(vehicleId: string) {
  const profile = await requirePermiso("ovem.ver.supply_check_for_today");
  const supabase = createClient();
  const { data: check } = await supabase
    .from("supply_checks")
    .select("id, observaciones")
    .eq("user_id", profile.user_id)
    .eq("vehicle_id", vehicleId)
    .eq("fecha", hoyOvem())
    .maybeSingle();
  if (!check) return null;

  const { data: items } = await supabase
    .from("supply_check_items")
    .select("checklist_item_id, estado, observacion, cantidad_ok")
    .eq("supply_check_id", check.id);
  return { observaciones: check.observaciones as string | null, items: items ?? [] };
}

export async function submitSupplyCheck(data: {
  vehicleId: string;
  observaciones?: string;
  items: Array<{
    checklistItemId: number;
    estado: "OK" | "FALLA" | "NO_APLICA";
    cantidadOk?: number;
    observacion?: string;
  }>;
}) {
  const parsed = supplyCheckSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const row = parsed.data;

  const profile = await requirePermiso("ovem.crear.supply_check");
  const supabase = createClient();
  const faltantes = row.items.filter((it) => it.estado === "FALLA").length;

  const { data: check, error: checkError } = await supabase
    .from("supply_checks")
    .upsert(
      {
        user_id: profile.user_id,
        vehicle_id: row.vehicleId,
        fecha: hoyOvem(),
        completo: faltantes === 0,
        observaciones: row.observaciones?.trim() || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,vehicle_id,fecha" }
    )
    .select("id")
    .single();
  if (checkError || !check) return { error: checkError?.message ?? "No se pudo guardar la dotación" };

  const { error: itemsError } = await supabase.from("supply_check_items").upsert(
    row.items.map((it) => ({
      supply_check_id: check.id,
      checklist_item_id: it.checklistItemId,
      estado: it.estado,
      cantidad_ok: it.cantidadOk ?? null,
      observacion: it.observacion?.trim() || null,
    })),
    { onConflict: "supply_check_id,checklist_item_id" }
  );
  if (itemsError) return { error: itemsError.message };

  revalidatePath("/ovem");
  return { success: true, faltantes };
}

// ─── Combustible ─────────────────────────────────────────────────────────────

export async function submitOvemFuelLog(data: {
  vehicleId: string;
  fecha: string;
  kilometraje: number;
  galones: number;
  costo?: number;
  numeroVenta?: string;
}) {
  const parsed = ovemFuelLogSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const row = parsed.data;
  if (row.fecha > hoyOvem()) return { error: "La fecha del tanqueo no puede ser futura" };

  const profile = await requirePermiso("ovem.crear.ovem_fuel_log");
  // Un tanqueo de hoy se compara con todo lo de hoy; uno atrasado, solo con los otros días (sin hora no se ordenan).
  const errorKm = await validarKmContraHistorial(row.vehicleId, row.fecha, row.kilometraje, {
    mismoDiaCuenta: row.fecha === hoyOvem(),
  });
  if (errorKm) return { error: `Kilometraje: ${errorKm}` };
  const supabase = createClient();
  // FDC (159): el portal no ofrece vendidos; si llega uno, solo pasa el ADMIN (y queda en la auditoría).
  const fdc = await revisarCargaSobreFdc(supabase, row.vehicleId, (await getMisPermisos()).includes("vehiculos.gestionar.circulacion"));
  if ("error" in fdc) return { error: fdc.error };
  if (fdc.override) await auditar("MODIFICAR", "vehiculos", row.vehicleId, `Override de Administrador: tanqueo sobre ${fdc.placa ?? "un vehículo"} fuera de circulación`);
  const { error } = await supabase.from("fuel_logs").insert({
    vehicle_id: row.vehicleId,
    fecha: row.fecha,
    kilometraje: row.kilometraje,
    galones: row.galones,
    costo: row.costo ?? null,
    numero_venta: row.numeroVenta || null,
    registrado_por: profile.user_id,
  });
  if (error) {
    console.error("[combustible] no se pudo guardar el tanqueo:", error.code, error.message);
    return { error: mensajeErrorGuardado(error, "el tanqueo") };
  }

  revalidatePath("/ovem");
  revalidatePath("/combustible");
  return { success: true };
}

// ─── Siniestros viales ───────────────────────────────────────────────────────

/**
 * Registra el siniestro y una novedad ligada, para que aparezca en el flujo
 * de novedades de Regulación y Mantenimiento. La novedad va primero: si el
 * vehículo no queda operativo, el trigger de incidents lo pasa a FDS.
 */
export async function reportRoadAccident(data: RoadAccidentFormData) {
  const parsed = roadAccidentSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const row = parsed.data;

  const profile = await requirePermiso("ovem.crear.road_accident");
  const supabase = createClient();

  const resumen = [
    `Siniestro vial en ${row.lugar}.`,
    row.descripcion,
    row.pacienteABordo ? "Con paciente a bordo." : null,
    row.hayLesionados ? `Lesionados: ${row.lesionadosDetalle}.` : "Sin lesionados.",
    row.hayTerceros ? `Tercero: ${[row.terceroPlaca, row.terceroNombre].filter(Boolean).join(" · ")}.` : null,
    row.intervinoAutoridad ? `Intervino autoridad${row.numeroIpat ? `, IPAT ${row.numeroIpat}` : ""}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const { data: incident, error: incidentError } = await supabase
    .from("incidents")
    .insert({
      vehicle_id: row.vehicleId,
      descripcion: resumen,
      severidad: row.hayLesionados || !row.vehiculoOperativo ? "ALTA" : "MEDIA",
      reportado_por: profile.nombre_completo || profile.email || "OVEM",
      // El OVEM no saca el vehículo de servicio a criterio: pide el NO APTO y lo avala Coordinación o el administrador.
      afecta_operatividad: profile.role_codigo === "OVEM" ? false : !row.vehiculoOperativo,
      estado: "ABIERTO",
    })
    .select("id")
    .single();
  if (incidentError || !incident) return { error: incidentError?.message ?? "No se pudo crear la novedad" };
  // Se registra en cuanto la novedad existe: si el detalle del siniestro falla más abajo, la novedad ya creada no queda sin rastro.
  await auditar("INSERTAR", "novedades", incident.id as number, "Siniestro vial reportado");

  const sinAbogado = !abogadoDeclarado(row);
  const { data: accident, error } = await supabase.from("road_accidents").insert({
    vehicle_id: row.vehicleId,
    reportado_por: profile.user_id,
    fecha_hora: new Date(row.fechaHora).toISOString(),
    lugar: row.lugar,
    descripcion: row.descripcion,
    paciente_a_bordo: row.pacienteABordo,
    hay_lesionados: row.hayLesionados,
    lesionados_detalle: row.hayLesionados ? row.lesionadosDetalle || null : null,
    hay_terceros: row.hayTerceros,
    tercero_placa: row.hayTerceros ? normalizarPlaca(row.terceroPlaca) : null,
    tercero_nombre: row.hayTerceros ? row.terceroNombre || null : null,
    tercero_telefono: row.hayTerceros ? row.terceroTelefono || null : null,
    tercero_aseguradora: row.hayTerceros ? row.terceroAseguradora || null : null,
    tercero_cedula: row.hayTerceros ? normalizarCedula(row.terceroCedula) : null,
    sin_tercero_motivo: row.hayTerceros ? null : row.sinTerceroMotivo || null,
    abogado_nombre: sinAbogado ? null : row.abogadoNombre || null,
    abogado_telefono: sinAbogado ? null : row.abogadoTelefono || null,
    abogado_cedula: sinAbogado ? null : normalizarCedula(row.abogadoCedula),
    abogado_correo: sinAbogado ? null : row.abogadoCorreo?.toLowerCase() || null,
    sin_abogado_motivo: sinAbogado ? row.sinAbogadoMotivo || null : null,
    sin_documentos_motivo: row.fotosDocumentos < MIN_FOTOS_DOCUMENTOS ? row.sinDocumentosMotivo || null : null,
    intervino_autoridad: row.intervinoAutoridad,
    numero_ipat: row.intervinoAutoridad ? row.numeroIpat || null : null,
    vehiculo_operativo: row.vehiculoOperativo,
    incident_id: incident.id,
  }).select("id").single();
  if (error || !accident) {
    return { error: `La novedad #${incident.id} quedó creada, pero el detalle del siniestro no se guardó: ${error?.message ?? "sin respuesta"}` };
  }

  // Siniestro con lesionados o con el vehículo no operativo: solicitud de NO APTO con aval (bloqueo provisional).
  let solicitudNoApto = false;
  const pideNoApto = profile.role_codigo === "OVEM" && siniestroPideNoApto(row);
  if (pideNoApto) {
    const sol = await crearSolicitudNoApto({
      vehicleId: row.vehicleId,
      motivo: "Siniestro vial en " + row.lugar + ". " + (row.hayLesionados ? "Con lesionados. " : "") + (!row.vehiculoOperativo ? "El vehículo no está operativo. " : "") + row.descripcion,
      origen: "SINIESTRO",
      incidentId: incident.id as number,
    });
    solicitudNoApto = !("error" in sol && sol.error);
    if (!solicitudNoApto) console.error("[siniestro] no se pudo registrar la solicitud de NO APTO:", "error" in sol ? sol.error : "sin detalle");
  }

  revalidatePath("/ovem");
  revalidatePath("/novedades");
  revalidatePath("/regulacion");
  return { success: true, incidentId: incident.id as number, accidentId: (accident as { id: number }).id, solicitudNoApto, noAptoFallo: pideNoApto && !solicitudNoApto };
}
