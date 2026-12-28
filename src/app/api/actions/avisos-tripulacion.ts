"use server";

import { z } from "zod";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { esEndpointPushValido } from "@/lib/web-push";
import { getProfile } from "./auth";

export interface AvisoUsuario {
  id: number;
  modulo: string;
  tipo: string;
  titulo: string;
  texto: string;
  enlace: string | null;
  urgente: boolean;
  created_at: string;
}

/** Avisos sin leer de quien consulta (la RLS de la 165 solo deja ver los propios). */
export async function getMisAvisos(): Promise<AvisoUsuario[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("avisos_usuario")
    .select("id, modulo, tipo, titulo, texto, enlace, urgente, created_at")
    .is("leido_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return [];
  return (data ?? []) as AvisoUsuario[];
}

export async function marcarAvisosLeidos(ids: number[]) {
  const parsed = z.array(z.number().int().positive()).max(100).safeParse(ids);
  if (!parsed.success || parsed.data.length === 0) return { error: "Avisos inválidos" };
  const supabase = createClient();
  const { error } = await supabase.from("avisos_usuario").update({ leido_at: new Date().toISOString() } as never).in("id", parsed.data);
  return error ? { error: error.message } : { success: true };
}

const suscripcionSchema = z.object({
  endpoint: z.string().max(1000).refine(esEndpointPushValido, "Servicio de push no reconocido"),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/**
 * Guarda la suscripción push de este navegador para quien tiene la sesión. Va con la clave de servicio porque el endpoint es
 * único por navegador: si antes lo usó otra persona en el mismo celular, la suscripción pasa a la sesión actual.
 */
export async function guardarSuscripcionPush(sub: unknown, userAgent?: string) {
  const profile = await getProfile();
  if (!profile) return { error: "Sin sesión" };
  const parsed = suscripcionSchema.safeParse(sub);
  if (!parsed.success) return { error: "Suscripción inválida" };
  const { error } = await createAdminClient()
    .from("push_suscripciones")
    .upsert(
      {
        user_id: profile.user_id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        user_agent: userAgent?.slice(0, 300) ?? null,
      } as never,
      { onConflict: "endpoint" }
    );
  if (error) return { error: error.message };
  // Máximo 5 navegadores por persona: se borran las suscripciones más viejas.
  const admin = createAdminClient();
  const { data: viejas } = await admin
    .from("push_suscripciones")
    .select("id")
    .eq("user_id", profile.user_id)
    .order("created_at", { ascending: false })
    .range(5, 100);
  const ids = ((viejas ?? []) as { id: number }[]).map((v) => v.id);
  if (ids.length > 0) await admin.from("push_suscripciones").delete().in("id", ids);
  return { success: true };
}
