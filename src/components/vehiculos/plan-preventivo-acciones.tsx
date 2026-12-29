"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ligarPreventivo } from "@/app/api/actions/plan-mantenimiento";
import { Button } from "@/components/ui/button";
import { formatoDia, normalizarDia } from "@/lib/fechas";
import type { PreventivoPosterior } from "@/lib/proximos-mantenimientos";

/** Facturas preventivas posteriores al último registro del ítem: Mantenimiento marca cuál lo cubrió. */
export function LigarPreventivo({
  vehicleId,
  planItemId,
  registros,
}: {
  vehicleId: string;
  planItemId: number;
  registros: PreventivoPosterior[];
}) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const ligar = (id: number) =>
    startTransition(async () => {
      setError(null);
      const r = await ligarPreventivo({ vehicle_id: vehicleId, plan_item_id: planItemId, maintenance_record_id: id });
      if (r.error) setError(r.error);
      else router.refresh();
    });

  return (
    <details className="basis-full text-xs">
      <summary className="cursor-pointer py-1 text-primary">
        {registros.length === 1 ? "Hay 1 preventivo posterior" : `Hay ${registros.length} preventivos posteriores`}: ¿alguno lo cubrió?
      </summary>
      <ul className="mt-1 space-y-1">
        {registros.map((r) => (
          <li key={r.id_manto} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="font-medium">{formatoDia(normalizarDia(r.fecha))}</span>
              {r.kilometraje_actual != null && ` · ${r.kilometraje_actual.toLocaleString("es-CO")} km`}
              {r.proveedor && ` · ${r.proveedor}`}
              {r.descripcion_trabajo && <span className="block text-muted-foreground">{r.descripcion_trabajo.slice(0, 160)}</span>}
            </span>
            <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={() => ligar(r.id_manto)}>
              Este lo cubrió
            </Button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-1 text-destructive">{error}</p>}
    </details>
  );
}
