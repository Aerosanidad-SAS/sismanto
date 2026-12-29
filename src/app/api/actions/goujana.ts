"use server";

/** Enlace a la HC en Goujana del paciente de un servicio (SISRES: includes/goujanaAbrirHc.php). */
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { goujanaUrlPaciente, goujanaUrlPacienteDirecto, type MotivoGoujana } from "@/lib/goujana";
import { resolverIdGoujana, type ResolucionGoujana } from "@/lib/goujana-servidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type EnlaceHcGoujana =
  | { ok: true; modo: "directo" | "busqueda"; url: string; motivo: MotivoGoujana; detalle?: string }
  | { ok: false; error: string };

const ERROR_GENERICO = "No se pudo abrir la historia clínica de este servicio.";

/** El navegador solo envía el id del servicio; la cédula se lee de la base con los permisos del usuario. */
export async function obtenerEnlaceHcGoujana(servicioId: number): Promise<EnlaceHcGoujana> {
  if (!Number.isSafeInteger(servicioId) || servicioId <= 0) return { ok: false, error: ERROR_GENERICO };
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("pacientes.ver.hc_goujana")) return { ok: false, error: ERROR_GENERICO };

  const supabase = createClient();
  const { data } = await supabase.from("medical_services").select("patient_id, cedula_paciente").eq("id", servicioId).maybeSingle();
  const servicio = data as { patient_id: number | null; cedula_paciente: string | null } | null;
  if (!servicio) return { ok: false, error: ERROR_GENERICO };

  let cedula: string | null = null;
  if (servicio.patient_id !== null) {
    const { data: paciente } = await supabase.from("patients").select("cedula").eq("id", servicio.patient_id).maybeSingle();
    cedula = (paciente as { cedula: string | null } | null)?.cedula ?? null;
  }
  cedula ??= servicio.cedula_paciente;

  let url = goujanaUrlPaciente(cedula);
  if (url === null) return { ok: false, error: "La cédula de este paciente no tiene un formato válido para buscarlo en Goujana." };

  let resolucion: ResolucionGoujana;
  try {
    resolucion = await resolverIdGoujana(createAdminClient(), cedula);
  } catch {
    resolucion = { id: null, motivo: "api_error" };
  }
  let modo: "directo" | "busqueda" = "busqueda";
  if (resolucion.id !== null) {
    url = goujanaUrlPacienteDirecto(resolucion.id);
    modo = "directo";
  }

  // Sin cédula ni id de Goujana: la bitácora no copia datos personales.
  await auditar(
    "CONSULTAR",
    "servicios",
    servicioId,
    `Abrió la HC en Goujana | servicio #${servicioId} | enlace ${modo === "directo" ? "directo" : `búsqueda (${resolucion.motivo})`}`
  );

  if (new URL(url).origin !== "https://goujana.co") return { ok: false, error: ERROR_GENERICO };
  return { ok: true, modo, url, motivo: resolucion.motivo, detalle: resolucion.detalle };
}
