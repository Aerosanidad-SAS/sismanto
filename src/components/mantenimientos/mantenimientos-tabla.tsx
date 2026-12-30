"use client";

import { Fragment, useState, useRef, useCallback, useId } from "react";
import Link from "next/link";
import { Check, ChevronRight, ChevronsUpDown, Loader2, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { formatDateShort, formatCurrency, cn, formatNumber } from "@/lib/utils";
import { actualizarMantenimientoCampo, urlSoporteMantenimiento } from "@/app/api/actions/mantenimientos";
import { estadoSoporte } from "@/lib/soporte-mantenimiento";
import { EstadoRegistro } from "@/components/mantenimientos/estado-registro";
import { sinFactura, type EstadoAprobacion } from "@/lib/registro-plan";
import { agruparVisitas, type Filtros } from "@/lib/visitas-mantenimiento";
import { FiltroColumna } from "@/components/mantenimientos/mantenimiento-filtros";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MantenimientoRow {
  id_manto: number;
  fecha: string;
  tipo: "PREVENTIVO" | "CORRECTIVO";
  kilometraje_actual: number;
  proveedor: string | null;
  valor: number | null;
  numero_factura: string | null;
  descripcion_trabajo: string | null;
  vehicle_id: string;
  categoria_id: number | null;
  vehicles: { placa: string } | null;
  maintenance_categories: { nombre: string } | null;
  requiere_soporte?: boolean | null;
  soporte_path?: string | null;
  invoice_job_id?: string | null;
  estado_aprobacion?: EstadoAprobacion | null;
  motivo_rechazo?: string | null;
}

interface Category {
  id: number;
  nombre: string;
  grupo_padre: string | null;
}

// ─── Tipo Cell ────────────────────────────────────────────────────────────────

function TipoCell({
  idManto,
  tipo,
  onUpdate,
}: {
  idManto: number;
  tipo: "PREVENTIVO" | "CORRECTIVO";
  onUpdate: (t: "PREVENTIVO" | "CORRECTIVO") => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSelect = useCallback(
    async (next: "PREVENTIVO" | "CORRECTIVO") => {
      if (next === tipo) { setOpen(false); return; }
      setOpen(false);
      setSaving(true);
      onUpdate(next); // optimistic
      const { error } = await actualizarMantenimientoCampo(idManto, { tipo: next });
      if (error) onUpdate(tipo); // revert on error
      setSaving(false);
    },
    [idManto, tipo, onUpdate]
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1 group rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Cambiar tipo de mantenimiento: ${tipo}`}
        >
          <Badge
            variant={tipo === "PREVENTIVO" ? "default" : "secondary"}
            className="cursor-pointer group-hover:opacity-80 transition-opacity"
          >
            {tipo}
          </Badge>
          {saving
            ? <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
            : <ChevronsUpDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
          }
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-40 p-1" align="start">
        {(["PREVENTIVO", "CORRECTIVO"] as const).map((t) => (
          <button
            key={t}
            onClick={() => handleSelect(t)}
            className={cn(
              "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent transition-colors",
              t === tipo && "font-medium"
            )}
          >
            <Check className={cn("h-3 w-3", t === tipo ? "opacity-100" : "opacity-0")} />
            {t}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

// ─── Categoría Cell ───────────────────────────────────────────────────────────

function CategoriaCell({
  idManto,
  categoriaId,
  categoriaNombre,
  categories,
  onUpdate,
}: {
  idManto: number;
  categoriaId: number | null;
  categoriaNombre: string | null;
  categories: Category[];
  onUpdate: (id: number | null, nombre: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSelect = useCallback(
    async (id: number | null, nombre: string | null) => {
      setOpen(false);
      if (id === categoriaId) return;
      setSaving(true);
      onUpdate(id, nombre); // optimistic
      const { error } = await actualizarMantenimientoCampo(idManto, { categoriaId: id });
      if (error) onUpdate(categoriaId, categoriaNombre); // revert
      setSaving(false);
    },
    [idManto, categoriaId, categoriaNombre, onUpdate]
  );

  const gruposCategoria = categories.reduce(
    (acc, c) => {
      const g = c.grupo_padre || "Otros";
      if (!acc[g]) acc[g] = [];
      acc[g].push(c);
      return acc;
    },
    {} as Record<string, Category[]>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1 group text-left rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-w-[160px]"
          aria-label={`Cambiar categoría: ${categoriaNombre || "sin categoría"}`}
        >
          <span className={cn("text-sm truncate", !categoriaNombre && "text-muted-foreground")}>
            {categoriaNombre || "Sin categoría"}
          </span>
          {saving
            ? <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" />
            : <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          }
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Buscar categoría..." />
          <CommandList>
            <CommandEmpty>Sin coincidencias.</CommandEmpty>
            <CommandGroup heading="Sin categoría">
              <CommandItem value="sin-categoria" onSelect={() => handleSelect(null, null)}>
                <Check className={cn("mr-2 h-4 w-4", categoriaId === null ? "opacity-100" : "opacity-0")} />
                N/A
              </CommandItem>
            </CommandGroup>
            {Object.entries(gruposCategoria).map(([grupo, cats]) => (
              <CommandGroup key={grupo} heading={grupo}>
                {cats.map((cat) => (
                  <CommandItem
                    key={cat.id}
                    value={cat.nombre}
                    onSelect={() => handleSelect(cat.id, cat.nombre)}
                  >
                    <Check className={cn("mr-2 h-4 w-4", cat.id === categoriaId ? "opacity-100" : "opacity-0")} />
                    {cat.nombre}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ─── Descripción Cell ─────────────────────────────────────────────────────────

function DescripcionCell({
  idManto,
  placa,
  descripcion,
  onUpdate,
}: {
  idManto: number;
  placa: string | null | undefined;
  descripcion: string | null;
  onUpdate: (d: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(descripcion || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const errorId = useId();
  const label = placa ? `Editar descripción del mantenimiento de ${placa}` : "Editar descripción";

  const startEdit = () => {
    setDraft(descripcion || "");
    setError(null);
    setEditing(true);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const cancel = () => {
    setDraft(descripcion || "");
    setError(null);
    setEditing(false);
  };

  const save = useCallback(async () => {
    if (!editing) return;
    const trimmed = draft.trim();
    if (trimmed === (descripcion || "").trim()) { setEditing(false); return; } // sin cambios
    if (trimmed.length < 3) { setError("Escribe al menos 3 caracteres."); return; }
    setError(null);
    setEditing(false);
    setSaving(true);
    onUpdate(trimmed); // optimistic
    const { error: saveError } = await actualizarMantenimientoCampo(idManto, { descripcionTrabajo: trimmed });
    if (saveError) onUpdate(descripcion || ""); // revert on error
    setSaving(false);
  }, [editing, draft, descripcion, idManto, onUpdate]);

  if (editing) {
    return (
      <div className="min-w-[220px] space-y-2">
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
            if (e.key === "Escape") cancel();
          }}
          rows={3}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring"
        />
        {error && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={save}>
            Guardar
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={cancel}>
            Cancelar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={startEdit}
      aria-label={label}
      className="flex items-start gap-1 text-left rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring w-full"
    >
      <span className={cn(
        "text-sm line-clamp-2 max-w-[240px]",
        !descripcion && "text-muted-foreground italic"
      )}>
        {descripcion || "Sin descripción"}
      </span>
      {saving
        ? <Loader2 className="h-3 w-3 shrink-0 mt-0.5 animate-spin text-muted-foreground" aria-hidden="true" />
        : <Pencil className="h-3.5 w-3.5 shrink-0 mt-0.5 text-muted-foreground" aria-hidden="true" />
      }
    </button>
  );
}

// ─── Main Table ───────────────────────────────────────────────────────────────

/** Soporte del mantenimiento: «Ver soporte» si tiene, «Sin soporte» si es un correctivo registrado sin él, nada si es histórico. */
function SoporteCell({ m }: { m: MantenimientoRow }) {
  const [abriendo, setAbriendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const estado = estadoSoporte(m);
  if (estado === "no_aplica") return <span className="text-muted-foreground">—</span>;
  if (estado === "sin_soporte") return <Badge variant="warning">Sin soporte</Badge>;
  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={abriendo}
        onClick={async () => {
          setAbriendo(true);
          setError(null);
          const r = await urlSoporteMantenimiento(m.id_manto);
          setAbriendo(false);
          if ("url" in r) window.open(r.url, "_blank", "noopener,noreferrer");
          else setError(r.error);
        }}
      >
        {abriendo ? "Abriendo…" : "Ver soporte"}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function MantenimientosTabla({
  mantenimientos: initial,
  categories,
  filtros,
  esAdmin = false,
  planPorRegistro = {},
}: {
  mantenimientos: MantenimientoRow[];
  categories: Category[];
  filtros: Filtros;
  /** Solo ADMIN aprueba o rechaza (migración 175). */
  esAdmin?: boolean;
  /** Cuántos trabajos del plan cubrió cada registro. */
  planPorRegistro?: Record<number, number>;
}) {
  const [rows, setRows] = useState<MantenimientoRow[]>(initial);
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({});

  const updateRow = useCallback((idManto: number, patch: Partial<MantenimientoRow>) => {
    setRows((prev) => prev.map((r) => (r.id_manto === idManto ? { ...r, ...patch } : r)));
  }, []);
  const alternar = (clave: string) => setAbiertas((a) => ({ ...a, [clave]: !a[clave] }));

  const visitas = agruparVisitas(rows);
  const vacio = (
    <div className="py-8 text-center text-sm text-muted-foreground">
      {Object.values(filtros).some(Boolean) ? (
        <>
          <p>Ningún mantenimiento con estos filtros.</p>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link href="/mantenimientos">Quitar filtros</Link>
          </Button>
        </>
      ) : (
        <p>Aún no hay mantenimientos registrados.</p>
      )}
    </div>
  );

  /** Solo se marca lo que falta o falló; lo aprobado y completo no lleva etiqueta. */
  const marcas = (rs: MantenimientoRow[]) => (
    <span className="flex flex-wrap gap-1">
      {rs.some((m) => m.estado_aprobacion === "PENDIENTE") && <StatusBadge tone="warning">Por aprobar</StatusBadge>}
      {rs.some((m) => m.estado_aprobacion === "RECHAZADO") && <StatusBadge tone="danger">Rechazado</StatusBadge>}
      {rs.some((m) => sinFactura(m)) && <StatusBadge tone="neutral">Sin factura</StatusBadge>}
      {rs.some((m) => estadoSoporte(m) === "sin_soporte") && <StatusBadge tone="warning">Sin soporte</StatusBadge>}
    </span>
  );

  const trabajo = (m: MantenimientoRow) => (
    <div className="grid gap-2 py-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto] md:items-start md:gap-4">
      <div className="space-y-1">
        <DescripcionCell idManto={m.id_manto} placa={m.vehicles?.placa} descripcion={m.descripcion_trabajo} onUpdate={(d) => updateRow(m.id_manto, { descripcion_trabajo: d })} />
        <CategoriaCell
          idManto={m.id_manto}
          categoriaId={m.categoria_id}
          categoriaNombre={m.maintenance_categories?.nombre ?? null}
          categories={categories}
          onUpdate={(id, nombre) => updateRow(m.id_manto, { categoria_id: id, maintenance_categories: nombre ? { nombre } : null })}
        />
      </div>
      <TipoCell idManto={m.id_manto} tipo={m.tipo} onUpdate={(t) => updateRow(m.id_manto, { tipo: t })} />
      <EstadoRegistro m={m} esAdmin={esAdmin} enPlan={planPorRegistro[m.id_manto] ?? 0} />
      <div className="space-y-1 md:text-right">
        <p className="font-mono text-sm">{m.valor ? formatCurrency(m.valor) : "Sin valor"}</p>
        {estadoSoporte(m) === "con_soporte" && <SoporteCell m={m} />}
      </div>
    </div>
  );
  const detalle = (rs: MantenimientoRow[]) => <div className="divide-y">{rs.map((m) => <div key={m.id_manto}>{trabajo(m)}</div>)}</div>;
  const cuantos = (n: number) => `${n} ${n === 1 ? "trabajo" : "trabajos"}`;

  return (
    <>
      <ul className="space-y-3 md:hidden">
        {visitas.length === 0 && <li>{vacio}</li>}
        {visitas.map((v) => {
          const m = v.registros[0];
          return (
            <li key={v.clave} className="rounded-lg border bg-card p-3">
              <button type="button" onClick={() => alternar(v.clave)} aria-expanded={!!abiertas[v.clave]} className="w-full space-y-1 text-left">
                <span className="flex items-baseline justify-between gap-2">
                  <span>
                    <span className="font-semibold">{m.vehicles?.placa}</span>{" "}
                    <span className="text-sm text-muted-foreground">{formatDateShort(m.fecha)}</span>
                  </span>
                  <span className="font-mono text-sm font-semibold">{formatCurrency(v.total)}</span>
                </span>
                <span className="block text-sm text-muted-foreground">
                  {[m.proveedor || "Sin proveedor", cuantos(v.registros.length), `${formatNumber(m.kilometraje_actual)} km`, m.numero_factura].filter(Boolean).join(" · ")}
                </span>
                {marcas(v.registros)}
              </button>
              {abiertas[v.clave] && <div className="mt-2 border-t">{detalle(v.registros)}</div>}
            </li>
          );
        })}
      </ul>

      <div className="hidden max-h-[70vh] overflow-auto rounded-md border md:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-muted text-xs uppercase text-muted-foreground">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-1 [&>th]:text-left [&>th]:font-semibold">
              <th><FiltroColumna columna="fecha" titulo="Fecha" filtros={filtros} /></th>
              <th><FiltroColumna columna="vehiculo" titulo="Vehículo" filtros={filtros} /></th>
              <th><FiltroColumna columna="proveedor" titulo="Proveedor" filtros={filtros} /></th>
              <th><FiltroColumna columna="trabajos" titulo="Trabajos" filtros={filtros} /></th>
              <th className="!text-right">Km</th>
              <th><FiltroColumna columna="factura" titulo="Factura" filtros={filtros} /></th>
              <th className="!text-right">Valor</th>
              <th><span className="sr-only">Pendientes</span></th>
            </tr>
          </thead>
          <tbody>
            {visitas.length === 0 && (
              <tr><td colSpan={8}>{vacio}</td></tr>
            )}
            {visitas.map((v) => {
              const m = v.registros[0];
              const abierta = !!abiertas[v.clave];
              return (
                <Fragment key={v.clave}>
                  <tr onClick={() => alternar(v.clave)} className="cursor-pointer border-t hover:bg-muted/50 [&>td]:px-3 [&>td]:py-2">
                    <td className="whitespace-nowrap">
                      <button type="button" aria-expanded={abierta} aria-label={`Trabajos de ${m.vehicles?.placa} del ${formatDateShort(m.fecha)}`} className="inline-flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", abierta && "rotate-90")} aria-hidden="true" />
                        {formatDateShort(m.fecha)}
                      </button>
                    </td>
                    <td className="font-semibold">{m.vehicles?.placa}</td>
                    <td className="max-w-[14rem] truncate">{m.proveedor || "—"}</td>
                    <td className="max-w-[18rem] truncate">{v.registros.length === 1 ? m.descripcion_trabajo || "Sin descripción" : cuantos(v.registros.length)}</td>
                    <td className="text-right font-mono">{formatNumber(m.kilometraje_actual)}</td>
                    <td className="whitespace-nowrap text-muted-foreground">{m.numero_factura || "—"}</td>
                    <td className="text-right font-mono">{formatCurrency(v.total)}</td>
                    <td>{marcas(v.registros)}</td>
                  </tr>
                  {abierta && (
                    <tr className="bg-muted/30">
                      <td colSpan={8} className="px-3 pl-10">{detalle(v.registros)}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
