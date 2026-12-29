import { requirePermiso } from "@/app/api/actions/auth";
import { listarPendientesFactura } from "@/app/api/actions/pendientes-factura";
import { createClient } from "@/lib/supabase/server";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";
import { PendientesPanel } from "./pendientes-panel";

export const metadata = { title: "Pendientes de factura" };

export default async function PendientesFacturaPage() {
  await requirePermiso("mantenimiento.pantalla.mantenimientos_pendientes");
  const [{ data: vehicles }, { pendientes, error }] = await Promise.all([
    // FDC (159): no se anotan trabajos nuevos sobre un vendido.
    soloEnCirculacion(createClient().from("vehicles").select("id, placa")).order("placa"),
    listarPendientesFactura(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Pendientes de factura</h1>
        <p className="mt-2 text-muted-foreground">Anota lo que se hizo apenas ocurra; el registro completo se hace con la factura.</p>
      </div>
      <PendientesPanel vehicles={(vehicles ?? []) as { id: string; placa: string }[]} pendientes={pendientes} errorCarga={error} />
    </div>
  );
}
