import { redirigir } from "@/lib/redirigir";

import { createClient } from "@/lib/supabase/server";

import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";

import { ConfiguracionTabs } from "@/components/configuracion/configuracion-tabs";

import { getCompanyBranding } from "@/app/api/actions/company-settings";
import { getCategoriasProveedor } from "@/app/api/actions/proveedores";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

export const metadata = { title: "Configuración" };

async function getConfiguracionData() {
  try {
    const supabase = createClient();
    const [
      { data: vehicles },
      { data: centros },
      { data: proveedores },
    ] = await Promise.all([
      // FDC (159): los vendidos se consultan en /vehiculos → «Fuera de circulación».
      soloEnCirculacion(supabase.from("vehicles").select("*, operational_centers(id, nombre, codigo)")).order("placa"),
      supabase
        .from("operational_centers")
        .select("*")
        .order("nombre"),
      supabase
        .from("suppliers")
        .select("*")
        .order("nombre"),
    ]);

    const serviceTypesRes = await supabase.from("service_types").select("*").order("orden");
    const serviceTypes = serviceTypesRes.error ? [] : serviceTypesRes.data || [];

    return {
      vehicles: vehicles || [],
      centros: centros || [],
      proveedores: proveedores || [],
      serviceTypes,
    };
  } catch {
    return { vehicles: [], centros: [], proveedores: [], serviceTypes: [] };
  }
}

export default async function ConfiguracionPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requirePermiso("menu.configuracion");
  // La pestaña Clientes duplicaba /clientes (mismo componente): los enlaces viejos siguen llegando.
  if ((await searchParams).tab === "clientes") return redirigir("/clientes");

  const [data, branding, categoriasProveedor] = await Promise.all([getConfiguracionData(), getCompanyBranding(), getCategoriasProveedor()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Configuración</h1>
        <p className="mt-2 text-muted-foreground">
          Administre vehículos, centros de operaciones, proveedores y carga de datos
        </p>
      </div>

      <ConfiguracionTabs
        vehicles={data.vehicles}
        centros={data.centros}
        proveedores={data.proveedores}
        categoriasProveedor={categoriasProveedor}
        serviceTypes={(data.serviceTypes || []) as any}
        logoUrl={branding.logo_url}
        permisos={await getMisPermisos()}
      />
    </div>
  );
}
