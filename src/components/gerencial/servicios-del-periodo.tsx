"use client";

import { useState } from "react";
import { ResumenOperativo } from "@/components/gerencial/resumen-operativo";
import { ServiciosPorCiudadChart } from "@/components/gerencial/gerencial-charts";
import type { EstadisticasPorCiudad, ResumenOperativoConsolidado } from "@/app/api/actions/estadisticas-servicios";

/** Un solo período para el resumen y la gráfica de servicios. */
export function ServiciosDelPeriodo({ resumen, estadisticas, ciudad }: { resumen: ResumenOperativoConsolidado; estadisticas: EstadisticasPorCiudad[]; ciudad: string }) {
  const [periodo, setPeriodo] = useState<{ desde: string; hasta: string } | null>(null);
  return (
    <>
      <ResumenOperativo inicial={resumen} ciudad={ciudad} onPeriodo={setPeriodo} />
      <ServiciosPorCiudadChart inicial={estadisticas} ciudad={ciudad} periodo={periodo} />
    </>
  );
}
