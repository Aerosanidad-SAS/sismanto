"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ResultadoExportacion } from "@/lib/exportar-listado";

/**
 * «Exportar Excel» de un listado: pide las filas a la acción de servidor (que comprueba el rol y deja la bitácora) y
 * escribe el .xlsx en el navegador. Solo se muestra a quien puede exportar (`puedeExportar`).
 */
export function BotonExportarExcel({ exportar }: { exportar: () => Promise<ResultadoExportacion> }) {
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const descargar = async () => {
    setCargando(true);
    setAviso(null);
    try {
      const res = await exportar();
      if ("error" in res) {
        setAviso(res.error);
        return;
      }
      const XLSX = await import("xlsx");
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(res.matriz), res.listado.slice(0, 31));
      const sello = new Date().toLocaleString("sv-SE", { timeZone: "America/Bogota" }).replace(/[: ]/g, "-");
      XLSX.writeFile(libro, `${res.archivo}_${sello}.xlsx`);
      if (res.truncado) {
        setAviso(`Se exportaron solo las primeras ${res.filas.toLocaleString("es-CO")} filas. Aplica filtros para exportar el resto.`);
      }
    } catch {
      setAviso("No se pudo exportar. Intenta de nuevo.");
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" onClick={descargar} disabled={cargando} className="h-8 gap-2 px-3 text-sm">
        <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
        {cargando ? "Exportando…" : "Exportar Excel"}
      </Button>
      {aviso && (
        <p role="status" className="text-sm text-warning-foreground">
          {aviso}
        </p>
      )}
    </div>
  );
}
