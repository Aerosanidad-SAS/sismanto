// WhatsApp manual al paciente desde Valoraciones y Captación (includes/aeroportuariaWhatsapp.php de SISRES).
// El celular NO se pide en pantalla: sale del maestro de pacientes por el documento del registro. Sin plantilla aprobada
// o sin credenciales no se simula ningún envío: se explica el motivo.
// Puro (sin Next ni base de datos): la acción `whatsapp-aeroportuaria.ts` le entrega las lecturas y el envío.
import { puedeUsarCaptacion } from "@/lib/captacion";
import { sanitizarTelefono, type WaSendResult } from "@/lib/notifications/whatsapp";

/** En Valoraciones, los roles que pueden editarlas. VISTA ve la lista pero es de solo lectura: no le escribe al paciente. */
export const ROLES_WHATSAPP_VALORACION: readonly string[] = ["ADMIN", "MEDICO", "ANALISTA"];

const MODULOS = {
  valoracion: {
    clavePlantilla: "wa_plantilla_valoracion",
    puedeEnviar: (rol: string) => ROLES_WHATSAPP_VALORACION.includes(rol),
  },
  captacion: {
    clavePlantilla: "wa_plantilla_captacion",
    puedeEnviar: (rol: string) => puedeUsarCaptacion(rol),
  },
} as const;

export type ModuloWhatsapp = keyof typeof MODULOS;

export function esModuloWhatsapp(valor: unknown): valor is ModuloWhatsapp {
  return valor === "valoracion" || valor === "captacion";
}

export function claveDePlantilla(modulo: ModuloWhatsapp): string {
  return MODULOS[modulo].clavePlantilla;
}

export function puedeEnviarWhatsapp(rol: string | null | undefined, modulo: ModuloWhatsapp): boolean {
  return !!rol && MODULOS[modulo].puedeEnviar(rol);
}

/** Solo los últimos 4 dígitos, para la bitácora y el registro de notificaciones. */
export function enmascararTelefono(telefono: string): string {
  if (telefono.length <= 4) return "*".repeat(telefono.length);
  return "*".repeat(telefono.length - 4) + telefono.slice(-4);
}

/** Un error de Meta puede repetir el número de destino: toda secuencia de 7 o más dígitos queda en sus últimos 4. */
export function ocultarNumeros(texto: string): string {
  return texto.replace(/\+?\d(?:[ .-]?\d){6,}/g, (n) => `****${n.replace(/\D/g, "").slice(-4)}`);
}

export interface IntentoWhatsapp {
  modulo: ModuloWhatsapp;
  id: number;
  plantilla: string;
  /** Teléfono enmascarado: nunca el número completo. */
  destinatario: string;
  ok: boolean;
  error: string | null;
}

/** Minutos en los que no se repite el envío al mismo registro (costo y bloqueo del número en Meta). */
export const MINUTOS_ENTRE_ENVIOS = 5;

/** Código de captación → tipo de documento del maestro de pacientes. */
const TIPO_PACIENTE: Record<string, string> = {
  CC: "CEDULA CIUDADANIA",
  RC: "REGISTRO DE NACIMIENTO",
  TI: "TARJETA DE IDENTIDAD",
  CE: "CEDULA EXTRAJERIA",
  PA: "PASAPORTE",
  MS: "MENOR SIN IDENTIFICACION",
  AS: "ADULTO SIN IDENTIFICACION",
  CD: "CARNET DIPLOMATICO",
  NV: "CERTIFICADO NACIDO VIVO",
};

/** El mismo número con otro tipo de documento es otra persona. Un tipo histórico que no está en el catálogo no bloquea. */
export function esOtroDocumento(codigoRegistro: string | null | undefined, tipoPaciente: string | null | undefined): boolean {
  const esperado = TIPO_PACIENTE[codigoRegistro ?? ""];
  return !!esperado && !!tipoPaciente && tipoPaciente !== esperado && Object.values(TIPO_PACIENTE).includes(tipoPaciente);
}

export interface RegistroOrigen {
  documento: string | null;
  /** Enlace directo al paciente: si existe, manda sobre el número de documento. */
  pacienteId?: number | null;
  tipo?: string | null;
}

export interface DependenciasEnvio {
  rol: string | null | undefined;
  /** Plantilla aprobada del módulo, o null si no está configurada. */
  plantilla: (clave: string) => Promise<{ nombre: string; idioma: string } | null>;
  whatsappConfigurado: () => boolean;
  /** Documento del registro, leído con la sesión de la persona (RLS). Null si no existe, está eliminado o no lo ve. */
  documentoDelRegistro: (modulo: ModuloWhatsapp, id: number) => Promise<RegistroOrigen | null>;
  /** Celular del paciente del registro, leído con la sesión de la persona (RLS). Null si no lo encuentra. */
  celularDelPaciente: (documento: string, pacienteId: number | null) => Promise<{ celular: string | null; tipoDocumento?: string | null } | null>;
  /** True si ya salió un mensaje de este registro en los últimos `MINUTOS_ENTRE_ENVIOS` minutos. */
  enviadoHacePoco: (modulo: ModuloWhatsapp, id: number) => Promise<boolean>;
  enviar: (telefono: string, plantilla: string, idioma: string) => Promise<WaSendResult>;
  registrar: (intento: IntentoWhatsapp) => Promise<void>;
}

export interface ResultadoEnvio {
  ok: boolean;
  /** Para mostrar en pantalla. No lleva documento, nombre ni el número completo. */
  mensaje: string;
}

const no = (mensaje: string): ResultadoEnvio => ({ ok: false, mensaje });

export async function enviarWhatsappDeRegistro(deps: DependenciasEnvio, modulo: unknown, id: number): Promise<ResultadoEnvio> {
  if (!esModuloWhatsapp(modulo) || !Number.isInteger(id) || id <= 0) return no("Solicitud inválida");
  if (!puedeEnviarWhatsapp(deps.rol, modulo)) return no("Sin permisos");

  // La configuración se revisa antes de leer datos del paciente.
  const plantilla = await deps.plantilla(claveDePlantilla(modulo));
  if (!plantilla) {
    return no("Plantilla no configurada: un Administrador debe escribir el nombre aprobado en Meta en Administración → Integraciones.");
  }
  if (!deps.whatsappConfigurado()) return no("WhatsApp no está configurado en el servidor: no se envió nada.");

  // Las lecturas lanzan si la base falla: un fallo no se presenta como «no existe».
  let registro: RegistroOrigen | null;
  let paciente: Awaited<ReturnType<DependenciasEnvio["celularDelPaciente"]>>;
  let reciente: boolean;
  try {
    registro = await deps.documentoDelRegistro(modulo, id);
    if (!registro) return no("El registro no existe o no tienes acceso");
    const documento = (registro.documento ?? "").trim();
    if (!documento) return no("El registro no tiene documento del paciente");
    paciente = await deps.celularDelPaciente(documento, registro.pacienteId ?? null);
    if (!paciente) return no("No se encontró el paciente en Pacientes con el documento del registro (o no tienes acceso a su ficha)");
    if (!registro.pacienteId && esOtroDocumento(registro.tipo, paciente.tipoDocumento)) {
      return no("El paciente con ese número tiene otro tipo de documento: revisa el registro o la ficha. No se envió nada.");
    }
    reciente = await deps.enviadoHacePoco(modulo, id);
  } catch {
    return no("No se pudo consultar la información. Vuelve a intentarlo: no se envió nada.");
  }
  if (reciente) return no(`Ya se envió un WhatsApp de este registro hace menos de ${MINUTOS_ENTRE_ENVIOS} minutos.`);
  const celular = (paciente.celular ?? "").trim();
  if (!celular) return no("El paciente no tiene celular registrado");
  const telefono = sanitizarTelefono(celular);
  if (!telefono) return no("El celular del paciente no tiene un formato válido: corrígelo en Pacientes");

  const envio = await deps.enviar(telefono, plantilla.nombre, plantilla.idioma);
  await deps.registrar({
    modulo,
    id,
    plantilla: plantilla.nombre,
    destinatario: enmascararTelefono(telefono),
    ok: envio.ok,
    error: envio.error ? ocultarNumeros(envio.error) : null,
  });
  if (!envio.ok) return no("WhatsApp no se pudo enviar. Revisa la configuración de la plantilla en Meta.");
  return { ok: true, mensaje: `WhatsApp enviado al paciente (celular terminado en ${telefono.slice(-4)}).` };
}
