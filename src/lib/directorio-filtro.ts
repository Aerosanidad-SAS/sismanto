// Filtros de las listas que viven en memoria (clientes y prestadores). Los usan la tabla y su exportación a Excel, para
// que el archivo traiga exactamente lo que se está viendo. Puro.

type Fila = Record<string, unknown>;

/** Filtros exactos por columna (vacío = todos) y búsqueda libre sobre las columnas visibles. */
export function filtrarDirectorio<F extends Fila>(
  filas: readonly F[],
  campos: readonly string[],
  q: string,
  seleccion: Record<string, string>
): F[] {
  const texto = q.trim().toLowerCase();
  return filas.filter(
    (r) =>
      Object.entries(seleccion).every(([campo, v]) => !v || String(r[campo] ?? "") === v) &&
      (!texto || campos.some((c) => String(r[c] ?? "").toLowerCase().includes(texto)))
  );
}

/** Pestaña de clientes: nombre o NIT, y ciudad (vacía = todas). */
export function filtrarClientes<C extends { nombre: string; numero: string; ciudad: string | null }>(
  clientes: readonly C[],
  busqueda: string,
  ciudad: string
): C[] {
  const q = busqueda.trim().toLowerCase();
  return clientes.filter(
    (c) => (!ciudad || c.ciudad === ciudad) && (!q || c.nombre.toLowerCase().includes(q) || c.numero.toLowerCase().includes(q))
  );
}
