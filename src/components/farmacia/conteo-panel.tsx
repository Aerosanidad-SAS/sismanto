"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { getItemsParaContar, registrarConteo, type ItemDeLista, type UbicacionConteo } from "@/app/api/actions/farmacia";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import type { Faltante } from "@/lib/farmacia";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" });

export function ConteoPanel({ ubicaciones }: { ubicaciones: UbicacionConteo[] }) {
  const [ubicacionId, setUbicacionId] = useState<number | null>(ubicaciones.length === 1 ? ubicaciones[0].id : null);

  if (ubicaciones.length === 0) {
    return (
      <EmptyState
        icon={PackageCheck}
        title="No tienes inventario a cargo hoy"
        description="Si Regulación te asignó una ambulancia o farmacia te asignó un servicio y no aparece aquí, avísales."
      />
    );
  }

  const actual = ubicaciones.find((u) => u.id === ubicacionId) ?? null;
  return (
    <div className="space-y-4">
      {ubicaciones.length > 1 && (
        <div className="max-w-sm">
          <Label htmlFor="ubicacion">Qué vas a contar</Label>
          <select
            id="ubicacion"
            className="mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={ubicacionId ?? ""}
            onChange={(e) => setUbicacionId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Elige una…</option>
            {ubicaciones.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre}
                {u.retirada ? " (fuera de circulación)" : ""}
                {u.contadaHoyAt ? ` (contada a las ${hora(u.contadaHoyAt)})` : ""}
              </option>
            ))}
          </select>
        </div>
      )}
      {actual && <ConteoForm key={actual.id} ubicacion={actual} />}
    </div>
  );
}

function ConteoForm({ ubicacion }: { ubicacion: UbicacionConteo }) {
  const router = useRouter();
  const [items, setItems] = useState<ItemDeLista[] | null>(null);
  const [cantidades, setCantidades] = useState<Record<number, string>>({});
  const [observacion, setObservacion] = useState("");
  /** Al recibir el turno o al entregarlo (cierre del inventario sin conteo al inicio: va al reporte de la regente). */
  const [momento, setMomento] = useState<"RECIBIR" | "ENTREGAR" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [resultado, setResultado] = useState<Faltante[] | null>(null);

  useEffect(() => {
    getItemsParaContar(ubicacion.id).then((r) => {
      if ("error" in r) setError(r.error);
      else setItems(r);
    });
  }, [ubicacion.id]);

  const grupos = useMemo(() => {
    const m = new Map<string, ItemDeLista[]>();
    for (const it of items ?? []) m.set(it.categoria ?? "Otros", [...(m.get(it.categoria ?? "Otros") ?? []), it]);
    return Array.from(m.entries());
  }, [items]);
  const faltanPorContar = (items ?? []).filter((it) => !/^\d+$/.test(cantidades[it.item_id] ?? "")).length;

  const guardar = async () => {
    if (!items) return;
    if (!momento) {
      setError("Dinos si cuentas al recibir el turno o al entregarlo.");
      return;
    }
    if (faltanPorContar > 0) {
      setError(`Te faltan ${faltanPorContar} ítems por contar. Si no hay, escribe 0.`);
      return;
    }
    setGuardando(true);
    setError(null);
    const r = await registrarConteo({
      ubicacionId: ubicacion.id,
      items: items.map((it) => ({ item_id: it.item_id, cantidad: Number(cantidades[it.item_id]) })),
      observacion: observacion || undefined,
      alCierre: momento === "ENTREGAR",
    });
    setGuardando(false);
    if ("error" in r && r.error) {
      setError(r.error);
      return;
    }
    setResultado("faltantes" in r && r.faltantes ? r.faltantes : []);
    router.refresh();
  };

  if (resultado) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Inventario guardado — {ubicacion.nombre}</CardTitle>
          <CardDescription>
            {resultado.length === 0 ? "Todo está en su mínimo o por encima." : "Farmacia ya recibió el aviso de lo que falta."}
          </CardDescription>
        </CardHeader>
        {resultado.length > 0 && (
          <CardContent>
            <ul className="space-y-1 text-sm">
              {resultado.map((f) => (
                <li key={f.item_id} className="flex flex-wrap items-center gap-2">
                  <span>{f.nombre}</span>
                  <span className="text-muted-foreground">
                    hay {f.cantidad}, mínimo {f.minimo}
                  </span>
                  {f.urgente && <StatusBadge tone="danger">Urgente</StatusBadge>}
                  {f.control && <StatusBadge tone="info">Control</StatusBadge>}
                </li>
              ))}
            </ul>
          </CardContent>
        )}
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {ubicacion.nombre}
          {ubicacion.retirada && <StatusBadge tone="warning">Fuera de circulación: traslada los insumos y registra cero</StatusBadge>}
          {ubicacion.contadaHoyAt && <StatusBadge tone="success">Ya se contó hoy a las {hora(ubicacion.contadaHoyAt)}</StatusBadge>}
        </CardTitle>
        <CardDescription>
          {items ? `${items.length} ítems. ${faltanPorContar === 0 ? "Todos contados." : `Faltan ${faltanPorContar}.`}` : "Cargando la lista…"}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {grupos.map(([categoria, lista]) => (
          <fieldset key={categoria} className="space-y-2">
            <legend className="text-sm font-semibold tracking-wide text-foreground">{categoria}</legend>
            {lista.map((it) => (
              <div key={it.item_id} className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5">
                <label htmlFor={`c-${it.item_id}`} className="flex flex-1 flex-wrap items-center gap-2 text-sm">
                  {it.nombre}
                  {it.propiedades.includes("CONTROL") && <StatusBadge tone="info">Control</StatusBadge>}
                </label>
                <Input
                  id={`c-${it.item_id}`}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  className="h-11 w-20 text-right"
                  value={cantidades[it.item_id] ?? ""}
                  onChange={(e) => setCantidades((p) => ({ ...p, [it.item_id]: e.target.value.replace(/\D/g, "") }))}
                  aria-invalid={error !== null && !/^\d+$/.test(cantidades[it.item_id] ?? "")}
                />
              </div>
            ))}
          </fieldset>
        ))}
        {items && items.length > 0 && (
          <>
            <fieldset>
              <legend className="text-sm font-medium">
                ¿Cuándo cuentas?<span className="text-destructive"> *</span>
              </legend>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                {(
                  [
                    ["RECIBIR", "Al recibir el turno"],
                    ["ENTREGAR", "Al entregar el turno (no conté al recibir)"],
                  ] as const
                ).map(([v, texto]) => (
                  <label key={v} className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 text-sm">
                    <input type="radio" name="conteo-momento" checked={momento === v} onChange={() => setMomento(v)} />
                    {texto}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <Label htmlFor="conteo-obs">Observaciones</Label>
              <Textarea
                id="conteo-obs"
                className="mt-1"
                rows={2}
                maxLength={500}
                value={observacion}
                onChange={(e) => setObservacion(e.target.value)}
                placeholder="Vencimientos cercanos, ampollas rotas, lo que farmacia deba saber…"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button onClick={guardar} disabled={guardando} className="h-11 w-full sm:w-auto">
              {guardando ? "Guardando…" : momento === "ENTREGAR" ? "Cerrar inventario del turno" : "Guardar inventario"}
            </Button>
          </>
        )}
        {error && !items && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
