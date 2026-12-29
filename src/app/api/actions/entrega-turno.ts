"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePermiso } from "./auth";

// Tipado laxo a propósito: el cliente de Supabase colapsa a `never` en este repo (ver CLAUDE.md).
type Fila = Record<string, any>;

export interface EntregaTurno {
  id: number;
  notas: string;
  entregadoPorId: string;
  entregadoPor: string;
  entregadoAt: string;
  leidoPor: string | null;
  leidoAt: string | null;
}

/** Últimas entregas visibles (la RLS recorta por centro). null = no se pudieron leer; la sala de control sigue sin la tarjeta. */
export async function getEntregasTurno(): Promise<EntregaTurno[] | null> {
  await requirePermiso("servicios.ver.entregas_turno");
  const supabase = createClient() as any;
  const { data, error } = await supabase
    .from("regulacion_entregas_turno")
    .select("id, notas, entregado_por, entregado_at, leido_por, leido_at")
    .order("entregado_at", { ascending: false })
    .limit(10);
  if (error) {
    console.error("[entrega-turno] no se pudo leer:", error.code, error.message);
    return null;
  }
  const filas = (data ?? []) as Fila[];

  const ids = Array.from(new Set(filas.flatMap((f) => [f.entregado_por, f.leido_por]).filter(Boolean)));
  const { data: perfiles } = ids.length > 0 ? await supabase.from("user_profiles").select("user_id, nombre_completo, email").in("user_id", ids) : { data: [] };
  const nombre = new Map(((perfiles ?? []) as Fila[]).map((p) => [p.user_id as string, (p.nombre_completo || p.email || "") as string]));

  return filas.map((f) => ({
    id: f.id,
    notas: f.notas,
    entregadoPorId: f.entregado_por,
    entregadoPor: nombre.get(f.entregado_por) ?? "",
    entregadoAt: f.entregado_at,
    leidoPor: f.leido_por ? nombre.get(f.leido_por) ?? "" : null,
    leidoAt: f.leido_at,
  }));
}

export async function crearEntregaTurno(notas: string) {
  const profile = await requirePermiso("servicios.crear.entrega_turno");
  const texto = notas.trim();
  if (!texto) return { error: "Escribe las notas del turno." };
  if (texto.length > 4000) return { error: "Las notas no pueden pasar de 4000 caracteres." };

  const supabase = createClient() as any;
  const { error } = await supabase.from("regulacion_entregas_turno").insert({ operational_center_id: profile.operational_center_id, notas: texto });
  if (error) {
    console.error("[entrega-turno] no se pudo guardar:", error.code, error.message);
    return { error: "No se pudo guardar la entrega. Inténtalo de nuevo." };
  }
  revalidatePath("/regulacion");
  return { success: true };
}

/** Si otro regulador ya las marcó, la RLS no actualiza nada y la sala solo se refresca. */
export async function marcarEntregasLeidas(ids: number[]) {
  await requirePermiso("servicios.editar.entregas_leidas");
  const supabase = createClient() as any;
  const { error } = await supabase.from("regulacion_entregas_turno").update({ leido_at: new Date().toISOString() }).in("id", ids);
  if (error) {
    console.error("[entrega-turno] no se pudo marcar como leída:", error.code, error.message);
    return { error: "No se pudo marcar como leída. Inténtalo de nuevo." };
  }
  revalidatePath("/regulacion");
  return { success: true };
}
