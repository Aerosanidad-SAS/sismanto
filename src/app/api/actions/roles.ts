"use server";

import { PERMISOS_SOLO_ADMIN } from "@/lib/permisos";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermiso } from "@/app/api/actions/auth";

// Usuarios y permisos → Roles. Todo con el cliente del usuario: las reglas de las migraciones 170 y 172 (triggers y RLS)
// son las que deciden; esta capa solo arma la pantalla y traduce los errores.
const PERMISO = "usuarios.gestionar_permisos";
const RUTA = "/admin/permisos";

export type RolFila = { id: number; codigo: string; nombre: string; descripcion: string | null; es_sistema: boolean; usuarios: number };
export type PermisoFila = {
  codigo: string; modulo: string; accion: string; descripcion: string; tipo: "pantalla" | "accion" | "datos";
  datos_pacientes: boolean; orden: number;
};
export type UsuarioDeRol = { user_id: string; nombre: string; email: string | null; activo: boolean; turno_abierto: boolean };

const db = () => createClient() as any; // permisos/rol_permisos aún no están en database.types.ts

export async function getRolesYPermisos(): Promise<
  { roles: RolFila[]; permisos: PermisoFila[]; otorgados: Record<number, string[]>; miRolId: number } | { error: string }
> {
  const perfil = await requirePermiso(PERMISO);
  const s = db();
  const [roles, permisos, rp, perfiles] = await Promise.all([
    s.from("roles").select("id, codigo, nombre, descripcion, es_sistema").order("nombre"),
    s.from("permisos").select("codigo, modulo, accion, descripcion, tipo, datos_pacientes, orden").order("orden"),
    s.from("rol_permisos").select("role_id, permiso_codigo"),
    s.from("user_profiles").select("role_id"),
  ]);
  const error = roles.error ?? permisos.error ?? rp.error ?? perfiles.error;
  if (error) return { error: error.message };
  const cuenta = new Map<number, number>();
  for (const p of perfiles.data ?? []) cuenta.set(p.role_id, (cuenta.get(p.role_id) ?? 0) + 1);
  const otorgados: Record<number, string[]> = {};
  for (const f of rp.data ?? []) (otorgados[f.role_id] ??= []).push(f.permiso_codigo);
  return {
    roles: (roles.data ?? []).map((r: any) => ({ ...r, usuarios: cuenta.get(r.id) ?? 0 })),
    permisos: permisos.data ?? [],
    otorgados,
    miRolId: perfil.role_id,
  };
}

export async function getUsuariosDeRol(roleId: number): Promise<UsuarioDeRol[] | { error: string }> {
  await requirePermiso(PERMISO);
  const s = db();
  const { data, error } = await s.from("user_profiles").select("user_id, nombre_completo, email, activo")
    .eq("role_id", roleId).order("nombre_completo");
  if (error) return { error: error.message };
  const ids = (data ?? []).map((u: any) => u.user_id);
  const { data: turnos } = ids.length
    ? await s.from("vehicle_assignments").select("user_id").eq("activo", true).in("user_id", ids)
    : { data: [] };
  const conTurno = new Set((turnos ?? []).map((t: any) => t.user_id));
  return (data ?? []).map((u: any) => ({
    user_id: u.user_id, nombre: u.nombre_completo ?? u.email ?? "Sin nombre", email: u.email, activo: u.activo,
    turno_abierto: conTurno.has(u.user_id),
  }));
}

const crearSchema = z.object({
  codigo: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,49}$/, "El código va en mayúsculas, sin espacios ni tildes (ej. SUPERVISOR_FLOTA)"),
  nombre: z.string().trim().min(2, "Escribe el nombre del rol").max(100),
  descripcion: z.string().trim().max(500).optional(),
  copiarDe: z.number().int().positive().optional(),
});

export async function crearRol(datos: z.input<typeof crearSchema>): Promise<{ id: number } | { error: string }> {
  await requirePermiso(PERMISO);
  const parsed = crearSchema.safeParse(datos);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const s = db();
  const { codigo, nombre, descripcion, copiarDe } = parsed.data;
  const { data: rol, error } = await s.from("roles").insert({ codigo, nombre, descripcion: descripcion || null }).select("id").single();
  if (error) return { error: error.code === "23505" ? `Ya existe un rol con el código ${codigo}` : error.message };
  if (copiarDe) {
    const { data: origen, error: eLeer } = await s.from("rol_permisos").select("permiso_codigo").eq("role_id", copiarDe);
    const filas = (origen ?? []).filter((f: any) => !PERMISOS_SOLO_ADMIN.includes(f.permiso_codigo))
      .map((f: any) => ({ role_id: rol.id, permiso_codigo: f.permiso_codigo }));
    const eCopia = eLeer ?? (filas.length ? (await s.from("rol_permisos").insert(filas)).error : null);
    if (eCopia) return { error: `El rol quedó creado, pero no se copiaron sus permisos: ${eCopia.message}` };
  }
  revalidatePath(RUTA);
  return { id: rol.id };
}

export async function eliminarRol(roleId: number): Promise<{ ok: true } | { error: string }> {
  await requirePermiso(PERMISO);
  const { error } = await db().from("roles").delete().eq("id", roleId);
  if (error) return { error: error.message };
  revalidatePath(RUTA);
  return { ok: true };
}

const permisosSchema = z.object({ roleId: z.number().int().positive(), codigos: z.array(z.string().max(120)).max(2000) });

/** Deja al rol con exactamente esos permisos: agrega lo que falta y quita lo que sobra. */
export async function guardarPermisosRol(roleId: number, codigos: string[]): Promise<{ agregados: number; quitados: number } | { error: string }> {
  await requirePermiso(PERMISO);
  const parsed = permisosSchema.safeParse({ roleId, codigos });
  if (!parsed.success) return { error: "Datos inválidos" };
  const s = db();
  const { data: actuales, error: eLeer } = await s.from("rol_permisos").select("permiso_codigo").eq("role_id", roleId);
  if (eLeer) return { error: eLeer.message };
  const antes = new Set<string>((actuales ?? []).map((f: any) => f.permiso_codigo));
  const despues = new Set(parsed.data.codigos);
  const agregar = [...despues].filter((c) => !antes.has(c));
  if (agregar.some((c) => PERMISOS_SOLO_ADMIN.includes(c))) return { error: "Gestionar roles y permisos es solo del rol ADMIN" };
  const quitar = [...antes].filter((c) => !despues.has(c));
  if (agregar.length) {
    const { error } = await s.from("rol_permisos").insert(agregar.map((c) => ({ role_id: roleId, permiso_codigo: c })));
    if (error) return { error: error.message };
  }
  if (quitar.length) {
    const { error } = await s.from("rol_permisos").delete().eq("role_id", roleId).in("permiso_codigo", quitar);
    if (error) return { error: `Se agregaron ${agregar.length} permisos, pero no se pudieron quitar los demás: ${error.message}` };
  }
  revalidatePath(RUTA);
  return { agregados: agregar.length, quitados: quitar.length };
}

/** Pasa usuarios a otro rol uno por uno: quien tiene un turno abierto se queda donde está y se informa. */
export async function moverUsuarios(userIds: string[], roleIdDestino: number): Promise<{ movidos: number; fallidos: { user_id: string; motivo: string }[] }> {
  const perfil = await requirePermiso(PERMISO);
  const s = db();
  const fallidos: { user_id: string; motivo: string }[] = [];
  let movidos = 0;
  for (const id of z.array(z.string().uuid()).max(500).parse(userIds)) {
    if (id === perfil.user_id) { fallidos.push({ user_id: id, motivo: "No puedes cambiar tu propio rol" }); continue; }
    const { data, error } = await s.from("user_profiles")
      .update({ role_id: roleIdDestino, updated_at: new Date().toISOString() }).eq("user_id", id).select("user_id");
    if (error) fallidos.push({ user_id: id, motivo: error.message });
    else if (!data?.length) fallidos.push({ user_id: id, motivo: "La base no dejó cambiar este usuario" });
    else movidos++;
  }
  revalidatePath(RUTA);
  return { movidos, fallidos };
}
