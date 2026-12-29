// Permisos menu.<clave> que pide generar-172.mjs: uno por ruta del menú y de sus pestañas, con los roles que el
// código le daba hasta la 171. Se corre con tsx porque lee src/lib/navegacion.ts.
import { NAV_GROUPS, claveDeRuta } from "../../src/lib/navegacion";

const vistos = new Set<string>();
const salida = NAV_GROUPS.flatMap((g) => g.items.filter((i) => !vistos.has(i.href) && vistos.add(i.href)).map((i) => ({
  codigo: `menu.${claveDeRuta(i.href)}`, href: i.href, modulo: "menu", accion: "ver", tipo: "pantalla",
  descripcion: `Ver en el menú y abrir ${g.label ? `${g.label} → ` : ""}${i.name}`, roles: [...i.roles].sort(),
})));
process.stdout.write(JSON.stringify(salida));
