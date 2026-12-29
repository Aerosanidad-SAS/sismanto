"use server";

import { createClient } from "@/lib/supabase/server";
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { leerIntegracionesGuardadas, valorIntegracion } from "@/lib/integraciones-servidor";
import { enviarPlantilla, whatsappConfigurado } from "@/lib/notifications/whatsapp";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarWhatsappDeRegistro, MINUTOS_ENTRE_ENVIOS, type ModuloWhatsapp, type ResultadoEnvio } from "@/lib/whatsapp-aeroportuaria";

// WhatsApp manual desde Valoraciones y Captación. Las reglas (permiso, plantilla, mensajes) están en
// `lib/whatsapp-aeroportuaria.ts`; aquí solo se conectan las lecturas con RLS, el envío y los registros.

const ORIGEN: Record<ModuloWhatsapp, { tabla: string; documento: string; paciente: string; tipo: string | null; entidad: string }> = {
  valoracion: { tabla: "medical_assessments", documento: "cedula", paciente: "patient_id", tipo: null, entidad: "valoraciones" },
  captacion: {
    tabla: "captaciones_aeroportuarias",
    documento: "numero_identificacion",
    paciente: "paciente_id",
    tipo: "tipo_identificacion",
    entidad: "captacion",
  },
};

const referenciaDe = (modulo: ModuloWhatsapp, id: number) => `${modulo}:${id}:whatsapp`;

/** Envía al paciente del registro la plantilla de WhatsApp de su módulo. El cliente nunca elige el número. */
export async function enviarWhatsappAlPaciente(modulo: ModuloWhatsapp, id: number): Promise<ResultadoEnvio> {
  const profile = await getProfile();
  const supabase = createClient();

  return enviarWhatsappDeRegistro(
    {
      permisos: profile ? await getMisPermisos() : [],
      plantilla: async (clave) => {
        const guardados = await leerIntegracionesGuardadas();
        const [nombre, idioma] = await Promise.all([
          valorIntegracion(clave, guardados),
          valorIntegracion("wa_idioma_aeroportuaria", guardados),
        ]);
        return nombre ? { nombre, idioma: idioma ?? "es_CO" } : null;
      },
      whatsappConfigurado,
      documentoDelRegistro: async (m, registroId) => {
        const { tabla, documento, paciente, tipo } = ORIGEN[m];
        // El nombre de tabla es variable: el tipado de Supabase no lo admite (ver database.types.ts).
        const { data, error } = await (supabase as any)
          .from(tabla)
          .select([documento, paciente, tipo].filter(Boolean).join(", "))
          .eq("id", registroId)
          .eq("activo", true)
          .maybeSingle();
        if (error) throw new Error(error.code);
        if (!data) return null;
        const fila = data as Record<string, string | number | null>;
        return {
          documento: (fila[documento] as string | null) ?? null,
          pacienteId: (fila[paciente] as number | null) ?? null,
          tipo: tipo ? ((fila[tipo] as string | null) ?? null) : null,
        };
      },
      celularDelPaciente: async (documento, pacienteId) => {
        const consulta = supabase.from("patients").select("celular, tipo_documento").eq("activo", true);
        const { data, error } = await (pacienteId ? consulta.eq("id", pacienteId) : consulta.eq("cedula", documento)).limit(1).maybeSingle();
        if (error) throw new Error(error.code);
        if (!data) return null;
        const fila = data as unknown as { celular: string | null; tipo_documento: string | null };
        return { celular: fila.celular, tipoDocumento: fila.tipo_documento };
      },
      // Con la clave de servicio: varios roles que envían no pueden leer `notification_log`. Solo sale un conteo.
      enviadoHacePoco: async (m, registroId) => {
        const desde = new Date(Date.now() - MINUTOS_ENTRE_ENVIOS * 60_000).toISOString();
        const { count, error } = await createAdminClient()
          .from("notification_log")
          .select("id", { count: "exact", head: true })
          .eq("referencia", referenciaDe(m, registroId))
          .eq("ok", true)
          .gte("created_at", desde);
        if (error) throw new Error(error.code);
        return (count ?? 0) > 0;
      },
      enviar: (telefono, plantilla, idioma) => enviarPlantilla(telefono, plantilla, idioma),
      registrar: async (intento) => {
        const { entidad } = ORIGEN[intento.modulo];
        const { error } = await supabase.from("notification_log").insert({
          canal: "WHATSAPP",
          destinatario: intento.destinatario,
          plantilla: intento.plantilla,
          referencia: referenciaDe(intento.modulo, intento.id),
          ok: intento.ok,
          error: intento.error,
          created_by: profile?.user_id ?? null,
        } as never);
        if (error) console.error("[whatsapp-aeroportuaria] no se pudo guardar el registro de notificación:", error.code);
        await auditar(
          "NOTIFICAR",
          entidad,
          intento.id,
          `WhatsApp ${intento.ok ? "enviado" : "no enviado"} (plantilla ${intento.plantilla}) a ${intento.destinatario}`
        );
      },
    },
    modulo,
    id
  );
}
