import { requirePermiso } from "@/app/api/actions/auth";
import { listarPendientesFactura } from "@/app/api/actions/pendientes-factura";
import { createClient } from "@/lib/supabase/server";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";
import { PendientesPanel } from "./pendientes-panel";

export const metadata = { title: "Trabajos sin factura" };

export default async function PendientesFacturaPage() {
  await requirePermiso("mantenimiento.pantalla.mantenimientos_pendientes");
  const [{ data: vehicles }, { pendientes, facturados, error }] = await Promise.all([
    // FDC (159): no se anotan trabajos nuevos sobre un vendido.
    soloEnCirculacion(createClient().from("vehicles").select("id, placa")).order("placa"),
    listarPendientesFactura(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Trabajos sin factura</h1>
        <p className="mt-2 text-muted-foreground">Anota lo que se hizo apenas ocurra. Cuando llegue la factura, cárgala o asóciala a la anotación.</p>
      </div>
      <PendientesPanel vehicles={(vehicles ?? []) as { id: string; placa: string }[]} pendientes={pendientes} facturados={facturados} errorCarga={error} />
    </div>
  );
}
