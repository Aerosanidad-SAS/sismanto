"use client";

import { useState } from "react";
import { CatalogCombobox } from "@/components/forms/catalog-combobox";
import { DEPARTAMENTOS_COLOMBIA, MUNICIPIOS_POR_DEPARTAMENTO, resolverCiudad } from "@/lib/colombia-geo";

/**
 * Departamento y ciudad en cascada, solo de la lista DIVIPOLA (sin texto libre: «Antioquia» se escribe de mil formas).
 * La ciudad muestra solo las del departamento elegido y se limpia al cambiarlo. Si el padre no guarda el departamento
 * (`departamento` undefined), se deduce de la ciudad guardada y vive solo en este componente.
 */
export function SelectorMunicipio({
  ciudad,
  departamento,
  onChange,
  idPrefijo,
  compacto,
}: {
  ciudad: string;
  departamento?: string;
  onChange: (ciudad: string, departamento: string) => void;
  idPrefijo: string;
  compacto?: boolean;
}) {
  const [depLocal, setDepLocal] = useState(() => resolverCiudad(ciudad)?.departamento ?? "");
  const dep = departamento ?? depLocal;
  const ciudades = dep ? [...(MUNICIPIOS_POR_DEPARTAMENTO[dep] ?? [])] : [];

  return (
    <div className={compacto ? "flex gap-1" : "grid gap-2 sm:grid-cols-2"}>
      <CatalogCombobox
        id={`${idPrefijo}-departamento`}
        options={[...DEPARTAMENTOS_COLOMBIA]}
        value={dep}
        onChange={(v) => {
          setDepLocal(v);
          onChange("", v);
        }}
        placeholder="Departamento…"
        allowCustom={false}
      />
      <CatalogCombobox
        id={`${idPrefijo}-ciudad`}
        options={ciudades}
        value={ciudad}
        onChange={(v) => onChange(v, dep)}
        placeholder={dep ? "Busca la ciudad…" : "Primero el departamento"}
        allowCustom={false}
        disabled={!dep}
      />
    </div>
  );
}
