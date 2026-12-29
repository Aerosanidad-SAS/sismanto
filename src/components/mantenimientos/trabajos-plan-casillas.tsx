"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { pideAtencion, type EstadoTrabajo, type TrabajoRegistro } from "@/lib/registro-plan";

const ESTADO: Record<EstadoTrabajo, { texto: string; tono: StatusTone }> = {
  VENCIDO: { texto: "Vencido", tono: "danger" },
  URGENTE: { texto: "Urgente", tono: "danger" },
  PROXIMO: { texto: "Próximo", tono: "warning" },
  SIN_REGISTRO: { texto: "Sin registro", tono: "neutral" },
  AL_DIA: { texto: "Al día", tono: "success" },
};

/** Casillas de los trabajos del plan que cubrió un registro. `trabajos` null = cargando. */
export function TrabajosPlanCasillas({
  trabajos,
  marcados,
  onChange,
  exigeKm,
}: {
  trabajos: TrabajoRegistro[] | null;
  marcados: number[];
  onChange: (ids: number[]) => void;
  exigeKm: boolean;
}) {
  if (trabajos === null) return <p className="text-sm text-muted-foreground">Cargando el plan del vehículo…</p>;
  if (trabajos.length === 0)
    return (
      <fieldset className="rounded-md border p-3">
        <legend className="px-1 text-sm font-medium">Trabajos del plan que cubrió</legend>
        <p className="text-sm text-muted-foreground">Este vehículo no tiene plan preventivo: el registro se guarda igual.</p>
      </fieldset>
    );

  const fila = (t: TrabajoRegistro) => {
    const e = ESTADO[t.estado];
    return (
      <label key={t.plan_item_id} className="flex min-h-touch cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 py-1 text-sm">
        <Checkbox
          checked={marcados.includes(t.plan_item_id)}
          onCheckedChange={(si) =>
            onChange(si === true ? [...marcados, t.plan_item_id] : marcados.filter((x) => x !== t.plan_item_id))
          }
        />
        <StatusBadge tone={e.tono}>{e.texto}</StatusBadge>
        <span className="min-w-0 flex-1 basis-40">{t.descripcion}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{t.detalle}</span>
      </label>
    );
  };
  const atencion = trabajos.filter(pideAtencion);
  const resto = trabajos.filter((t) => !pideAtencion(t));
  const marcadosEnResto = resto.filter((t) => marcados.includes(t.plan_item_id)).length;

  return (
    <fieldset className="rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Trabajos del plan que cubrió ({marcados.length} marcados)</legend>
      <p className="mb-2 text-xs text-muted-foreground">
        Lo que marques queda al día al guardar, con la fecha y el kilometraje de este registro.
        {exigeKm && " Marcaste trabajos por kilómetros: el kilometraje es obligatorio."}
      </p>
      {atencion.length > 0 && <div className="divide-y">{atencion.map(fila)}</div>}
      {resto.length > 0 && (
        <details className="mt-2" open={atencion.length === 0 || marcadosEnResto > 0}>
          <summary className="cursor-pointer py-1 text-sm text-muted-foreground">
            {resto.length} al día{marcadosEnResto ? ` (${marcadosEnResto} marcados)` : ""}
          </summary>
          <div className="divide-y">{resto.map(fila)}</div>
        </details>
      )}
    </fieldset>
  );
}
