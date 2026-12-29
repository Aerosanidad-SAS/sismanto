"use server";

import { getMisPermisos } from "@/app/api/actions/auth";
import { rutasSinPermiso } from "@/lib/permisos";

/** Rutas del menú que quien pregunta no abre: las que su rol no tiene con menu.<clave> (migración 172). */
export async function getMisRutasSinPermiso(): Promise<string[]> {
  return rutasSinPermiso(await getMisPermisos());
}
