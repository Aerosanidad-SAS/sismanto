/** Una duración en minutos sirve para promediar si existe y no es negativa (horas digitadas en desorden dan negativos). */
export function esDuracionValida(minutos: number | string | null | undefined): boolean {
  return minutos !== null && minutos !== undefined && Number(minutos) >= 0;
}
