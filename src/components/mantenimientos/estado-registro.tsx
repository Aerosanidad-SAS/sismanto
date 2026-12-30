"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { TrabajosPlanCasillas } from "@/components/mantenimientos/trabajos-plan-casillas";
import { aprobarMantenimiento, corregirCumplimiento, getCumplimientoRegistro } from "@/app/api/actions/mantenimientos";
import { ETIQUETA_APROBACION, errorMotivoRechazo, exigeKm, type EstadoAprobacion, type TrabajoRegistro } from "@/lib/registro-plan";

export interface RegistroEstado {
  id_manto: number;
  estado_aprobacion?: EstadoAprobacion | null;
  motivo_rechazo?: string | null;
  numero_factura: string | null;
  invoice_job_id?: string | null;
  soporte_path?: string | null;
  vehicles: { placa: string } | null;
}

const TONO = { PENDIENTE: "warning", APROBADO: "success", RECHAZADO: "danger" } as const;

/** Estado de aprobación, «sin factura», aprobar/rechazar (ADMIN) y corregir los trabajos del plan que cubrió. */
export function EstadoRegistro({ m, esAdmin, enPlan = 0 }: { m: RegistroEstado; esAdmin: boolean; enPlan?: number }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [plan, setPlan] = useState<{ trabajos: TrabajoRegistro[] | null; marcados: number[] } | null>(null);
  const estado = m.estado_aprobacion ?? "APROBADO";

  const decidir = (aprobar: boolean) =>
    startTransition(async () => {
      setError(null);
      if (!aprobar) {
        const e = errorMotivoRechazo(motivo);
        if (e) return setError(e);
      }
      const r = await aprobarMantenimiento(m.id_manto, aprobar, motivo);
      if (r.error) setError(r.error);
      else {
        setRechazando(false);
        router.refresh();
      }
    });

  const abrirPlan = () => {
    setPlan({ trabajos: null, marcados: [] });
    setError(null);
    startTransition(async () => {
      const r = await getCumplimientoRegistro(m.id_manto);
      if ("error" in r) {
        setPlan(null);
        setError(r.error);
      } else setPlan(r);
    });
  };

  const guardarPlan = () =>
    startTransition(async () => {
      if (!plan) return;
      const r = await corregirCumplimiento(m.id_manto, plan.marcados);
      if (r.error) setError(r.error);
      else {
        setPlan(null);
        router.refresh();
      }
    });

  return (
    <div className="space-y-1">
      {estado !== "APROBADO" && <StatusBadge tone={TONO[estado]}>{ETIQUETA_APROBACION[estado]}</StatusBadge>}
      {estado === "RECHAZADO" && m.motivo_rechazo && <p className="text-xs text-muted-foreground">{m.motivo_rechazo}</p>}
      <div className="flex flex-wrap gap-1">
        {esAdmin && estado === "PENDIENTE" && !rechazando && (
          <>
            <Button type="button" size="sm" disabled={pendiente} onClick={() => decidir(true)}>Aprobar</Button>
            <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={() => setRechazando(true)}>Rechazar</Button>
          </>
        )}
        {estado !== "RECHAZADO" && !rechazando && (
          <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={abrirPlan}>
            {enPlan > 0 ? `Plan: ${enPlan} ${enPlan === 1 ? "trabajo" : "trabajos"}` : "Vincular al plan"}
          </Button>
        )}
      </div>
      {rechazando && (
        <div className="space-y-1">
          <Textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={2}
            placeholder="Por qué lo rechazas"
            aria-label={`Motivo del rechazo del mantenimiento de ${m.vehicles?.placa ?? ""}`}
          />
          <p className="text-xs text-muted-foreground">Rechazar lo saca de costos y devuelve los trabajos del plan a su estado anterior.</p>
          <div className="flex gap-1">
            <Button type="button" size="sm" variant="destructive" disabled={pendiente} onClick={() => decidir(false)}>Confirmar rechazo</Button>
            <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={() => setRechazando(false)}>Cancelar</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

      <Dialog open={plan !== null} onOpenChange={(abierto) => !abierto && setPlan(null)}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Vincular al plan · {m.vehicles?.placa}</DialogTitle>
            <DialogDescription>Marca los trabajos del plan preventivo que este registro cumplió. Quitar una casilla devuelve ese trabajo a su registro anterior (puede volver a «vencido»).</DialogDescription>
          </DialogHeader>
          {plan && (
            <TrabajosPlanCasillas
              trabajos={plan.trabajos}
              marcados={plan.marcados}
              onChange={(ids) => setPlan({ ...plan, marcados: ids })}
              exigeKm={plan.trabajos ? exigeKm(plan.trabajos, plan.marcados) : false}
            />
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPlan(null)}>Cancelar</Button>
            <Button type="button" disabled={pendiente || !plan?.trabajos?.length} onClick={guardarPlan}>
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
