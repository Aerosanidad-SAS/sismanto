/** PostgREST responde PGRST103 cuando se pide un rango más allá del total (página que ya no existe). */
export function esPaginaFueraDeRango(pagina: number, filas: number, error?: { code?: string } | null): boolean {
  return pagina > 1 && (error?.code === "PGRST103" || (!error && filas === 0));
}

/** Mensaje para la persona; el de la base ("canceling statement due to statement timeout") no le dice qué hacer. */
export function mensajeErrorLista(error: { code?: string; message: string }): string {
  if (error.code === "57014") return "la consulta tardó demasiado. Vuelve a intentarlo o usa más filtros.";
  return error.message;
}
