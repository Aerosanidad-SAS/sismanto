/**
 * Corrección de la placa de un vehículo existente. Todo lo que cuelga del vehículo (mantenimientos, GPS, fotos,
 * servicios, preoperacionales) usa su id, no la placa; lo único que guarda la placa como texto y hay que mover con ella
 * es `maintenance_plan_items.aplica_a` (un ítem del plan que aplica a una sola placa).
 */
export const MIN_MOTIVO_PLACA = 10;

export const normalizarPlacaVehiculo = (p: string) => p.replace(/[\s-]/g, "").toUpperCase();

export type CambioPlaca = { cambia: false } | { cambia: true; anterior: string; nueva: string } | { error: string };

export function revisarCambioPlaca(anterior: string, escrita: string, puedeCorregir: boolean, motivo: string | undefined): CambioPlaca {
  const nueva = normalizarPlacaVehiculo(escrita);
  if (nueva === normalizarPlacaVehiculo(anterior)) return { cambia: false };
  if (!puedeCorregir) return { error: "Solo un administrador puede corregir la placa de un vehículo." };
  if ((motivo ?? "").trim().length < MIN_MOTIVO_PLACA) {
    return { error: `Escribe el motivo de la corrección de placa (mínimo ${MIN_MOTIVO_PLACA} caracteres).` };
  }
  return { cambia: true, anterior, nueva };
}
