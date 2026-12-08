import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/app/api/actions/auth";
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
      supabase.from("suppliers").select("*").eq("activo", true).order("nombre"),
    ]);
    return { vehicles: vehicles || [], categories: categories || [], proveedores: proveedores || [] };
  } catch {
    return { vehicles: [], categories: [], proveedores: [] };
  }
}

export default async function NuevoMantenimientoPage(props: { searchParams: Promise<{ fdc?: string }> }) {
  const profile = await getProfile();
  if (!profile || !["ADMIN", "ANALISTA", "MANTENIMIENTO"].includes(profile.role_codigo)) {
    redirect("/");
  }

  const incluirFdc = incluirFdcEnSelector(profile.role_codigo, (await props.searchParams).fdc);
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
        <p className="mt-2 text-muted-foreground">Registre un nuevo mantenimiento para un vehículo</p>
      </div>

      {profile.role_codigo === "ADMIN" ? <IncluirFdcToggle ruta="/mantenimientos/nuevo" incluido={incluirFdc} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>Información del Mantenimiento</CardTitle>
          <CardDescription>
            Complete todos los campos requeridos para registrar el mantenimiento
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<FormSkeleton />}>
            <MaintenanceForm
              vehicles={vehicles}
              categories={categoriasAgrupadas}
              proveedores={proveedores}
            />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
