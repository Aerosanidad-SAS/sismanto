"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, ChevronDown, Circle, ClipboardX, Clock, ShieldAlert, Truck, type LucideIcon } from "lucide-react";
import type { TableroVehiculos } from "@/app/api/actions/tablero-vehiculos";
import {
  ETIQUETA_APTITUD,
  ETIQUETA_SEVERIDAD,
  formatearDuracion,
  horaCorta,
  type Aptitud,
  type FilaTablero,
  type ServicioEnCurso,
  type ServicioProximo,
} from "@/lib/aptitud-vehiculo";
import { contarFlota, filtrarFlota, FILTROS_FLOTA, iniciales, tonoTarjeta, type FiltroFlota, type TonoTarjeta } from "@/lib/tablero-tarjetas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HelpTrigger } from "@/components/ui/help-trigger";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";

const APTITUD_UI: Record<Aptitud, { tone: StatusTone; icon: LucideIcon }> = {
  NO_APTO: { tone: "danger", icon: Ban },
  NO_APTO_PENDIENTE_AVAL: { tone: "danger", icon: ShieldAlert },
  SIN_PREOPERACIONAL: { tone: "warning", icon: ClipboardX },
  APTO_CON_NOVEDADES: { tone: "warning", icon: AlertTriangle },
  APTO: { tone: "success", icon: CheckCircle2 },
};

const FONDO: Record<TonoTarjeta, string> = {
  alerta: "bg-destructive/5",
  aviso: "bg-warning-soft",
  servicio: "bg-info-soft",
  libre: "bg-success-soft",
};
const BORDE: Record<TonoTarjeta, string> = {
  alerta: "border-destructive/40",
  aviso: "border-warning/50",
  servicio: "border-border",
  libre: "border-border",
};

const ROTULO = "text-xs font-semibold uppercase tracking-wide text-foreground/70";
const noApto = (a: Aptitud) => a === "NO_APTO" || a === "NO_APTO_PENDIENTE_AVAL";

function textoNovedades(f: FilaTablero): string | null {
  const { cantidad, severidadMaxima } = f.novedades;
  if (cantidad === 0) return null;
  const base = `${cantidad} ${cantidad === 1 ? "novedad abierta" : "novedades abiertas"}`;
  return severidadMaxima ? `${base} · severidad ${ETIQUETA_SEVERIDAD[severidadMaxima]}` : base;
}

/** Líneas de explicación bajo el estado de aptitud (el estado ya dice qué es; esto dice por qué). */
function detalleAptitud(f: FilaTablero): string[] {
  const lineas: string[] = [];
  if (f.aptitud === "NO_APTO_PENDIENTE_AVAL") lineas.push(f.motivoSolicitud ? `Solicitud: ${f.motivoSolicitud}` : "Espera el aval de Coordinación o Mantenimiento");
  if (f.aptitud === "SIN_PREOPERACIONAL") lineas.push("Hoy no registra preoperacional");
  const novedades = textoNovedades(f);
  if (novedades) lineas.push(novedades);
  return lineas;
}

const ruta = (origen: string | null, destino: string | null) => [origen, destino].filter(Boolean).join(" → ");

/** Minutos desde un instante ISO, hasta ahora; null si no hay instante. */
function minutosDesde(iso: string | null): number | null {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 60000));
}

/**
 * Franja de «tiempo en estado» de arriba de la tarjeta, con lo que marca la tripulación (no GPS): en qué paso va y hace cuánto,
 * si el servicio asignado ya debió arrancar, o desde cuándo está libre. Cuando exista el GPS (#337–#339) la alimenta él.
 */
function Franja({ f }: { f: FilaTablero }) {
  const { servicioActual, proximo } = f.ocupacion;
  if (noApto(f.aptitud)) return null;
  let tono = "bg-background";
  let titulo: string;
  let detalle: string | null = null;
  if (servicioActual) {
    const hace = minutosDesde(servicioActual.hitoAt);
    titulo = `${servicioActual.estado}${hace !== null ? ` hace ${formatearDuracion(hace)}` : ""}`;
    detalle = servicioActual.minutosEnServicio !== null ? `Lleva ${formatearDuracion(servicioActual.minutosEnServicio)} en servicio` : null;
  } else if (proximo && proximo.minutosDeRetraso !== null) {
    tono = "bg-destructive/5 text-destructive";
    titulo = "Inicio de desplazamiento atrasado";
    detalle = `Debía recoger a las ${horaCorta(proximo.programadoPara)} · +${formatearDuracion(proximo.minutosDeRetraso)}`;
  } else {
    titulo = "Libre";
    detalle = proximo ? `Próximo servicio a las ${horaCorta(proximo.programadoPara)}` : "Sin servicio asignado";
  }
  return (
    <div suppressHydrationWarning className={cn("space-y-0.5 border-b px-4 py-2.5", tono)}>
      <p className="font-semibold leading-snug">{titulo}</p>
      {detalle && <p className="text-xs">{detalle}</p>}
    </div>
  );
}

/** «Dra. Natalia Cano» → «Natalia». */
const nombreDePila = (nombre: string) => nombre.replace(/^(Dr\.|Dra\.)\s*/, "").split(/\s+/)[0] ?? nombre;

/** Tripulación en una fila que se despliega al hacer clic (o al pasar el cursor, por el `title`): deja el espacio al servicio. */
function Tripulacion({ conductores }: { conductores: string[] }) {
  if (conductores.length === 0) {
    return <p className="border-b px-4 py-2.5 text-sm text-muted-foreground">Sin conductor asignado hoy</p>;
  }
  return (
    <details className="group border-b" title={conductores.join(" · ")}>
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2.5 px-4 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="flex">
          {conductores.slice(0, 3).map((c, i) => (
            <span
              key={c}
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[11px] font-semibold",
                i > 0 && "-ml-2"
              )}
            >
              {iniciales(c)}
            </span>
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{conductores.map(nombreDePila).join(", ")}</span>
        <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="space-y-1 px-4 pb-3 text-sm">
        {conductores.map((c) => (
          <li key={c} className="font-medium">
            {c}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Lugar de cada paso: el origen, la parada intermedia o el destino; el inicio de desplazamiento no tiene lugar. */
function lugarDelPaso(campo: string, s: ServicioEnCurso): string | null {
  if (campo.endsWith("_origen")) return s.origen;
  if (campo.endsWith("_intermedia")) return s.intermedio;
  if (campo.endsWith("_destino")) return s.destino;
  return null;
}

/**
 * Recorrido del servicio, con scroll interno y la etapa actual a la vista (con una fila previa asomando). Cada paso hecho lleva la
 * hora en que lo marcó la tripulación: no hay hora planeada por etapa (esa fuente sigue abierta), así que no se inventa.
 */
function Etapas({ s, retrasado }: { s: ServicioEnCurso; retrasado: boolean }) {
  const caja = useRef<HTMLOListElement>(null);
  const actual = s.pasos.findIndex((p) => p.at === null);
  useEffect(() => {
    const fila = caja.current?.querySelector<HTMLElement>("[data-actual]");
    if (caja.current && fila) caja.current.scrollTop = Math.max(0, fila.offsetTop - 50);
  }, [actual]);
  const color = retrasado ? "bg-destructive border-destructive" : "bg-info border-info";
  return (
    <ol
      ref={caja}
      tabIndex={0}
      role="region"
      aria-label="Etapas del servicio"
      className="relative max-h-28 overflow-y-auto rounded-lg border px-2.5 pt-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {s.pasos.map((p, i) => {
        const hecho = p.at !== null;
        const esActual = i === actual;
        const lugar = lugarDelPaso(p.campo, s);
        return (
          <li key={p.campo} data-actual={esActual ? "" : undefined} className="flex gap-2.5">
            <span className="flex w-3.5 shrink-0 flex-col items-center">
              <span
                aria-hidden
                className={cn(
                  "mt-1 block h-3 w-3 rounded-full border-2",
                  hecho || esActual ? color : "border-input bg-card",
                  esActual && (retrasado ? "ring-[3px] ring-destructive/20" : "ring-[3px] ring-info/20")
                )}
              />
              {i < s.pasos.length - 1 && <span aria-hidden className={cn("min-h-4 w-0.5 flex-1", hecho ? (retrasado ? "bg-destructive" : "bg-info") : "bg-border")} />}
            </span>
            <span className="min-w-0 flex-1 pb-2.5">
              <span className={cn("block text-sm", esActual ? "font-bold" : hecho ? "text-muted-foreground" : "font-medium")}>
                {p.hito}
                <span className="sr-only">{hecho ? " (hecho)" : esActual ? " (actual)" : " (pendiente)"}</span>
              </span>
              {lugar && (
                <span className="block truncate text-xs text-muted-foreground" title={lugar}>
                  {lugar}
                </span>
              )}
            </span>
            <span className={cn("text-xs leading-5 tabular-nums", esActual ? "font-bold" : "text-muted-foreground")}>{hecho ? horaCorta(p.at) : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ServicioActual({ fila }: { fila: FilaTablero }) {
  const s = fila.ocupacion.servicioActual;
  if (!s) return null;
  const desvio = s.desvioRecogida;
  const retrasado = desvio !== null && desvio > 0;
  return (
    <div className="space-y-1.5 text-sm">
      <p className={ROTULO}>Servicio actual</p>
      <p className="text-xs text-muted-foreground">
        #{s.id} · {s.tipoServicio}
        {s.cliente ? ` · ${s.cliente}` : ""}
      </p>
      {s.paciente && <p className="font-semibold">{s.paciente}</p>}
      {desvio !== null && (
        <span
          suppressHydrationWarning
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
            retrasado ? "bg-destructive text-destructive-foreground" : "bg-success-soft text-success"
          )}
        >
          {retrasado ? <Clock className="h-3.5 w-3.5" aria-hidden /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
          {retrasado ? "Retraso" : "A tiempo"}: {formatearDuracion(Math.abs(desvio))}
        </span>
      )}
      {s.pasos.length > 0 ? (
        <Etapas s={s} retrasado={retrasado} />
      ) : (
        (s.origen || s.destino) && (
          <p className="line-clamp-2 text-muted-foreground" title={ruta(s.origen, s.destino)}>
            {ruta(s.origen, s.destino)}
          </p>
        )
      )}
      {s.programadoPara && <p className="text-xs text-muted-foreground">Recogida programada {horaCorta(s.programadoPara)}</p>}
      {fila.ocupacion.serviciosEnCurso > 1 && <p className="text-xs text-muted-foreground">+{fila.ocupacion.serviciosEnCurso - 1} más en curso</p>}
    </div>
  );
}

function Disponibilidad({ fila }: { fila: FilaTablero }) {
  if (fila.ocupacion.servicioActual) return null;
  return (
    <div className="space-y-0.5 text-sm">
      <p className={ROTULO}>Disponibilidad</p>
      <p className="font-medium">{noApto(fila.aptitud) ? "No apto para asignar" : "Sin servicio activo"}</p>
    </div>
  );
}

function Proximo({ fila }: { fila: FilaTablero }) {
  const { proximo, servicioActual, resto } = fila.ocupacion;
  const enCola = proximo && !noApto(fila.aptitud) ? 1 + resto.length : 0;
  const lineaCola = (p: ServicioProximo) => (
    <>
      <p className="tabular-nums">
        <span className="font-semibold">{horaCorta(p.programadoPara)}</span> · {p.tipoServicio}
      </p>
      {(p.origen || p.destino) && (
        <p className="line-clamp-2 text-muted-foreground" title={ruta(p.origen, p.destino)}>
          {ruta(p.origen, p.destino)}
        </p>
      )}
    </>
  );
  return (
    <div className="space-y-0.5 text-sm">
      <p className={ROTULO}>{enCola > 1 ? `Cola del día · ${enCola} servicios` : "Próximo servicio"}</p>
      {noApto(fila.aptitud) ? (
        <>
          <p className="font-medium">No disponible</p>
          <p className="text-muted-foreground">Resuelve las novedades para volver a asignar</p>
        </>
      ) : proximo ? (
        <>
          {lineaCola(proximo)}
          {resto[0] && <div className="mt-1.5 space-y-0.5 border-t border-dashed border-input pt-1.5">{lineaCola(resto[0])}</div>}
          {resto.length > 1 && <p className="pt-1 text-xs font-semibold text-primary">+{resto.length - 1} más en cola</p>}
        </>
      ) : (
        <>
          <p className="font-medium">Sin servicios programados</p>
          <p className="text-muted-foreground">{servicioActual ? "Al finalizar queda libre" : "Disponible para asignar"}</p>
        </>
      )}
    </div>
  );
}

/** Botón de la tarjeta: novedades si no está apto, asignar si está libre sin nada, ver el servicio en los demás casos. */
function Accion({ f }: { f: FilaTablero }) {
  const { servicioActual, proximo } = f.ocupacion;
  const servicioId = servicioActual?.id ?? proximo?.id ?? null;
  if (noApto(f.aptitud) || f.novedades.cantidad > 0) {
    return (
      <Button asChild variant="outline" className="w-full">
        <Link href={`/vehiculos/${f.vehicleId}`}>Ver novedades</Link>
      </Button>
    );
  }
  if (servicioId === null) {
    return (
      <Button asChild className="w-full">
        <Link href="/servicios?nuevo=1">Asignar servicio</Link>
      </Button>
    );
  }
  return (
    <Button asChild variant="outline" className="w-full">
      <Link href={`/servicios?numero=${servicioId}`}>Ver servicio</Link>
    </Button>
  );
}

function Tarjeta({ f }: { f: FilaTablero }) {
  const tono = tonoTarjeta(f);
  const aptitud = APTITUD_UI[f.aptitud];
  const detalle = detalleAptitud(f);
  const enServicio = f.ocupacion.estado === "EN_SERVICIO";
  const retraso = f.ocupacion.proximo?.minutosDeRetraso ?? null;
  return (
    <li className={cn("flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm", BORDE[tono])}>
      <div className={cn("space-y-2 border-b px-4 py-3", FONDO[tono])}>
        <Link
          href={`/vehiculos/${f.vehicleId}`}
          style={{ fontFamily: "var(--font-bebas-neue), sans-serif" }}
          className="inline-flex min-h-9 items-center text-[1.75rem] leading-7 tracking-wider underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {f.placa}
        </Link>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge tone={enServicio ? "info" : "success"} icon={enServicio ? Truck : Circle}>
            {enServicio ? "En servicio" : "Libre"}
          </StatusBadge>
          {f.aptitud !== "APTO" && (
            <StatusBadge tone={aptitud.tone} icon={aptitud.icon}>
              {ETIQUETA_APTITUD[f.aptitud]}
            </StatusBadge>
          )}
          {retraso !== null && <StatusBadge tone="danger">+{formatearDuracion(retraso)}</StatusBadge>}
          {f.cierreTurno === "NO_CERRADO" && <StatusBadge tone="danger">Turno no cerrado: falta inventario</StatusBadge>}
          {f.cierreTurno === "CERRADO" && <StatusBadge tone="neutral">Turno cerrado</StatusBadge>}
        </div>
      </div>

      <Franja f={f} />
      {/* Con los dos cierres la tripulación ya entregó: no se muestra como activa. */}
      {f.cierreTurno !== "CERRADO" && <Tripulacion conductores={f.conductores} />}

      <div className="flex-1 space-y-3 px-4 py-3">
        <ServicioActual fila={f} />
        <Disponibilidad fila={f} />
        {detalle.length > 0 && (
          <ul className="space-y-1.5">
            {detalle.map((l) => (
              <li key={l} className="rounded-md bg-warning-soft px-2.5 py-1.5 text-xs font-medium text-warning-foreground">
                {l}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t bg-background px-4 py-3">
        <Proximo fila={f} />
        <Accion f={f} />
      </div>
    </li>
  );
}

/**
 * Flota de hoy en tarjetas (diseño «Sala de control»): estado del vehículo, su tripulación plegable, el servicio que lleva con
 * su avance, el próximo y la acción. Solo lectura y sin temporizador propio: `BarraTablero` refresca la página cada 30 s. El
 * filtro (Todos, En servicio, Libres, Con alertas) vive en el cliente.
 */
export function TableroVehiculosCard({ tablero, puedeProgramar }: { tablero: TableroVehiculos; puedeProgramar: boolean }) {
  const [filtro, setFiltro] = useState<FiltroFlota>("todos");
  const { filas } = tablero;
  const conteo = contarFlota(filas);
  const visibles = filtrarFlota(filas, filtro);
  return (
    <Card>
      <CardHeader className="space-y-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              Flota en operación hoy
              <HelpTrigger text="Los vehículos programados hoy en tu centro. Aptitud: si puede operar según su estado, el preoperacional de hoy, las novedades abiertas y las solicitudes de NO APTO pendientes de aval. Ocupación: en servicio desde que la tripulación marca el inicio de desplazamiento, con su último paso y cuánto lleva. La franja de arriba de cada tarjeta dice en qué paso va o desde cuándo está libre; cuando se conecte el GPS la alimentará él. «Libres» cuenta solo los libres y aptos. Los que necesitan atención van primero." />
            </CardTitle>
            <p className="pt-1 text-sm text-muted-foreground">
              {conteo.todos === 0 ? "Ningún vehículo con conductor asignado." : `${conteo.todos} ${conteo.todos === 1 ? "vehículo" : "vehículos"} con tripulación asignada. Primero los que necesitan tu atención.`}
            </p>
          </div>
          <div role="group" aria-label="Filtrar vehículos" className="flex flex-wrap gap-2">
            {FILTROS_FLOTA.map(({ clave, etiqueta }) => (
              <button
                key={clave}
                type="button"
                aria-pressed={filtro === clave}
                onClick={() => setFiltro(clave)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium",
                  filtro === clave ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card hover:bg-muted"
                )}
              >
                {etiqueta}
                <span
                  className={cn(
                    "min-w-[1.375rem] rounded-full px-1.5 text-center text-xs font-semibold leading-5 tabular-nums",
                    filtro === clave ? "bg-white/20" : "bg-muted"
                  )}
                >
                  {conteo[clave]}
                </span>
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* El tablero se refresca solo: el resumen anuncia los cambios a lectores de pantalla. */}
        <p role="status" aria-live="polite" className="sr-only">
          {conteo.servicio} en servicio, {conteo.libres} libres, {conteo.alertas} con alertas.
        </p>

        {filas.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-muted-foreground">No hay vehículos programados hoy en tu centro.</p>
            {puedeProgramar && (
              <Button asChild>
                {/* Ruta sin parámetros: si se estaba viendo otro día, la programación vuelve a hoy. */}
                <Link href="/regulacion#programacion-diaria">Asignar vehículos</Link>
              </Button>
            )}
          </div>
        ) : visibles.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Ningún vehículo coincide con este filtro.</p>
        ) : (
          <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(17rem,1fr))]">
            {visibles.map((f) => (
              <Tarjeta key={f.vehicleId} f={f} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
