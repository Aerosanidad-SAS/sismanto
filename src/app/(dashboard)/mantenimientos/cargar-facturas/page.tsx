import { requirePermiso } from "@/app/api/actions/auth";
import { getProveedoresPorCategoria } from "@/app/api/actions/proveedores";
import { createClient } from "@/lib/supabase/server";
import { listarPendientesFactura } from "@/app/api/actions/pendientes-factura";
import { InvoiceUploader } from "./invoice-uploader";

async function getFormCatalogs() {
  try {
    const supabase = createClient();
    const [{ data: vehicles }, { data: categories }] = await Promise.all([
      supabase.from("vehicles").select("id, placa").order("placa"),
      supabase
        .from("maintenance_categories")
        .select("id, nombre, grupo_padre")
        .eq("activo", true)
        .order("grupo_padre")
        .order("nombre"),
    ]);
    return {
      vehicles: (vehicles || []) as { id: string; placa: string }[],
      categories: (categories || []) as { id: number; nombre: string; grupo_padre: string | null }[],
    };
  } catch {
    return { vehicles: [], categories: [] };
  }
}

export default async function CargarFacturasPage() {
  const profile = await requirePermiso("mantenimiento.pantalla.facturas");

  const [{ vehicles, categories }, { pendientes }, proveedores] = await Promise.all([
    getFormCatalogs(),
    listarPendientesFactura(),
    getProveedoresPorCategoria(["MANTENIMIENTO_VEHICULOS"]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Cargar Facturas</h1>
        <p className="mt-2 text-muted-foreground">
          Arrastra PDFs o imágenes de facturas — se extraen los datos automáticamente para que los
          revises y apruebes antes de guardar.
        </p>
      </div>

      <InvoiceUploader vehicles={vehicles} categories={categories} proveedores={proveedores} pendientes={pendientes} />
    </div>
  );
}
