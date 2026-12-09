// Campos que un servicio debe tener llenos para poder FINALIZARSE, configurables por tipo de servicio (Daniel,
// 2026-12-09: un servicio prestado sin, por ejemplo, el CIE-10 no se da por terminado; sigue en el tablero del médico
// y la auxiliar hasta completarlo). Puro: lo usan la pantalla de configuración y las acciones de servicios.
//
// Se guarda en `campos_obligatorios` (migración 101) con módulo `servicio_<tipo>`: no hace falta migración. Sin filas,
// ningún campo es requerido y finalizar funciona como antes (solo exige los tramos de servicios-finalizar.ts).

import { PERFIL_FORMULARIO_SERVICIO, perfilFormularioServicio } from "@/lib/validations";
import { CAMPOS_CLINICOS_MEDICO_AUX } from "@/lib/servicios-actualizacion";

type Perfil = keyof typeof PERFIL_FORMULARIO_SERVICIO;

/** Tipos de servicio que se ofrecen hoy (los históricos TAB SENCILLO y ENFERMERIA DOMICILIARIA no se configuran). */
export const TIPOS_SERVICIO = [
  "MEDICINA DOMICILIARIA",
  "TAB SIMPLE",
  "TAB DOBLE",
  "TAM SIMPLE",
  "TAM DOBLE",
  "TELEMEDICINA",
  "TRASLADO AEREO",
];

/**
 * Quién llena cada campo (Daniel, 2026-12-09): Regulación al crear el servicio, el OVEM en la operación del móvil y
 * el médico o la auxiliar en el desenlace clínico. Cada uno ve en su tablero solo lo que le falta a él.
 */
export type QuienLlena = "REGULACION" | "OVEM" | "TRIPULACION";

export const ETIQUETA_QUIEN_LLENA: Record<QuienLlena, string> = {
  REGULACION: "Regulación",
  OVEM: "OVEM",
  TRIPULACION: "Médico o auxiliar",
};

// El móvil lo deja el OVEM al asignarse el servicio en su portal; lo clínico, quien puede editarlo (servicios-actualizacion.ts).
const LLENA_OVEM = new Set(["vehicle_id"]);
const LLENA_TRIPULACION = new Set<string>(CAMPOS_CLINICOS_MEDICO_AUX);

export function quienLlena(campo: string): QuienLlena {
  if (LLENA_TRIPULACION.has(campo)) return "TRIPULACION";
  if (LLENA_OVEM.has(campo)) return "OVEM";
  return "REGULACION";
}

export interface CampoServicio {
  campo: string;
  etiqueta: string;
  grupo: string;
  /** undefined = el formulario lo muestra en los tres perfiles. Debe seguir lo que muestra servicios-tabla.tsx. */
  perfiles?: readonly Perfil[];
}

const SIN_TELE: readonly Perfil[] = ["MEDICINA_DOMICILIARIA", "TRASLADO"];
const TRASLADO: readonly Perfil[] = ["TRASLADO"];

export const CAMPOS_SERVICIO: readonly CampoServicio[] = [
  { campo: "patient_id", etiqueta: "Paciente", grupo: "Programación" },
  { campo: "autorizacion", etiqueta: "Autorización", grupo: "Programación" },
  { campo: "asesor", etiqueta: "Asesor quien solicita", grupo: "Programación", perfiles: TRASLADO },
  { campo: "soporte", etiqueta: "Soporte", grupo: "Programación", perfiles: TRASLADO },
  { campo: "prestador", etiqueta: "Prestador", grupo: "Programación", perfiles: TRASLADO },
  { campo: "cie_codigo", etiqueta: "Código CIE-10", grupo: "Clínico", perfiles: SIN_TELE },
  { campo: "finalidad_traslado", etiqueta: "Finalidad del traslado", grupo: "Clínico", perfiles: TRASLADO },
  { campo: "acepta_ips", etiqueta: "Persona que recibe en IPS", grupo: "Clínico", perfiles: TRASLADO },
  { campo: "vehicle_id", etiqueta: "Móvil", grupo: "Tripulación", perfiles: SIN_TELE },
  { campo: "medico_user_id", etiqueta: "Médico", grupo: "Tripulación" },
  { campo: "auxiliar_user_id", etiqueta: "Auxiliar de enfermería", grupo: "Tripulación", perfiles: TRASLADO },
  { campo: "departamento_origen", etiqueta: "Departamento origen", grupo: "Ruta", perfiles: SIN_TELE },
  { campo: "ciudad_origen", etiqueta: "Ciudad origen", grupo: "Ruta", perfiles: SIN_TELE },
  { campo: "direccion_origen", etiqueta: "Dirección origen", grupo: "Ruta", perfiles: SIN_TELE },
  { campo: "direccion_intermedia", etiqueta: "Dirección intermedia", grupo: "Ruta", perfiles: TRASLADO },
  { campo: "departamento_destino", etiqueta: "Departamento destino", grupo: "Ruta", perfiles: SIN_TELE },
  { campo: "ciudad_destino", etiqueta: "Ciudad destino", grupo: "Ruta", perfiles: SIN_TELE },
  { campo: "direccion_destino", etiqueta: "Dirección destino", grupo: "Ruta", perfiles: SIN_TELE },
  { campo: "perimetro", etiqueta: "Perímetro", grupo: "Ruta", perfiles: TRASLADO },
  { campo: "valor_servicio", etiqueta: "Valor del servicio", grupo: "Cobro" },
  { campo: "metodo_pago", etiqueta: "Método de pago", grupo: "Cobro" },
  { campo: "cliente", etiqueta: "Cliente / aseguradora", grupo: "Cobro" },
  { campo: "proveedor", etiqueta: "Proveedor", grupo: "Cobro", perfiles: TRASLADO },
  { campo: "usuario_recibe", etiqueta: "Usuario que recibe", grupo: "Cierre" },
  { campo: "usuario_despacha", etiqueta: "Usuario que despacha", grupo: "Cierre" },
  { campo: "motivo_externo", etiqueta: "Motivo externo", grupo: "Cierre" },
  { campo: "motivo_interno", etiqueta: "Motivo interno", grupo: "Cierre" },
  { campo: "novedad_servicio", etiqueta: "Novedad del servicio", grupo: "Cierre" },
  { campo: "observaciones", etiqueta: "Observaciones", grupo: "Cierre" },
];

export function esTipoConfigurable(tipo: string): boolean {
  return TIPOS_SERVICIO.includes(tipo);
}

/** Módulo en `campos_obligatorios` («TAB SIMPLE» → «servicio_tab_simple»; la tabla solo acepta [a-z_]). */
export function moduloDeTipo(tipo: string): string {
  return `servicio_${tipo.trim().toLowerCase().replace(/[^a-z]+/g, "_")}`;
}

/** Campos que el formulario muestra para ese tipo de servicio (los únicos que se pueden exigir). */
export function camposDeTipo(tipo: string): CampoServicio[] {
  const perfil = perfilFormularioServicio(tipo.trim().toUpperCase());
  return CAMPOS_SERVICIO.filter((c) => !c.perfiles || (perfil !== null && c.perfiles.includes(perfil)));
}

const vacio = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Etiquetas de los campos requeridos para finalizar que vienen vacíos; con `quien`, solo los que le tocan a ese. */
export function camposFaltantesParaFinalizar(
  tipo: string,
  datos: Record<string, unknown>,
  requeridos: readonly string[],
  quien?: QuienLlena
): string[] {
  return camposDeTipo(tipo)
    .filter((c) => requeridos.includes(c.campo) && vacio(datos[c.campo]) && (!quien || quienLlena(c.campo) === quien))
    .map((c) => c.etiqueta);
}

/** Mensaje para el usuario, o null si no falta nada. */
export function mensajeCamposParaFinalizar(faltantes: readonly string[]): string | null {
  if (faltantes.length === 0) return null;
  return `El servicio ya se prestó, pero no se puede finalizar hasta completar: ${faltantes.join(", ")}. Edita el servicio, llénalos y luego finalízalo.`;
}
