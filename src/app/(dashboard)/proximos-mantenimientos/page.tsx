import Link from "next/link";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { getProximosMantenimientos } from "@/app/api/actions/proximos-mantenimientos";
import { PlanPreventivoTablero } from "@/components/mantenimientos/plan-preventivo-tablero";
import { agruparPorTrabajo, filtrarVehiculos, leerFiltros, resumen } from "@/lib/tablero-plan";

export const metadata = { title: "Plan preventivo" };

export default async function ProximosMantenimientosPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermiso("menu.proximos_mantenimientos");
  const filtros = leerFiltros(await props.searchParams);
  const { vehiculos, posteriores, error } = await getProximosMantenimientos({ detalle: true });
  // Registra el cumplimiento quien tiene el permiso de sus acciones (Regulación y Coordinación solo consultan).
  const permisos = await getMisPermisos();
  const canLog = permisos.includes("mantenimiento.crear.cumplimiento_plan");
  // null = quien mira no puede ligar (no se le cargan las facturas).
  const facturas = canLog ? posteriores ?? [] : null;

  const visibles = filtrarVehiculos(vehiculos, filtros);
  const ciudades = Array.from(new Set(vehiculos.map((v) => v.centro_operativo).filter((c): c is string => Boolean(c)))).sort();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Plan preventivo</h1>
        <p className="mt-2 text-muted-foreground">
          Qué le toca a cada vehículo, de lo que menos tiempo le falta a lo que más. Los trabajos por km se pasan a días con el
          promedio de uso (≈). Avisa faltando 500 y 200 km, o 30 y 15 días en los de intervalo mayor a un mes.
        </p>
        {permisos.includes("mantenimiento.pantalla.mantenimientos") && (
          <p className="mt-1 text-sm">
            <Link href="/mantenimientos/programar" className="text-primary hover:underline">Decidir qué se hace hoy → Trabajos por programar</Link>
          </p>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <PlanPreventivoTablero
        filtros={filtros}
        resumen={resumen(vehiculos, filtros)}
        ciudades={ciudades}
        vehiculos={visibles}
        // La vista por trabajo filtra la pestaña por cada vehículo del trabajo, no por vehículo entero.
        trabajos={filtros.vista === "trabajo" ? agruparPorTrabajo(filtrarVehiculos(vehiculos, { ...filtros, pestana: "todos" }), filtros.pestana) : []}
        canLog={canLog}
        facturas={facturas}
      />
    </div>
  );
}
