import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { estadoOperativo, type ServicioParaEstado } from "@/lib/estado-servicio";
import { hoyBogota } from "@/lib/fechas";
import { agruparPorOvem, type TurnoPorVehiculo } from "@/lib/servicios-por-ovem";

type Servicio = ServicioParaEstado & {
  id: number;
  nombre_completo?: string | null;
  vehicles?: { placa: string } | null;
};

const hora = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" })
    : "Sin hora";

/** Vista de supervisión: qué tiene cada OVEM. No marca pasos; eso lo hace la tripulación. */
export function ServiciosPorOvem({ servicios, nombres, turno }: { servicios: Servicio[]; nombres: Record<string, string>; turno?: TurnoPorVehiculo }) {
  const grupos = agruparPorOvem(servicios, nombres, turno, hoyBogota());
  if (grupos.length === 0) {
    return (
      <Card>
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">No hay servicios programados ni en curso en este momento.</CardContent>
      </Card>
    );
  }
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {grupos.map((g) => (
        <Card key={g.id || "sin-ovem"} className={g.id ? undefined : "border-warning"}>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {g.nombre} <span className="font-normal text-muted-foreground">({g.servicios.length})</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {g.servicios.map((s) => (
                <li key={s.id}>
                  <Link href={`/servicios?numero=${s.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-2 text-sm hover:bg-muted/50">
                    <span>
                      <span className="font-medium tabular-nums">{hora(s.fecha_hora_programacion)}</span> · {s.tipo_servicio} · {s.nombre_completo || "Sin paciente"}
                    </span>
                    <span className="text-muted-foreground">
                      {s.vehicles?.placa ?? "Sin móvil"} · {estadoOperativo(s).etiqueta}
                      {s.porTurno ? " · OVEM según el turno" : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
