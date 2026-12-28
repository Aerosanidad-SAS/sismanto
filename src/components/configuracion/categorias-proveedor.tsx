"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { guardarCategoriaProveedor } from "@/app/api/actions/proveedores";
import type { CategoriaProveedor } from "@/lib/categorias-proveedor";

/** Solo ADMIN (la RLS de supplier_categories también lo exige). Las categorías no se borran: se desactivan. */
export function CategoriasProveedor({ categorias, conteo }: { categorias: CategoriaProveedor[]; conteo: Map<number, number> }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [editando, setEditando] = useState<{ id: number | null; nombre: string; activo: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const guardar = () =>
    startTransition(async () => {
      if (!editando) return;
      setError(null);
      const r = await guardarCategoriaProveedor(editando.id, { nombre: editando.nombre, activo: editando.activo });
      if (r.error) setError(r.error);
      else {
        setEditando(null);
        router.refresh();
      }
    });

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>Categorías de proveedores</CardTitle>
          <CardDescription>
            Cada proveedor pertenece a una. Biomédica, combustible, costos anuales y mantenimientos solo muestran los de su categoría.
          </CardDescription>
        </div>
        <Button size="sm" variant="outline" disabled={pendiente} onClick={() => { setEditando({ id: null, nombre: "", activo: true }); setError(null); }}>
          Nueva categoría
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {editando && (
          <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
            <div className="min-w-[12rem] flex-1">
              <Label htmlFor="cat-nombre">{editando.id === null ? "Nombre de la categoría nueva" : "Nombre"}</Label>
              <Input id="cat-nombre" className="mt-1" value={editando.nombre} maxLength={80} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            </div>
            <label className="flex min-h-touch items-center gap-2 text-sm">
              <Checkbox checked={editando.activo} onCheckedChange={(v) => setEditando({ ...editando, activo: v === true })} />
              Activa
            </label>
            <Button size="sm" disabled={pendiente} onClick={guardar}>{pendiente ? "Guardando…" : "Guardar"}</Button>
            <Button size="sm" variant="outline" disabled={pendiente} onClick={() => setEditando(null)}>Cancelar</Button>
            {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
          </div>
        )}
        <ul className="divide-y">
          {categorias.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 font-medium">{c.nombre}</span>
              <span className="text-muted-foreground tabular-nums">{conteo.get(c.id) ?? 0} proveedores</span>
              <StatusBadge tone={c.activo ? "success" : "neutral"}>{c.activo ? "Activa" : "Inactiva"}</StatusBadge>
              <Button size="sm" variant="ghost" disabled={pendiente} onClick={() => { setEditando({ id: c.id, nombre: c.nombre, activo: c.activo }); setError(null); }}>
                Editar<span className="sr-only"> {c.nombre}</span>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
