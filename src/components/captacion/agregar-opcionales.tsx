"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EMERGENCIAS_TIPO, PROCEDIMIENTOS } from "@/lib/captacion";
import { registrarProcedimientosEnCaptacion, type CaptacionRow } from "@/app/api/actions/captacion";

/** Agrega procedimientos o emergencia a una captación que no se puede editar completa: solo suma, nunca quita. */
export function AgregarOpcionales({ captacion }: { captacion: CaptacionRow }) {
  const router = useRouter();
  const [nuevos, setNuevos] = useState<string[]>([]);
  const [emergencia, setEmergencia] = useState(captacion.emergencia_tipo ?? "");
  const [notas, setNotas] = useState(captacion.emergencia_notas ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const disponibles = PROCEDIMIENTOS.filter((p) => !(captacion.procedimientos ?? []).includes(p));

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setListo(false);
    setGuardando(true);
    const r = await registrarProcedimientosEnCaptacion(captacion.id, {
      procedimientos: nuevos,
      emergencia_tipo: emergencia as (typeof EMERGENCIAS_TIPO)[number] | "",
      emergencia_notas: notas,
    });
    setGuardando(false);
    if ("error" in r && r.error) {
      setError(r.error);
      return;
    }
    setNuevos([]);
    setListo(true);
    router.refresh();
  }

  return (
    <form onSubmit={guardar}>
      <Card>
        <CardHeader>
          <CardTitle>Agregar procedimientos o emergencia</CardTitle>
          <CardDescription>Se suman a los que ya tiene la captación.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {disponibles.map((p) => (
              <label key={p} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={nuevos.includes(p)}
                  onChange={(e) => setNuevos(e.target.checked ? [...nuevos, p] : nuevos.filter((x) => x !== p))}
                />
                {p}
              </label>
            ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ao-emergencia">Tipo de emergencia</Label>
            <select
              id="ao-emergencia"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={emergencia}
              onChange={(e) => setEmergencia(e.target.value)}
            >
              {!captacion.emergencia_tipo && <option value="">Ninguna</option>}
              {EMERGENCIAS_TIPO.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          {emergencia && (
            <div className="space-y-1">
              <Label htmlFor="ao-notas">Notas de la emergencia</Label>
              <Textarea id="ao-notas" rows={3} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {listo && (
            <p role="status" className="text-sm text-success">
              Guardado.
            </p>
          )}
          <Button type="submit" disabled={guardando || (nuevos.length === 0 && !emergencia)}>
            {guardando ? "Guardando…" : "Agregar"}
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
