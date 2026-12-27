"use client";

import { formatoDia, hoyBogota, normalizarDia, sumarDias } from "@/lib/fechas";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { registrarCumplimiento } from "@/app/api/actions/plan-mantenimiento";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { DateField } from "@/components/forms/date-field";
import { CheckCircle2, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { urgencia, porDias } from "@/lib/proximos-mantenimientos";
import type { MaintenanceAlert, MaintenancePlanItem, AlertLevel } from "@/types";
import { formatNumber } from "@/lib/utils";

interface Props {
  vehicleId: string;
  placa: string;
  alerts: MaintenanceAlert[];
  /** Ítems del plan que le aplican al vehículo pero aún no tienen un primer mantenimiento registrado. */
  sinRegistro?: MaintenancePlanItem[];
  canLog: boolean;
}

function nivelColor(nivel: AlertLevel) {
  if (nivel === "ROJA")    return "bg-red-50 border-red-200";
  if (nivel === "NARANJA") return "bg-amber-50 border-amber-200";
  return "bg-green-50 border-green-200";
}

function nivelBadgeVariant(nivel: AlertLevel): "destructive" | "warning" | "success" | "outline" {
  if (nivel === "ROJA")    return "destructive";
  if (nivel === "NARANJA") return "warning";
  return "success";
}

/** Texto visible del nivel: el dato sigue siendo ROJA/NARANJA/OK, la pantalla habla de estado. */
function nivelLabel(nivel: AlertLevel) {
  if (nivel === "ROJA")    return "Vencido";
  if (nivel === "NARANJA") return "Próximo";
  return "Al día";
}

function AlertRow({
  alert,
  canLog,
  vehicleId,
  sinRegistro = false,
}: {
  alert: MaintenanceAlert;
  canLog: boolean;
  vehicleId: string;
  /** Ítem sin ningún mantenimiento registrado: no hay próxima fecha ni km, solo se ofrece registrar el primero. */
  sinRegistro?: boolean;
}) {
  const router = useRouter();
  const uid = useId();
  const fechaId = `${uid}-fecha`;
  const kmId = `${uid}-km`;
  const proximoId = `${uid}-proximo`;
  const notasId = `${uid}-notas`;
  const panelId = `${uid}-registro`;
  const [open, setOpen]           = useState(false);
  const [isPending, startTransition] = useTransition();
  const [km, setKm]               = useState("");
  const [fecha, setFecha]         = useState(hoyBogota());
  const [kmProximo, setKmProximo] = useState("");
  const [notas, setNotas]         = useState("");
  const [err, setErr]             = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    startTransition(async () => {
      const res = await registrarCumplimiento({
        vehicle_id: vehicleId,
        plan_item_id: alert.plan_item_id,
        fecha_realizado: fecha,
        km_realizado: km ? parseInt(km, 10) : null,
        km_proximo: kmProximo ? parseInt(kmProximo, 10) : undefined,
        notas: notas || null,
      });
      if (res.error) {
        setErr(res.error);
      } else {
        setOpen(false);
        setKm("");
        setKmProximo("");
        setNotas("");
        router.refresh();
      }
    });
  };

  const enDias = porDias(alert);
  const proximo = !enDias
    ? `Próximo a ${alert.km_proximo != null ? formatNumber(alert.km_proximo) : "—"} km`
    : `Próximo el ${alert.ultimo_mantenimiento
        ? formatoDia(sumarDias(normalizarDia(alert.ultimo_mantenimiento), alert.intervalo_dias))
        : "—"}`;

  const restante = !enDias
    ? alert.km_restantes != null
      ? `${formatNumber(alert.km_restantes)} km restantes`
      : "—"
    : alert.dias_restantes != null
      ? alert.dias_restantes >= 0
        ? `${alert.dias_restantes} días restantes`
        : `Vencido hace ${Math.abs(alert.dias_restantes)} días`
      : "—";

  return (
    <div className={`rounded-lg border p-3 ${sinRegistro ? "bg-muted/40 border-border" : nivelColor(alert.nivel_alerta)}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={sinRegistro ? "outline" : nivelBadgeVariant(alert.nivel_alerta)} className="text-xs">
              {sinRegistro ? "Sin registro" : urgencia(alert) === "URGENTE" ? "Urgente" : nivelLabel(alert.nivel_alerta)}
            </Badge>
            <Badge variant="outline" className="text-xs">{alert.categoria}</Badge>
            <span className="text-sm font-medium truncate">{alert.descripcion}</span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {sinRegistro ? "Aún no hay un mantenimiento registrado: registra el último que se hizo para activar el aviso." : <>{proximo} &nbsp;·&nbsp; {restante}</>}
          </p>
        </div>
        {canLog && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
            <span className="ml-1 text-xs">Registrar</span>
          </Button>
        )}
      </div>

      {open && (
        <form id={panelId} onSubmit={handleSubmit} className="mt-3 border-t pt-3 space-y-3">
          {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor={fechaId} className="text-xs">Fecha realizado</Label>
              <DateField id={fechaId} value={fecha} onChange={setFecha} />
            </div>
            {alert.intervalo_km > 0 && (
              <div>
                <Label htmlFor={kmId} className="text-xs">Kilometraje al realizar</Label>
                <Input
                  id={kmId}
                  type="number"
                  min={0}
                  required
                  placeholder="ej. 45000"
                  value={km}
                  onChange={(e) => setKm(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
            )}
            {alert.intervalo_km > 0 && (
              <div>
                <Label htmlFor={proximoId} className="text-xs">Próximo cambio a (km)</Label>
                <Input
                  id={proximoId}
                  type="number"
                  min={1}
                  placeholder={km ? `Si se deja vacío: ${parseInt(km, 10) + alert.intervalo_km}` : "Opcional"}
                  value={kmProximo}
                  onChange={(e) => setKmProximo(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
            )}
            <div>
              <Label htmlFor={notasId} className="text-xs">Notas</Label>
              <Input
                id={notasId}
                placeholder="Opcional"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                className="mt-1 h-8 text-sm"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={isPending}>
              <CheckCircle2 className="h-4 w-4 mr-1" />
              {isPending ? "Guardando…" : "Confirmar"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function VehicleMaintenanceAlertsPanel({ vehicleId, placa, alerts, sinRegistro = [], canLog }: Props) {
  const [mostrarOk, setMostrarOk] = useState(false);

  const activas  = alerts.filter((a) => a.nivel_alerta !== "OK");
  const okAlerts = alerts.filter((a) => a.nivel_alerta === "OK");

  if (alerts.length === 0 && sinRegistro.length === 0) return null;

  /** Un ítem del plan sin registro se pinta con la misma fila: el formulario de «Registrar» es el mismo. */
  const comoAlerta = (it: MaintenancePlanItem): MaintenanceAlert =>
    ({
      vehicle_id: vehicleId,
      placa,
      plan_item_id: it.id,
      descripcion: it.descripcion,
      categoria: it.categoria,
      intervalo_km: it.intervalo_km,
      intervalo_dias: it.intervalo_dias,
      nivel_alerta: "OK",
    }) as unknown as MaintenanceAlert;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-500" aria-hidden="true" />
          Plan de Mantenimiento Preventivo
        </CardTitle>
        <CardDescription>
          Alertas basadas en km recorridos o tiempo desde el último servicio registrado.
          {canLog && " Haz clic en «Registrar» para registrar la realización."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {alerts.length === 0 ? null : activas.length === 0 ? (
          <p className="text-sm text-green-700 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {sinRegistro.length > 0 ? "Lo que ya tiene registro está al día." : "Todo el plan está al día."}
          </p>
        ) : (
          activas.map((a) => (
            <AlertRow
              key={a.plan_item_id}
              alert={a}
              canLog={canLog}
              vehicleId={vehicleId}
            />
          ))
        )}

        {sinRegistro.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-sm font-medium">
              Sin primer registro ({sinRegistro.length})
            </p>
            {sinRegistro.map((it) => (
              <AlertRow key={it.id} alert={comoAlerta(it)} canLog={canLog} vehicleId={vehicleId} sinRegistro />
            ))}
          </div>
        )}

        {okAlerts.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              className="text-xs text-muted-foreground underline-offset-2 hover:underline"
              onClick={() => setMostrarOk(!mostrarOk)}
            >
              {mostrarOk
                ? "Ocultar servicios al día"
                : `Ver ${okAlerts.length} servicios al día`}
            </button>
            {mostrarOk && (
              <div className="mt-2 space-y-2">
                {okAlerts.map((a) => (
                  <AlertRow
                    key={a.plan_item_id}
                    alert={a}
                    canLog={canLog}
                    vehicleId={vehicleId}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
