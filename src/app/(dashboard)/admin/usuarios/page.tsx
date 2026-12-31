import { createClient } from "@/lib/supabase/server";

import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";

import { AdminUsuarios } from "@/components/admin/admin-usuarios";

import { datosDesdeFila, type DatosPersonalesUsuario } from "@/lib/usuarios-sisres";

// La carga masiva crea los usuarios por lotes desde esta página (acciones de servidor): sin un tope propio, el límite por
// defecto de la función es corto y un lote lento se cortaría a medias.
export const maxDuration = 60;

export default async function AdminUsuariosPage() {
  const profile = await requirePermiso("menu.admin_usuarios");
  const permisos = await getMisPermisos();

  const supabase = createClient();
  const { data: users } = await supabase
    .from("user_profiles")
    .select("id, user_id, nombre_completo, email, cedula, ciudad, operational_center_id, aeropuerto_sede, activo, role_id")
    .order("nombre_completo");

  const { data: roles } = await supabase.from("roles").select("id, codigo, nombre").order("codigo");
  const { data: centros } = await supabase
    .from("operational_centers")
    .select("id, nombre")
    .eq("activo", true)
    .order("nombre");
  const { data: aeropuertos } = await supabase.from("sispro_aeropuertos_atencion").select("nombre").order("nombre");
  const roleMap = new Map((roles || []).map((r) => [r.id, r]));

  // Datos personales de SISRES (RH, nacimiento, celular…): solo para un ADMIN. La política de la base los deja leer
  // únicamente al propio usuario y al ADMIN; un ANALISTA no los ve ni los edita (y por eso aquí ni se piden).
  // La RLS de user_profile_extra (170) pide el mismo permiso.
  const puedeDatosPersonales = permisos.includes("usuarios.gestionar");
  const extras: Record<string, DatosPersonalesUsuario> = {};
  if (puedeDatosPersonales) {
    const { data: filas } = await (supabase as any)
      .from("user_profile_extra")
      .select("user_id, tipo_documento, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, fecha_nacimiento, rh, celular, departamento, departamento_expedicion, ciudad_expedicion");
    for (const f of (filas ?? []) as Record<string, string | null>[]) {
      if (f.user_id) extras[f.user_id] = datosDesdeFila(f);
    }
  }

  const usersWithRole = (users || []).map((u) => {
    const r = roleMap.get(u.role_id);
    return {
      ...u,
      role_codigo: r?.codigo || "",
      role_nombre: r?.nombre || "",
    };
  });

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Gestión de usuarios</h1>
      <AdminUsuarios
        users={usersWithRole}
        roles={roles || []}
        centros={centros || []}
        aeropuertos={((aeropuertos ?? []) as unknown as { nombre: string }[]).map((a) => a.nombre)}
        extras={extras}
        puedeDatosPersonales={puedeDatosPersonales}
        esAdmin={permisos.includes("usuarios.gestionar")}
        yoUserId={profile.user_id}
      />
    </div>
  );
}
