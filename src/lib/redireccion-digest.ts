// Destino de una redirección que viaja en el `digest` de un error: es lo único que Next deja pasar del servidor a
// error.tsx en producción. Lo escribe `redirigir()` (src/lib/redirigir.ts) y lo lee src/app/(dashboard)/error.tsx.
// El digest queda en el registro del servidor: de los filtros van solo los nombres (la búsqueda de pacientes puede traer
// un nombre o una cédula) y el navegador pone los valores, que ya tiene en su dirección.
const PREFIJO = "SISMANTO_REDIRIGIR;";

export function digestDeRedireccion(destino: string): string {
  const [ruta, query] = destino.split("?");
  const nombres = [...new Set(new URLSearchParams(query).keys())];
  return PREFIJO + ruta + (nombres.length > 0 ? `?${nombres.map(encodeURIComponent).join("&")}` : "");
}

/** Ruta interna a la que hay que ir, o null si el digest es de un error de verdad (o apunta fuera de la app). */
export function destinoDeDigest(digest: string | undefined, busquedaActual: string): string | null {
  if (!digest?.startsWith(PREFIJO)) return null;
  const [ruta, nombres] = digest.slice(PREFIJO.length).split("?");
  if (!/^\/(?![/\\])\S*$/.test(ruta)) return null; // \S: el navegador ignora tabulaciones y «/\t/otro» saldría de la app
  const actual = new URLSearchParams(busquedaActual);
  const query = new URLSearchParams();
  for (const n of new URLSearchParams(nombres).keys()) for (const v of actual.getAll(n)) query.append(n, v);
  return query.size > 0 ? `${ruta}?${query}` : ruta;
}
