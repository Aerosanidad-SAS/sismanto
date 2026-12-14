import Link from "next/link";
import { requireRole } from "@/app/api/actions/auth";
import { getProximosMantenimientos } from "@/app/api/actions/proximos-mantenimientos";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { rolesDeRuta } from "@/lib/navegacion";
import {
  contar,
  diasEstimados,
  paraJuntar,
  porDias,
  preventivosPosteriores,
  restante,
  urgencia,
  type PreventivoPosterior,
  type Urgencia,
} from "@/lib/proximos-mantenimientos";
import { JuntarIntervencion, LigarPreventivo } from "@/components/vehiculos/plan-preventivo-acciones";
import type { MaintenanceAlert } from "@/types";

export const metadata = { title: "Próximos mantenimientos" };

const ETIQUETA: Record<Urgencia, { texto: string; variante: "destructive" | "warning" | "success" }> = {
  VENCIDO: { texto: "Vencido", variante: "destructive" },
  URGENTE: { texto: "Urgente", variante: "destructive" },
  PROXIMO: { texto: "Próximo", variante: "warning" },
  AL_DIA: { texto: "Al día", variante: "success" },
};

/** Cuántos ítems se ven sin desplegar: los pendientes, y como mínimo los 3 siguientes. */
const MINIMO_VISIBLE = 3;

function textoRestante(a: MaintenanceAlert): string {
  const falta = restante(a);
  if (falta == null) return a.km_proximo == null ? "Último registro sin km" : "Sin lectura de km";
  const unidad = porDias(a) ? "días" : "km";
  const n = Math.abs(falta).toLocaleString("es-CO");
  return falta < 0 ? `Pasado por ${n} ${unidad}` : `Faltan ${n} ${unidad}`;
}

/** «≈ 12 días» cuando el ítem va por km y hay promedio de uso; así toda la lista se lee en tiempo. */
function textoEstimado(a: MaintenanceAlert, kmPorDia: number | null | undefined): string {
  if (porDias(a)) return "";
  const d = diasEstimados(a, kmPorDia);
  if (d == null) return "";
  return d < 0 ? ` · ≈ hace ${Math.abs(d)} días` : ` · ≈ ${d} días`;
}

function Fila({
  a,
  kmPorDia,
  posteriores,
}: {
  a: MaintenanceAlert;
  kmPorDia: number | null | undefined;
  posteriores: PreventivoPosterior[] | null;
}) {
  const e = ETIQUETA[urgencia(a)];
  const candidatos = posteriores && urgencia(a) !== "AL_DIA" ? preventivosPosteriores(a, posteriores) : [];
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm">
      <Badge variant={e.variante}>{e.texto}</Badge>
      <span className="order-last basis-full sm:order-none sm:min-w-0 sm:flex-1 sm:basis-0">{a.descripcion}</span>
      <span className="ml-auto tabular-nums text-muted-foreground">
        {textoRestante(a)}
        {a.intervalo_km > 0 && a.km_proximo != null ? ` · a los ${a.km_proximo.toLocaleString("es-CO")} km` : ""}
        {textoEstimado(a, kmPorDia)}
      </span>
      {candidatos.length > 0 && <LigarPreventivo vehicleId={a.vehicle_id} planItemId={a.plan_item_id} registros={candidatos} />}
    </li>
  );
}

export default async function ProximosMantenimientosPage() {
  const profile = await requireRole(rolesDeRuta("/proximos-mantenimientos"));
  const { vehiculos, posteriores, error } = await getProximosMantenimientos({ detalle: true });
  const canLog = profile.role_codigo === "ADMIN" || profile.role_codigo === "MANTENIMIENTO";
  // null = quien mira no puede ligar (no se le cargan las facturas).
  const facturas = canLog ? posteriores ?? [] : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Próximos mantenimientos</h1>
        <p className="mt-2 text-muted-foreground">
          Lo que sigue en cada vehículo, de lo que menos tiempo le falta a lo que más. Los ítems por km se pasan a días con el
          promedio de uso de cada vehículo (≈). Avisa faltando 500 y 200 km, o 30 y 15 días en los de intervalo mayor a un mes.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {vehiculos.map((v) => {
          const corte = Math.max(MINIMO_VISIBLE, v.vencidos + v.urgentes + v.proximos);
          const resto = v.items.slice(corte);
          const juntar = paraJuntar(v.items, v.kmPorDia).map((a) => ({
            plan_item_id: a.plan_item_id,
            descripcion: a.descripcion,
            intervalo_km: a.intervalo_km,
            restante: textoRestante(a) + textoEstimado(a, v.kmPorDia),
          }));
          return (
            <Card key={v.id}>
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2">
                  <Link href={`/vehiculos/${v.id}`} className="underline-offset-4 hover:underline">{v.placa}</Link>
                  <span className="text-sm font-normal text-muted-foreground">
                    {v.km_actual != null ? `${v.km_actual.toLocaleString("es-CO")} km` : "Sin lectura de km: no avisa por kilómetros"}
                  </span>
                  {v.vencidos > 0 && <Badge variant="destructive">{contar(v.vencidos, "vencido")}</Badge>}
                  {v.urgentes > 0 && <Badge variant="destructive">{contar(v.urgentes, "urgente")}</Badge>}
                  {v.proximos > 0 && <Badge variant="warning">{contar(v.proximos, "próximo")}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {v.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin mantenimientos registrados: no hay nada calculado.</p>
                ) : (
                  <>
                    {juntar.length > 0 && <JuntarIntervencion vehicleId={v.id} items={juntar} canLog={canLog} />}
                    <ul className="divide-y">
                      {v.items.slice(0, corte).map((a) => (
                        <Fila key={a.plan_item_id} a={a} kmPorDia={v.kmPorDia} posteriores={facturas} />
                      ))}
                    </ul>
                    {resto.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer py-2 text-sm text-muted-foreground">Ver {resto.length} más</summary>
                        <ul className="divide-y">
                          {resto.map((a) => (
                            <Fila key={a.plan_item_id} a={a} kmPorDia={v.kmPorDia} posteriores={facturas} />
                          ))}
                        </ul>
                      </details>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
