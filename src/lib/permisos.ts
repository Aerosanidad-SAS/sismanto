import type { UserRole } from "@/lib/auth-utils";
import { MENU, NAV_GROUPS, claveDeRuta, tienePestanas, type EntradaConPestanas, type EntradaMenu, type NavItem } from "./navegacion";

// Qué rutas del menú ve cada quien: las que su rol tiene con el permiso menu.<clave> (migración 172, Usuarios y
// permisos). Esto ordena la interfaz; las páginas verifican el mismo permiso con requirePermiso y la base aplica su RLS.

/** Solo el rol ADMIN los tiene; la base lo impone (trigger rol_permisos_guardia, migración 172). */
export const PERMISOS_SOLO_ADMIN: readonly string[] = ["usuarios.gestionar_permisos", "menu.admin_permisos"];

export const MODULOS: readonly NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** Rutas del menú que quedan fuera para quien tiene estos permisos. */
export function rutasSinPermiso(permisos: readonly string[]): string[] {
  return MODULOS.map((m) => m.href).filter((href) => !permisos.includes(`menu.${claveDeRuta(href)}`));
}

/** Lo que la 172 siembra para un rol del sistema: las rutas cuyo `roles` no lo incluye. Lo usan las pruebas. */
export function ocultosDeRol(rol: UserRole): string[] {
  return MODULOS.filter((m) => !m.roles.includes(rol)).map((m) => m.href);
}

/**
 * Módulo al que pertenece una ruta: el href del menú más largo que la contiene (`/servicios/configuracion` es parte de
 * Servicios; `/soporte/gestion` es su propio módulo, no Soporte). El Dashboard (`/`) solo cubre la raíz exacta.
 */
export function moduloDeRuta(pathname: string): string | null {
  let mejor: string | null = null;
  for (const { href } of MODULOS) {
    const cubre = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
    if (cubre && (mejor === null || href.length > mejor.length)) mejor = href;
  }
  return mejor;
}

export function rutaOculta(pathname: string, ocultos: readonly string[]): boolean {
  const modulo = moduloDeRuta(pathname);
  return modulo !== null && ocultos.includes(modulo);
}

/** Una ruta del menú se ve si no está entre las ocultas (rutasSinPermiso). */
export function moduloVisible(item: NavItem, ocultos: readonly string[]): boolean {
  return !ocultos.includes(item.href);
}

/** A dónde mandar a alguien que abrió un módulo oculto: su inicio si lo sigue viendo; si no, el primer módulo visible. */
export function rutaDeRespaldo(ocultos: readonly string[], inicio: string): string | null {
  if (!rutaOculta(inicio, ocultos)) return inicio;
  return MODULOS.find((m) => moduloVisible(m, ocultos))?.href ?? null;
}

/** Rutas de una entrada del menú que el rol abre: sus pestañas visibles, o la entrada misma. Vacío = no se muestra. */
export function rutasVisibles(entrada: EntradaMenu, ocultos: readonly string[]): NavItem[] {
  return (tienePestanas(entrada) ? entrada.tabs : [entrada]).filter((i) => moduloVisible(i, ocultos));
}

/** Entrada con pestañas de la que es pestaña esta ruta exacta (la barra no se pinta en subpáginas como /captacion/nueva). */
export function entradaDePestana(pathname: string): EntradaConPestanas | null {
  for (const g of MENU) {
    for (const e of g.entries) if (tienePestanas(e) && e.tabs.some((t) => t.href === pathname)) return e;
  }
  return null;
}
