import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { MaintenanceForm } from "@/components/forms/maintenance-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormSkeleton } from "@/components/layout/skeletons";
import { incluirFdcEnSelector, soloEnCirculacion } from "@/lib/vehiculos-circulacion";
import { IncluirFdcToggle } from "@/components/vehiculos/incluir-fdc-toggle";

async function getFormData(incluirFdc: boolean) {
  try {
    const supabase = createClient();
    // FDC (159): sin costos nuevos sobre un vendido, salvo que el ADMIN lo pida con el botón (override).
    const base = supabase.from("vehicles").select("id, placa");
    const [{ data: vehicles }, { data: categories }, { data: proveedores }] = await Promise.all([
      (incluirFdc ? base : soloEnCirculacion(base)).order("placa"),
      supabase
        .from("maintenance_categories")
        .select("id, nombre, grupo_padre, activo")
        .eq("activo", true)
        .order("grupo_padre")
        .order("nombre"),
      // Solo talleres: la categoría «Mantenimiento vehículos» (migración 174).
      (supabase as any)
        .from("suppliers")
        .select("*, supplier_categories!inner(codigo)")
        .eq("activo", true)
        .eq("supplier_categories.codigo", "MANTENIMIENTO_VEHICULOS")
        .order("nombre"),
    ]);
    return { vehicles: vehicles || [], categories: categories || [], proveedores: proveedores || [] };
  } catch {
    return { vehicles: [], categories: [], proveedores: [] };
  }
}

export default async function NuevoMantenimientoPage(props: { searchParams: Promise<{ fdc?: string }> }) {
  await requirePermiso("mantenimiento.crear.mantenimiento");
  const permisos = await getMisPermisos();
  const puedeFdc = permisos.includes("vehiculos.gestionar.circulacion");

  const incluirFdc = incluirFdcEnSelector(puedeFdc, (await props.searchParams).fdc);
  const { vehicles, categories, proveedores } = await getFormData(incluirFdc);

  const categoriasAgrupadas = categories.reduce((acc, cat) => {
    const grupo = cat.grupo_padre || "Otros";
    if (!acc[grupo]) acc[grupo] = [];
    acc[grupo].push(cat);
    return acc;
  }, {} as Record<string, typeof categories>);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">Nuevo Mantenimiento</h1>
        <p className="mt-2 text-muted-foreground">Registra un mantenimiento y marca los trabajos del plan que cubrió: quedan al día al guardar.</p>
      </div>

      {puedeFdc ? <IncluirFdcToggle ruta="/mantenimientos/nuevo" incluido={incluirFdc} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>Información del Mantenimiento</CardTitle>
          <CardDescription>
            Los campos con * son obligatorios. La factura puede llegar después: el registro queda «sin factura».
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<FormSkeleton />}>
            <MaintenanceForm
              vehicles={vehicles}
              categories={categoriasAgrupadas}
              proveedores={proveedores}
              // Los mismos roles que la política insert_suppliers de la base.
              puedeCrearProveedor={permisos.includes("mantenimiento.crear")}
            />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
