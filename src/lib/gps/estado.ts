/**
 * Estado del GPS por vehículo (issue #337), como funciones puras: reciben la lectura anterior guardada y la nueva y
 * deciden qué fila queda en `vehicle_gps_estado`. No tocan red ni base; la ruta /api/cron/leer-gps las usa.
 */

/** Por debajo de esta velocidad (km/h) el vehículo se considera detenido; absorbe el ruido del GPS parqueado. */
export const UMBRAL_DETENIDO_KMH = 3;

/** Sin una lectura exitosa de ProTrack365 en este tiempo, el estado se considera desactualizado. */
export const VIGENCIA_ESTADO_MIN = 15;

export interface EstadoPrevio {
  velocidadKmh: number | null;
  leidoAt: Date | null;
  detenidoDesde: Date | null;
}

export interface LecturaNueva {
  velocidadKmh: number | null;
  /** Hora que reporta el GPS (no la de la consulta). */
  leidoAt: Date | null;
}

/**
 * Decide `detenido_desde`:
 *  - velocidad < umbral: si ya había `detenidoDesde` se conserva; si no, se fija al instante de esta lectura (hora del
 *    GPS, o la de la consulta si el GPS no la trae).
 *  - velocidad >= umbral: se borra.
 *  - velocidad desconocida, o lectura que no es más nueva que la guardada (el GPS no reportó nada nuevo): se conserva.
 */
export function calcularDetenidoDesde(
  previo: EstadoPrevio | null,
  nueva: LecturaNueva,
  consultadoAt: Date,
  umbralKmh: number = UMBRAL_DETENIDO_KMH,
): Date | null {
  const anterior = previo?.detenidoDesde ?? null;
  if (nueva.velocidadKmh === null || !Number.isFinite(nueva.velocidadKmh)) return anterior;
  if (previo?.leidoAt && nueva.leidoAt && nueva.leidoAt.getTime() <= previo.leidoAt.getTime()) return anterior;
  if (nueva.velocidadKmh >= umbralKmh) return null;
  return anterior ?? nueva.leidoAt ?? consultadoAt;
}

/** Un vehículo tiene GPS si su IMEI son solo dígitos y no es «0» (18 móviles vienen así de SISRES). */
export function imeiGpsValido(imei: string | null | undefined): string | null {
  const digitos = (imei ?? "").replace(/\D/g, "");
  if (!/^\d{8,20}$/.test(digitos) || /^0+$/.test(digitos)) return null;
  return digitos;
}

export interface FilaEstadoGps {
  vehicle_id: string;
  /** null = no se sabe: el campo de ignición de ProTrack365 aún no está verificado (ver issue #337). */
  encendido: boolean | null;
  velocidad_kmh: number | null;
  lat: number;
  lng: number;
  leido_at: string | null;
  detenido_desde: string | null;
  consultado_at: string;
}

/** Fila a guardar para un vehículo con la lectura nueva. */
export function construirFila(
  vehicleId: string,
  previo: EstadoPrevio | null,
  nueva: LecturaNueva & { latitud: number; longitud: number },
  consultadoAt: Date,
): FilaEstadoGps {
  return {
    vehicle_id: vehicleId,
    encendido: null,
    velocidad_kmh: nueva.velocidadKmh,
    lat: nueva.latitud,
    lng: nueva.longitud,
    leido_at: nueva.leidoAt?.toISOString() ?? null,
    detenido_desde: calcularDetenidoDesde(previo, nueva, consultadoAt)?.toISOString() ?? null,
    consultado_at: consultadoAt.toISOString(),
  };
}

/** true si el estado se confirmó con ProTrack365 hace poco; false si quedó con datos viejos (la API falló). */
export function estadoAlDia(consultadoAt: Date | null, ahora: Date, vigenciaMin: number = VIGENCIA_ESTADO_MIN): boolean {
  return consultadoAt !== null && ahora.getTime() - consultadoAt.getTime() <= vigenciaMin * 60_000;
}
