import type { Database } from "@/lib/supabase/database.types";

export type UserRole =
  | "OVEM"
  | "ADMIN"
  | "REGULACION"
  | "GERENCIAL"
  | "MANTENIMIENTO"
  | "COORDINACION"
  // Roles de la integración SISRES (migración 035)
  | "ANALISTA"
  | "MEDICO"
  | "AUXILIAR_ENFERMERIA"
  | "VISTA"
  // Regente de farmacia (migración 166): inventario de insumos y medicamentos.
  | "FARMACIA"
  // Roles de soporte (migración 076): solo ven el soporte técnico.
  | "TECNICO"
  | "AEROPUERTO"
  // Cargos de aeropuerto (migración 184): soporte y captación, cada uno con su parte.
  | "MEDICO_AEROPUERTO"
  | "AUXILIAR_AEROPUERTO"
  | "OVEM_AEROPUERTO";

/**
 * Roles que SOLO pueden usar el soporte técnico (migración 076) y, los de captación, también la captación (184):
 *  - TECNICO gestiona los tickets (cargo Técnico de SISRES).
 *  - AEROPUERTO solo registra y consulta los suyos (cargos "Aeropuerto" de SISRES).
 *  - MEDICO_AEROPUERTO, AUXILIAR_AEROPUERTO y OVEM_AEROPUERTO hacen lo mismo y además registran captaciones.
 * La barrera de verdad está en la base: una política RLS restrictiva les cierra todas las tablas menos las del soporte (y las de captación a quien tiene ese permiso).
 * Esta lista solo decide qué pantallas les muestra la interfaz.
 */
/** Cargos 10, 11 y 12 de SISRES: su sede (`user_profiles.aeropuerto_sede`) limita qué captaciones editan y cierran. */
export const ROLES_CAPTACION_AEROPUERTO: readonly UserRole[] = ["MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"];

/** Roles que pueden llevar sede. Un auxiliar de CRA con sede suma los permisos del auxiliar de aeropuerto (cargo 13 de SISRES, migración 186). */
export const ROLES_CON_SEDE: readonly UserRole[] = [...ROLES_CAPTACION_AEROPUERTO, "AUXILIAR_ENFERMERIA"];

export const ROLES_RESTRINGIDOS: readonly UserRole[] = ["TECNICO", "AEROPUERTO", ...ROLES_CAPTACION_AEROPUERTO];

export function esRolRestringido(role: UserRole | string | undefined | null): boolean {
  return ROLES_RESTRINGIDOS.includes(role as UserRole);
}

/** Rutas que un rol restringido puede abrir. */
export function rutaPermitidaARolRestringido(role: UserRole, pathname: string): boolean {
  const rutas = ROLES_CAPTACION_AEROPUERTO.includes(role) ? ["/soporte", "/captacion"] : ["/soporte"];
  return rutas.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

export function isAdminLike(role: UserRole): boolean {
  return role === "ADMIN" || role === "ANALISTA";
}

/** Código de centro operativo: mismo valor en operational_centers.codigo y en vehicles.centro_operativo. */
export type CentroOperativo = Database["public"]["Enums"]["operational_center"];

/**
 * Roles que ven solo la operación de su centro operativo (decisión de
 * Daniel, 2026-09-21: un centro por usuario). Coordinación se sumó el 2026-09-30: la de
 * Bogotá ve solo Bogotá y la de Medellín solo Medellín. Admin, Analista, Gerencial,
 * Mantenimiento y Vista ven todos los centros.
 */
export const ROLES_POR_CENTRO: readonly UserRole[] = ["REGULACION", "OVEM", "MEDICO", "AUXILIAR_ENFERMERIA", "COORDINACION"];

export function veSoloSuCentro(role: UserRole | string | undefined | null): boolean {
  return ROLES_POR_CENTRO.includes(role as UserRole);
}

/**
 * Centro al que se limita lo que ve el usuario, o null si ve todos: su rol
 * no está limitado por centro, o todavía no tiene centro asignado (en ese
 * caso la UI lo avisa, en vez de dejarlo sin datos).
 */
export function centroVisible(
  profile: { role_codigo: UserRole; operational_center_id: number | null; centro_codigo: string | null } | null
): { id: number; codigo: CentroOperativo } | null {
  if (!profile || !veSoloSuCentro(profile.role_codigo)) return null;
  if (profile.operational_center_id === null || !profile.centro_codigo) return null;
  return { id: profile.operational_center_id, codigo: profile.centro_codigo as CentroOperativo };
}

export function puedeGestionarCapacitaciones(role: UserRole | string | undefined | null): boolean {
  return role === "ADMIN";
}

export function puedeVerCapacitaciones(role: UserRole | string | undefined | null): boolean {
  return role === "ADMIN" || role === "COORDINACION" || role === "OVEM";
}

export function puedeCalificarCapacitaciones(role: UserRole | string | undefined | null): boolean {
  return role === "ADMIN" || role === "COORDINACION";
}

export function getDefaultRoute(role: UserRole): string {
  switch (role) {
    case "OVEM":           return "/ovem";
    case "ADMIN":          return "/";
    case "REGULACION":     return "/servicios";
    case "GERENCIAL":      return "/";
    case "MANTENIMIENTO":  return "/vehiculos";
    case "COORDINACION":   return "/";
    case "ANALISTA":       return "/";
    case "MEDICO":         return "/servicios";
    case "AUXILIAR_ENFERMERIA": return "/servicios";
    case "VISTA":          return "/servicios";
    case "FARMACIA":       return "/farmacia";
    case "TECNICO":        return "/soporte";
    case "AEROPUERTO":     return "/soporte";
    case "MEDICO_AEROPUERTO":
    case "AUXILIAR_AEROPUERTO":
    case "OVEM_AEROPUERTO": return "/captacion";
    // Rol creado en Usuarios y permisos: Soporte técnico se abre para cualquier sesión, así que no hay bucle de redirecciones.
    default:               return "/soporte";
  }
}

