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
  | "AEROPUERTO";

/**
 * Roles que SOLO pueden usar el soporte técnico (migración 076):
 *  - TECNICO gestiona los tickets (cargo Técnico de SISRES).
 *  - AEROPUERTO solo registra y consulta los suyos (cargos "Aeropuerto" de SISRES).
 * La barrera de verdad está en la base: una política RLS restrictiva les cierra todas las tablas menos las del soporte.
 * Esta lista solo decide qué pantallas les muestra la interfaz.
 */
export const ROLES_RESTRINGIDOS: readonly UserRole[] = ["TECNICO", "AEROPUERTO"];

export function esRolRestringido(role: UserRole | string | undefined | null): boolean {
  return ROLES_RESTRINGIDOS.includes(role as UserRole);
}

/** Rutas que un rol restringido puede abrir. */
export const RUTAS_ROL_RESTRINGIDO: readonly string[] = ["/soporte"];

export function rutaPermitidaARolRestringido(pathname: string): boolean {
  return RUTAS_ROL_RESTRINGIDO.some((r) => pathname === r || pathname.startsWith(`${r}/`));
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

/**
 * Quién registra servicios nuevos. Médico y auxiliar no: atienden los que les asignan (decisión de Daniel, 2026-12-09).
 * Debe coincidir con la política medical_services_insert (migración 160).
 */
export const ROLES_CREAN_SERVICIO: readonly UserRole[] = ["ADMIN", "REGULACION", "ANALISTA"];

export function puedeCrearServicio(role: UserRole | string | undefined | null): boolean {
  return ROLES_CREAN_SERVICIO.includes(role as UserRole);
}

/** Roles que pueden alternar OPERATIVO ↔ FUERA_DE_SERVICIO desde la UI (despacho). */
export function puedeCambiarEstadoOperativoVehiculo(role: UserRole | string | undefined | null): boolean {
  return role === "ADMIN" || role === "REGULACION" || role === "MANTENIMIENTO";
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
    // Rol creado en Usuarios y permisos: Soporte técnico se abre para cualquier sesión, así que no hay bucle de redirecciones.
    default:               return "/soporte";
  }
}

/**
 * Gestores de soporte técnico (tickets): los cargos de SISRES con act_gestionar_ticket.
 * Debe coincidir con la función es_gestor_tickets() de la migración 065 — la base es
 * la que manda (RLS); esto solo decide qué se muestra y qué páginas se abren.
 */
export function puedeGestionarTickets(role: UserRole | string | undefined | null): boolean {
  return role === "ADMIN" || role === "ANALISTA" || role === "COORDINACION" || role === "TECNICO";
}

/** Catálogos, SLA, horario y disponibilidad del soporte: solo Administrador (act_configurar_catalogos_ticket). */
export function puedeConfigurarTickets(role: UserRole | string | undefined | null): boolean {
  return role === "ADMIN";
}
