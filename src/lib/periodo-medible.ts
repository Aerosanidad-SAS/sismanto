/** Recorta un período (en ms) a lo que se puede medir: desde el primer registro y hasta ahora. */
export function periodoMedible(desde: number, hasta: number, ahora: number, primerRegistro?: number) {
  return { inicio: Math.max(desde, primerRegistro ?? desde), fin: Math.min(hasta, ahora) };
}
