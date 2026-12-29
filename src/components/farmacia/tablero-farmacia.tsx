import { PackageCheck } from "lucide-react";
import type { FilaTablero } from "@/app/api/actions/farmacia";
import { EmptyState } from "@/components/ui/states";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const TIPO: Record<string, string> = {
  VEHICULO: "Ambulancia",
  MALETIN_MEDICO: "Maletín",
  SERVICIO_AEROPUERTO: "Aeropuerto",
  KIT_AEREO: "Kit aéreo",
  BODEGA: "Bodega",
};

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function TableroFarmacia({ filas }: { filas: FilaTablero[] }) {
  if (filas.length === 0) {
    return <EmptyState icon={PackageCheck} title="Sin ubicaciones de inventario" description="Todavía no hay ambulancias ni servicios con lista de farmacia." />;
  }
  const sinContar = filas.filter((f) => !f.contadoHoy && !f.retirada).length;
  const alCierre = filas.filter((f) => f.alCierreHoy).length;
  const sinCierreInventario = filas.filter((f) => f.cierreSinInventario).length;
  const conFaltantes = filas.filter((f) => f.faltantes > 0).length;
  const conDifControl = filas.filter((f) => f.diferenciasControl > 0).length;

  // Lo que pide acción primero: turno no cerrado, diferencias en control, faltantes, sin contar.
  const orden = [...filas].sort(
    (a, b) =>
      Number(!!b.cierreSinInventario) - Number(!!a.cierreSinInventario) ||
      b.diferenciasControl - a.diferenciasControl || b.faltantes - a.faltantes || Number(a.contadoHoy) - Number(b.contadoHoy) || a.nombre.localeCompare(b.nombre),
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Sin contar hoy" value={sinContar} tone={sinContar ? "warning" : undefined} />
        <StatTile
          label="Turno no cerrado"
          value={sinCierreInventario}
          hint="El OVEM cerró y falta el inventario"
          tone={sinCierreInventario ? "danger" : undefined}
        />
        <StatTile label="Contadas al cierre" value={alCierre} hint="Se omitió al recibir el turno" tone={alCierre ? "warning" : undefined} />
        <StatTile label="Con faltantes" value={conFaltantes} tone={conFaltantes ? "warning" : undefined} />
        <StatTile label="Diferencias en control" value={conDifControl} tone={conDifControl ? "danger" : undefined} />
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Ubicación</TableHead>
            <TableHead>Hoy</TableHead>
            <TableHead>Último conteo</TableHead>
            <TableHead className="text-right">Faltantes</TableHead>
            <TableHead className="text-right">Diferencias</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orden.map((f) => (
            <TableRow key={f.ubicacion_id}>
              <TableCell>
                <div className="font-medium">{f.nombre}</div>
                <div className="text-xs text-muted-foreground">{TIPO[f.tipo] ?? f.tipo}</div>
              </TableCell>
              <TableCell>
                {f.retirada ? (
                  <div className="text-xs text-muted-foreground">
                    <StatusBadge tone="warning">Fuera de circulación</StatusBadge> Traslada sus insumos y registra el conteo en cero.
                  </div>
                ) : !f.contadoHoy ? (
                  <StatusBadge tone="warning">Sin contar</StatusBadge>
                ) : f.alCierreHoy ? (
                  <StatusBadge tone="warning">Al cierre{f.quienContoHoy ? ` · ${f.quienContoHoy}` : ""}</StatusBadge>
                ) : (
                  <StatusBadge tone="success">{f.quienContoHoy ?? "Contada"}</StatusBadge>
                )}
                {f.cierreSinInventario && (
                  <div className="mt-1 text-xs text-muted-foreground">
                    <StatusBadge tone="danger">Turno no cerrado</StatusBadge>{" "}
                    {f.cierreSinInventario.ovem ?? "El OVEM"} cerró el {fechaHora(f.cierreSinInventario.cerradoAt)} sin inventario.
                    {f.cierreSinInventario.debiaContar.length > 0 && ` Debía contar: ${f.cierreSinInventario.debiaContar.join(", ")}.`}
                  </div>
                )}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">{f.ultimoConteoAt ? fechaHora(f.ultimoConteoAt) : "Nunca"}</TableCell>
              <TableCell className="text-right tabular-nums">{f.faltantes || "—"}</TableCell>
              <TableCell className="text-right tabular-nums">
                {f.diferencias || "—"}
                {f.diferenciasControl > 0 && (
                  <StatusBadge tone="danger" className="ml-2">
                    {f.diferenciasControl} control
                  </StatusBadge>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
