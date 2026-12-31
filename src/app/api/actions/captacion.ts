"use server";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { renderToBuffer } from "@/lib/pdf/render";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { CaptacionPdf, type CaptacionPdfDatos } from "@/lib/pdf/captacion";
import { aTimestamptzColombia } from "@/lib/hora-colombia";
import { limitesInstante } from "@/lib/fechas";
import type { FilaInforme, FilaProcedimientoExterno } from "@/lib/informes-captacion";
import { accionesCaptacion, type UsuarioCaptacion } from "@/lib/captacion-acceso";
import { sedeCaptacion } from "@/lib/captacion-servidor";
import { captacionCierreSchema, captacionSinCierreSchema, type captacionSchema } from "@/lib/validations";
import {
  CAMPOS_CONFIGURABLES,
  CAMPOS_CONFIGURABLES_CIERRE,
  camposObligatoriosFaltantes,
  diaColombia,
  EMERGENCIAS_TIPO,
  esCampoConfigurable,
  filaSispro,
  validarProcedimientos,
  type CaptacionParaSispro,
  type CatalogosSispro,
  type Municipio,
} from "@/lib/captacion";

// Captación aeroportuaria + reporte SISPRO. Esquema y RLS: migración 080/081.
// Cada acción revisa el rol aquí (mensaje claro) y la base lo vuelve a exigir (RLS).

export interface CaptacionRow extends CaptacionParaSispro {
  paciente_id: number | null;
  tipo_atencion: string | null;
  resultado_autorizacion: string | null;
  lugar_atencion: string | null;
  lado_atencion: string | null;
  ubicacion_atencion: string | null;
  detalle_ubicacion: string | null;
  tiempo_activacion: string | null;
  tiempo_llegada: string | null;
  condicion: string | null;
  patologia_sistema: string | null;
  otra_patologia: string | null;
  post_operatorio: string | null;
  accidente_especial: string | null;
  notificacion_obligatoria: string | null;
  tipo_vuelo: string | null;
  aerolinea: string | null;
  procedimientos: string[];
  emergencia_tipo: string | null;
  emergencia_notas: string | null;
  activo: boolean;
  updated_at: string;
  cierre_pendiente: boolean;
  registrado_por_id: string | null;
  nombre_registrado_por: string | null;
  created_at: string;
}

export interface CatalogosCaptacion {
  aeropuertosAtencion: string[];
  aeropuertosProcedencia: string[];
  paises: string[];
  ips: string[];
  /** Aerolíneas activas del catálogo (tabla airlines). Vacío si el catálogo aún no está cargado. */
  aerolineas: string[];
  /** Ciudad de procedencia (catálogo DANE, migración 185). */
  municipios: Municipio[];
}

// PostgREST devuelve como máximo 1000 filas por consulta (max-rows) aunque se pida un .limit() mayor, y
// lo hace en silencio. Los catálogos de aquí pasan de eso (aeropuertos: 1125; CIE-10: 12.634), así que
// las listas grandes se leen por páginas y el CIE-10 se consulta solo por los códigos que se usan.
const TAM_PAGINA = 1000;
async function leerTodo<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown[] | null }>): Promise<T[]> {
  const todo: T[] = [];
  for (let desde = 0; ; desde += TAM_PAGINA) {
    const { data } = await pagina(desde, desde + TAM_PAGINA - 1);
    const filas = (data ?? []) as T[];
    todo.push(...filas);
    if (filas.length < TAM_PAGINA) return todo;
  }
}

async function usuario() {
  const profile = await getProfile();
  return profile && (await getMisPermisos()).includes("captacion.acceso") ? profile : null;
}

/** Campos opcionales que un ADMIN marcó como obligatorios (migración 086). Cualquier rol de captación puede leerlos. */
export async function getCamposObligatorios(): Promise<string[]> {
  if (!(await usuario())) return [];
  const { data } = await createClient().from("captacion_campos_obligatorios").select("campo").eq("obligatorio", true);
  return ((data ?? []) as unknown as { campo: string }[]).map((r) => r.campo).filter(esCampoConfigurable);
}

/** Guarda cuáles campos opcionales son obligatorios. Solo ADMIN. `campos` es la lista COMPLETA de los obligatorios. */
export async function guardarCamposObligatorios(campos: string[]) {
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("captacion.gestionar")) return { error: "Solo un Administrador puede configurar la captación" };
  const lista = z.array(z.string().max(40)).max(100).safeParse(campos);
  if (!lista.success) return { error: "Datos inválidos" };
  const desconocidos = lista.data.filter((c) => !esCampoConfigurable(c));
  if (desconocidos.length > 0) return { error: `Campo no configurable: ${desconocidos[0]}` };

  // Una fila por campo configurable (los no marcados quedan en false), en un solo upsert.
  const filas = CAMPOS_CONFIGURABLES.map((c) => ({
    campo: c.campo,
    obligatorio: lista.data.includes(c.campo),
    updated_at: new Date().toISOString(),
    updated_by: profile.user_id,
  }));
  const { error } = await createClient().from("captacion_campos_obligatorios").upsert(filas as never, { onConflict: "campo" });
  if (error) return { error: error.message };
  await auditar("MODIFICAR", "configuracion", "captacion", `Campos obligatorios de captación: ${lista.data.length} marcados`);
  revalidatePath("/captacion");
  revalidatePath("/captacion/nueva");
  revalidatePath("/captacion/configuracion");
  return { success: true as const };
}

export async function getCatalogosCaptacion(): Promise<CatalogosCaptacion> {
  if (!(await usuario())) return { aeropuertosAtencion: [], aeropuertosProcedencia: [], paises: [], ips: [], aerolineas: [], municipios: [] };
  const s = createClient();
  const nombres = async (tabla: "sispro_aeropuertos_atencion" | "sispro_aeropuertos" | "sispro_paises" | "sispro_ips") => {
    const filas = await leerTodo<{ nombre: string }>((d, h) => s.from(tabla).select("nombre").order("nombre").range(d, h));
    return filas.map((r) => r.nombre);
  };
  const [aeropuertosAtencion, aeropuertosProcedencia, paises, ips] = await Promise.all([
    nombres("sispro_aeropuertos_atencion"),
    nombres("sispro_aeropuertos"),
    nombres("sispro_paises"),
    nombres("sispro_ips"),
  ]);
  const aerolineas = (await leerTodo<{ nombre: string }>((d, h) => s.from("airlines").select("nombre").eq("activo", true).order("nombre").range(d, h))).map((r) => r.nombre);
  const municipios = await leerTodo<Municipio>((d, h) => (s as any).from("sispro_municipios").select("codigo, nombre, departamento").order("nombre").order("codigo").range(d, h));
  return { aeropuertosAtencion, aeropuertosProcedencia, paises, ips, aerolineas, municipios };
}

export async function buscarCie10Captacion(busqueda: string): Promise<{ codigo: string; descripcion: string }[]> {
  const q = z.string().trim().min(2).max(60).safeParse(busqueda);
  if (!q.success || !(await usuario())) return [];
  // Se quitan los caracteres con significado dentro del filtro .or() de PostgREST.
  const limpio = q.data.replace(/[%_,()\\*"]/g, " ").trim();
  if (!limpio) return [];
  const { data } = await createClient()
    .from("cie10")
    .select("codigo, descripcion")
    .or(`codigo.ilike.${limpio}%,descripcion.ilike.%${limpio}%`)
    .order("codigo")
    .limit(15);
  return (data ?? []) as unknown as { codigo: string; descripcion: string }[];
}

export interface PacienteCaptacion {
  id: number;
  tipo_documento: string;
  cedula: string;
  nombre1: string;
  nombre2: string | null;
  apellido1: string;
  apellido2: string | null;
  fecha_nacimiento: string | null;
  sexo: string | null;
  celular: string | null;
}

/** Autocompleta el formulario con el maestro de pacientes (los datos se copian al registro). */
export async function buscarPacienteCaptacion(cedula: string): Promise<PacienteCaptacion | null> {
  const c = z.string().trim().min(4).max(20).safeParse(cedula);
  if (!c.success || !(await usuario())) return null;
  // Función de la migración 184: los roles de aeropuerto no leen el maestro de pacientes, solo este dato por documento exacto.
  const { data } = await createClient().rpc("buscar_paciente_captacion" as never, { p_documento: c.data } as never);
  return ((data ?? []) as unknown as PacienteCaptacion[])[0] ?? null;
}

const COLUMNAS_LISTA =
  "id, fecha_atencion, aeropuerto_atencion, paciente_id, tipo_identificacion, numero_identificacion, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, fecha_nacimiento, sexo, nacionalidad, pais_residencia, pais_procedencia, aeropuerto_procedencia, telefono, tipo_usuario, momento_atencion, motivo_consulta, tipo_egreso, tipo_atencion, resultado_autorizacion, lugar_atencion, lado_atencion, ubicacion_atencion, detalle_ubicacion, tiempo_activacion, tiempo_llegada, condicion, cie10, patologia_sistema, otra_patologia, post_operatorio, accidente_especial, notificacion_obligatoria, tipo_vuelo, aerolinea, procedimientos, emergencia_tipo, emergencia_notas, remision, ips_receptora, origen, destino, recibio_medicamentos, medicamento, evento_adverso_medicamento, uso_dispositivo, dispositivo, evento_adverso_dispositivo, medico_atendio, ciudad_procedencia, ciudad_procedencia_codigo, cierre_pendiente, activo, registrado_por_id, nombre_registrado_por, created_at, updated_at";

const fechaIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export interface FiltrosCaptacion {
  buscar?: string;
  desde?: string; // YYYY-MM-DD (día de Bogotá)
  hasta?: string;
  aeropuerto?: string;
  /** "1": solo las que no tienen la parte 3. */
  pendientes?: string;
}

export async function getCaptaciones(filtros: FiltrosCaptacion = {}): Promise<CaptacionRow[]> {
  if (!(await usuario())) return [];
  let query = createClient().from("captaciones_aeroportuarias").select(COLUMNAS_LISTA).eq("activo", true);
  if (fechaIso.safeParse(filtros.desde).success) query = query.gte("fecha_atencion", `${filtros.desde}T00:00:00-05:00`);
  if (fechaIso.safeParse(filtros.hasta).success) query = query.lte("fecha_atencion", `${filtros.hasta}T23:59:59.999-05:00`);
  if (filtros.aeropuerto) query = query.eq("aeropuerto_atencion", filtros.aeropuerto.slice(0, 150));
  if (filtros.pendientes === "1") query = query.eq("cierre_pendiente" as never, true as never);
  const texto = (filtros.buscar ?? "").trim().slice(0, 60).replace(/[%_,()\\*"]/g, " ").trim();
  if (texto) {
    query = query.or(`numero_identificacion.ilike.${texto}%,primer_nombre.ilike.%${texto}%,primer_apellido.ilike.%${texto}%,segundo_apellido.ilike.%${texto}%`);
  }
  const { data } = await query.order("fecha_atencion", { ascending: false }).limit(500);
  return (data ?? []) as unknown as CaptacionRow[];
}

export async function getCaptacion(id: number): Promise<CaptacionRow | null> {
  const parsed = z.number().int().positive().safeParse(id);
  if (!parsed.success || !(await usuario())) return null;
  const { data } = await createClient().from("captaciones_aeroportuarias").select(COLUMNAS_LISTA).eq("id", parsed.data).maybeSingle();
  return (data as unknown as CaptacionRow | null) ?? null;
}

type DatosAtencion = z.output<typeof captacionSinCierreSchema>;
type DatosCierre = z.output<typeof captacionCierreSchema>;

async function existeEnCatalogo(tabla: "sispro_aeropuertos_atencion" | "sispro_aeropuertos" | "sispro_paises" | "sispro_ips", valor: string) {
  const { data } = await createClient().from(tabla).select("nombre").eq("nombre", valor).maybeSingle();
  return !!data;
}

/** Comprueba los valores que deben venir de los catálogos (el formulario no es de fiar). `guardada`: la que ya tenía el registro. */
async function validarAtencion(d: DatosAtencion, guardada?: { aeropuerto_atencion: string; aerolinea: string | null }): Promise<string | null> {
  const s = createClient();
  if (d.aeropuerto_atencion !== guardada?.aeropuerto_atencion && !(await existeEnCatalogo("sispro_aeropuertos_atencion", d.aeropuerto_atencion))) {
    return "El aeropuerto de atención no está en el catálogo";
  }
  const { data: cie } = await s.from("cie10").select("codigo").eq("codigo", d.cie10).maybeSingle();
  if (!cie) return `El código CIE-10 "${d.cie10}" no existe en el catálogo. Búscalo por nombre con el botón Buscar (ej.: Z000 = examen médico general).`;
  if (d.aerolinea && d.aerolinea !== guardada?.aerolinea) {
    const { data: activas } = await s.from("airlines").select("nombre").eq("activo", true).eq("nombre", d.aerolinea).limit(1);
    if (!activas?.length) return "La aerolínea o entidad no está en el catálogo activo";
  }
  return null;
}

async function validarCierre(d: DatosCierre, exigirCiudad: boolean): Promise<string | null> {
  if (!(await existeEnCatalogo("sispro_aeropuertos", d.aeropuerto_procedencia))) return "El aeropuerto de procedencia no está en el catálogo";
  if (!(await existeEnCatalogo("sispro_paises", d.pais_residencia))) return "El país de residencia no está en el catálogo";
  if (!(await existeEnCatalogo("sispro_paises", d.pais_procedencia))) return "El país de procedencia no está en el catálogo";
  if (d.remision && d.ips_receptora && !(await existeEnCatalogo("sispro_ips", d.ips_receptora))) return "La IPS receptora no está en el catálogo";
  if (exigirCiudad && d.pais_procedencia === "COLOMBIA" && !d.ciudad_procedencia_codigo) return "Selecciona la ciudad de procedencia";
  return null;
}

function mensajeProcedimientos(rechazados: string[]): string {
  return `Procedimiento fuera del catálogo: ${rechazados.join(", ")}. Elige los de la lista del formulario.`;
}

const mayus = (v: string | undefined) => (v ? v.replace(/\s+/g, " ").trim().toUpperCase() : null);

/** Partes 1 y 2, y los opcionales. */
function filaAtencion(d: DatosAtencion) {
  return {
    fecha_atencion: aTimestamptzColombia(d.fecha_atencion) as string,
    aeropuerto_atencion: d.aeropuerto_atencion,
    paciente_id: d.paciente_id ?? null,
    tipo_identificacion: d.tipo_identificacion,
    numero_identificacion: d.numero_identificacion.toUpperCase(),
    primer_nombre: mayus(d.primer_nombre) as string,
    segundo_nombre: mayus(d.segundo_nombre),
    primer_apellido: mayus(d.primer_apellido) as string,
    segundo_apellido: mayus(d.segundo_apellido),
    fecha_nacimiento: d.fecha_nacimiento ?? null,
    sexo: d.sexo,
    tipo_atencion: d.tipo_atencion ?? null,
    resultado_autorizacion: d.tipo_atencion === "AUTORIZACION DE VUELO" ? (d.resultado_autorizacion ?? null) : null,
    lugar_atencion: d.lugar_atencion ?? null,
    lado_atencion: d.lado_atencion ?? null,
    ubicacion_atencion: d.ubicacion_atencion ?? null,
    detalle_ubicacion: d.detalle_ubicacion ?? null,
    tiempo_activacion: d.tiempo_activacion ?? null,
    tiempo_llegada: d.tiempo_llegada ?? null,
    condicion: d.condicion ?? null,
    cie10: d.cie10,
    patologia_sistema: d.patologia_sistema ?? null,
    otra_patologia: d.otra_patologia ?? null,
    post_operatorio: d.post_operatorio ?? null,
    accidente_especial: d.accidente_especial ?? null,
    notificacion_obligatoria: d.notificacion_obligatoria ?? null,
    tipo_vuelo: d.tipo_vuelo ?? null,
    aerolinea: d.aerolinea ?? null,
    procedimientos: d.procedimientos,
    emergencia_tipo: d.emergencia_tipo ?? null,
    emergencia_notas: d.emergencia_notas ?? null,
  };
}

/** Parte 3. El nombre de la ciudad sale del catálogo, no de lo digitado. */
async function filaCierre(d: DatosCierre): Promise<{ error: string } | { fila: Record<string, unknown> }> {
  let ciudad: string | null = null;
  if (d.ciudad_procedencia_codigo) {
    const { data } = await (createClient() as any).from("sispro_municipios").select("nombre").eq("codigo", d.ciudad_procedencia_codigo).maybeSingle();
    if (!data) return { error: "La ciudad de procedencia no está en el catálogo" };
    ciudad = data.nombre as string;
  }
  return {
    fila: {
      nacionalidad: mayus(d.nacionalidad),
      pais_residencia: d.pais_residencia,
      pais_procedencia: d.pais_procedencia,
      aeropuerto_procedencia: d.aeropuerto_procedencia,
      ciudad_procedencia: ciudad,
      ciudad_procedencia_codigo: d.ciudad_procedencia_codigo ?? null,
      telefono: d.telefono ?? null,
      tipo_usuario: d.tipo_usuario,
      momento_atencion: d.momento_atencion,
      motivo_consulta: d.motivo_consulta,
      tipo_egreso: d.tipo_egreso,
      remision: d.remision,
      ips_receptora: d.remision ? (d.ips_receptora ?? null) : null,
      origen: mayus(d.origen),
      destino: mayus(d.destino),
      recibio_medicamentos: d.recibio_medicamentos,
      medicamento: d.recibio_medicamentos ? (d.medicamento ?? null) : null,
      evento_adverso_medicamento: d.recibio_medicamentos ? (d.evento_adverso_medicamento ?? null) : null,
      uso_dispositivo: d.uso_dispositivo,
      dispositivo: d.uso_dispositivo ? (d.dispositivo ?? null) : null,
      evento_adverso_dispositivo: d.uso_dispositivo ? (d.evento_adverso_dispositivo ?? null) : null,
      medico_atendio: mayus(d.medico_atendio),
    },
  };
}

// Vacío explícito: sin esto la base pondría COLOMBIA por defecto y parecería un dato registrado.
const CIERRE_PENDIENTE = {
  nacionalidad: null,
  pais_residencia: null,
  pais_procedencia: null,
  tipo_usuario: null,
  momento_atencion: null,
  motivo_consulta: null,
  tipo_egreso: null,
};

/**
 * Los campos de la parte 3 que un ADMIN marcó como obligatorios solo se exigen cuando se llena esa parte.
 */
async function faltanObligatorios(d: Record<string, unknown>, conCierre: boolean): Promise<string | null> {
  const lista = (await getCamposObligatorios()).filter((c) => conCierre || !CAMPOS_CONFIGURABLES_CIERRE.includes(c));
  const faltantes = camposObligatoriosFaltantes(d, lista);
  return faltantes.length > 0 ? `Campo(s) obligatorio(s) sin llenar: ${faltantes.join(", ")}` : null;
}

export async function crearCaptacion(datos: z.input<typeof captacionSinCierreSchema> | z.input<typeof captacionSchema>) {
  const profile = await usuario();
  if (!profile) return { error: "Sin permisos para registrar captaciones" };
  const permisos = await getMisPermisos();
  if (!permisos.includes("captacion.crear.completa")) return { error: "Tu cargo solo permite registrar procedimientos o emergencias, no la captación completa" };
  // Sin permiso de cierre (auxiliar de aeropuerto) la parte 3 no se guarda aunque llegue: la completa el médico de la sede.
  const conCierre = permisos.includes("captacion.crear.cierre");

  const parsed = captacionSinCierreSchema.safeParse(datos);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  let cierre: Record<string, unknown> = CIERRE_PENDIENTE;
  let datosCierre: DatosCierre | null = null;
  if (conCierre) {
    const c = captacionCierreSchema.safeParse(datos);
    if (!c.success) return { error: c.error.issues[0]?.message ?? "Datos inválidos" };
    datosCierre = c.data;
  }
  const faltan = await faltanObligatorios({ ...parsed.data, ...datosCierre }, conCierre);
  if (faltan) return { error: faltan };
  const errorCatalogo = (await validarAtencion(parsed.data)) ?? (datosCierre ? await validarCierre(datosCierre, true) : null);
  if (errorCatalogo) return { error: errorCatalogo };
  if (datosCierre) {
    const r = await filaCierre(datosCierre);
    if ("error" in r) return r;
    cierre = r.fila;
  }
  const procedimientos = validarProcedimientos(parsed.data.procedimientos);
  if (procedimientos.rechazados.length > 0) return { error: mensajeProcedimientos(procedimientos.rechazados) };

  const fila = filaAtencion({ ...parsed.data, procedimientos: procedimientos.valores });
  if (new Date(fila.fecha_atencion).getTime() > Date.now() + 5 * 60_000) return { error: "La fecha de la atención no puede ser futura" };

  const supabase = createClient();
  // Guarda de idempotencia: el mismo registro (misma persona, fecha y CIE-10) en 60 s es un doble clic.
  const hace60s = new Date(Date.now() - 60_000).toISOString();
  const { data: duplicado } = await supabase
    .from("captaciones_aeroportuarias")
    .select("id")
    .eq("registrado_por_id", profile.user_id)
    .eq("numero_identificacion", fila.numero_identificacion)
    .eq("fecha_atencion", fila.fecha_atencion)
    .gt("created_at", hace60s)
    .limit(1)
    .maybeSingle();
  if (duplicado) return { success: true as const, id: (duplicado as { id: number }).id };

  const { data, error } = await supabase
    .from("captaciones_aeroportuarias")
    .insert({
      ...fila,
      ...cierre,
      registrado_por_id: profile.user_id,
      nombre_registrado_por: profile.nombre_completo ?? profile.email ?? "Usuario",
    } as never)
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "No se pudo registrar la captación" };

  const nuevoId = (data as { id: number }).id;
  await auditar("INSERTAR", "captacion", nuevoId, `Captación aeroportuaria registrada${conCierre ? "" : " (pendiente de cierre)"}`);
  revalidatePath("/captacion");
  return { success: true as const, id: nuevoId };
}

/** La captación guardada y lo que puede hacer con ella quien pregunta. */
async function captacionConAcciones(id: number) {
  const profile = await usuario();
  const captacion = profile ? await getCaptacion(id) : null;
  if (!profile || !captacion || !captacion.activo) return null;
  const u = { user_id: profile.user_id, permisos: await getMisPermisos(), sede: await sedeCaptacion(profile.user_id) };
  return { captacion, acciones: accionesCaptacion(captacion, u) };
}

async function guardarCambios(id: number, cambios: Record<string, unknown>, detalle: string) {
  const { data, error } = await createClient()
    .from("captaciones_aeroportuarias")
    .update({ ...cambios, updated_at: new Date().toISOString() } as never)
    .eq("id", id)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "No se pudo guardar: el registro no existe o tu cargo no puede cambiarlo" };
  await auditar("MODIFICAR", "captacion", id, detalle);
  revalidatePath("/captacion");
  revalidatePath(`/captacion/${id}`);
  return { success: true as const };
}

/**
 * Edita las partes 1 y 2 y, con `conCierre`, también la 3. La edita quien la registró en su sede, o un Administrador.
 */
export async function actualizarCaptacion(id: number, datos: z.input<typeof captacionSinCierreSchema> | z.input<typeof captacionSchema>, conCierre: boolean) {
  const actual = await captacionConAcciones(id);
  if (!actual) return { error: "La captación no existe o no tienes permiso" };
  if (!actual.acciones.editar) return { error: "Solo puedes editar las captaciones que registraste en el aeropuerto de tu sede" };
  if (conCierre && !actual.acciones.cierre) return { error: "El cierre de atención (parte 3) lo completa el médico de la sede" };
  const { captacion } = actual;

  const parsed = captacionSinCierreSchema.safeParse(datos);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  let datosCierre: DatosCierre | null = null;
  if (conCierre) {
    const c = captacionCierreSchema.safeParse(datos);
    if (!c.success) return { error: c.error.issues[0]?.message ?? "Datos inválidos" };
    datosCierre = c.data;
  }
  const faltan = await faltanObligatorios({ ...parsed.data, ...datosCierre }, conCierre);
  if (faltan) return { error: faltan };
  // Una captación ya cerrada de antes de la 184 no tiene ciudad: se puede corregir sin llenarla.
  const errorCatalogo = (await validarAtencion(parsed.data, captacion)) ?? (datosCierre ? await validarCierre(datosCierre, exigeCiudad(captacion)) : null);
  if (errorCatalogo) return { error: errorCatalogo };
  const procedimientos = validarProcedimientos(parsed.data.procedimientos, captacion.procedimientos ?? []);
  if (procedimientos.rechazados.length > 0) return { error: mensajeProcedimientos(procedimientos.rechazados) };

  let cierre: Record<string, unknown> = {};
  if (datosCierre) {
    const r = await filaCierre(datosCierre);
    if ("error" in r) return r;
    cierre = r.fila;
  }
  return guardarCambios(captacion.id, { ...filaAtencion({ ...parsed.data, procedimientos: procedimientos.valores }), ...cierre }, "Captación aeroportuaria actualizada");
}

const exigeCiudad = (c: CaptacionRow) => c.cierre_pendiente || !!c.ciudad_procedencia_codigo;

/** Guarda únicamente la parte 3 (cierre SISPRO): el médico de la sede, sobre una captación de cualquier autor. */
export async function guardarCierreCaptacion(id: number, datos: z.input<typeof captacionCierreSchema>) {
  const actual = await captacionConAcciones(id);
  if (!actual) return { error: "La captación no existe o no tienes permiso" };
  if (!actual.acciones.cierre) return { error: "El cierre de atención (parte 3) lo completa el médico de la sede" };
  const parsed = captacionCierreSchema.safeParse(datos);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const obligatorios = (await getCamposObligatorios()).filter((c) => CAMPOS_CONFIGURABLES_CIERRE.includes(c));
  const faltantes = camposObligatoriosFaltantes(parsed.data, obligatorios);
  if (faltantes.length > 0) return { error: `Campo(s) obligatorio(s) sin llenar: ${faltantes.join(", ")}` };
  const errorCatalogo = await validarCierre(parsed.data, exigeCiudad(actual.captacion));
  if (errorCatalogo) return { error: errorCatalogo };
  const r = await filaCierre(parsed.data);
  if ("error" in r) return r;
  return guardarCambios(actual.captacion.id, r.fila, "Cierre SISPRO (parte 3) guardado");
}

const opcionalesSchema = z.object({
  procedimientos: z.array(z.string().trim().min(1).max(120)).max(30),
  emergencia_tipo: z.enum(EMERGENCIAS_TIPO).optional().or(z.literal("").transform(() => undefined)),
  emergencia_notas: z.string().trim().max(2000).optional(),
});

/** Agrega procedimientos (se suman a los que ya tenía) y registra la emergencia de una captación guardada. */
export async function registrarProcedimientosEnCaptacion(id: number, datos: z.input<typeof opcionalesSchema>) {
  const actual = await captacionConAcciones(id);
  if (!actual) return { error: "La captación no existe o no tienes permiso" };
  if (!actual.acciones.procedimientos) return { error: "Esta captación no es del aeropuerto de tu sede" };
  const parsed = opcionalesSchema.safeParse(datos);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const previos = actual.captacion.procedimientos ?? [];
  const procedimientos = validarProcedimientos([...previos, ...parsed.data.procedimientos], previos);
  if (procedimientos.rechazados.length > 0) return { error: mensajeProcedimientos(procedimientos.rechazados) };
  return guardarCambios(
    actual.captacion.id,
    {
      procedimientos: procedimientos.valores,
      // Vacío = no se registra emergencia ahora; la que ya estaba se conserva.
      ...(parsed.data.emergencia_tipo ? { emergencia_tipo: parsed.data.emergencia_tipo, emergencia_notas: parsed.data.emergencia_notas || null } : {}),
    },
    "Procedimientos o emergencia agregados a la captación",
  );
}

/** Datos de quien usa la captación, para decidir qué muestra la pantalla. */
export async function getUsuarioCaptacion(): Promise<UsuarioCaptacion> {
  const profile = await usuario();
  if (!profile) return { user_id: "", permisos: [], sede: null };
  return { user_id: profile.user_id, permisos: await getMisPermisos(), sede: await sedeCaptacion(profile.user_id) };
}

/** Eliminar = desactivar (como en SISRES): el registro deja de listarse y de exportarse. */
export async function eliminarCaptacion(id: number) {
  const idOk = z.number().int().positive().safeParse(id);
  const profile = await getProfile();
  if (!idOk.success) return { error: "Registro inválido" };
  if (!profile || !(await getMisPermisos()).includes("captacion.gestionar")) return { error: "Solo un Administrador puede eliminar captaciones" };

  const { data, error } = await createClient()
    .from("captaciones_aeroportuarias")
    .update({ activo: false, updated_at: new Date().toISOString() } as never)
    .eq("id", idOk.data)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "No se pudo eliminar (el registro no existe)" };
  await auditar("ELIMINAR", "captacion", idOk.data, "Captación aeroportuaria desactivada");
  revalidatePath("/captacion");
  return { success: true as const };
}

// ─── Exportación SISPRO ─────────────────────────────────────────────────────

const rangoDelMes = (mes: string) => {
  const [anio, num] = mes.split("-").map(Number);
  const siguiente = num === 12 ? `${anio + 1}-01` : `${anio}-${String(num + 1).padStart(2, "0")}`;
  return { desde: `${mes}-01T00:00:00-05:00`, hasta: `${siguiente}-01T00:00:00-05:00` };
};

/** Cuántas captaciones del mes no saldrán en el reporte SISPRO porque les falta la parte 3. */
export async function contarPendientesMes(mes: string): Promise<number> {
  const m = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).safeParse(mes);
  if (!m.success || !(await usuario())) return 0;
  const { desde, hasta } = rangoDelMes(m.data);
  const { count } = await createClient()
    .from("captaciones_aeroportuarias")
    .select("id", { count: "exact", head: true })
    .eq("activo", true)
    .eq("cierre_pendiente" as never, true as never)
    .gte("fecha_atencion", desde)
    .lt("fecha_atencion", hasta);
  return count ?? 0;
}

/** Filas del reporte de un mes (yyyy-MM), sin las pendientes de cierre, listas para escribir en la hoja. Solo roles de captación. */
export async function getFilasSisproMes(mes: string): Promise<{ filas: (string | number)[][]; total: number } | { error: string }> {
  const m = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).safeParse(mes);
  if (!m.success) return { error: "Mes inválido (usa aaaa-mm)" };
  if (!(await usuario())) return { error: "Sin permisos" };

  const { desde, hasta } = rangoDelMes(m.data);
  const s = createClient();

  const lista = await leerTodo<CaptacionRow>((d, h) =>
    s
      .from("captaciones_aeroportuarias")
      .select(COLUMNAS_LISTA)
      .eq("activo", true)
      .eq("cierre_pendiente" as never, false as never)
      .gte("fecha_atencion", desde)
      .lt("fecha_atencion", hasta)
      .order("fecha_atencion", { ascending: true })
      .order("id", { ascending: true })
      .range(d, h),
  );

  // CIE-10: solo los códigos que aparecen en el mes (la tabla tiene 12.634 y la consulta corta en 1000).
  const codigos = [...new Set(lista.map((c) => (c.cie10 ?? "").trim().toUpperCase()).filter(Boolean))];
  const cie10 = new Map<string, string>();
  for (let i = 0; i < codigos.length; i += 200) {
    const { data } = await s.from("cie10").select("codigo, descripcion").in("codigo", codigos.slice(i, i + 200));
    for (const r of (data ?? []) as unknown as { codigo: string; descripcion: string }[]) cie10.set(r.codigo, r.descripcion);
  }

  const [paises, aeropuertos, ips] = await Promise.all([
    leerTodo<{ nombre: string; codigo: string }>((d, h) => s.from("sispro_paises").select("nombre, codigo").order("nombre").range(d, h)),
    leerTodo<{ nombre: string; ciudad: string; codigo_ciudad: string | null }>((d, h) =>
      s.from("sispro_aeropuertos").select("nombre, ciudad, codigo_ciudad").order("nombre").range(d, h),
    ),
    leerTodo<{ nombre: string; codigo: string }>((d, h) => s.from("sispro_ips").select("nombre, codigo").order("nombre").range(d, h)),
  ]);

  const cat: CatalogosSispro = {
    paises: new Map(paises.map((r) => [r.nombre, r.codigo])),
    aeropuertos: new Map(aeropuertos.map((r) => [r.nombre, { ciudad: r.ciudad, codigo_ciudad: r.codigo_ciudad }])),
    ips: new Map(ips.map((r) => [r.nombre, r.codigo])),
    cie10,
  };

  // Garantía extra por si el rango de la consulta se desplazara: solo días del mes pedido (hora de Bogotá).
  const delMes = lista.filter((c) => diaColombia(c.fecha_atencion).startsWith(m.data));
  return { filas: delMes.map((c, i) => filaSispro(c, i + 1, cat)), total: delMes.length };
}

// ─── Informes ACM / Aerocivil / PME / PAE ───────────────────────────────────

const COLUMNAS_INFORME =
  "fecha_atencion, fecha_nacimiento, sexo, tipo_identificacion, tipo_atencion, resultado_autorizacion, lugar_atencion, condicion, accidente_especial, notificacion_obligatoria, tipo_vuelo, patologia_sistema, otra_patologia, post_operatorio, emergencia_tipo, procedimientos, aerolinea";

/**
 * Captaciones activas de un rango de días de Bogotá (y un aeropuerto, si se da), con solo las columnas que usan los
 * informes, más el catálogo de aerolíneas activas en su orden de alta (el del formato PAE) y, aparte, las líneas de los
 * registros «solo procedimiento» (`externos`, migración 144), que no son pacientes. Solo roles de captación.
 */
export async function getDatosInformeCaptacion(
  desde: string,
  hasta: string,
  aeropuerto?: string,
): Promise<{ filas: FilaInforme[]; aerolineas: string[]; externos: FilaProcedimientoExterno[] } | { error: string }> {
  if (!fechaIso.safeParse(desde).success || !fechaIso.safeParse(hasta).success) return { error: "Rango de fechas inválido" };
  if (desde > hasta) return { error: "La fecha inicial es posterior a la final" };
  if (!(await usuario())) return { error: "Sin permisos" };

  const s = createClient();
  const rango = limitesInstante(desde, hasta);
  const [filas, aerolineas, externos] = await Promise.all([
    leerTodo<FilaInforme>((d, h) => {
      let q = s
        .from("captaciones_aeroportuarias")
        .select(COLUMNAS_INFORME)
        .eq("activo", true)
        .gte("fecha_atencion", rango.desde)
        .lt("fecha_atencion", rango.hastaExclusivo);
      if (aeropuerto) q = q.eq("aeropuerto_atencion", aeropuerto.slice(0, 150));
      return q.order("id", { ascending: true }).range(d, h);
    }),
    leerTodo<{ nombre: string }>((d, h) => s.from("airlines").select("nombre").eq("activo", true).order("id").range(d, h)),
    leerTodo<FilaProcedimientoExterno>((d, h) => {
      let q = s
        .from("captacion_procedimientos")
        .select("lote, procedimiento, cantidad, emergencia_tipo")
        .eq("activo", true)
        .gte("fecha_atencion", rango.desde)
        .lt("fecha_atencion", rango.hastaExclusivo);
      if (aeropuerto) q = q.eq("aeropuerto_atencion", aeropuerto.slice(0, 150));
      return q.order("id", { ascending: true }).range(d, h);
    }),
  ]);
  return { filas, aerolineas: aerolineas.map((a) => a.nombre), externos };
}

// ─── PDF individual ─────────────────────────────────────────────────────────

/** Formato individual en PDF (base64, mismo patrón que el certificado de valoraciones: sin Route Handler). */
export async function generarCaptacionPdf(id: number) {
  const captacion = await getCaptacion(id);
  if (!captacion) return { error: "Captación no encontrada o sin permiso" };

  // El logo es opcional: si el archivo no está en el despliegue, el PDF sale igual, sin logo.
  let logo: Buffer | undefined;
  try {
    logo = await readFile(path.join(process.cwd(), "public", "brand", "alianza.png"));
  } catch {
    logo = undefined;
  }

  try {
    // El componente devuelve un <Document>; el tipo de createElement no lo sabe (mismo cast que el certificado de valoraciones).
    const documento = createElement(CaptacionPdf, { captacion: captacion as unknown as CaptacionPdfDatos, logo }) as unknown as ReactElement<DocumentProps>;
    const buffer = await renderToBuffer(documento);
    await auditar("EXPORTAR", "captacion", captacion.id, "PDF individual de captación");
    return { success: true as const, data: buffer.toString("base64"), filename: `captacion-${captacion.id}.pdf` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo generar el PDF" };
  }
}
