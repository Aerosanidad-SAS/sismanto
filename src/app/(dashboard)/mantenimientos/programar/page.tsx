import Link from "next/link";
import { listarTrabajosPorProgramar } from "@/app/api/actions/programacion-trabajos";
import { hoyBogota } from "@/lib/fechas";
import { ProgramarLista } from "./programar-lista";

export const metadata = { title: "Trabajos por programar" };

export default async function ProgramarPage() {
  const datos = await listarTrabajosPorProgramar();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Trabajos por programar</h1>
        <p className="mt-2 text-muted-foreground">
          Novedades abiertas y trabajos del plan vencidos o por vencer, del más urgente al menos.
        </p>
        <p className="mt-1 flex gap-4 text-sm">
          <Link href="/novedades" className="text-primary hover:underline">Novedades</Link>
          <Link href="/proximos-mantenimientos" className="text-primary hover:underline">Plan preventivo</Link>
        </p>
      </div>
      {datos.error ? (
        <p role="alert" className="text-sm text-destructive">
          {datos.error} <Link href="/mantenimientos/programar" className="underline">Reintentar</Link>
        </p>
      ) : (
        <ProgramarLista {...datos} hoy={hoyBogota()} />
      )}
    </div>
  );
}
