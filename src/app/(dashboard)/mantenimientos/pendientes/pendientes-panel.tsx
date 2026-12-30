"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { getAlertsForVehicle, registrarCumplimiento } from "@/app/api/actions/plan-mantenimiento";
import { anotarPendienteFactura, cerrarPendientesFactura, type PendienteFactura, type RegistroFacturado } from "@/app/api/actions/pendientes-factura";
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
  facturados,
  errorCarga,
}: {
  vehicles: { id: string; placa: string }[];
  pendientes: PendienteFactura[];
  facturados: RegistroFacturado[];
  errorCarga?: string;
}) {
  const router = useRouter();
  const [ocupado, startTransition] = useTransition();
  const [vehicleId, setVehicleId] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [fecha, setFecha] = useState(hoyBogota());
  const [km, setKm] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [motivo, setMotivo] = useState<PendienteFactura["motivo"]>("FACTURA_POR_LLEGAR");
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
      const r = await anotarPendienteFactura({ vehicleId, fecha, descripcion, kilometraje, proveedor: proveedor || null, motivo });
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
      setMotivo("FACTURA_POR_LLEGAR");
      elegirVehiculo("");
      router.refresh();
    });
  };

  const cerrarCon = (p: PendienteFactura, idManto?: number) =>
    startTransition(async () => {
      const r = await cerrarPendientesFactura([p.id], idManto);
      setMensaje(r.error ? { texto: r.error, error: true } : null);
      router.refresh();
    });

  const cerrar = (p: PendienteFactura) => {
    if (window.confirm(`¿Cerrar «${p.descripcion}» de ${p.placa} sin asociar factura?`)) cerrarCon(p);
  };

  const asociar = (p: PendienteFactura, idManto: number) => {
    const r = facturados.find((f) => f.id_manto === idManto);
    if (r && window.confirm(`¿Asociar «${p.descripcion}» a la factura ${r.numero_factura}? La anotación sale de esta lista.`)) cerrarCon(p, idManto);
  };

  const porLlegar = pendientes.filter((p) => p.motivo !== "TRABAJO_PROPIO");
  const propios = pendientes.filter((p) => p.motivo === "TRABAJO_PROPIO");

  const lista = (filas: PendienteFactura[]) => (
    <ul className="divide-y">
      {filas.map((p) => {
        const delVehiculo = facturados.filter((f) => f.vehicle_id === p.vehicle_id);
        const propio = p.motivo === "TRABAJO_PROPIO";
        return (
          <li key={p.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="font-medium"><span className="font-mono">{p.placa}</span> · {p.descripcion}</p>
              <p className="text-sm text-muted-foreground">
                {formatoDia(p.fecha)} · {diasEntre(p.fecha, hoyBogota())} días
                {p.kilometraje ? ` · ${p.kilometraje.toLocaleString("es-CO")} km` : ""}
                {p.proveedor ? ` · ${p.proveedor}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {delVehiculo.length > 0 && (
                <select
                  aria-label={`Asociar «${p.descripcion}» de ${p.placa} a una factura registrada`}
                  value=""
                  disabled={ocupado}
                  onChange={(e) => asociar(p, Number(e.target.value))}
                  className={`${inputClass} sm:w-64`}
                >
                  <option value="">{propio ? "Asociar factura de repuesto…" : "Asociar factura ya registrada…"}</option>
                  {delVehiculo.map((f) => (
                    <option key={f.id_manto} value={f.id_manto}>
                      {[formatoDia(f.fecha), f.numero_factura, f.proveedor, f.descripcion_trabajo].filter(Boolean).join(" · ").slice(0, 90)}
                    </option>
                  ))}
                </select>
              )}
              {!propio && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/mantenimientos/cargar-facturas">Cargar factura</Link>
                </Button>
              )}
              <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => cerrar(p)}>
                {propio ? "Archivar" : "Cerrar sin factura"}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );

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
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="p-motivo">¿Por qué no tiene factura? *</Label>
              <select id="p-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value as PendienteFactura["motivo"])} className={inputClass}>
                <option value="FACTURA_POR_LLEGAR">La factura está por llegar</option>
                <option value="TRABAJO_PROPIO">Trabajo propio (lo hicimos nosotros)</option>
              </select>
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
          <CardTitle>Esperando factura ({porLlegar.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {errorCarga ? (
            <p role="alert" className="text-sm text-destructive">{errorCarga}</p>
          ) : porLlegar.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay trabajos esperando factura.</p>
          ) : (
            lista(porLlegar)
          )}
        </CardContent>
      </Card>

      {propios.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Trabajos propios ({propios.length})</CardTitle>
          </CardHeader>
          <CardContent>{lista(propios)}</CardContent>
        </Card>
      )}
    </div>
  );
}
