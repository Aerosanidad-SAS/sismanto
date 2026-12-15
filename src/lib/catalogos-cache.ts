import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";

/** Etiqueta para invalidar el caché de módulos ocultos por rol (se llama con revalidateTag al guardar permisos). */
export const TAG_MODULOS_OCULTOS = "rol_modulo_oculto";

/**
 * Hrefs que el administrador le ocultó a un rol (tabla rol_modulo_oculto). Se cachea por rol (el rol entra en la
 * llave) y la lectura va con el cliente admin porque dentro de unstable_cache no se pueden leer las cookies del
 * usuario. Solo devuelve filas del rol pedido. Si la consulta falla lanza el error: así no se guarda una lista vacía.
 */
export const modulosOcultosDeRol = unstable_cache(
  async (rol: string): Promise<string[]> => {
    const { data, error } = await createAdminClient().from("rol_modulo_oculto").select("href").eq("role_codigo", rol);
    if (error) throw new Error(`rol_modulo_oculto: ${error.message}`);
    return ((data ?? []) as unknown as { href: string }[]).map((f) => f.href);
  },
  ["modulos-ocultos-de-rol"],
  { tags: [TAG_MODULOS_OCULTOS], revalidate: 3600 }
);
