/**
 * Enlaces a Goujana (ERP Sofisis) para gestionar la historia clínica de un paciente desde un servicio
 * (SISRES: includes/goujanaConfig.php). Funciones puras, sin dependencias de servidor: las usan la interfaz y la acción.
 */

export const GOUJANA_BASE_URL = "https://goujana.co";
/** Contexto de Aerosanidad en Goujana: constantes de la empresa, no secretos. */
export const GOUJANA_COMPANY_ID = 1;
export const GOUJANA_USER_DB_ID = 9809;

/** Equivale a los cargos 1, 2, 5 y 6 de SISRES con `act_hc_goujana`. */
export const ROLES_HC_GOUJANA: readonly string[] = ["ADMIN", "COORDINACION", "MEDICO", "AUXILIAR_ENFERMERIA"];

export function puedeAbrirHcGoujana(role: string | null | undefined): boolean {
  return ROLES_HC_GOUJANA.includes(role ?? "");
}

export type MotivoGoujana = "ok" | "cedula_invalida" | "sin_token" | "no_existe" | "api_error";

/**
 * Documento tal como lo guarda Goujana: sin espacios, puntos ni comas. Devuelve null si no es utilizable (vacío, más de
 * 20 caracteres o con caracteres que un documento no lleva), para no armar un enlace engañoso.
 */
export function goujanaDocumentoNormalizado(cedula: string | null | undefined): string | null {
  const doc = (cedula ?? "").replace(/[\s.,]+/g, "");
  return doc.length <= 20 && /^[A-Za-z0-9-]+$/.test(doc) ? doc : null;
}

/** Lista de pacientes de Goujana filtrada por el documento (null si el documento no es utilizable). */
export function goujanaUrlPaciente(cedula: string | null | undefined): string | null {
  const doc = goujanaDocumentoNormalizado(cedula);
  return doc === null ? null : `${GOUJANA_BASE_URL}/admin/history_clinic/patient/?q=${encodeURIComponent(doc)}`;
}

/**
 * Ficha del paciente cuando se conoce su `id` en Goujana. Los parámetros dejan además a ese paciente en la barra de
 * contexto de Goujana (sin ellos se queda el último abierto).
 */
export function goujanaUrlPacienteDirecto(idGoujana: number): string {
  return (
    `${GOUJANA_BASE_URL}/admin/history_clinic/patient/${idGoujana}/change/` +
    `?_company_id=${GOUJANA_COMPANY_ID}&_client_id=${idGoujana}&_user_id=${idGoujana}&_user_db_id=${GOUJANA_USER_DB_ID}`
  );
}
