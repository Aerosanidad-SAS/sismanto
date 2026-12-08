import Link from "next/link";

/**
 * Override del ADMIN en los formularios de costos (mantenimiento, facturas): por defecto el selector solo trae la
 * flota en circulación; con este botón el ADMIN incluye los vehículos fuera de circulación (FDC, migración 159).
 * Quien lo renderiza decide que solo lo vea el ADMIN; la acción y la base de datos lo exigen igual.
 */
export function IncluirFdcToggle({ ruta, incluido }: { ruta: string; incluido: boolean }) {
  return (
    <div className="space-y-2">
      <Link
        href={incluido ? ruta : `${ruta}?fdc=1`}
        className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
        prefetch={false}
      >
        {incluido ? "Ocultar vehículos fuera de circulación" : "Incluir vehículos fuera de circulación (solo Admin)"}
      </Link>
      {incluido ? (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm" role="status">
          El selector incluye vehículos vendidos o retirados. Lo que registres sobre uno de ellos queda en la auditoría
          como excepción del Administrador.
        </p>
      ) : null}
    </div>
  );
}
