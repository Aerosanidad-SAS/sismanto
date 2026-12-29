import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { getProveedoresPorCategoria } from "@/app/api/actions/proveedores";
import { getJobsForReview } from "@/app/api/actions/invoice-jobs";
import { createClient } from "@/lib/supabase/server";
import { ReviewJobList } from "./review-job-list";
import { incluirFdcEnSelector, soloEnCirculacion } from "@/lib/vehiculos-circulacion";
import { IncluirFdcToggle } from "@/components/vehiculos/incluir-fdc-toggle";

async function getVehicles(incluirFdc: boolean) {
  const supabase = createClient();
  // FDC (159): sin facturas nuevas sobre un vendido, salvo que el ADMIN lo pida con el botón (override).
  const base = supabase.from("vehicles").select("id, placa");
  const { data } = await (incluirFdc ? base : soloEnCirculacion(base)).order("placa");
  return (data ?? []) as { id: string; placa: string }[];
}

async function getCategories() {
  const supabase = createClient();
  const { data } = await supabase
    .from("maintenance_categories")
    .select("id, nombre, grupo_padre")
    .eq("activo", true)
    .order("nombre");
  return (data ?? []) as { id: number; nombre: string; grupo_padre: string | null }[];
}

export default async function InvoicesReviewPage(props: { searchParams: Promise<{ fdc?: string }> }) {
  await requirePermiso("mantenimiento.pantalla.facturas");
  const puedeFdc = (await getMisPermisos()).includes("vehiculos.gestionar.circulacion");

  const incluirFdc = incluirFdcEnSelector(puedeFdc, (await props.searchParams).fdc);
  const [{ data: jobs, error }, vehicles, categories, proveedores] = await Promise.all([
    getJobsForReview(),
    getVehicles(incluirFdc),
    getCategories(),
    getProveedoresPorCategoria(["MANTENIMIENTO_VEHICULOS"]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Facturas por revisar</h1>
        <p className="mt-1 text-muted-foreground">
          Archivos con baja confianza de extracción. Revisa los datos antes de aprobar.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {puedeFdc ? <IncluirFdcToggle ruta="/invoices/review" incluido={incluirFdc} /> : null}

      <ReviewJobList
        jobs={jobs ?? []}
        vehicles={vehicles}
        categories={categories}
        proveedores={proveedores}
      />
    </div>
  );
}
