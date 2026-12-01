import { getProfile } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { ENTIDAD_DE_LISTADO, exportarCon, type ColumnaExport, type Lectura, type ResultadoExportacion, type Listado } from "@/lib/exportar-listado";

// Conecta `exportarCon` con la sesión y la bitácora. Solo para acciones de servidor: el rol sale del perfil de quien
// llama, nunca de un parámetro.
export async function exportarListado<F>(
  listado: Listado,
  columnas: readonly ColumnaExport<F>[],
  leer: (perfil: NonNullable<Awaited<ReturnType<typeof getProfile>>>) => Promise<Lectura<F>>
): Promise<ResultadoExportacion> {
  const perfil = await getProfile();
  if (!perfil) return { error: "Sin permisos" };
  return exportarCon(
    { rol: perfil.role_codigo, auditar: (cual, detalle) => auditar("EXPORTAR", ENTIDAD_DE_LISTADO[cual], "", detalle) },
    listado,
    columnas,
    () => leer(perfil)
  );
}
