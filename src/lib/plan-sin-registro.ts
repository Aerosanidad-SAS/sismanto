// Reglas para registrar un cumplimiento del plan de mantenimiento.

/**
 * Mensaje de error si a un cumplimiento le falta el kilometraje; null si está completo. En un ítem por kilómetros la
 * vista deja «al día» para siempre un registro sin km: nunca avisaría.
 */
export function errorKmCumplimiento(
  intervaloKm: number,
  kmRealizado: number | null | undefined,
  kmProximo?: number | null
): string | null {
  if (intervaloKm > 0 && kmRealizado == null)
    return "Escribe el kilometraje con el que se hizo: sin él este ítem nunca avisaría.";
  if (kmProximo != null && kmRealizado != null && kmProximo <= kmRealizado)
    return "El próximo cambio debe ser mayor que el kilometraje con el que se hizo.";
  return null;
}
