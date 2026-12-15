import { CAMPOS_PASO_SERVICIO } from "@/lib/estado-servicio";
import { aTimestamptzColombia } from "@/lib/hora-colombia";
import { MOTIVO_MAX, MOTIVO_MIN } from "@/lib/servicios-etapas";

/**
 * Registro tardío: el servicio ya ocurrió (o empezó) cuando se digita en SISMANTO, típicamente porque se cayó la luz o internet
 * y Regulación lo anotó en otro lado. Se marca y exige motivo para que quede trazado y para que los informes lo cuenten en su
 * fecha real (medical_services.fecha_servicio, migración 164) y no en la de digitación.
 *
 * Umbral: una hora. Por debajo es el desfase normal entre recibir la llamada y terminar de digitar.
 */
export const UMBRAL_REGISTRO_TARDIO_MIN = 60;

export const CAMPOS_HORA_TARDIO = ["fecha_hora_programacion", ...CAMPOS_PASO_SERVICIO] as const;

/**
 * true si al crear el servicio ya era pasado: se crea directamente FINALIZADO, o la programación o algún paso marcado quedó más
 * de UMBRAL_REGISTRO_TARDIO_MIN antes de `ahora`. Acepta horas con zona (servidor) o "yyyy-MM-ddTHH:mm" de Colombia (formulario).
 */
export function esRegistroTardio(
  fila: Partial<Record<(typeof CAMPOS_HORA_TARDIO)[number], string | null | undefined>>,
  etapaInicial: string,
  ahora: Date = new Date()
): boolean {
  if (etapaInicial === "FINALIZADO") return true;
  const limite = ahora.getTime() - UMBRAL_REGISTRO_TARDIO_MIN * 60_000;
  return CAMPOS_HORA_TARDIO.some((campo) => {
    const t = Date.parse(aTimestamptzColombia(fila[campo]) ?? "");
    return !Number.isNaN(t) && t < limite;
  });
}

/** Mensaje de error del motivo de un registro tardío; null si es válido. */
export function errorMotivoRegistroTardio(motivo: string | null | undefined): string | null {
  const texto = (motivo ?? "").trim();
  if (texto.length < MOTIVO_MIN) {
    return `Este servicio ya pasó: escribe por qué se registra tarde (mínimo ${MOTIVO_MIN} caracteres).`;
  }
  if (texto.length > MOTIVO_MAX) return `El motivo es demasiado largo (máximo ${MOTIVO_MAX} caracteres).`;
  return null;
}
