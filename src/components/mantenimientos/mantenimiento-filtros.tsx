"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ListFilter, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DateField } from "@/components/forms/date-field";
import { cn, formatDateShort } from "@/lib/utils";
import { urlHistorial, type Filtros } from "@/lib/visitas-mantenimiento";

type Clave = keyof Filtros;

export const COLUMNAS_FILTRABLES = {
  fecha: ["mDesde", "mHasta"],
  vehiculo: ["mPlaca"],
  proveedor: ["mProv"],
  trabajos: ["mTipo", "mCat"],
  factura: ["mFac"],
} satisfies Record<string, Clave[]>;
export type Columna = keyof typeof COLUMNAS_FILTRABLES;

const ETIQUETA: Record<Clave, string> = {
  mPlaca: "Placa", mDesde: "Desde", mHasta: "Hasta", mCat: "Categoría", mTipo: "Tipo", mProv: "Proveedor",
  mFac: "Factura", mSoporte: "Soporte", mEstado: "Estado", mSinFac: "Sin factura",
};

function useIr() {
  const router = useRouter();
  const [cargando, iniciar] = useTransition();
  return { cargando, ir: (f: Filtros) => iniciar(() => router.push(urlHistorial(f))) };
}

/** Formulario de unos campos: aplica con Enter o con el botón, en un solo paso aunque sean dos (rango de fechas). */
function Campos({ filtros, claves, alAplicar }: { filtros: Filtros; claves: Clave[]; alAplicar: () => void }) {
  const [borrador, setBorrador] = useState<Filtros>(filtros);
  const { ir, cargando } = useIr();
  const poner = (k: Clave) => (valor: string) => setBorrador((b) => ({ ...b, [k]: valor }));
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        ir(borrador);
        alAplicar();
      }}
    >
      {claves.map((k) => (
        <div key={k} className="space-y-1">
          <Label htmlFor={`f-${k}`} className="text-xs text-muted-foreground">{ETIQUETA[k]}</Label>
          {k === "mDesde" || k === "mHasta" ? (
            <DateField id={`f-${k}`} value={borrador[k] ?? ""} onChange={poner(k)} />
          ) : k === "mTipo" ? (
            <select id={`f-${k}`} value={borrador[k] ?? ""} onChange={(e) => poner(k)(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Todos</option>
              <option value="PREVENTIVO">Preventivo</option>
              <option value="CORRECTIVO">Correctivo</option>
            </select>
          ) : (
            <Input id={`f-${k}`} value={borrador[k] ?? ""} onChange={(e) => poner(k)(e.target.value)} className="h-9" />
          )}
        </div>
      ))}
      <Button type="submit" size="sm" disabled={cargando} className="w-full">
        {cargando ? "Buscando…" : "Aplicar"}
      </Button>
    </form>
  );
}

/** Encabezado de columna que filtra por sí mismo. */
export function FiltroColumna({ columna, titulo, filtros, className }: { columna: Columna; titulo: string; filtros: Filtros; className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const claves: Clave[] = COLUMNAS_FILTRABLES[columna];
  const activo = claves.some((k) => filtros[k]);
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Filtrar por ${titulo.toLowerCase()}${activo ? " (filtrando)" : ""}`}
          className={cn("inline-flex min-h-8 items-center gap-1 rounded-sm uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", activo && "text-primary", className)}
        >
          {titulo}
          <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-3 normal-case" align="start">
        <Campos filtros={filtros} claves={claves} alAplicar={() => setAbierto(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** En el celular no hay encabezados: los mismos campos van en un solo diálogo. */
export function FiltrosMovil({ filtros }: { filtros: Filtros }) {
  const [abierto, setAbierto] = useState(false);
  const claves = Object.values(COLUMNAS_FILTRABLES).flat() as Clave[];
  const n = claves.filter((k) => filtros[k]).length;
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="md:hidden" onClick={() => setAbierto(true)}>
        <ListFilter className="mr-2 h-4 w-4" aria-hidden="true" />
        Filtros{n > 0 ? ` · ${n}` : ""}
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Filtros</DialogTitle>
          </DialogHeader>
          <Campos filtros={filtros} claves={claves} alAplicar={() => setAbierto(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Lo que está filtrando ahora; cada etiqueta se quita sola. */
export function FiltrosActivos({ filtros }: { filtros: Filtros }) {
  const { ir } = useIr();
  // Estado, soporte y «sin factura» ya se ven como pestaña activa.
  const claves = (Object.values(COLUMNAS_FILTRABLES).flat() as Clave[]).filter((k) => filtros[k]);
  if (!claves.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Filtros activos">
      {claves.map((k) => {
        const valor = k === "mDesde" || k === "mHasta" ? formatDateShort(filtros[k]!) : k === "mTipo" ? filtros[k]!.toLowerCase() : filtros[k];
        return (
          <li key={k}>
            <Button type="button" variant="secondary" size="sm" className="rounded-full" onClick={() => ir({ ...filtros, [k]: "" })} aria-label={`Quitar filtro ${ETIQUETA[k]} ${valor}`}>
              {ETIQUETA[k]}: {valor}
              <X className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
