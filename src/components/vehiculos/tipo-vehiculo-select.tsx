"use client";

import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ETIQUETA_TIPO_VEHICULO, TIPOS_VEHICULO } from "@/lib/hoja-de-vida";

const SIN_TIPO = "__sin_tipo__";

/** "" = sin tipo. */
export function TipoVehiculoSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <Label htmlFor="tipo_vehiculo">Tipo de vehículo</Label>
      <Select value={value || SIN_TIPO} onValueChange={(v) => onChange(v === SIN_TIPO ? "" : v)}>
        <SelectTrigger id="tipo_vehiculo" className="mt-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SIN_TIPO}>Sin tipo</SelectItem>
          {TIPOS_VEHICULO.map((t) => (
            <SelectItem key={t} value={t}>
              {ETIQUETA_TIPO_VEHICULO[t]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="mt-1 text-xs text-muted-foreground">
        Define el preoperacional. TAB y TAM además crean su inventario de farmacia.
      </p>
    </div>
  );
}
