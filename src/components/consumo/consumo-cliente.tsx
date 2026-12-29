"use client";

import { useState, useTransition } from "react";
import { useRouter, usePathname } from "next/navigation";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChartFigure } from "@/components/charts/chart-figure";
import { describeSeries } from "@/lib/chart-summary";
import { Input } from "@/components/ui/input";
import { DateField } from "@/components/forms/date-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ConsumoVehiculo, RendimientoCombustibleMes } from "@/types";
import { Fuel, MapPin, TrendingUp } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ELECTRIC_VEHICLE_PLACAS } from "@/lib/electric-reference";
import { isReferenceSparkCombustionPlaca } from "@/lib/fleet-reference-plates";
import { formatNumber } from "@/lib/utils";

/** Radix Select no permite SelectItem value=""; usar centinela para “Todos”. */
const SELECT_ALL = "__all__";

interface ConsumoClienteProps {
  metricas: ConsumoVehiculo[];
  metricasReferencia: ConsumoVehiculo[];
  /** Promedio mensual km/gal en el alcance de los filtros (flota, centro o una placa). */
  serieRendimientoMensual: RendimientoCombustibleMes[];
  vehicles: { id: string; placa: string; marca?: string | null }[];
  centros: { id: number; nombre: string }[];
  fechaInicio: string;
  fechaFin: string;
  vehicleIdFiltro?: string;
  centroIdFiltro?: number;
}

function labelAlcanceRendimiento(centroId: string, vehiculoId: string, centros: { id: number; nombre: string }[], vehicles: { id: string; placa: string }[]) {
  if (vehiculoId) {
    const p = vehicles.find((v) => v.id === vehiculoId)?.placa;
    return p ? `Vehículo ${p}` : "Vehículo seleccionado";
  }
  if (centroId) {
    const c = centros.find((x) => String(x.id) === centroId)?.nombre;
    return c ? `Centro: ${c}` : "Centro seleccionado";
  }
  return "Flota completa";
}

export function ConsumoCliente({
  metricas,
  metricasReferencia,
  serieRendimientoMensual,
  vehicles,
  centros,
  fechaInicio: initialFechaInicio,
  fechaFin: initialFechaFin,
  vehicleIdFiltro,
  centroIdFiltro,
}: ConsumoClienteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  const [fechaInicio, setFechaInicio] = useState(initialFechaInicio);
  const [fechaFin, setFechaFin] = useState(initialFechaFin);
  const [vehiculoId, setVehiculoId] = useState(vehicleIdFiltro || "");
  const [centroId, setCentroId] = useState(centroIdFiltro ? String(centroIdFiltro) : "");
  const vehiclesOperativos = vehicles.filter((v) => !isReferenceSparkCombustionPlaca(v.placa));

  const aplicarFiltros = () => {
    const params = new URLSearchParams();
    params.set("inicio", fechaInicio);
    params.set("fin", fechaFin);
    if (vehiculoId) params.set("vehiculo", vehiculoId);
    if (centroId) params.set("centro", centroId);
    startTransition(() => router.push(`${pathname}?${params.toString()}`));
  };

  // Métricas de resumen
  const conConsumo = metricas.filter((m) => m.consumoPromedioKmGal !== null);
  const promedioFlota =
    conConsumo.length > 0
      ? conConsumo.reduce((s, m) => s + (m.consumoPromedioKmGal || 0), 0) / conConsumo.length
      : null;
  const totalKm = metricas.reduce((s, m) => s + m.kmRecorridos, 0);
  const totalGalones = metricas.reduce((s, m) => s + m.totalGalones, 0);

  // Datos para gráficos
  const chartDataKm = metricas
    .filter((m) => m.kmRecorridos > 0)
    .sort((a, b) => b.kmRecorridos - a.kmRecorridos)
    .map((m) => ({ placa: m.placa, km: m.kmRecorridos }));

  const chartDataConsumo = metricas
    .filter((m) => m.consumoPromedioKmGal !== null)
    .sort((a, b) => (b.consumoPromedioKmGal || 0) - (a.consumoPromedioKmGal || 0))
    .slice(0, 40)
    .map((m) => ({ placa: m.placa, "km/gal": Number((m.consumoPromedioKmGal || 0).toFixed(2)) }));

  const chartLineRendimiento = serieRendimientoMensual.map((row) => ({
    mes: row.mes,
    mesLabel: (() => {
      const [y, m] = row.mes.split("-").map(Number);
      return `${String(m).padStart(2, "0")}/${y}`;
    })(),
    "km/gal": row.rendimientoKmGal !== null ? Number(row.rendimientoKmGal.toFixed(2)) : null,
  }));
  const haySerieRendimiento = chartLineRendimiento.some((r) => r["km/gal"] !== null);

  return (
    <div className="space-y-6">
      <div className="rounded-lg border bg-card px-3 py-3 sm:px-4">
        <p className="text-xs font-medium text-muted-foreground mb-2">Filtros (fecha, centro, placa)</p>
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <DateField value={fechaInicio} onChange={setFechaInicio} className="w-[11rem]" inputClassName="h-9" placeholder="dd/mm/aaaa" />
          <DateField value={fechaFin} onChange={setFechaFin} className="w-[11rem]" inputClassName="h-9" placeholder="dd/mm/aaaa" />
          <Select value={vehiculoId || SELECT_ALL} onValueChange={(v) => setVehiculoId(v === SELECT_ALL ? "" : v)}>
            <SelectTrigger className="h-9 w-[min(100%,11rem)] sm:w-[11rem]" aria-label="Vehículo">
              <SelectValue placeholder="Todas las placas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SELECT_ALL}>Todos</SelectItem>
              {vehiclesOperativos.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.placa}
                  {v.marca ? ` (${v.marca})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={centroId || SELECT_ALL} onValueChange={(v) => setCentroId(v === SELECT_ALL ? "" : v)}>
            <SelectTrigger className="h-9 w-[min(100%,13rem)] sm:w-[13rem]" aria-label="Centro">
              <SelectValue placeholder="Centro" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SELECT_ALL}>Todos los centros</SelectItem>
              {centros.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={aplicarFiltros} disabled={isPending} size="sm" className="h-9">
            {isPending ? "…" : "Aplicar"}
          </Button>
        </div>
      </div>

      {/* KPIs de resumen */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium">Km Totales Flota</CardTitle>
            <MapPin className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatNumber(totalKm)} km</div>
            <p className="text-xs text-muted-foreground">{metricas.length} vehículos</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium">Consumo Promedio Flota</CardTitle>
            <Fuel className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {promedioFlota !== null ? `${promedioFlota.toFixed(2)} km/gal` : "Sin datos"}
            </div>
            <p className="text-xs text-muted-foreground">{totalGalones.toFixed(1)} galones totales</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium">Vehículos con Datos</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{conConsumo.length}</div>
            <p className="text-xs text-muted-foreground">con registros de combustible</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-base">Rendimiento en el tiempo (km/gal por mes)</CardTitle>
          <CardDescription>
            Promedio mensual en el período; el alcance sigue los filtros de arriba:{" "}
            <span className="font-medium text-foreground">
              {labelAlcanceRendimiento(centroId, vehiculoId, centros, vehicles)}
            </span>
            . Requiere al menos dos cargas de combustible en el mismo mes por unidad para incluirla en el
            promedio de ese mes.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {!haySerieRendimiento ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No hay suficientes registros de combustible en el período para armar la serie mensual. Amplíe fechas
              o verifique cargas por mes.
            </p>
          ) : (
            <ChartFigure
              label={describeSeries({
                title: "Rendimiento mensual en km por galón",
                rows: chartLineRendimiento,
                labelKey: "mesLabel",
                valueKey: "km/gal",
                format: (v) => `${v.toFixed(2)} km/gal`,
                noun: ["mes", "meses"],
              })}
              columns={[
                { key: "mesLabel", header: "Mes" },
                { key: "km/gal", header: "km/gal (prom.)" },
              ]}
              rows={chartLineRendimiento}
            >
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={chartLineRendimiento} margin={{ left: 4, right: 8 }} accessibilityLayer>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="mesLabel" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} domain={["auto", "auto"]} />
                  <Tooltip
                    formatter={(value) => {
                      const v = typeof value === "number" ? value : Number(value);
                      return v != null && !Number.isNaN(v)
                        ? [`${v} km/gal`, "Promedio"]
                        : ["Sin dato", ""];
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="km/gal"
                    name="km/gal (prom.)"
                    stroke="hsl(var(--chart-1))"
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </ChartFigure>
          )}
        </CardContent>
      </Card>

      {chartDataConsumo.length > 0 && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-base">Rendimiento por galón (km/gal)</CardTitle>
            <CardDescription>
              Flota filtrada (hasta 40 vehículos con cargas suficientes). Usa los mismos filtros de arriba.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <ChartFigure
              label={describeSeries({
                title: "Rendimiento por vehículo en km por galón",
                rows: chartDataConsumo,
                labelKey: "placa",
                valueKey: "km/gal",
                format: (v) => `${v.toFixed(2)} km/gal`,
                noun: ["vehículo", "vehículos"],
                labelPrefix: "placa",
              })}
              columns={[
                { key: "placa", header: "Placa" },
                { key: "km/gal", header: "km/gal" },
              ]}
              rows={chartDataConsumo}
            >
              <ResponsiveContainer width="100%" height={Math.min(720, 120 + chartDataConsumo.length * 18)}>
                <BarChart data={chartDataConsumo} layout="vertical" margin={{ left: 8, right: 16 }} accessibilityLayer>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="placa" width={72} interval={0} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v: number) => [`${v} km/gal`, ""]} />
                  <Bar dataKey="km/gal" fill="hsl(var(--chart-1))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartFigure>
          </CardContent>
        </Card>
      )}

      {/* Tabla */}
      <Card>
        <CardHeader>
          <CardTitle>Detalle por Vehículo</CardTitle>
          <CardDescription>
            Kilometraje recorrido y consumo en el período seleccionado
          </CardDescription>
        </CardHeader>
        <CardContent>
          {metricas.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No hay datos en el período seleccionado. Verifique que existan registros de mantenimiento o combustible.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[140px]">Placa</TableHead>
                  <TableHead>Marca</TableHead>
                  <TableHead className="text-right">Km Recorridos</TableHead>
                  <TableHead className="text-right">Consumo Prom. (km/gal)</TableHead>
                  <TableHead className="text-right">Total Galones</TableHead>
                  <TableHead className="text-right">Cargas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {metricas.map((m) => (
                  <TableRow key={m.vehicleId}>
                    <TableCell className="font-bold">
                      <div className="flex flex-wrap items-center gap-1">
                        <Link href={`/vehiculos/${m.vehicleId}`} className="hover:underline text-primary">
                          {m.placa}
                        </Link>
                        {ELECTRIC_VEHICLE_PLACAS.has(String(m.placa || "").toUpperCase()) ? (
                          <Badge variant="secondary" className="text-[10px] px-1">
                            EV · ver comparativo
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{m.marca || "—"}</TableCell>
                    <TableCell className="text-right">
                      {m.kmRecorridos > 0 ? formatNumber(m.kmRecorridos) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {m.consumoPromedioKmGal !== null
                        ? m.consumoPromedioKmGal.toFixed(2)
                        : (
                          <span className="text-xs text-muted-foreground">Sin datos</span>
                        )}
                    </TableCell>
                    <TableCell className="text-right">
                      {m.totalGalones > 0 ? m.totalGalones.toFixed(1) : "—"}
                    </TableCell>
                    <TableCell className="text-right">{m.cantidadCargas}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {chartDataKm.length > 0 && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-base">Km recorridos por vehículo</CardTitle>
            <CardDescription>
              Eje X: placa · Eje Y: km recorridos en el rango seleccionado.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartFigure
              label={describeSeries({
                title: "Km recorridos por vehículo",
                rows: chartDataKm,
                labelKey: "placa",
                valueKey: "km",
                format: (v) => `${Math.round(v).toLocaleString("es-CO")} km`,
                noun: ["vehículo", "vehículos"],
                labelPrefix: "placa",
              })}
              columns={[
                { key: "placa", header: "Placa" },
                { key: "km", header: "Km recorridos", format: (v) => Number(v).toLocaleString("es-CO") },
              ]}
              rows={chartDataKm}
            >
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={chartDataKm} margin={{ top: 8, right: 12, left: 4, bottom: 64 }} accessibilityLayer>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="placa"
                    tick={{ fontSize: 12 }}
                    angle={-30}
                    textAnchor="end"
                    height={62}
                    interval={0}
                  />
                  <YAxis tickFormatter={(v) => formatNumber(v)} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v: number) => [`${formatNumber(v)} km`, ""]} />
                  <Bar dataKey="km" fill="hsl(var(--chart-1))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartFigure>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Referencia histórica Spark 2021</CardTitle>
          <CardDescription>
            Estas placas no cuentan en la flota operativa. Se muestran solo para comparar ahorro vs eléctricos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {metricasReferencia.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No hay datos de combustible para KOS929, KYV199, KYV219 y KZO779 en el período seleccionado.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[140px]">Placa</TableHead>
                  <TableHead>Marca</TableHead>
                  <TableHead className="text-right">Km Recorridos</TableHead>
                  <TableHead className="text-right">Consumo Prom. (km/gal)</TableHead>
                  <TableHead className="text-right">Total Galones</TableHead>
                  <TableHead className="text-right">Cargas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {metricasReferencia.map((m) => (
                  <TableRow key={m.vehicleId}>
                    <TableCell className="font-bold">{m.placa}</TableCell>
                    <TableCell className="text-muted-foreground">{m.marca || "Chevrolet Spark 2021"}</TableCell>
                    <TableCell className="text-right">
                      {m.kmRecorridos > 0 ? formatNumber(m.kmRecorridos) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {m.consumoPromedioKmGal !== null ? m.consumoPromedioKmGal.toFixed(2) : "Sin datos"}
                    </TableCell>
                    <TableCell className="text-right">
                      {m.totalGalones > 0 ? m.totalGalones.toFixed(1) : "—"}
                    </TableCell>
                    <TableCell className="text-right">{m.cantidadCargas}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
