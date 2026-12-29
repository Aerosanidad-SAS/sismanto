"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditar } from "@/lib/auditoria";
import { crearAvisos } from "@/lib/avisos-push";
import { inventarioDeCierres } from "@/lib/cierres-inventario";
import { faltantesDeConteo, filtrarRetiradas, textoAvisoFaltantes, type ItemContado } from "@/lib/farmacia";
import { hoyBogota } from "@/lib/fechas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { idsFueraDeCirculacion } from "@/lib/vehiculos-circulacion";
import { requirePermiso } from "./auth";

// Tipado laxo a propósito: el cliente de Supabase colapsa a `never` en este repo (ver CLAUDE.md).
type Fila = Record<string, any>;

const ROLES_CUENTAN = ["ADMIN", "FARMACIA", "AUXILIAR_ENFERMERIA", "MEDICO"] as const;
const ROLES_TABLERO = ["ADMIN", "FARMACIA", "GERENCIAL", "ANALISTA"] as const;

export interface UbicacionConteo {
  id: number;
  tipo: string;
  nombre: string;
  lista: string | null;
  /** Hora del último conteo de hoy en esta ubicación (de cualquiera), ISO; null si nadie ha contado hoy. */
  contadaHoyAt: string | null;
  /** Vehículo fuera de circulación al que le quedan insumos. */
  retirada?: boolean;
}

/**
 * Aplica filtrarRetiradas. Con la clave de servicio: FARMACIA no lee vehículos por RLS. Si alguna lectura falla no
 * oculta nada de lo dudoso: es peor perder de vista un inventario que mostrar de más.
 */
async function sinRetiradasVacias<T extends { id: number; vehicle_id?: string | null }>(ubicaciones: T[]) {
  const admin = createAdminClient() as any;
  const { ids: fdc, error } = await idsFueraDeCirculacion(admin);
  if (error) console.error("[farmacia] vehículos fuera de circulación:", error);
  const retiradas = ubicaciones.filter((u) => u.vehicle_id && fdc.has(u.vehicle_id)).map((u) => u.id);
  let conSaldo = new Set<number>();
  if (retiradas.length) {
    const { data, error: errSaldo } = await admin.from("farmacia_saldos").select("ubicacion_id").in("ubicacion_id", retiradas).gt("saldo", 0);
    if (errSaldo) console.error("[farmacia] saldos:", errSaldo.message);
    conSaldo = new Set(errSaldo ? retiradas : ((data ?? []) as Fila[]).map((f) => f.ubicacion_id as number));
  }
  return filtrarRetiradas(ubicaciones, fdc, conSaldo);
}

/**
 * Ubicaciones que quien consulta puede contar hoy. Mismas reglas que farmacia_puede_contar() en la base (que es la que
 * manda al registrar): ambulancia asignada hoy, su maletín, o responsable asignado; FARMACIA y ADMIN, todas.
 */
export async function getMisUbicaciones(): Promise<UbicacionConteo[]> {
  const profile = await requirePermiso("farmacia.ver.mis_ubicaciones");
  const supabase = createClient() as any;
  const hoy = hoyBogota();

  let query = supabase.from("farmacia_ubicaciones").select("id, tipo, nombre, lista, vehicle_id").eq("activo", true).order("nombre");
  // Por rol a propósito: repite farmacia_puede_contar() de la base, que decide por rol; si cambia allá, cambia acá.
  if (profile.role_codigo !== "ADMIN" && profile.role_codigo !== "FARMACIA") {
    // Con la clave de servicio: la RLS no deja a la tripulación leer sus asignaciones. Filtrado a las propias.
    const [{ data: asign }, { data: resp }] = await Promise.all([
      (createAdminClient() as any)
        .from("vehicle_assignments")
        .select("vehicle_id")
        .eq("user_id", profile.user_id)
        .eq("activo", true)
        .in("rol_en_turno", ["AUXILIAR_ENFERMERIA", "MEDICO"])
        .lte("fecha_inicio", hoy)
        .or(`fecha_fin.is.null,fecha_fin.gte.${hoy}`),
      supabase.from("farmacia_ubicacion_responsables").select("ubicacion_id").eq("user_id", profile.user_id),
    ]);
    const vehiculos = ((asign ?? []) as Fila[]).map((a) => a.vehicle_id);
    const ids = ((resp ?? []) as Fila[]).map((r) => r.ubicacion_id);
    const filtros = [`user_id.eq.${profile.user_id}`];
    if (vehiculos.length) filtros.push(`vehicle_id.in.(${vehiculos.join(",")})`);
    if (ids.length) filtros.push(`id.in.(${ids.join(",")})`);
    query = query.or(filtros.join(","));
  }
  const { data: ubicaciones, error } = await query;
  if (error) {
    console.error("[farmacia] ubicaciones:", error.message);
    return [];
  }
  const lista = await sinRetiradasVacias((ubicaciones ?? []) as (Fila & { id: number })[]);
  if (lista.length === 0) return [];

  // Quién contó hoy: la tripulación no ve conteos ajenos por RLS, así que se consulta con la clave de servicio,
  // solo para estas ubicaciones y solo la hora.
  const { data: hoyConteos } = await (createAdminClient() as any)
    .from("farmacia_conteos")
    .select("ubicacion_id, created_at")
    .eq("fecha", hoy)
    .in("ubicacion_id", lista.map((u) => u.id))
    .order("created_at", { ascending: false });
  const contadas = new Map<number, string>();
  for (const c of (hoyConteos ?? []) as Fila[]) if (!contadas.has(c.ubicacion_id)) contadas.set(c.ubicacion_id, c.created_at);

  return lista.map((u) => ({ id: u.id, tipo: u.tipo, nombre: u.nombre, lista: u.lista, retirada: u.retirada, contadaHoyAt: contadas.get(u.id) ?? null }));
}

export interface ItemDeLista {
  item_id: number;
  nombre: string;
  categoria: string | null;
  orden: number;
  propiedades: string[];
}

/** Ítems a contar en una ubicación, en el orden de la lista. Sin saldo ni esperado: el conteo es ciego. */
export async function getItemsParaContar(ubicacionId: number): Promise<ItemDeLista[] | { error: string }> {
  await requirePermiso("farmacia.ver.mis_ubicaciones");
  const id = z.number().int().positive().safeParse(ubicacionId);
  if (!id.success) return { error: "Ubicación inválida" };
  const supabase = createClient() as any;

  const { data: ub } = await supabase.from("farmacia_ubicaciones").select("lista").eq("id", id.data).maybeSingle();
  if (!ub?.lista) return { error: "Esta ubicación todavía no tiene lista de inventario. Avisa a farmacia." };

  const { data, error } = await supabase
    .from("farmacia_lista_items")
    .select("item_id, orden, farmacia_items!inner(nombre, categoria, activo, farmacia_item_propiedades(propiedad))")
    .eq("lista", ub.lista)
    .eq("farmacia_items.activo", true)
    .order("orden");
  if (error) return { error: error.message };
  return ((data ?? []) as Fila[]).map((r) => ({
    item_id: r.item_id,
    orden: r.orden,
    nombre: r.farmacia_items.nombre,
    categoria: r.farmacia_items.categoria,
    propiedades: ((r.farmacia_items.farmacia_item_propiedades ?? []) as Fila[]).map((p) => p.propiedad),
  }));
}

const conteoSchema = z.object({
  ubicacionId: z.number().int().positive(),
  items: z
    .array(z.object({ item_id: z.number().int().positive(), cantidad: z.number().int().min(0, "La cantidad no puede ser negativa").max(100000) }))
    .min(1, "No hay ítems para guardar"),
  observacion: z.string().trim().max(500).optional(),
  alCierre: z.boolean().optional(),
});

/**
 * Registra el conteo (la base exige que estén todos los ítems y calcula el esperado) y avisa a farmacia de lo que quedó
 * bajo el mínimo. Devuelve los faltantes para mostrarlos; las diferencias contra lo esperado solo las ve farmacia.
 */
export async function registrarConteo(data: z.input<typeof conteoSchema>) {
  const parsed = conteoSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const row = parsed.data;
  await requirePermiso("farmacia.crear.conteo");
  const supabase = createClient() as any;

  const { data: conteoId, error } = await supabase.rpc("farmacia_registrar_conteo", {
    p_ubicacion_id: row.ubicacionId,
    p_items: row.items,
    p_observacion: row.observacion || null,
    p_al_cierre: row.alCierre ?? false,
  });
  if (error) return { error: error.message };

  // Faltantes con el mínimo guardado en el conteo (clave de servicio: la tripulación no lee conteo_items ajenos,
  // pero este conteo es suyo y RLS se lo deja ver; la de servicio es para leer a los usuarios de FARMACIA).
  const admin = createAdminClient() as any;
  const [{ data: filas }, { data: ub }, { data: farmacia }] = await Promise.all([
    supabase
      .from("farmacia_conteo_items")
      .select("item_id, cantidad, minimo, esperado, farmacia_items(nombre, farmacia_item_propiedades(propiedad))")
      .eq("conteo_id", conteoId),
    supabase.from("farmacia_ubicaciones").select("nombre").eq("id", row.ubicacionId).maybeSingle(),
    admin.from("user_profiles").select("user_id, roles!inner(codigo)").eq("activo", true).eq("roles.codigo", "FARMACIA"),
  ]);
  const contados: ItemContado[] = ((filas ?? []) as Fila[]).map((f) => ({
    item_id: f.item_id,
    nombre: f.farmacia_items?.nombre ?? `Ítem ${f.item_id}`,
    cantidad: f.cantidad,
    minimo: f.minimo,
    esperado: f.esperado,
    propiedades: ((f.farmacia_items?.farmacia_item_propiedades ?? []) as Fila[]).map((p) => p.propiedad),
  }));
  const faltantes = faltantesDeConteo(contados);
  const nombreUb = (ub as Fila | null)?.nombre ?? "Ubicación";

  if (faltantes.length > 0) {
    await crearAvisos(((farmacia ?? []) as Fila[]).map((u) => u.user_id), {
      modulo: "FARMACIA",
      tipo: "FALTANTE_INVENTARIO",
      titulo: faltantes.some((f) => f.urgente) ? "Faltante urgente" : "Faltantes de inventario",
      texto: textoAvisoFaltantes(nombreUb, faltantes),
      enlace: "/farmacia",
      urgente: faltantes.some((f) => f.urgente),
    });
  }

  await auditar("INSERTAR", "farmacia", String(conteoId), `Conteo de inventario en ${nombreUb}${row.alCierre ? " (al cierre del turno)" : ""}`);
  revalidatePath("/inventario");
  revalidatePath("/farmacia");
  return { success: true as const, faltantes };
}

export interface FilaTablero {
  ubicacion_id: number;
  retirada: boolean;
  tipo: string;
  nombre: string;
  ultimoConteoAt: string | null;
  contadoHoy: boolean;
  /** El conteo de hoy se hizo al cerrar el turno (se omitió al recibir). */
  alCierreHoy: boolean;
  quienContoHoy: string | null;
  faltantes: number;
  diferencias: number;
  diferenciasControl: number;
  /**
   * El OVEM cerró el turno de esta ambulancia hoy y nadie cerró el inventario (PRD §6.8, «turno no cerrado»): quién
   * cerró y quién debía contar (auxiliar o médico asignados hoy). null si no aplica.
   */
  cierreSinInventario: { ovem: string | null; cerradoAt: string; debiaContar: string[] } | null;
}

/** Tablero de farmacia: estado de cada ubicación con su último conteo. */
export async function getTableroFarmacia(): Promise<FilaTablero[]> {
  await requirePermiso("farmacia.ver.tablero_farmacia");
  const supabase = createClient() as any;
  const hoy = hoyBogota();

  const [{ data: ubicaciones }, { data: conteos }] = await Promise.all([
    supabase.from("farmacia_ubicaciones").select("id, tipo, nombre, vehicle_id").eq("activo", true).order("tipo").order("nombre"),
    // Últimos 14 días alcanzan para el último conteo de cada ubicación en operación diaria.
    supabase
      .from("farmacia_conteos")
      .select("id, ubicacion_id, user_id, fecha, al_cierre, created_at")
      .gte("fecha", new Date(Date.parse(`${hoy}T12:00:00Z`) - 14 * 86400000).toISOString().slice(0, 10))
      .order("created_at", { ascending: false }),
  ]);

  const visibles = await sinRetiradasVacias((ubicaciones ?? []) as (Fila & { id: number })[]);
  const ultimo = new Map<number, Fila>();
  for (const c of (conteos ?? []) as Fila[]) if (!ultimo.has(c.ubicacion_id)) ultimo.set(c.ubicacion_id, c);
  const ids = Array.from(ultimo.values()).map((c) => c.id);
  const { data: items } = ids.length
    ? await supabase
        .from("farmacia_conteo_items")
        .select("conteo_id, cantidad, minimo, esperado, farmacia_items(farmacia_item_propiedades(propiedad))")
        .in("conteo_id", ids)
    : { data: [] };
  // farmacia_conteos.user_id apunta a auth.users, no a user_profiles: los nombres van en otra consulta.
  // Con la clave de servicio: FARMACIA y GERENCIAL no leen perfiles ajenos por RLS, y aquí solo salen nombres.
  const contadoresHoy = Array.from(new Set(Array.from(ultimo.values()).filter((c) => c.fecha === hoy).map((c) => c.user_id)));
  const { data: perfiles } = contadoresHoy.length
    ? await (createAdminClient() as any).from("user_profiles").select("user_id, nombre_completo").in("user_id", contadoresHoy)
    : { data: [] };
  const nombres = new Map(((perfiles ?? []) as Fila[]).map((p) => [p.user_id, p.nombre_completo as string]));
  const sinInventario = await cierresSinInventario(visibles.map((u) => u.vehicle_id).filter(Boolean) as string[], hoy);
  const porConteo = new Map<number, Fila[]>();
  for (const it of (items ?? []) as Fila[]) porConteo.set(it.conteo_id, [...(porConteo.get(it.conteo_id) ?? []), it]);

  return visibles.map((u: Fila) => {
    const c = ultimo.get(u.id);
    const filas = c ? porConteo.get(c.id) ?? [] : [];
    const props = (f: Fila) => ((f.farmacia_items?.farmacia_item_propiedades ?? []) as Fila[]).map((p) => p.propiedad);
    const difs = filas.filter((f) => f.esperado !== null && f.cantidad !== f.esperado);
    return {
      ubicacion_id: u.id,
      retirada: u.retirada,
      tipo: u.tipo,
      nombre: u.nombre,
      ultimoConteoAt: c?.created_at ?? null,
      contadoHoy: c?.fecha === hoy,
      alCierreHoy: c?.fecha === hoy && c?.al_cierre === true,
      quienContoHoy: c?.fecha === hoy ? nombres.get(c.user_id) ?? null : null,
      faltantes: filas.filter((f) => f.minimo !== null && f.cantidad < f.minimo && !props(f).includes("NO_CONTABLE")).length,
      diferencias: difs.length,
      diferenciasControl: difs.filter((f) => props(f).includes("CONTROL")).length,
      cierreSinInventario: u.vehicle_id ? sinInventario.get(String(u.vehicle_id)) ?? null : null,
    };
  });
}

/**
 * Cierres del OVEM de hoy sin cierre de inventario en el mismo turno, por vehículo: el reporte a la regente de quién
 * cerró y quién debía contar. Con la clave de servicio: FARMACIA no lee cierres, asignaciones ni perfiles ajenos por RLS, y
 * aquí solo salen nombres e instantes.
 */
async function cierresSinInventario(vehiculos: string[], hoy: string): Promise<Map<string, NonNullable<FilaTablero["cierreSinInventario"]>>> {
  const out = new Map<string, NonNullable<FilaTablero["cierreSinInventario"]>>();
  if (vehiculos.length === 0) return out;
  const admin = createAdminClient() as any;
  const { data: cierres } = await admin.from("ovem_cierres_turno").select("vehicle_id, user_id, cerrado_at").eq("fecha", hoy).in("vehicle_id", vehiculos);
  const filas = (cierres ?? []) as Fila[];
  if (filas.length === 0) return out;
  const inventario = await inventarioDeCierres(filas);
  const pendientes = filas.filter((c) => inventario(String(c.vehicle_id), String(c.cerrado_at)) === false);
  if (pendientes.length === 0) return out;
  const { data: asign } = await admin
    .from("vehicle_assignments")
    .select("vehicle_id, user_id")
    .eq("activo", true)
    .in("rol_en_turno", ["AUXILIAR_ENFERMERIA", "MEDICO"])
    .in("vehicle_id", pendientes.map((c) => c.vehicle_id))
    .lte("fecha_inicio", hoy)
    .or(`fecha_fin.is.null,fecha_fin.gte.${hoy}`);
  const ids = [...new Set([...pendientes.map((c) => String(c.user_id)), ...((asign ?? []) as Fila[]).map((a) => String(a.user_id))])];
  const { data: perfiles } = await admin.from("user_profiles").select("user_id, nombre_completo, email").in("user_id", ids);
  const nombre = new Map(((perfiles ?? []) as Fila[]).map((p) => [String(p.user_id), String(p.nombre_completo || p.email || "")]));
  for (const c of pendientes) {
    const v = String(c.vehicle_id);
    out.set(v, {
      ovem: nombre.get(String(c.user_id)) || null,
      cerradoAt: String(c.cerrado_at),
      debiaContar: ((asign ?? []) as Fila[]).filter((a) => String(a.vehicle_id) === v).map((a) => nombre.get(String(a.user_id)) || "").filter(Boolean),
    });
  }
  return out;
}
