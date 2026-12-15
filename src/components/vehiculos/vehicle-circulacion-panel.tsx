"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateField } from "@/components/forms/date-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { marcarFueraDeCirculacion, reintegrarACirculacion, type MovimientoCirculacion } from "@/app/api/actions/circulacion";
import { formatoDia, hoyBogota, type Dia } from "@/lib/fechas";
import { errorFechaFdc, errorMotivoFdc, MOTIVO_FDC_MAX } from "@/lib/vehiculos-circulacion";

interface Props {
  vehicleId: string;
  placa: string;
  fueraDesde: string | null;
  motivo: string | null;
  esAdmin: boolean;
  historial: MovimientoCirculacion[];
}

/**
 * Ficha del vehículo: estado de circulación. Cualquiera que vea la ficha ve el aviso de FDC; solo el ADMIN marca o
 * reintegra (la base de datos lo exige igual).
 */
export function VehicleCirculacionPanel({ vehicleId, placa, fueraDesde, motivo, esAdmin, historial }: Props) {
  if (!fueraDesde && !esAdmin && historial.length === 0) return null;
  return (
    <div className="space-y-3">
      {fueraDesde ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm" role="status">
          <p className="font-medium text-destructive">
            Fuera de circulación desde el {formatoDia(fueraDesde as Dia)}
          </p>
          <p className="mt-1 text-muted-foreground">
            {motivo} · El vehículo ya no está en la empresa: no aparece en listas, programación, preoperacional, sala de
            control, plan preventivo ni KPIs de flota. Su historial se conserva.
          </p>
          {esAdmin ? <div className="mt-3"><DialogoReintegrar vehicleId={vehicleId} placa={placa} /></div> : null}
        </div>
      ) : esAdmin ? (
        <DialogoRetirar vehicleId={vehicleId} placa={placa} />
      ) : null}

      {historial.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Historial de circulación ({historial.length})</summary>
          <ul className="mt-2 space-y-1">
            {historial.map((h) => (
              <li key={h.id}>
                <span className="font-medium">{h.accion === "RETIRO" ? "Retiro" : "Reintegro"}</span> ·{" "}
                {formatoDia(h.fecha as Dia)} · {h.motivo}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function DialogoRetirar({ vehicleId, placa }: { vehicleId: string; placa: string }) {
  const router = useRouter();
  const hoy = hoyBogota();
  const [open, setOpen] = useState(false);
  const [fecha, setFecha] = useState<string>(hoy);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const guardar = () => {
    const invalido = errorFechaFdc(fecha, hoy) ?? errorMotivoFdc(motivo);
    if (invalido) return setError(invalido);
    setError(null);
    startTransition(async () => {
      const res = await marcarFueraDeCirculacion({ vehicleId, fecha, motivo });
      if ("error" in res && res.error) return setError(res.error);
      setOpen(false);
      setMotivo("");
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setError(null); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2">
          <Archive className="h-4 w-4" />
          Marcar fuera de circulación
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Fuera de circulación — {placa}</DialogTitle>
          <DialogDescription>
            Úsalo solo si el vehículo se vendió o salió de la empresa. Para un daño o un taller usa FDS. Al confirmar:
            se cierran sus titulares, se borra su programación de hoy en adelante y se rechazan sus solicitudes
            pendientes. Si tiene servicios programados o en curso, reasígnalos primero.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div>
            <Label htmlFor="fdc-fecha">Fecha de salida</Label>
            <DateField id="fdc-fecha" value={fecha} onChange={setFecha} max={hoy} />
          </div>
          <div>
            <Label htmlFor="fdc-motivo">Motivo</Label>
            <Textarea
              id="fdc-motivo"
              className="mt-1"
              maxLength={MOTIVO_FDC_MAX}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: vendido a particular, entregado al leasing, fin de contrato Airplan"
            />
          </div>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <Button type="button" variant="destructive" className="w-full" disabled={pending} onClick={guardar}>
            {pending ? "Guardando…" : "Confirmar: sacar de circulación"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DialogoReintegrar({ vehicleId, placa }: { vehicleId: string; placa: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const guardar = () => {
    const invalido = errorMotivoFdc(motivo);
    if (invalido) return setError(invalido);
    setError(null);
    startTransition(async () => {
      const res = await reintegrarACirculacion({ vehicleId, motivo });
      if ("error" in res && res.error) return setError(res.error);
      setOpen(false);
      setMotivo("");
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setError(null); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2">
          <Undo2 className="h-4 w-4" />
          Reintegrar a circulación
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reintegrar — {placa}</DialogTitle>
          <DialogDescription>
            Vuelve a las listas con el estado operativo que tenía. Los titulares y la programación que se borraron no
            vuelven: Regulación los asigna de nuevo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div>
            <Label htmlFor="fdc-reintegro">Motivo</Label>
            <Textarea
              id="fdc-reintegro"
              className="mt-1"
              maxLength={MOTIVO_FDC_MAX}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: marcado por error, el vehículo regresó a la flota"
            />
          </div>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <Button type="button" className="w-full" disabled={pending} onClick={guardar}>
            {pending ? "Guardando…" : "Confirmar reintegro"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
