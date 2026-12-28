import { after } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { configVapidDelEntorno, enviarPushSinContenido } from "@/lib/web-push";

/** Avisos más viejos que esto ya no se empujan (si el push falló, la persona los ve en la app). */
const VENTANA_PUSH_MIN = 10;

/**
 * Empuja a los celulares los avisos (tabla avisos_usuario, migración 165) que quedaron sin push. Reclama los avisos con un
 * solo UPDATE (push_enviado_at), así dos llamadas simultáneas no empujan lo mismo dos veces. Sin llaves VAPID no hace nada.
 * Usa la clave de servicio: lee suscripciones de otras personas, por eso NO es una acción de servidor (no se puede llamar
 * desde el navegador).
 */
export async function enviarPushPendientes(): Promise<void> {
  const cfg = configVapidDelEntorno();
  if (!cfg) return;
  const admin = createAdminClient();
  const desde = new Date(Date.now() - VENTANA_PUSH_MIN * 60_000).toISOString();
  const { data: reclamados, error } = await admin
    .from("avisos_usuario")
    .update({ push_enviado_at: new Date().toISOString() } as never)
    .is("push_enviado_at", null)
    .gte("created_at", desde)
    .select("user_id");
  if (error) {
    console.error("[avisos-push] no se pudieron reclamar los avisos:", error.code, error.message);
    return;
  }
  const usuarios = Array.from(new Set(((reclamados ?? []) as { user_id: string }[]).map((a) => a.user_id)));
  if (usuarios.length === 0) return;

  const { data } = await admin.from("push_suscripciones").select("id, endpoint").in("user_id", usuarios);
  const subs = (data ?? []) as { id: number; endpoint: string }[];
  const vencidas: number[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        const status = await enviarPushSinContenido(s.endpoint, cfg);
        if (status === 404 || status === 410) vencidas.push(s.id);
        else if (status >= 400) console.error("[avisos-push] el servicio de push respondió", status);
      } catch (e) {
        console.error("[avisos-push] fallo enviando push:", e instanceof Error ? e.message : e);
      }
    })
  );
  if (vencidas.length > 0) await admin.from("push_suscripciones").delete().in("id", vencidas);
}

/** Llamar al final de toda acción que cambie la tripulación o la etapa de un servicio: empuja después de responder. */
export function programarPushTripulacion(): void {
  try {
    after(() => enviarPushPendientes().catch((e) => console.error("[avisos-push]", e)));
  } catch {
    // fuera de una petición (script o tarea) no hay `after`: el aviso queda en la app y el push no sale
  }
}

export interface NuevoAviso {
  modulo: "SERVICIOS" | "FARMACIA";
  tipo: string;
  /** Sale en la pantalla bloqueada del celular: sin datos del paciente. */
  titulo: string;
  texto: string;
  enlace?: string | null;
  urgente?: boolean;
}

/**
 * Deja el mismo aviso a varias personas (tabla avisos_usuario) y programa el push. Para módulos que avisan desde el servidor
 * (los avisos de servicios los crea el trigger de la 165). Usa la clave de servicio: NO es una acción de servidor, la llama
 * código del servidor que ya verificó quién actúa. Un fallo se registra y no rompe la acción que avisa.
 */
export async function crearAvisos(userIds: string[], aviso: NuevoAviso): Promise<void> {
  const destinatarios = Array.from(new Set(userIds.filter(Boolean)));
  if (destinatarios.length === 0) return;
  const { error } = await createAdminClient()
    .from("avisos_usuario")
    .insert(destinatarios.map((user_id) => ({ user_id, ...aviso, enlace: aviso.enlace ?? null, urgente: aviso.urgente ?? false })) as never);
  if (error) {
    console.error("[avisos] no se pudieron crear los avisos:", error.code, error.message);
    return;
  }
  programarPushTripulacion();
}
