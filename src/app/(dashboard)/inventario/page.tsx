import { requireRole } from "@/app/api/actions/auth";
import { getMisUbicaciones } from "@/app/api/actions/farmacia";
import { ConteoPanel } from "@/components/farmacia/conteo-panel";
import { rolesDeRuta } from "@/lib/navegacion";

export const metadata = { title: "Inventario de farmacia" };

/** Conteo ciego del inventario de la ambulancia, el maletín o el servicio que la persona tiene a cargo hoy. */
export default async function InventarioPage() {
  await requireRole(rolesDeRuta("/inventario"));
  const ubicaciones = await getMisUbicaciones();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Inventario de farmacia</h1>
        <p className="mt-2 text-muted-foreground">
          Cuenta lo que hay, ítem por ítem, al recibir el turno. Escribe lo que ves, no lo que debería haber.
        </p>
      </div>
      <ConteoPanel ubicaciones={ubicaciones} />
    </div>
  );
}
