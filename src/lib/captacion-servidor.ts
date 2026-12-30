import { createClient } from "@/lib/supabase/server";

/** Aeropuerto de la sede de quien pregunta (migración 184), o null. Se lee en cada petición: un cambio de sede vale de inmediato. */
export async function sedeCaptacion(userId: string): Promise<string | null> {
  const { data } = await createClient().from("user_profiles").select("aeropuerto_sede").eq("user_id", userId).maybeSingle();
  return (data as unknown as { aeropuerto_sede: string | null } | null)?.aeropuerto_sede ?? null;
}
