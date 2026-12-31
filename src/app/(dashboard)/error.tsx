"use client";

import { useEffect } from "react";
import { ErrorView } from "@/components/layout/error-view";
import { PageSkeleton } from "@/components/layout/skeletons";
import { destinoDeDigest } from "@/lib/redireccion-digest";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // No es un fallo: la página mandó a otra ruta (src/lib/redirigir.ts). Carga completa, sin pasar por el router.
  const destino = destinoDeDigest(error.digest, typeof window === "undefined" ? "" : window.location.search);
  useEffect(() => {
    if (destino) window.location.replace(destino);
    else console.error(error);
  }, [error, destino]);

  if (destino) return <PageSkeleton label="Cargando la pantalla" />;
  return <ErrorView reset={reset} digest={error.digest} />;
}
