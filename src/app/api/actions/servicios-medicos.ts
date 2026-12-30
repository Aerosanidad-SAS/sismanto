"use server";

import { esPaginaFueraDeRango, mensajeErrorLista } from "@/lib/errores-lista";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import type { MedicalServiceFormData } from "@/lib/validations";
import { medicalServiceSchema, ETAPAS_SERVICIO } from "@/lib/validations";
import { CAMPOS_PASO_SERVICIO, pasoADevolver } from "@/lib/estado-servicio";
import { sanitizarTelefono, enviarPlantilla } from "@/lib/notifications/whatsapp";
import { getMisPermisos, getProfile, requirePermiso } from "@/app/api/actions/auth";
import { centroVisible, type UserRole } from "@/lib/auth-utils";
import { ciudadDeCentro } from "@/lib/servicios-centro";
import { ciudadRegistroAlCrear, ERROR_CIUDAD_REGISTRO } from "@/lib/servicio-ciudad-registro";
import { condicionServiciosVisibles } from "@/lib/servicios-centro-servidor";
import { filaConHoraColombia } from "@/lib/hora-colombia";
import { createAdminClient } from "@/lib/supabase/admin";
import { textoDiagnostico } from "@/lib/servicio-detalle";
import { confirmacionAlCrear } from "@/lib/servicios-confirmacion";
import { z } from "zod";
import { auditar } from "@/lib/auditoria";
import { programarPushTripulacion } from "@/lib/avisos-push";
import { hoyBogota, sumarDias } from "@/lib/fechas";
import { tipoImagenPorContenido } from "@/lib/imagen-contenido";
import { CAMPOS_PACIENTE_EN_SERVICIO, celdasPacienteEnServicio, type PacienteExport } from "@/lib/pacientes-export";
import { tieneNoAptoPendiente } from "@/app/api/actions/solicitudes-no-apto";
import { detalleConAtribucion } from "@/lib/atribucion-admin";
import { mensajeFaltantesParaFinalizar, type FechasServicio } from "@/lib/servicios-finalizar";
import { camposFaltantesParaFinalizar, mensajeCamposParaFinalizar } from "@/lib/servicio-campos-requeridos";
import { getCamposRequeridosServicio } from "@/app/api/actions/campos-obligatorios";
import { errorDeCronologia, type TiemposServicio } from "@/lib/servicios-cronologia";
import { errorDeCambioEtapa } from "@/lib/servicios-etapas";
import { errorDeDespacho, type DatosDireccion } from "@/lib/servicios-direccion";
import { VENTANA_ABIERTOS_DIAS } from "@/lib/servicios-abiertos";
import {
  ETAPAS_QUE_CHOCAN,
  filtroRecursos,
  motivosDeChoque,
  ventanaChoque,
  type RecursosServicio,
  type ServicioEnChoque,
} from "@/lib/servicios-choque";
import { filaDeActualizacion } from "@/lib/servicios-actualizacion";
import { errorMotivoRegistroTardio, esRegistroTardio } from "@/lib/registro-tardio";
import { idsUnicos, trozos, unirPacienteYMovil } from "@/lib/servicios-relaciones";
import {
  EXPORT_MAX_FILAS,
  SERVICIOS_POR_PAGINA,
  prefijoCiudad,
  ETAPAS_SIN_GESTIONAR,
  ciudadRegistroCanonica,
  esUnidadSinGestionar,
  limiteSinGestionar,
  type FiltrosServicios,
} from "@/lib/servicios-lista";
import { errorSiFueraDeCirculacion } from "@/lib/vehiculos-circulacion";

const BOLETA_TAMANO_MAXIMO = 8 * 1024 * 1024; // 8MB — foto de un documento físico

// SISRES no tiene una máquina de estados fija (Ronda 2, pregunta 3 en
// sisres/RESPUESTAS_LEON.md): el dropdown de etapa está gobernado por
// permisos por cargo (`etapa_ver_*`), no por la etapa actual — cualquier
// cargo con permiso puede mover un servicio a cualquier etapa, incluso
// "hacia atrás". Aeromanto no replica permisos dinámicos en runtime (ver
// PLAN_INTEGRACION_SISRES.md §5), así que aquí el control de acceso es el
// mismo RLS estático de la tabla (quién puede hacer UPDATE) — no se valida
// una transición específica.

// Plantillas reales de WhatsApp por etapa (Ronda 2, pregunta 5) — solo se
// disparan para MEDICINA DOMICILIARIA, igual que en SISRES.
const PLANTILLA_POR_ETAPA: Partial<Record<string, string>> = {
  PROGRAMADO: "servicio_programado",
  CURSO: "servicio_en_curso",
  FINALIZADO: "servicio_terminado",
};
const IDIOMA_PLANTILLA = "es_CO";

async function notificarEtapaServicio(
  supabase: ReturnType<typeof createClient>,
  servicioId: number,
  etapa: string,
  tipoServicio: string,
  patientId: number | null
) {
  const plantilla = PLANTILLA_POR_ETAPA[etapa];
  if (!plantilla || tipoServicio !== "MEDICINA DOMICILIARIA" || !patientId) return;

  const { data: paciente } = await supabase
    .from("patients")
    .select("celular")
    .eq("id", patientId)
    .maybeSingle();
  const telefono = paciente?.celular ? sanitizarTelefono(paciente.celular) : null;
  if (!telefono) return;

  const resultado = await enviarPlantilla(telefono, plantilla, IDIOMA_PLANTILLA);
  await supabase.from("notification_log").insert({
    canal: "WHATSAPP",
    destinatario: telefono,
    plantilla,
    referencia: `servicio:${servicioId}`,
    ok: resultado.ok,
    error: resultado.error,
  });
}

/** Minutos entre dos timestamps ISO; null si falta alguno o el resultado es negativo. */
function minutosEntre(desde?: string | null, hasta?: string | null): number | null {
  if (!desde || !hasta) return null;
  const d = new Date(desde).getTime();
  const h = new Date(hasta).getTime();
  if (Number.isNaN(d) || Number.isNaN(h) || h < d) return null;
  return Math.round(((h - d) / 60000) * 100) / 100;
}

// Mismos cálculos que insertarServicios.php:
// oportunidad = programación → llegada a origen; origen = estancia en origen;
// intermedia = estancia en punto intermedio; destino = estancia en destino;
// total = suma de los cuatro.
function calcularTiempos(d: {
  fecha_hora_programacion?: string;
  fecha_hora_llegada_origen?: string;
  fecha_hora_salida_origen?: string;
  fecha_hora_llegada_intermedia?: string;
  fecha_hora_salida_intermedia?: string;
  fecha_hora_llegada_destino?: string;
  fecha_hora_salida_destino?: string;
}) {
  const oportunidad = minutosEntre(d.fecha_hora_programacion, d.fecha_hora_llegada_origen);
  const origen = minutosEntre(d.fecha_hora_llegada_origen, d.fecha_hora_salida_origen);
  const intermedia = minutosEntre(d.fecha_hora_llegada_intermedia, d.fecha_hora_salida_intermedia);
  const destino = minutosEntre(d.fecha_hora_llegada_destino, d.fecha_hora_salida_destino);
  const partes = [oportunidad, origen, intermedia, destino].filter((v): v is number => v !== null);
  const total = partes.length > 0 ? Math.round(partes.reduce((a, b) => a + b, 0) * 100) / 100 : null;
  return {
    oportunidad_atencion: oportunidad,
    tiempo_total_origen: origen,
    tiempo_espera_intermedia: intermedia,
    tiempo_espera_destino: destino,
    tiempo_total: total,
  };
}

/** Campos de fecha/hora que el formulario captura sin zona (hora de Colombia). */
const CAMPOS_FECHA_SERVICIO = [
  "fecha_hora_programacion",
  "fecha_hora_inicio_desplazamiento",
  "fecha_hora_llegada_origen",
  "fecha_hora_salida_origen",
  "fecha_hora_llegada_intermedia",
  "fecha_hora_salida_intermedia",
  "fecha_hora_llegada_destino",
  "fecha_hora_salida_destino",
] as const;

function aFilaServicio(parsed: z.output<typeof medicalServiceSchema>) {
  const tiempos = calcularTiempos(parsed);
  return filaConHoraColombia({
    ...parsed,
    patient_id: parsed.patient_id ?? null,
    vehicle_id: parsed.vehicle_id ?? null,
    valor_servicio: parsed.valor_servicio ?? null,
    fecha_hora_programacion: parsed.fecha_hora_programacion || null,
    fecha_hora_llegada_origen: parsed.fecha_hora_llegada_origen || null,
    fecha_hora_salida_origen: parsed.fecha_hora_salida_origen || null,
    fecha_hora_llegada_intermedia: parsed.fecha_hora_llegada_intermedia || null,
    fecha_hora_salida_intermedia: parsed.fecha_hora_salida_intermedia || null,
    fecha_hora_llegada_destino: parsed.fecha_hora_llegada_destino || null,
    fecha_hora_salida_destino: parsed.fecha_hora_salida_destino || null,
    ...tiempos,
  }, CAMPOS_FECHA_SERVICIO);
}

/**
 * Centro del servicio (migración 059): el del vehículo asignado; sin
 * vehículo (médico en su propio carro), el de quien lo registra.
 */
async function centroDelServicio(
  supabase: ReturnType<typeof createClient>,
  vehicleId: string | null,
  centroDelUsuario: number | null
): Promise<number | null> {
  if (vehicleId) {
    const { data: vehiculo } = await supabase
      .from("vehicles")
      .select("centro_operativo")
      .eq("id", vehicleId)
      .maybeSingle();
    if (vehiculo?.centro_operativo) {
      const { data: centro } = await supabase
        .from("operational_centers")
        .select("id")
        .eq("codigo", vehiculo.centro_operativo)
        .maybeSingle();
      if (centro) return centro.id;
    }
  }
  return centroDelUsuario;
}

/**
 * Agrega paciente y móvil a una página de servicios con dos consultas `in` de las filas ya recortadas, en vez de
 * embeberlos en la consulta principal (ver `servicios-relaciones.ts`: embebidos, un regulador de Bogotá tardaba 10 s
 * y la lista no cargaba). `camposPaciente: null` = sin datos de paciente.
 */
async function conPacienteYMovil(
  supabase: ReturnType<typeof createClient>,
  filas: Record<string, unknown>[],
  camposPaciente: string | null = "cedula, nombre1, apellido1"
) {
  if (filas.length === 0) return [];
  const pacienteIds = camposPaciente ? idsUnicos(filas.map((f) => f.patient_id as number | null)) : [];
  // `id` siempre, una sola vez (la lista de campos del Excel ya lo trae): sin columnas repetidas en el select.
  const selectPaciente = camposPaciente
    ? Array.from(new Set(["id", ...camposPaciente.split(",").map((c) => c.trim()).filter(Boolean)])).join(", ")
    : "";
  const movilIds = idsUnicos(filas.map((f) => f.vehicle_id as string | null));
  const db = supabase as any;

  const [pacientes, moviles] = await Promise.all([
    Promise.all(
      trozos(pacienteIds, 200).map(async (ids) => {
        const { data, error } = await db.from("patients").select(selectPaciente).in("id", ids);
        if (error) console.error("[servicios] no se pudieron leer los pacientes de la página:", error.code, error.message);
        return (data ?? []) as { id: number }[];
      })
    ).then((r) => r.flat()),
    Promise.all(
      trozos(movilIds, 200).map(async (ids) => {
        const { data, error } = await db.from("vehicles").select("id, placa").in("id", ids);
        if (error) console.error("[servicios] no se pudieron leer los móviles de la página:", error.code, error.message);
        return (data ?? []) as { id: string; placa: string }[];
      })
    ).then((r) => r.flat()),
  ]);

  return unirPacienteYMovil(filas as { patient_id?: number | null; vehicle_id?: string | null }[], pacientes, moviles, camposPaciente !== null);
}

export async function getServiciosMedicos(filtro?: { etapa?: string; desde?: string; hasta?: string }) {
  const supabase = createClient();
  let query = supabase
    .from("medical_services")
    .select("*")
    .order("fecha_hora_registro", { ascending: false, nullsFirst: false })
    .limit(500);

  // Servicios de su centro, más los que no tienen centro (históricos de antes de la migración 059, o registrados sin
  // vehículo por alguien sin centro asignado) que no sean de otra ciudad: ocultarlos todos los dejaría invisibles para
  // Regulación, pero verlos todos le mostraba los de Bogotá a Medellín (ver `servicios-centro.ts`).
  const centro = centroVisible(await getProfile());
  if (centro) query = query.or(await condicionServiciosVisibles(centro.id, centro.codigo));

  if (filtro?.etapa && (ETAPAS_SERVICIO as readonly string[]).includes(filtro.etapa)) {
    query = query.eq("etapa", filtro.etapa);
  }
  if (filtro?.desde) query = query.gte("fecha_hora_registro", filtro.desde);
  if (filtro?.hasta) query = query.lte("fecha_hora_registro", filtro.hasta);

  const { data } = await query;
  return conPacienteYMovil(supabase, (data ?? []) as Record<string, unknown>[]);
}

/**
 * Paciente y diagnóstico de UN servicio asignado, para el detalle que abre la tripulación en «Mis servicios».
 * El OVEM no lee `patients` (RLS: es dato clínico): la cédula se lee con la clave de servicio, pero solo después de
 * comprobar con la sesión de la persona que el servicio es suyo (la RLS de `medical_services` deja a OVEM, médico y
 * auxiliar ver solo los que tienen asignados; el ADMIN ve todos). Devuelve lo mínimo para atender: nombre, documento,
 * diagnóstico y las notas de ubicación del servicio.
 */
export async function getDetalleServicioTripulacion(
  id: number
): Promise<{ error: string } | { nombre: string; cedula: string; diagnostico: string; notas: string }> {
  await requirePermiso("servicios.ver.detalle_servicio_tripulacion");
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: "ID inválido" };

  const { data, error } = await createClient()
    .from("medical_services")
    .select("patient_id, nombre_completo, cedula_paciente, cie_codigo, cie_descripcion, notas_ubicacion")
    .eq("id", idParsed.data)
    .maybeSingle();
  if (error) {
    console.error("[servicios] no se pudo leer el detalle del servicio:", error.code, error.message);
    return { error: "No se pudo cargar el detalle. Revisa tu señal e inténtalo de nuevo." };
  }
  const s = data as {
    patient_id: number | null;
    nombre_completo: string | null;
    cedula_paciente: string | null;
    cie_codigo: string | null;
    cie_descripcion: string | null;
    notas_ubicacion: string | null;
  } | null;
  if (!s) return { error: "Este servicio no está asignado a ti." };

  const admin = createAdminClient() as any;
  let cedula = (s.cedula_paciente ?? "").trim();
  if (!cedula && s.patient_id) {
    const { data: paciente } = await admin.from("patients").select("cedula").eq("id", s.patient_id).maybeSingle();
    cedula = String(paciente?.cedula ?? "").trim();
  }
  let descripcion = s.cie_descripcion;
  if (!descripcion && s.cie_codigo) {
    const { data: cie } = await admin.from("cie10").select("descripcion").eq("codigo", s.cie_codigo).maybeSingle();
    descripcion = cie?.descripcion ?? null;
  }

  return {
    nombre: (s.nombre_completo ?? "").trim(),
    cedula,
    diagnostico: textoDiagnostico(s.cie_codigo, descripcion),
    notas: (s.notas_ubicacion ?? "").trim(),
  };
}

// ── Lista de servicios con filtros de SISRES (mostrarServicios.php) ────────

// Tipado laxo a propósito: el cliente de Supabase colapsa a `never` en este
// repo (ver CLAUDE.md), y el builder solo recibe filtros encadenados.
async function aplicarFiltrosServicios(query: any, filtros: FiltrosServicios, centro: { id: number; codigo: string } | null) {
  let q = query;
  if (centro) q = q.or(await condicionServiciosVisibles(centro.id, centro.codigo));
  if (filtros.etapa && (ETAPAS_SERVICIO as readonly string[]).includes(filtros.etapa)) q = q.eq("etapa", filtros.etapa);
  if (filtros.tipo) q = q.eq("tipo_servicio", filtros.tipo);
  if (filtros.cliente) q = q.eq("cliente", filtros.cliente);
  // Quien está limitado a su centro solo ve su ciudad (ya lo hace la condición de centro de arriba): el selector
  // Ambas/Bogotá/Medellín no se lo cambia, ni lo ve.
  const prefijo = centro && ciudadDeCentro(centro.codigo) ? null : prefijoCiudad(filtros.ciudad);
  if (prefijo) q = q.ilike("ciudad_registro", `${prefijo}%`);
  if (filtros.origen) q = q.eq("ciudad_origen", filtros.origen);
  if (filtros.destino) q = q.eq("ciudad_destino", filtros.destino);
  if (filtros.cedula) q = q.ilike("cedula_paciente", `%${filtros.cedula.replace(/[%_\\]/g, "")}%`);
  // Número exacto del servicio (el ID de la tabla). `leerFiltros` ya garantiza que es un entero positivo.
  if (filtros.numero) q = q.eq("id", Number(filtros.numero));
  // Como SISRES: el rango es sobre la fecha programada, en hora de Colombia.
  if (filtros.desde) q = q.gte("fecha_hora_programacion", `${filtros.desde}T00:00:00-05:00`);
  if (filtros.hasta) q = q.lte("fecha_hora_programacion", `${filtros.hasta}T23:59:59.999-05:00`);
  // «Sin gestionar»: se suma (AND) a los demás filtros, incluida la etapa, como en SISRES.
  const cantidad = Number(filtros.sinGestionar);
  if (Number.isInteger(cantidad) && cantidad > 0) {
    const unidad = esUnidadSinGestionar(filtros.sinGestionarUnidad) ? filtros.sinGestionarUnidad : "dia";
    q = q.in("etapa", ETAPAS_SIN_GESTIONAR).lte("fecha_hora_programacion", limiteSinGestionar(cantidad, unidad));
  }
  return q;
}

// Orden: lo último registrado primero. `nullsFirst: false` porque en Postgres un DESC pone los NULL arriba, y hay servicios
// importados sin fecha de registro (190 al 15/10/2026) que tapaban a los recién creados: el regulador subía un servicio y no lo veía.
/** Una página de servicios con el total, para la lista paginada de 100. */
export async function buscarServicios(filtros: FiltrosServicios, pagina: number) {
  const profile = await requirePermiso("servicios.ver.servicios");
  const supabase = createClient();
  const desde = (Math.max(1, pagina) - 1) * SERVICIOS_POR_PAGINA;

  const query = supabase
    .from("medical_services")
    .select("*", { count: "exact" })
    .order("fecha_hora_registro", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .range(desde, desde + SERVICIOS_POR_PAGINA - 1);

  const { data, count, error } = await aplicarFiltrosServicios(query, filtros, centroVisible(profile));
  if (esPaginaFueraDeRango(pagina, data?.length ?? 0, error)) return { servicios: [], total: count ?? 0, fueraDeRango: true };
  if (error) return { servicios: [], total: 0, error: mensajeErrorLista(error) };
  return { servicios: await conPacienteYMovil(supabase, (data ?? []) as Record<string, unknown>[]), total: count ?? 0 };
}

/**
 * Móviles que ahora mismo tienen un servicio en curso (los que no están libres), dentro de lo que ve quien pregunta.
 * Para marcar en verde o en rojo el selector de móvil del formulario de servicio.
 */
export async function getMovilesEnServicio(): Promise<string[]> {
  const profile = await requirePermiso("servicios.ver.servicios");
  const supabase = createClient();
  const query = supabase
    .from("medical_services")
    .select("vehicle_id")
    .eq("etapa", "CURSO")
    .not("vehicle_id", "is", null)
    .limit(1000);
  const { data } = await aplicarFiltrosServicios(query, {}, centroVisible(profile));
  return idsUnicos(((data ?? []) as { vehicle_id: string | null }[]).map((r) => r.vehicle_id));
}

/** Ventana de las sugerencias de asesor (ver `sugerirAsesores`). */
const DIAS_SUGERENCIAS_ASESOR = 180;

/**
 * Sugerencias para «Asesor quien solicita»: los nombres ya usados en servicios que empiezan por lo que se escribe,
 * dentro de lo que ve quien pregunta (mismo alcance por centro que la lista), los más recientes primero. El asesor es
 * texto libre —17 mil valores distintos en 37 mil servicios— así que se sugiere, no se obliga. Mínimo 2 letras.
 *
 * Solo mira los últimos 180 días: un `ILIKE` sobre las 41 mil filas tardaba ~2 s por tecleo para un
 * regulador de Bogotá (el mismo tipo de consulta que causó el timeout de la lista); con la ventana, la fecha usa su índice
 * y baja a ~80 ms. De paso deja fuera las fechas de registro futuras (error del ETL).
 */
export async function sugerirAsesores(texto: string): Promise<string[]> {
  const profile = await requirePermiso("servicios.ver.servicios");
  const q = z.string().trim().min(2).max(60).safeParse(texto);
  if (!q.success) return [];
  const supabase = createClient();
  const hoy = hoyBogota();
  const query = supabase
    .from("medical_services")
    .select("asesor")
    .gte("fecha_hora_registro", `${sumarDias(hoy, -DIAS_SUGERENCIAS_ASESOR)}T00:00:00-05:00`)
    .lte("fecha_hora_registro", `${sumarDias(hoy, 1)}T23:59:59-05:00`)
    .ilike("asesor", `${q.data.replace(/[%_\\]/g, "")}%`)
    .order("fecha_hora_registro", { ascending: false, nullsFirst: false })
    .limit(300);
  const { data } = await aplicarFiltrosServicios(query, {}, centroVisible(profile));
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const fila of (data ?? []) as { asesor: string | null }[]) {
    const nombre = (fila.asesor ?? "").trim().replace(/\s+/g, " ");
    const clave = nombre.toLocaleUpperCase("es");
    if (!nombre || vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(nombre);
    if (salida.length >= 10) break;
  }
  return salida;
}

/** Valores reales para los desplegables de cliente y ciudades (distintos, ordenados). */
export async function getOpcionesFiltroServicios() {
  const profile = await requirePermiso("servicios.ver.servicios");
  const supabase = createClient();
  const query = supabase
    .from("medical_services")
    .select("cliente, ciudad_origen, ciudad_destino")
    .order("fecha_hora_registro", { ascending: false })
    .limit(5000);
  const { data } = await aplicarFiltrosServicios(query, {}, centroVisible(profile));
  const distintos = (campo: string) =>
    Array.from(new Set(((data ?? []) as Record<string, string | null>[]).map((r) => r[campo]).filter(Boolean) as string[])).sort(
      (a, b) => a.localeCompare(b, "es")
    );
  return { clientes: distintos("cliente"), origenes: distintos("ciudad_origen"), destinos: distintos("ciudad_destino") };
}

/** Filas para el Excel, con los mismos filtros de la lista (tope EXPORT_MAX_FILAS). */
export async function exportarServicios(filtros: FiltrosServicios) {
  const profile = await requirePermiso("servicios.ver.servicios");
  const supabase = createClient();
  const filas: Record<string, unknown>[] = [];
  // Datos del paciente solo para quien ya puede exportar pacientes: a los demás roles no se les vuelca la tabla por aquí.
  const conPaciente = (await getMisPermisos()).includes("pacientes.ver.pacientes");
  const LOTE = 1000; // PostgREST devuelve máximo 1000 filas por consulta
  for (let desde = 0; desde < EXPORT_MAX_FILAS; desde += LOTE) {
    const query = supabase
      .from("medical_services")
      .select("*")
      .order("fecha_hora_registro", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .range(desde, desde + LOTE - 1);
    const { data, error } = await aplicarFiltrosServicios(query, filtros, centroVisible(profile));
    if (error) return { error: error.message as string };
    filas.push(
      ...((await conPacienteYMovil(supabase, (data ?? []) as Record<string, unknown>[], conPaciente ? CAMPOS_PACIENTE_EN_SERVICIO : null)) as Record<
        string,
        unknown
      >[])
    );
    if (!data || data.length < LOTE) break;
  }
  // Quién sacó datos de servicios (pacientes, diagnósticos) a un archivo y cuántas filas: solo la cuenta, no el contenido.
  await auditar(
    "EXPORTAR",
    "servicios",
    "",
    `Exportación de servicios (${filas.length} filas${filas.length >= EXPORT_MAX_FILAS ? ", truncada" : ""}${conPaciente ? ", con datos del paciente" : ""})`
  );
  const hoy = hoyBogota();
  return {
    filas: filas.map(({ patients, ...s }) => ({
      ...s,
      movil: (s.vehicles as { placa?: string } | null)?.placa ?? s.movil_placa ?? "",
      diagnostico: [s.cie_codigo, s.cie_descripcion].filter(Boolean).join(" — "),
      paciente: conPaciente ? celdasPacienteEnServicio(s.patient_id, (patients ?? null) as PacienteExport | null, hoy) : null,
    })),
    truncado: filas.length >= EXPORT_MAX_FILAS,
    conPaciente,
  };
}

/**
 * Servicios que necesitan aviso sonoro: PROGRAMADO que empieza en la próxima
 * hora, y PROGRAMADO/CURSO que ya pasaron su hora (candidatos a estancado).
 * Independiente de la página y los filtros, como en SISRES.
 */
export async function getServiciosParaAvisos() {
  const profile = await requirePermiso("servicios.ver.servicios");
  const supabase = createClient();
  const en60 = new Date(Date.now() + 60 * 60_000).toISOString();
  const query = supabase
    .from("medical_services")
    .select("id, etapa, nombre_completo, tipo_servicio, fecha_hora_programacion")
    .in("etapa", ["PROGRAMADO", "CURSO"])
    .not("fecha_hora_programacion", "is", null)
    .lte("fecha_hora_programacion", en60)
    .order("fecha_hora_programacion", { ascending: true })
    .limit(500);
  const { data } = await aplicarFiltrosServicios(query, {}, centroVisible(profile));
  return (data ?? []) as {
    id: number;
    etapa: string;
    nombre_completo: string;
    tipo_servicio: string;
    fecha_hora_programacion: string;
  }[];
}

/** La ciudad de registro es CRA Medellín o CRA Bogotá: se guarda el texto canónico; cualquier otro valor se rechaza. */
function normalizarCiudadRegistro(datos: { ciudad_registro?: string }): string | null {
  if (!datos.ciudad_registro) return null;
  const canonica = ciudadRegistroCanonica(datos.ciudad_registro);
  if (!canonica) return "La ciudad de registro debe ser CRA Medellín o CRA Bogotá";
  datos.ciudad_registro = canonica;
  return null;
}

/**
 * Servicios abiertos que chocan con el que se va a guardar: misma ventana de tiempo y el mismo vehículo o la misma
 * persona de la tripulación. Sin fecha de programación o sin ningún recurso asignado no hay con qué chocar.
 */
async function buscarChoques(
  supabase: ReturnType<typeof createClient>,
  fila: Record<string, unknown>,
  excluirId?: number
): Promise<ServicioEnChoque[]> {
  const nuevo = fila as RecursosServicio & { fecha_hora_programacion?: string | null };
  const ventana = nuevo.fecha_hora_programacion ? ventanaChoque(nuevo.fecha_hora_programacion) : null;
  const filtro = filtroRecursos(nuevo);
  if (!ventana || !filtro) return [];

  let consulta = supabase
    .from("medical_services")
    .select("id, nombre_completo, fecha_hora_programacion, vehicle_id, ovem_user_id, medico_user_id, auxiliar_user_id")
    .in("etapa", [...ETAPAS_QUE_CHOCAN])
    .gte("fecha_hora_programacion", ventana.desde)
    .lte("fecha_hora_programacion", ventana.hasta)
    .or(filtro)
    .limit(10);
  if (excluirId) consulta = consulta.neq("id", excluirId);
  const { data } = await consulta;

  return ((data ?? []) as (RecursosServicio & { id: number; nombre_completo: string; fecha_hora_programacion: string })[]).map((o) => ({
    id: o.id,
    nombre_completo: o.nombre_completo,
    fecha_hora_programacion: o.fecha_hora_programacion,
    motivos: motivosDeChoque(nuevo, o),
  }));
}

/** Campos configurados como requeridos para finalizar este tipo de servicio que siguen vacíos (mensaje), o null. */
async function camposRequeridosVacios(supabase: ReturnType<typeof createClient>, id: number, tipo: string): Promise<string | null> {
  const requeridos = await getCamposRequeridosServicio(tipo);
  if (requeridos.length === 0) return null;
  const { data } = await supabase.from("medical_services").select(requeridos.join(", ")).eq("id", id).maybeSingle();
  return mensajeCamposParaFinalizar(camposFaltantesParaFinalizar(tipo, (data ?? {}) as Record<string, unknown>, requeridos));
}

/**
 * Por qué este servicio todavía no se puede finalizar, o null. Como en SISRES: sin la llegada y salida de cada tramo
 * que su tipo exige no se finaliza (ensuciaría los indicadores de tiempos); tampoco sin los campos requeridos de su tipo,
 * ni con el recorrido desordenado (finalizar lo fija, migración 055). Lo usan Regulación (`cambiarEtapaServicio`) y la
 * tripulación al marcar el último paso (`marcarPasoServicio`).
 */
async function motivoParaNoFinalizar(supabase: ReturnType<typeof createClient>, id: number): Promise<string | null> {
  const { data: fila } = await supabase
    .from("medical_services")
    .select(
      "tipo_servicio, fecha_hora_programacion, fecha_hora_inicio_desplazamiento, fecha_hora_llegada_origen, fecha_hora_salida_origen, fecha_hora_llegada_intermedia, fecha_hora_salida_intermedia, fecha_hora_llegada_destino, fecha_hora_salida_destino"
    )
    .eq("id", id)
    .maybeSingle<{ tipo_servicio: string } & FechasServicio & TiemposServicio>();
  if (!fila) return null;
  const falta = mensajeFaltantesParaFinalizar(fila.tipo_servicio, fila);
  if (falta) return falta;
  const sinLlenar = await camposRequeridosVacios(supabase, id, fila.tipo_servicio);
  if (sinLlenar) return sinLlenar;
  const desorden = errorDeCronologia(fila);
  return desorden ? desorden + " Edita el servicio, corrige las horas y luego finalízalo." : null;
}

export async function crearServicioMedico(
  formData: MedicalServiceFormData,
  etapaInicial: string,
  confirmarChoque = false,
  motivoRegistroTardio: string | null = null
) {
  // Médico y auxiliar atienden los servicios que les asignan; no los registran (la RLS lo exige también, migración 160).
  const perfilCreador = await getProfile();
  if (!perfilCreador || !(await getMisPermisos()).includes("servicios.crear.medical_services_centro")) {
    return { error: "Tu rol no registra servicios nuevos. Pídeselo a Regulación." };
  }
  const parsed = medicalServiceSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const errorCiudad = normalizarCiudadRegistro(parsed.data);
  if (errorCiudad) return { error: errorCiudad };

  // SISRES pide la etapa como select obligatorio al registrar
  // (registroServicios.php) — permite loguear directo un servicio que ya
  // sucedió (ej. FALLIDO, NO EFECTIVO) sin pasarlo primero por PROGRAMADO.
  const etapa = ETAPAS_SERVICIO.find((e) => e === etapaInicial);
  if (!etapa) return { error: "Debes seleccionar la etapa del servicio" };
  // Registrar un servicio ya terminado exige los mismos campos que finalizarlo (configuración del Administrador).
  if (etapa === "FINALIZADO") {
    const requeridos = await getCamposRequeridosServicio(parsed.data.tipo_servicio);
    const sinLlenar = mensajeCamposParaFinalizar(camposFaltantesParaFinalizar(parsed.data.tipo_servicio, parsed.data, requeridos));
    if (sinLlenar) return { error: sinLlenar };
  }
  // Las horas del recorrido deben ir en el orden en que ocurren (no se validaba en SISRES).
  const desorden = errorDeCronologia(parsed.data);
  if (desorden) return { error: desorden };
  // #343: no se despacha sin dirección (misma regla del formulario).
  const sinDireccion = errorDeDespacho(parsed.data.tipo_servicio, parsed.data, { etapaDespues: etapa, ovemDespues: parsed.data.ovem_user_id });
  if (sinDireccion) return { error: sinDireccion };

  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  const profile = await getProfile();
  const fila = aFilaServicio(parsed.data);
  // Registro tardío (migración 164): si el servicio ya pasó, queda marcado y con motivo. El formulario usa la misma regla; si
  // por desfase de reloj no pidió el motivo, `pideMotivoTardio` le dice que lo muestre.
  const tardio = esRegistroTardio(fila, etapa);
  const motivoTardio = tardio ? (motivoRegistroTardio ?? "").trim() : null;
  if (tardio) {
    const errorMotivo = errorMotivoRegistroTardio(motivoTardio);
    if (errorMotivo) return { error: errorMotivo, pideMotivoTardio: true as const };
  }
  // #387: la misma regla del formulario, para que no se salte llamando la acción a mano.
  const ciudadRegistro = await ciudadRegistroAlCrear({
    ciudad: fila.ciudad_registro,
    vehicleId: fila.vehicle_id,
    centroDelMovil: async (vehicleId) => {
      const { data: movil } = await supabase.from("vehicles").select("centro_operativo").eq("id", vehicleId).maybeSingle<{ centro_operativo: string | null }>();
      return movil?.centro_operativo;
    },
  });
  if (!ciudadRegistro) return { error: ERROR_CIUDAD_REGISTRO };
  fila.ciudad_registro = ciudadRegistro;
  // Bloqueo provisional (migración 113): no se despacha un servicio con un vehículo que tiene una solicitud de
  // NO APTO pendiente de aval.
  if (fila.vehicle_id && (await tieneNoAptoPendiente(fila.vehicle_id))) {
    return { error: "Ese vehículo tiene una solicitud de NO APTO pendiente de aval — no se le puede asignar un servicio." };
  }
  // FDC (159): un vendido no recibe servicios (la base de datos también lo rechaza).
  if (fila.vehicle_id) {
    const fdc = await errorSiFueraDeCirculacion(supabase, fila.vehicle_id);
    if (fdc) return { error: fdc };
  }
  // Aviso (no bloqueo) si otro servicio abierto usa el mismo vehículo o tripulante a esa hora: Regulación lo confirma.
  if (!confirmarChoque && (ETAPAS_QUE_CHOCAN as readonly string[]).includes(etapa)) {
    const choque = await buscarChoques(supabase, fila);
    if (choque.length > 0) return { choque };
  }

  const { data, error } = await supabase
    .from("medical_services")
    .insert({
      ...fila,
      etapa,
      operational_center_id: await centroDelServicio(supabase, fila.vehicle_id, profile?.operational_center_id ?? null),
      created_by: userData.user?.id ?? null,
      registro_tardio: tardio,
      motivo_registro_tardio: motivoTardio,
      // #383: creado ya con móvil y tripulación completos, no hay que volver a confirmarlo.
      ...confirmacionAlCrear({ ...fila, etapa }, profile),
    })
    .select()
    .single();
  if (error) return { error: error.message };
  await notificarEtapaServicio(supabase, data.id, etapa, data.tipo_servicio, data.patient_id);
  await auditar(
    "INSERTAR",
    "servicios",
    data.id,
    `Servicio creado (${data.tipo_servicio}, etapa ${etapa})${tardio ? `. Registro tardío: ${motivoTardio}` : ""}`
  );
  programarPushTripulacion();
  revalidatePath("/servicios");
  return { success: true, data };
}

export async function actualizarServicioMedico(id: number, formData: MedicalServiceFormData, confirmarChoque = false) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: "ID inválido" };

  const parsed = medicalServiceSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const errorCiudad = normalizarCiudadRegistro(parsed.data);
  if (errorCiudad) return { error: errorCiudad };

  const supabase = createClient();
  // Un servicio ya FINALIZADO no puede quedar sin sus tiempos al editarlo (editarServicio.php de SISRES lo exige al
  // guardar con etapa FINALIZADO). Los demás estados se guardan libres.
  const desorden = errorDeCronologia(parsed.data);
  if (desorden) return { error: desorden };
  const { data: actual, error: errorActual } = await supabase
    .from("medical_services")
    .select("etapa, ovem_user_id, vehicle_id")
    .eq("id", idParsed.data)
    .maybeSingle<{ etapa: string; ovem_user_id: string | null; vehicle_id: string | null }>();
  if (errorActual) return { error: errorActual.message };
  if (actual?.etapa === "FINALIZADO") {
    const falta = mensajeFaltantesParaFinalizar(parsed.data.tipo_servicio, parsed.data);
    if (falta) return { error: falta };
  }
  const rol = (await getProfile())?.role_codigo;
  const esMedicoAux = rol === "MEDICO" || rol === "AUXILIAR_ENFERMERIA";
  const fila = aFilaServicio(parsed.data);
  // #343: poner un OVEM distinto es despachar. Médico y Auxiliar no escriben la tripulación (`filaDeActualizacion`).
  if (!esMedicoAux && actual) {
    const sinDireccion = errorDeDespacho(parsed.data.tipo_servicio, parsed.data, {
      etapaAntes: actual.etapa,
      etapaDespues: actual.etapa,
      ovemAntes: actual.ovem_user_id,
      ovemDespues: parsed.data.ovem_user_id,
    });
    if (sinDireccion) return { error: sinDireccion };
  }
  // Bloqueo provisional (migración 113): igual que al crear, no se deja un vehículo con NO APTO pendiente
  // asignado a un servicio — tampoco al editar uno que ya lo tenía.
  if (!esMedicoAux && fila.vehicle_id && (await tieneNoAptoPendiente(fila.vehicle_id))) {
    return { error: "Ese vehículo tiene una solicitud de NO APTO pendiente de aval — no se le puede asignar un servicio." };
  }
  // FDC (159): solo al CAMBIAR de vehículo; editar un servicio viejo de un vendido sigue permitido.
  if (!esMedicoAux && fila.vehicle_id && fila.vehicle_id !== actual?.vehicle_id) {
    const fdc = await errorSiFueraDeCirculacion(supabase, fila.vehicle_id);
    if (fdc) return { error: fdc };
  }
  // Mismo aviso que al crear; el servicio que se edita no choca consigo mismo.
  if (!confirmarChoque && actual && (ETAPAS_QUE_CHOCAN as readonly string[]).includes(actual.etapa)) {
    const choque = await buscarChoques(supabase, fila, idParsed.data);
    if (choque.length > 0) return { choque };
  }
  // Solo el vehículo redefine el centro al editar: sin vehículo se conserva
  // el que ya tenía, no el de quien edita.
  const centro = !esMedicoAux && fila.vehicle_id ? await centroDelServicio(supabase, fila.vehicle_id, null) : null;
  const { data, error } = await supabase
    .from("medical_services")
    .update({
      ...filaDeActualizacion(fila, esMedicoAux),
      ...(centro !== null ? { operational_center_id: centro } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", idParsed.data)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) {
    // RLS bloqueó la fila sin lanzar error (comportamiento normal de
    // Postgres en UPDATE: 0 filas afectadas, no "permission denied") —
    // el caso real hoy es un servicio FINALIZADO que solo puede tocar
    // ADMIN/ANALISTA/REGULACION (migración 055).
    return { error: "No tiene permiso para editar este servicio — si ya está FINALIZADO, solo Regulación, Analista o Administrador pueden modificarlo." };
  }
  await auditar("MODIFICAR", "servicios", idParsed.data, "Servicio actualizado");
  programarPushTripulacion();
  revalidatePath("/servicios");
  return { success: true };
}

/**
 * Cambio de etapa con guarda optimista — port de cambiarEtapaRapido.php:
 * el UPDATE incluye la etapa actual esperada en el WHERE, así dos usuarios
 * simultáneos no pisan la transición del otro. No valida una transición
 * específica (ver nota arriba de PLANTILLA_POR_ETAPA) — cualquier etapa
 * destino válida es aceptada, con dos reglas de Regulación (QA 2026-10-10, E1/E2, ver `servicios-etapas`): las etapas
 * negativas piden `motivo` (queda en la bitácora) y sacar un servicio de FINALIZADO o CANCELADO solo lo hace un ADMIN.
 */
export async function cambiarEtapaServicio(id: number, etapaActual: string, etapaNueva: string, motivo?: string) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: "ID inválido" };

  const actual = ETAPAS_SERVICIO.find((e) => e === etapaActual);
  const nueva = ETAPAS_SERVICIO.find((e) => e === etapaNueva);
  if (!actual || !nueva) return { error: "Etapa inválida" };

  const perfil = await getProfile();
  const errorEtapa = errorDeCambioEtapa(actual, nueva, perfil?.role_codigo, motivo);
  if (errorEtapa) return { error: errorEtapa };

  const supabase = createClient();
  if (nueva === "FINALIZADO") {
    const impide = await motivoParaNoFinalizar(supabase, idParsed.data);
    if (impide) return { error: impide };
  }
  // #343: pasar a CURSO es despachar. «Volver al paso anterior» (`devolverPasoServicio`) no pasa por aquí.
  if (nueva === "CURSO") {
    const { data: ruta, error: errorRuta } = await supabase
      .from("medical_services")
      .select("tipo_servicio, direccion_origen, ciudad_origen, direccion_destino, ciudad_destino")
      .eq("id", idParsed.data)
      .maybeSingle<{ tipo_servicio: string } & DatosDireccion>();
    if (errorRuta) return { error: errorRuta.message };
    const sinDireccion = ruta ? errorDeDespacho(ruta.tipo_servicio, ruta, { etapaAntes: actual, etapaDespues: nueva }) : null;
    if (sinDireccion) return { error: sinDireccion };
  }
  const { data, error } = await supabase
    .from("medical_services")
    .update({ etapa: nueva, updated_at: new Date().toISOString() })
    .eq("id", idParsed.data)
    .eq("etapa", actual)
    .select("id, tipo_servicio, patient_id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) {
    return { error: `El servicio ya no está en ${actual}. Puede que otro usuario ya lo haya actualizado.` };
  }
  await notificarEtapaServicio(supabase, data[0].id, nueva, data[0].tipo_servicio, data[0].patient_id);
  await auditar("MODIFICAR", "servicios", data[0].id, `Etapa: ${actual} → ${nueva}${motivo?.trim() ? `. Motivo: ${motivo.trim()}` : ""}`);
  programarPushTripulacion();
  revalidatePath("/servicios");
  return { success: true };
}

const MAX_CIERRE_EN_BLOQUE = 100;

/**
 * Finalizar o cancelar varios servicios de una vez (pantalla Servicios, selección múltiple). No salta ninguna regla: cada servicio
 * pasa por `cambiarEtapaServicio`, así que FINALIZADO exige la llegada y salida reales de cada tramo, CANCELADO exige motivo, y
 * cada uno queda en la bitácora con su nombre. Los que no cumplen vuelven con su razón; los demás se aplican.
 */
export async function cambiarEtapaVarios(
  ids: number[],
  etapaNueva: "FINALIZADO" | "CANCELADO",
  motivo?: string
): Promise<{ error?: string; aplicados: number; fallidos: { id: number; error: string }[] }> {
  await requirePermiso("servicios.editar.servicios");
  const lista = z.array(z.number().int().positive()).min(1).max(MAX_CIERRE_EN_BLOQUE).safeParse([...new Set(ids)]);
  if (!lista.success) return { error: `Elige entre 1 y ${MAX_CIERRE_EN_BLOQUE} servicios.`, aplicados: 0, fallidos: [] };

  const supabase = createClient();
  const { data: filas, error } = await supabase.from("medical_services").select("id, etapa").in("id", lista.data);
  if (error) return { error: error.message, aplicados: 0, fallidos: [] };
  const etapaDe = new Map((filas ?? ([] as { id: number; etapa: string }[])).map((f: { id: number; etapa: string }) => [f.id, f.etapa]));

  let aplicados = 0;
  const fallidos: { id: number; error: string }[] = [];
  for (const id of lista.data) {
    const etapa = etapaDe.get(id);
    if (!etapa) {
      fallidos.push({ id, error: "No existe o no tienes acceso." });
      continue;
    }
    const res = await cambiarEtapaServicio(id, etapa, etapaNueva, motivo);
    if ("error" in res && res.error) fallidos.push({ id, error: res.error });
    else aplicados++;
  }
  programarPushTripulacion();
  return { aplicados, fallidos };
}

/** Cuántos servicios hay en cada vista de la pantalla Servicios (Hoy y Estancados), dentro de lo que ve quien pregunta. */
export async function contarVistasServicios(ciudad?: string) {
  const profile = await requirePermiso("servicios.ver.servicios");
  const supabase = createClient();
  const centro = centroVisible(profile);
  const hoy = hoyBogota();
  const cuenta = async (f: FiltrosServicios): Promise<number> => {
    const { count } = await aplicarFiltrosServicios(supabase.from("medical_services").select("id", { count: "exact", head: true }), f, centro);
    return count ?? 0;
  };
  const [deHoy, estancados] = await Promise.all([
    cuenta({ ciudad, desde: hoy, hasta: hoy }),
    cuenta({ ciudad, sinGestionar: String(VENTANA_ABIERTOS_DIAS), sinGestionarUnidad: "dia" }),
  ]);
  return { hoy: deHoy, estancados };
}

const PASOS_SOLO_TRIPULACION = "Los pasos del servicio los marca la tripulación. Para corregir una hora usa «Editar servicio».";

/**
 * Botón de "siguiente paso" de Mis Servicios (OVEM/médico/auxiliar): graba
 * el timestamp del paso y, si corresponde, mueve la etapa — mismo guardado
 * optimista que cambiarEtapaServicio (WHERE etapa = etapaActual). El acceso
 * real (solo puede tocar servicios donde la tripulación es él mismo) lo
 * impone RLS (migración 053), no esta función.
 */
export async function marcarPasoServicio(
  id: number,
  etapaActual: string,
  campo: string,
  etapaNueva?: string
) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: "ID inválido" };

  const campoValido = (CAMPOS_PASO_SERVICIO as readonly string[]).find((c) => c === campo);
  if (!campoValido) return { error: "Campo inválido" };

  const actual = ETAPAS_SERVICIO.find((e) => e === etapaActual);
  if (!actual) return { error: "Etapa inválida" };
  const nueva = etapaNueva ? ETAPAS_SERVICIO.find((e) => e === etapaNueva) : undefined;
  if (etapaNueva && !nueva) return { error: "Etapa inválida" };
  // Un paso solo abre el curso o finaliza (`estado-servicio`); las demás etapas van por `cambiarEtapaServicio`.
  if (nueva && nueva !== "CURSO" && nueva !== "FINALIZADO") return { error: "Etapa inválida" };
  const rol = (await getProfile())?.role_codigo;
  if (rol === "ADMIN") return { error: PASOS_SOLO_TRIPULACION };
  const errorEtapa = nueva && nueva !== actual ? errorDeCambioEtapa(actual, nueva, rol, undefined) : null;
  if (errorEtapa) return { error: errorEtapa };

  const supabase = createClient();
  const ahora = new Date().toISOString();
  const update: Record<string, string> = { [campoValido]: ahora, updated_at: ahora };
  if (nueva && nueva !== "FINALIZADO") update.etapa = nueva;

  const { data, error } = await supabase
    .from("medical_services")
    .update(update)
    .eq("id", idParsed.data)
    .eq("etapa", actual)
    .select("id, tipo_servicio, patient_id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) {
    return { error: `El servicio ya no está en ${actual}. Puede que otro usuario ya lo haya actualizado.` };
  }
  // El último paso deja la hora registrada siempre; el servicio solo pasa a FINALIZADO si no le falta nada (lo demás lo
  // completa Regulación y lo finaliza ella). Así la entrega del paciente no se pierde por un dato que no es del OVEM.
  let aviso: string | undefined;
  if (nueva === "FINALIZADO") {
    const impide = await motivoParaNoFinalizar(supabase, idParsed.data);
    if (impide) {
      // La tripulación no edita el servicio: se quita la instrucción de editar, que es para Regulación.
      const motivo = impide.replace(/\s*Edita el servicio[^.]*\./g, "");
      aviso = `Quedó registrada la hora, pero el servicio sigue en curso. ${motivo} Regulación lo completa y lo finaliza.`;
    } else {
      const { data: fin, error: errorFin } = await supabase
        .from("medical_services")
        .update({ etapa: "FINALIZADO", updated_at: ahora } as never)
        .eq("id", idParsed.data)
        .eq("etapa", actual)
        .select("id");
      if (errorFin) return { error: errorFin.message };
      if (!fin || fin.length === 0) return { error: `El servicio ya no está en ${actual}. Puede que otro usuario ya lo haya actualizado.` };
    }
  }
  const etapaFinal = nueva && !aviso ? nueva : undefined;
  if (etapaFinal) await notificarEtapaServicio(supabase, data[0].id, etapaFinal, data[0].tipo_servicio, data[0].patient_id);
  // Si lo marca el ADMIN (no la tripulación), el detalle lo dice: el actor de la bitácora ya es él.
  await auditar(
    "MODIFICAR",
    "servicios",
    data[0].id,
    detalleConAtribucion(rol, `Paso ${campoValido}${etapaFinal ? ` (etapa ${actual} → ${etapaFinal})` : ""}${aviso ? " (no se finalizó: faltan datos)" : ""}`)
  );
  revalidatePath("/servicios");
  revalidatePath("/ovem");
  return { success: true, aviso };
}

/**
 * «Volver al paso anterior» (OVEM/tripulación): borra la hora del último hito marcado por error y, si ese hito había
 * abierto el curso, devuelve la etapa a PROGRAMADO. El motivo es obligatorio y queda en la bitácora con quién lo hizo
 * y qué hora se borró. Mismo guardado optimista que marcarPasoServicio; RLS limita el acceso a la tripulación.
 */
export async function devolverPasoServicio(id: number, etapaActual: string, motivo: string) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: "ID inválido" };
  if ((await getProfile())?.role_codigo === "ADMIN") return { error: PASOS_SOLO_TRIPULACION };
  const razon = motivo?.trim() ?? "";
  if (razon.length < 5) return { error: "Escribe el motivo (mínimo 5 letras): queda en la bitácora." };

  const supabase = createClient();
  const { data: fila, error: errLectura } = await supabase
    .from("medical_services")
    .select(["etapa", "tipo_servicio", ...CAMPOS_PASO_SERVICIO].join(", "))
    .eq("id", idParsed.data)
    .maybeSingle<Record<string, string | null> & { etapa: string; tipo_servicio: string }>();
  if (errLectura) return { error: errLectura.message };
  if (!fila || fila.etapa !== etapaActual) {
    return { error: "El servicio cambió mientras lo mirabas. Actualiza la pantalla." };
  }
  const deshacer = pasoADevolver(fila);
  if (!deshacer) return { error: "No hay un paso que devolver." };

  const ahora = new Date().toISOString();
  const update: Record<string, string | null> = { updated_at: ahora };
  if (deshacer.campo) update[deshacer.campo] = null;
  if (deshacer.etapaNueva) update.etapa = deshacer.etapaNueva;

  const { data, error } = await supabase
    .from("medical_services")
    .update(update)
    .eq("id", idParsed.data)
    .eq("etapa", etapaActual)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "El servicio cambió mientras lo mirabas. Actualiza la pantalla." };

  const rol = (await getProfile())?.role_codigo;
  const borrado = deshacer.campo ? `${deshacer.hito} (${fila[deshacer.campo] ?? "sin hora"})` : "ninguno";
  await auditar(
    "MODIFICAR",
    "servicios",
    data[0].id,
    detalleConAtribucion(
      rol,
      `Volvió al paso anterior: borró ${borrado}${deshacer.etapaNueva ? `, etapa ${etapaActual} → ${deshacer.etapaNueva}` : ""}. Motivo: ${razon}`
    )
  );
  revalidatePath("/servicios");
  revalidatePath("/ovem");
  return { success: true };
}

export async function eliminarServicioMedico(id: number) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: "ID inválido" };

  const supabase = createClient();
  const { error } = await supabase.from("medical_services").delete().eq("id", idParsed.data);
  if (error) return { error: error.message };
  await auditar("ELIMINAR", "servicios", idParsed.data, "Servicio eliminado");
  revalidatePath("/servicios");
  return { success: true };
}

/**
 * Boleta de Salida — equivalente a la columna `imagen` de SISRES
 * (editarServicio.php: subida real de foto al editar el servicio, ya
 * existente en producción). Bucket privado (migración 057): se guarda
 * la ruta, no una URL pública — ver getUrlBoletaSalida() para mostrarla.
 */
export async function subirBoletaSalida(servicioId: number, file: File) {
  await requirePermiso("servicios.crear.boleta_salida");

  const idParsed = z.number().int().positive().safeParse(servicioId);
  if (!idParsed.success) return { error: "ID inválido" };
  if (file.size > BOLETA_TAMANO_MAXIMO) {
    return { error: "La imagen no puede pesar más de 8MB" };
  }
  // Por el contenido real del archivo, no por lo que declare el navegador (auditoría 2026-10-01, hallazgo #5).
  const cabecera = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tipo = tipoImagenPorContenido(cabecera);
  if (!tipo) {
    return { error: "Formato no soportado — usa PNG, JPG o WEBP" };
  }

  const supabase = createClient();
  const ruta = `servicio-${idParsed.data}-${Date.now()}.${tipo.ext}`;

  const { error: uploadError } = await supabase.storage.from("servicios-boletas").upload(ruta, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: tipo.mime,
  });
  if (uploadError) return { error: uploadError.message };

  const { error } = await supabase
    .from("medical_services")
    .update({ imagen_boleta_salida: ruta, updated_at: new Date().toISOString() })
    .eq("id", idParsed.data);
  if (error) return { error: error.message };

  revalidatePath("/servicios");
  return { success: true, ruta };
}

export async function getUrlBoletaSalida(ruta: string) {
  const parsed = z.string().trim().min(1).safeParse(ruta);
  if (!parsed.success) return null;

  const supabase = createClient();
  const { data, error } = await supabase.storage.from("servicios-boletas").createSignedUrl(parsed.data, 3600);
  if (error || !data) return null;
  return data.signedUrl;
}

export async function getCatalogoCie(busqueda: string) {
  const parsed = z.string().trim().min(1).max(60).safeParse(busqueda);
  if (!parsed.success) return [];

  // PostgREST lee , ( ) " como sintaxis del filtro .or() — sin quitarlos, el
  // texto del usuario puede agregar condiciones propias al filtro.
  const termino = parsed.data.replace(/[,()"*%\\]/g, " ").trim();
  if (!termino) return [];

  const supabase = createClient();
  const { data } = await supabase
    .from("cie10")
    .select("codigo, descripcion")
    .or(`codigo.ilike.%${termino}%,descripcion.ilike.%${termino}%`)
    .limit(20);
  return data || [];
}
