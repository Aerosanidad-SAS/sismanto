import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { MaintenanceForm } from "@/components/forms/maintenance-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormSkeleton } from "@/components/layout/skeletons";

async function getFormData() {
  try {
    const supabase = createClient();
    const [{ data: vehicles }, { data: categories }, { data: proveedores }] = await Promise.all([
      supabase.from("vehicles").select("id, placa").order("placa"),
      supabase
        .from("maintenance_categories")
        .select("id, nombre, grupo_padre, activo")
        .eq("activo", true)
        .order("grupo_padre")
        .order("nombre"),
      // Solo talleres: la categoría «Mantenimiento vehículos» (migración 171).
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

export default async function NuevoMantenimientoPage() {
  const profile = await requirePermiso("mantenimiento.crear.mantenimiento");
  const permisos = await getMisPermisos();

  const { vehicles, categories, proveedores } = await getFormData();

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
