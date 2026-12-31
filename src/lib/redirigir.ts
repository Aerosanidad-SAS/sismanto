import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { digestDeRedireccion } from "./redireccion-digest";

/**
 * `redirect()` para las páginas del dashboard. Al abrir un enlace directo, un `redirect()` lanzado cuando la página ya se
 * está transmitiendo (loading.tsx) tumba el router con «Application error» (React #310, facebook/react#33580; Next 15 no
 * trae el arreglo). En ese caso se lanza un error con el destino y error.tsx carga esa ruta. Al navegar dentro de la app
 * y en las acciones es el `redirect()` de siempre. Nunca devuelve: sirve para cortar el paso a quien no tiene permiso.
 * shortcut: rodeo a un error de Next 15; al subir a Next 16 se vuelve a `redirect()` y se borran estos dos archivos.
 */
export async function redirigir(destino: string): Promise<never> {
  const esCargaDirecta = (await headers()).get("sec-fetch-dest") === "document";
  if (esCargaDirecta) throw Object.assign(new Error("Redirección"), { digest: digestDeRedireccion(destino) });
  redirect(destino);
}
