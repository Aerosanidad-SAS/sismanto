import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VehiculosTablaExpandible } from "@/components/vehiculos/vehiculos-tabla-expandible";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { centroVisible } from "@/lib/auth-utils";
import { AlertasHojaDeVida } from "@/components/vehiculos/alertas-hoja-de-vida";
import { hoyBogota } from "@/lib/fechas";
import { puedeExportar } from "@/lib/exportar-listado";
import { NuevoVehiculo } from "@/components/vehiculos/nuevo-vehiculo";
import { soloEnCirculacion, soloFueraDeCirculacion } from "@/lib/vehiculos-circulacion";
import Link from "next/link";


export const metadata = { title: "Vehículos" };

async function getVehicles(centroCodigo: string | null, verFdc: boolean) {
  try {
    const supabase = createClient();
    // FDC (159): la lista normal es la flota en circulación; los vendidos tienen su propia vista (?fdc=1).
    const base = supabase.from("vehicles").select("*");
    let query = (verFdc ? soloFueraDeCirculacion(base) : soloEnCirculacion(base)).order("placa");
    // Regulación y Coordinación ven los vehículos de su centro (DEU-05 de PARIDAD_REGULACION.md).
    if (centroCodigo) query = query.eq("centro_operativo", centroCodigo);
    const { data } = await query;

    return data || [];
  } catch {
    return [];
  }
}

async function contarCostosEstimados(): Promise<number> {
  try {
    const { count } = await createClient().from("vehicle_annual_costs").select("id", { count: "exact", head: true }).eq("estimado", true);
    return count ?? 0;
  } catch {
    return 0;
  }
}

async function contarFueraDeCirculacion(centroCodigo: string | null): Promise<number> {
  try {
    let query = soloFueraDeCirculacion(createClient().from("vehicles").select("id", { count: "exact", head: true }));
    if (centroCodigo) query = query.eq("centro_operativo", centroCodigo);
    const { count } = await query;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export default async function VehiculosPage(props: { searchParams: Promise<{ fdc?: string }> }) {
  const profile = await requirePermiso("menu.vehiculos");
  const verFdc = (await props.searchParams).fdc === "1";
  const centroCodigo = centroVisible(profile)?.codigo ?? null;
  const [vehicles, estimados, totalFdc, permisos] = await Promise.all([
    getVehicles(centroCodigo, verFdc),
    contarCostosEstimados(),
    contarFueraDeCirculacion(centroCodigo),
    getMisPermisos(),
  ]);
  // Un vendido no se alterna entre operativo y FDS.
  const puedeEditarEstado = !verFdc && permisos.includes("vehiculos.editar.estado_operativo");
  const puedeCrear = !verFdc && permisos.includes("vehiculos.crear.vehiculo");
  const centros = puedeCrear ? ((await createClient().from("operational_centers").select("*").order("nombre")).data ?? []) : [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">Vehículos</h1>
        <p className="mt-2 text-muted-foreground">Gestión de la flota de ambulancias</p>
      </div>

      {verFdc ? null : <AlertasHojaDeVida vehiculos={vehicles as any[]} hoy={hoyBogota()} estimados={estimados} />}

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between space-y-0">
          <div className="space-y-1.5">
            <CardTitle>{verFdc ? "Fuera de circulación" : "Lista de Vehículos"}</CardTitle>
            <CardDescription>
              {verFdc
                ? "Vehículos vendidos o retirados de la empresa. Su historial se conserva; no aparecen en la operación."
                : "Flota en circulación"}
            </CardDescription>
          </div>
          {verFdc ? (
            <Link href="/vehiculos" className="text-sm text-primary hover:underline">
              ← Volver a la flota en circulación
            </Link>
          ) : totalFdc > 0 ? (
            <Link href="/vehiculos?fdc=1" className="text-sm text-muted-foreground hover:underline">
              Ver fuera de circulación ({totalFdc})
            </Link>
          ) : null}
          {puedeCrear && <NuevoVehiculo centros={centros as any} />}
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-3">
            Pulse la fila para desplegar opciones. En el detalle puede actualizar el kilometraje (obligatorio fecha y
            lectura).
            {puedeEditarEstado
              ? " Si su rol lo permite, pulse el estado (OPERATIVO / FDS) para alternarlo."
              : ""}
          </p>
          <VehiculosTablaExpandible
            vehicles={vehicles}
            puedeEditarEstado={puedeEditarEstado}
            puedeExportar={puedeExportar(permisos, "vehiculos")}
          />
        </CardContent>
      </Card>
    </div>
  );
}
