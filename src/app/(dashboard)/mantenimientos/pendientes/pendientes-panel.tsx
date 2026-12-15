"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { getAlertsForVehicle, registrarCumplimiento } from "@/app/api/actions/plan-mantenimiento";
import { anotarPendienteFactura, cerrarPendientesFactura, type PendienteFactura } from "@/app/api/actions/pendientes-factura";
import { DateField } from "@/components/forms/date-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { diasEntre, formatoDia, hoyBogota } from "@/lib/fechas";
import type { MaintenanceAlert } from "@/types";

const inputClass = "w-full min-h-11 rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring";

export function PendientesPanel({
  vehicles,
  pendientes,
  errorCarga,
}: {
  vehicles: { id: string; placa: string }[];
  pendientes: PendienteFactura[];
  errorCarga?: string;
}) {
  const router = useRouter();
  const [ocupado, startTransition] = useTransition();
  const [vehicleId, setVehicleId] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [fecha, setFecha] = useState(hoyBogota());
  const [km, setKm] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [tareas, setTareas] = useState<MaintenanceAlert[]>([]);
  const [tareaId, setTareaId] = useState("");
  const [mensaje, setMensaje] = useState<{ texto: string; error: boolean } | null>(null);

  const elegirVehiculo = async (id: string) => {
    setVehicleId(id);
    setTareaId("");
    setTareas([]);
    if (id) setTareas(await getAlertsForVehicle(id));
  };

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const kilometraje = km ? Number(km) : null;
      const r = await anotarPendienteFactura({ vehicleId, fecha, descripcion, kilometraje, proveedor: proveedor || null });
      if (r.error) return setMensaje({ texto: r.error, error: true });
      // La anotación ya quedó guardada: si el plan falla, se avisa sin perderla.
      const plan = tareaId
        ? await registrarCumplimiento({ vehicle_id: vehicleId, plan_item_id: Number(tareaId), fecha_realizado: fecha, km_realizado: kilometraje })
        : null;
      setMensaje(
        plan?.error
          ? { texto: `Anotado, pero el plan no se actualizó: ${plan.error} Regístralo en el plan del vehículo.`, error: true }
          : { texto: "Anotado.", error: false }
      );
      setDescripcion("");
      setKm("");
      setProveedor("");
      elegirVehiculo("");
      router.refresh();
    });
  };

  const cerrar = (p: PendienteFactura) => {
    if (!window.confirm(`¿Cerrar «${p.descripcion}» de ${p.placa} sin asociar factura?`)) return;
    startTransition(async () => {
      const r = await cerrarPendientesFactura([p.id]);
      if (r.error) setMensaje({ texto: r.error, error: true });
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Anotar trabajo</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={guardar} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="p-vehiculo">Vehículo *</Label>
              <select id="p-vehiculo" required value={vehicleId} onChange={(e) => elegirVehiculo(e.target.value)} className={inputClass}>
                <option value="">Elige la placa</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>{v.placa}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="p-fecha">Fecha *</Label>
              <DateField id="p-fecha" value={fecha} onChange={setFecha} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="p-descripcion">Qué se hizo *</Label>
              <textarea id="p-descripcion" required rows={2} maxLength={500} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={inputClass} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="p-km">Kilometraje</Label>
              <input id="p-km" type="number" inputMode="numeric" min="1" value={km} onChange={(e) => setKm(e.target.value)} className={inputClass} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="p-proveedor">Proveedor</Label>
              <input id="p-proveedor" maxLength={120} value={proveedor} onChange={(e) => setProveedor(e.target.value)} className={inputClass} />
            </div>
            {tareas.length > 0 && (
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="p-tarea">¿Cumple una tarea del plan?</Label>
                <select id="p-tarea" value={tareaId} onChange={(e) => setTareaId(e.target.value)} className={inputClass}>
                  <option value="">No</option>
                  {tareas.map((t) => (
                    <option key={t.plan_item_id} value={t.plan_item_id}>{t.descripcion}</option>
                  ))}
                </select>
              </div>
            )}
            <Button type="submit" disabled={ocupado} className="min-h-11 sm:col-span-2">
              {ocupado ? "Guardando..." : "Anotar"}
            </Button>
          </form>
          {mensaje && (
            <p role={mensaje.error ? "alert" : "status"} className={`mt-3 text-sm ${mensaje.error ? "text-destructive" : "text-muted-foreground"}`}>
              {mensaje.texto}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Esperando factura ({pendientes.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {errorCarga ? (
            <p role="alert" className="text-sm text-destructive">{errorCarga}</p>
          ) : pendientes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay trabajos esperando factura.</p>
          ) : (
            <ul className="divide-y">
              {pendientes.map((p) => (
                <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium"><span className="font-mono">{p.placa}</span> · {p.descripcion}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatoDia(p.fecha)} · {diasEntre(p.fecha, hoyBogota())} días
                      {p.kilometraje ? ` · ${p.kilometraje.toLocaleString("es-CO")} km` : ""}
                      {p.proveedor ? ` · ${p.proveedor}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href="/mantenimientos/cargar-facturas">Cargar factura</Link>
                    </Button>
                    <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => cerrar(p)}>Cerrar sin factura</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
