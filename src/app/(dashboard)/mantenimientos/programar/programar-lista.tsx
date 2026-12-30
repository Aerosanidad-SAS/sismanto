"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decidirTrabajo, type TrabajosPorProgramar } from "@/app/api/actions/programacion-trabajos";
import { DateField } from "@/components/forms/date-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatoDia, sumarDias } from "@/lib/fechas";
import { estadoDe, type Trabajo } from "@/lib/trabajos-programar";

const inputClass = "w-full min-h-11 rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const clave = (t: Trabajo) => `${t.vehicleId}-${t.origen}-${t.id}`;

export function ProgramarLista({ trabajos, proveedores, serviciosHoy, puedeDecidir, hoy }: TrabajosPorProgramar & { hoy: string }) {
  const router = useRouter();
  const [ocupado, startTransition] = useTransition();
  const [abierto, setAbierto] = useState<{ clave: string; decision: "HOY" | "APLAZADO" } | null>(null);
  const [fecha, setFecha] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [ver, setVer] = useState<"TODO" | Trabajo["origen"]>("TODO");

  const abrir = (t: Trabajo, decision: "HOY" | "APLAZADO") => {
    setAbierto({ clave: clave(t), decision });
    setFecha(sumarDias(hoy, 1));
    setProveedor(t.decision?.proveedor ?? "");
    setMotivo("");
    setError("");
  };

  const guardar = (t: Trabajo, e: React.FormEvent) => {
    e.preventDefault();
    if (!abierto) return;
    if (abierto.decision === "APLAZADO" && t.riesgo && !window.confirm(`${t.placa}: este trabajo compromete la seguridad o la operación. ¿Aplazarlo de todas formas?`)) return;
    startTransition(async () => {
      const r = await decidirTrabajo({ vehicleId: t.vehicleId, origen: t.origen, id: t.id, decision: abierto.decision, fecha, proveedor, motivo });
      if (r.error) return setError(r.error);
      setAbierto(null);
      router.refresh();
    });
  };

  if (trabajos.length === 0) {
    return (
      <Card>
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">No hay novedades abiertas ni trabajos del plan por vencer.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Qué ver" className="flex flex-wrap gap-2">
        {([["TODO", "Todo"], ["NOVEDAD", "Novedades"], ["PLAN", "Plan preventivo"]] as const).map(([valor, etiqueta]) => (
          <Button key={valor} size="sm" className="min-h-11" variant={ver === valor ? "default" : "outline"} aria-pressed={ver === valor} onClick={() => setVer(valor)}>
            {etiqueta} ({valor === "TODO" ? trabajos.length : trabajos.filter((t) => t.origen === valor).length})
          </Button>
        ))}
      </div>
    <ul className="space-y-3">
      <datalist id="proveedores-programar">
        {proveedores.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      {trabajos.filter((t) => ver === "TODO" || t.origen === ver).map((t) => {
        const estado = estadoDe(t, hoy);
        const nServicios = serviciosHoy?.[t.vehicleId] ?? 0;
        const editando = abierto?.clave === clave(t);
        return (
          <li key={clave(t)}>
            <Card className={t.riesgo && estado === "SIN_DECIDIR" ? "border-destructive" : undefined}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium"><span className="font-mono">{t.placa}</span> · {t.titulo}</p>
                    <p className="text-sm text-muted-foreground">{t.detalle}</p>
                    {serviciosHoy && (
                      <p className="text-sm text-muted-foreground">
                        {nServicios === 0 ? "Sin servicios programados hoy" : `${nServicios} servicio(s) hoy: coordina con Regulación`}
                      </p>
                    )}
                    {estado !== "SIN_DECIDIR" && t.decision && (
                      <p className="mt-1 text-sm font-medium">
                        {estado === "HOY" ? "Programado hoy" : `Aplazado al ${formatoDia(t.decision.fecha)}: ${t.decision.motivo}`}
                        {t.decision.proveedor ? ` · ${t.decision.proveedor}` : ""}
                      </p>
                    )}
                  </div>
                  {puedeDecidir && !editando && (
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" className="min-h-11" variant={estado === "HOY" ? "outline" : "default"} onClick={() => abrir(t, "HOY")}>Hoy</Button>
                      <Button size="sm" className="min-h-11" variant="outline" onClick={() => abrir(t, "APLAZADO")}>Aplazar</Button>
                    </div>
                  )}
                </div>
                {editando && (
                  <form onSubmit={(e) => guardar(t, e)} className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                    {abierto.decision === "APLAZADO" && (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor="pr-fecha">Para cuándo *</Label>
                          <DateField id="pr-fecha" value={fecha} onChange={setFecha} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="pr-motivo">Por qué se aplaza *</Label>
                          <input id="pr-motivo" required minLength={5} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={inputClass} />
                        </div>
                      </>
                    )}
                    <div className="space-y-1">
                      <Label htmlFor="pr-proveedor">Proveedor</Label>
                      <input id="pr-proveedor" list="proveedores-programar" maxLength={120} value={proveedor} onChange={(e) => setProveedor(e.target.value)} className={inputClass} />
                    </div>
                    <div className="flex items-end gap-2">
                      <Button type="submit" className="min-h-11" disabled={ocupado}>
                        {ocupado ? "Guardando..." : abierto.decision === "HOY" ? "Programar hoy" : "Aplazar"}
                      </Button>
                      <Button type="button" variant="ghost" className="min-h-11" disabled={ocupado} onClick={() => setAbierto(null)}>Cancelar</Button>
                    </div>
                    {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
                  </form>
                )}
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
    </div>
  );
}
