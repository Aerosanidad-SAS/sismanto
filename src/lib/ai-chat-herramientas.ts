/**
 * Texto de error que recibe el modelo cuando una herramienta del chat falla. Las acciones validan el rol con
 * requireRole, que redirige: dentro de la API esa redirección llega aquí como el error "NEXT_REDIRECT" y el modelo se
 * lo repetía al usuario (pasaba con GERENCIAL en register_mantenimiento). Una redirección es falta de permiso.
 */
export function errorDeHerramienta(herramienta: string, e: unknown): string {
  const digest = (e as { digest?: unknown } | null)?.digest;
  if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) {
    return herramienta === "register_mantenimiento"
      ? "Tu rol no puede registrar mantenimientos"
      : "Tu rol no tiene permiso para esta consulta";
  }
  return e instanceof Error ? e.message : "Error inesperado";
}
