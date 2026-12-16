import { requireRole } from "@/app/api/actions/auth";
import { getTableroFarmacia } from "@/app/api/actions/farmacia";
import { TableroFarmacia } from "@/components/farmacia/tablero-farmacia";
import { rolesDeRuta } from "@/lib/navegacion";

export const metadata = { title: "Farmacia" };

/** Tablero de la regente: qué ubicaciones contaron hoy, quién, faltantes y diferencias contra lo esperado. */
export default async function FarmaciaPage() {
  await requireRole(rolesDeRuta("/farmacia"));
  const filas = await getTableroFarmacia();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Farmacia</h1>
        <p className="mt-2 text-muted-foreground">Estado del inventario de cada ambulancia, maletín y servicio, según su último conteo.</p>
      </div>
      <TableroFarmacia filas={filas} />
    </div>
  );
}
