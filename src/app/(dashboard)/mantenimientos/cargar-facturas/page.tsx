import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { getProveedoresPorCategoria } from "@/app/api/actions/proveedores";
import { createClient } from "@/lib/supabase/server";
import { listarPendientesFactura } from "@/app/api/actions/pendientes-factura";
import { InvoiceUploader } from "./invoice-uploader";
import { incluirFdcEnSelector, soloEnCirculacion } from "@/lib/vehiculos-circulacion";
import { IncluirFdcToggle } from "@/components/vehiculos/incluir-fdc-toggle";

async function getFormCatalogs(incluirFdc: boolean) {
  try {
    const supabase = createClient();
    // FDC (159): sin facturas nuevas sobre un vendido, salvo que el ADMIN lo pida con el botón (override).
    const base = supabase.from("vehicles").select("id, placa");
    const [{ data: vehicles }, { data: categories }] = await Promise.all([
      (incluirFdc ? base : soloEnCirculacion(base)).order("placa"),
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

export default async function CargarFacturasPage(props: { searchParams: Promise<{ fdc?: string }> }) {
  await requirePermiso("mantenimiento.pantalla.facturas");
  const puedeFdc = (await getMisPermisos()).includes("vehiculos.gestionar.circulacion");

  const incluirFdc = incluirFdcEnSelector(puedeFdc, (await props.searchParams).fdc);
  const [{ vehicles, categories }, { pendientes }, proveedores] = await Promise.all([
    getFormCatalogs(incluirFdc),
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

      {puedeFdc ? <IncluirFdcToggle ruta="/mantenimientos/cargar-facturas" incluido={incluirFdc} /> : null}

      <InvoiceUploader vehicles={vehicles} categories={categories} proveedores={proveedores} pendientes={pendientes} />
    </div>
  );
}
