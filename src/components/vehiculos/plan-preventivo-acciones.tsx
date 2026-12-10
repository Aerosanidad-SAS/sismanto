"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ligarPreventivo, registrarIntervencion } from "@/app/api/actions/plan-mantenimiento";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateField } from "@/components/forms/date-field";
import { formatoDia, hoyBogota, normalizarDia } from "@/lib/fechas";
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

/** Sugerencia de hacer varios ítems en una sola parada y, para quien registra, registrarlos juntos. */
export function JuntarIntervencion({
  vehicleId,
  items,
  canLog,
}: {
  vehicleId: string;
  items: { plan_item_id: number; descripcion: string; intervalo_km: number; restante: string }[];
  canLog: boolean;
}) {
  const router = useRouter();
  const uid = useId();
  const [abierto, setAbierto] = useState(false);
  const [marcados, setMarcados] = useState<number[]>(items.map((i) => i.plan_item_id));
  const [fecha, setFecha] = useState(hoyBogota());
  const [km, setKm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();
  const pideKm = items.some((i) => marcados.includes(i.plan_item_id) && i.intervalo_km > 0);

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      setError(null);
      const r = await registrarIntervencion({
        vehicle_id: vehicleId,
        plan_item_ids: marcados,
        fecha_realizado: fecha,
        km_realizado: km ? parseInt(km, 10) : null,
      });
      if (r.error) setError(r.error);
      else {
        setAbierto(false);
        router.refresh();
      }
    });
  };

  return (
    <div className="mb-3 rounded-md border border-info/40 bg-info/5 p-3 text-sm">
      <p className="font-medium">Puedes hacerlos en una sola parada:</p>
      <ul className="mt-1 list-disc pl-5 text-muted-foreground">
        {items.map((i) => (
          <li key={i.plan_item_id}>
            {i.descripcion} <span className="tabular-nums">({i.restante})</span>
          </li>
        ))}
      </ul>
      {canLog && !abierto && (
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setAbierto(true)}>
          Registrar como una sola intervención
        </Button>
      )}
      {canLog && abierto && (
        <form onSubmit={guardar} className="mt-3 space-y-3 border-t pt-3">
          <fieldset className="space-y-1">
            <legend className="text-xs text-muted-foreground">Qué se hizo en esta intervención</legend>
            {items.map((i) => (
              <label key={i.plan_item_id} className="flex items-center gap-2">
                <Checkbox
                  checked={marcados.includes(i.plan_item_id)}
                  onCheckedChange={(v) =>
                    setMarcados(v ? [...marcados, i.plan_item_id] : marcados.filter((x) => x !== i.plan_item_id))
                  }
                />
                {i.descripcion}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`${uid}-fecha`} className="text-xs">Fecha realizada</Label>
              <DateField id={`${uid}-fecha`} value={fecha} onChange={setFecha} />
            </div>
            <div>
              <Label htmlFor={`${uid}-km`} className="text-xs">Kilometraje al realizar{pideKm ? "" : " (opcional)"}</Label>
              <Input id={`${uid}-km`} type="number" min={0} required={pideKm} value={km} onChange={(e) => setKm(e.target.value)} className="mt-1 h-8" />
            </div>
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pendiente || marcados.length === 0}>
              {pendiente ? "Guardando…" : `Registrar ${marcados.length} ítem(s)`}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pendiente} onClick={() => setAbierto(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
