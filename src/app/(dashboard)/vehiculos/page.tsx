import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VehiculosTablaExpandible } from "@/components/vehiculos/vehiculos-tabla-expandible";
import { requireRole } from "@/app/api/actions/auth";
import { rolesDeRuta } from "@/lib/navegacion";
import { centroVisible, puedeCambiarEstadoOperativoVehiculo } from "@/lib/auth-utils";
import { AlertasHojaDeVida } from "@/components/vehiculos/alertas-hoja-de-vida";
import { hoyBogota } from "@/lib/fechas";
import { puedeExportar } from "@/lib/exportar-listado";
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
  const profile = await requireRole(rolesDeRuta("/vehiculos"));
  const verFdc = (await props.searchParams).fdc === "1";
  const centroCodigo = centroVisible(profile)?.codigo ?? null;
  const [vehicles, estimados, totalFdc] = await Promise.all([
    getVehicles(centroCodigo, verFdc),
    contarCostosEstimados(),
    contarFueraDeCirculacion(centroCodigo),
  ]);
  // Un vendido no se alterna entre operativo y FDS.
  const puedeEditarEstado = !verFdc && puedeCambiarEstadoOperativoVehiculo(profile?.role_codigo);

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
            puedeExportar={puedeExportar(profile?.role_codigo, "vehiculos")}
          />
        </CardContent>
      </Card>
    </div>
  );
}
