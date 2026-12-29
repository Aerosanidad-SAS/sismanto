"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NINGUNO = "__ninguno";

export interface ProveedorOpcion {
  id: number;
  nombre: string;
}

/**
 * Proveedor elegido del catálogo (migración 174) en vez de texto libre. Devuelve el id y el nombre: el nombre se sigue
 * guardando en la columna de texto de siempre para que listados e informes viejos no cambien.
 */
export function ProveedorDeLista({
  id,
  proveedores,
  supplierId,
  textoAnterior,
  categoria,
  onChange,
  disabled,
}: {
  id: string;
  proveedores: ProveedorOpcion[];
  supplierId: number | null | undefined;
  /** Lo que estaba escrito antes de la lista; se muestra si no quedó emparejado. */
  textoAnterior?: string | null;
  /** Nombre de la categoría, para el estado vacío. */
  categoria: string;
  onChange: (supplierId: number | null, nombre: string | null) => void;
  disabled?: boolean;
}) {
  const sinEmparejar = !supplierId && textoAnterior?.trim();
  return (
    <div className="space-y-1">
      <Select
        value={supplierId ? String(supplierId) : NINGUNO}
        disabled={disabled || proveedores.length === 0}
        onValueChange={(v) => {
          if (v === NINGUNO) return onChange(null, null);
          const p = proveedores.find((x) => String(x.id) === v);
          onChange(p?.id ?? null, p?.nombre ?? null);
        }}
      >
        <SelectTrigger id={id}>
          <SelectValue placeholder="Elige el proveedor" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NINGUNO}>Sin proveedor</SelectItem>
          {proveedores.map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>
              {p.nombre}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {proveedores.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No hay proveedores activos de «{categoria}». Se crean en Configuración → Proveedores.
        </p>
      )}
      {sinEmparejar && (
        <p className="text-xs text-muted-foreground">
          Estaba escrito «{textoAnterior}». Elígelo de la lista; si no aparece, créalo en Configuración → Proveedores.
        </p>
      )}
    </div>
  );
}
