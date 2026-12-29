/**
 * Compara lo que cada rol puede hacer de verdad contra lo permitido. Solo falla por acceso de MÁS: una tabla vacía o un
 * rol sin filas propias no genera alarmas falsas.
 *
 * @param {Record<string, {R?: string[], W?: string[]}>} permitido  por tabla
 * @param {{tabla: string, rol: string, lee: boolean, escribe: boolean}[]} observado
 */
export function evaluar(permitido, observado) {
  const fallos = [];
  const sinDefinir = new Set();
  for (const { tabla, rol, lee, escribe } of observado) {
    if (!lee && !escribe) continue;
    const regla = permitido[tabla];
    // El visitante sin sesión no puede nada, esté la tabla definida o no.
    if (!regla && rol !== "anon") {
      sinDefinir.add(tabla);
      continue;
    }
    if (lee && !regla?.R?.includes(rol)) fallos.push(`${rol} puede LEER ${tabla}`);
    if (escribe && !regla?.W?.includes(rol)) fallos.push(`${rol} puede ESCRIBIR ${tabla}`);
  }
  return { fallos, sinDefinir: [...sinDefinir].sort() };
}
