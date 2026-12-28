// Categorías de proveedores (migración 171). Los códigos de las sembradas no cambian: la app filtra por ellos aunque
// ADMIN renombre la categoría.

export const CODIGOS_CATEGORIA = [
  "MANTENIMIENTO_VEHICULOS",
  "BIOMEDICA",
  "FARMACEUTICA",
  "COMBUSTIBLES",
  "DOTACION",
  "SEGUROS",
  "RTM",
] as const;
export type CodigoCategoria = (typeof CODIGOS_CATEGORIA)[number];

export interface CategoriaProveedor {
  id: number;
  codigo: string | null;
  nombre: string;
  activo: boolean;
  orden: number;
}

/** Igual que la función SQL nombre_proveedor_normalizado: minúsculas, sin tildes, solo letras y dígitos. */
export function nombreNormalizado(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Categoría activa por nombre o código, sin importar mayúsculas, tildes ni espacios. Null si no existe. */
export function resolverCategoria(texto: unknown, categorias: CategoriaProveedor[]): CategoriaProveedor | null {
  const n = nombreNormalizado(String(texto ?? ""));
  if (!n) return null;
  return categorias.find((c) => c.activo && (nombreNormalizado(c.nombre) === n || nombreNormalizado(c.codigo) === n)) ?? null;
}

/** Categoría de cada costo anual: el SOAT y la póliza los vende una aseguradora; la RTM, un centro de diagnóstico. */
export const categoriaDeCostoAnual = (tipo: "SOAT" | "POLIZA" | "RTM"): CodigoCategoria => (tipo === "RTM" ? "RTM" : "SEGUROS");

/** Proveedor cuyo nombre coincide con el texto (p. ej. el que leyó la IA en la factura). Solo si hay exactamente uno. */
export function emparejarProveedor<T extends { id: number; nombre: string }>(texto: string | null | undefined, proveedores: T[]): T | null {
  const n = nombreNormalizado(texto);
  if (!n) return null;
  const iguales = proveedores.filter((p) => nombreNormalizado(p.nombre) === n);
  return iguales.length === 1 ? iguales[0] : null;
}
