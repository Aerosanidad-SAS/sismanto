"use client";

import { Fragment, useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/states";
import { LigarPreventivo } from "@/components/vehiculos/plan-preventivo-acciones";
import {
  diasEstimados,
  paraJuntar,
  porDias,
  preventivosPosteriores,
  restante,
  urgencia,
  type PreventivoPosterior,
  type Urgencia,
} from "@/lib/proximos-mantenimientos";
import {
  aQuery,
  urlRegistrar,
  type FilaTrabajo,
  type FiltrosPlan,
  type PestanaPlan,
  type Resumen,
  type VehiculoTablero,
  type VistaPlan,
} from "@/lib/tablero-plan";
import type { MaintenanceAlert } from "@/types";

const ESTADO: Record<Urgencia | "SIN_REGISTRO", { texto: string; tono: StatusTone }> = {
  VENCIDO: { texto: "Vencido", tono: "danger" },
  URGENTE: { texto: "Urgente", tono: "danger" },
  PROXIMO: { texto: "Próximo", tono: "warning" },
  AL_DIA: { texto: "Al día", tono: "success" },
  SIN_REGISTRO: { texto: "Sin registro", tono: "neutral" },
};

const km = (n: number) => `${n.toLocaleString("es-CO")} km`;

function textoRestante(a: MaintenanceAlert): string {
  const falta = restante(a);
  if (falta == null) return a.km_proximo == null ? "Último registro sin km" : "Sin lectura de km";
  const unidad = porDias(a) ? "días" : "km";
  const n = Math.abs(falta).toLocaleString("es-CO");
  return falta < 0 ? `Pasado por ${n} ${unidad}` : `Faltan ${n} ${unidad}`;
}

/** «≈ 12 días» cuando el ítem va por km y hay promedio de uso. */
function textoEstimado(a: MaintenanceAlert, kmPorDia: number | null | undefined): string {
  if (porDias(a)) return "";
  const d = diasEstimados(a, kmPorDia);
  if (d == null) return "";
  return d < 0 ? ` · ≈ hace ${Math.abs(d)} días` : ` · ≈ ${d} días`;
}

const plazo = (a: MaintenanceAlert, kmPorDia: number | null | undefined) => textoRestante(a) + textoEstimado(a, kmPorDia);

/** Lo que se ve en la fila cerrada: el trabajo más próximo (ya vienen ordenados por tiempo). */
function masUrgente(v: VehiculoTablero): { estado: Urgencia | "SIN_REGISTRO"; texto: string; plazo: string } | null {
  const a = v.items[0];
  if (a) return { estado: urgencia(a), texto: a.descripcion, plazo: plazo(a, v.kmPorDia) };
  if (v.sinRegistro.length)
    return { estado: "SIN_REGISTRO", texto: `${v.sinRegistro.length} trabajos nunca registrados`, plazo: "Sin dato para calcular" };
  return null;
}

// ── Filtros (en la URL) ─────────────────────────────────────────────────────────────────────────────────────────

const TODAS = "__todas__";

function Filtros({ filtros, ciudades }: { filtros: FiltrosPlan; ciudades: string[] }) {
  const router = useRouter();
  const uid = useId();
  const [pendiente, startTransition] = useTransition();
  const [placa, setPlaca] = useState(filtros.placa);
  const [trabajo, setTrabajo] = useState(filtros.trabajo);
  const [ciudad, setCiudad] = useState(filtros.ciudad);

  const ir = (f: FiltrosPlan) => startTransition(() => router.push(`/proximos-mantenimientos${aQuery(f)}`));

  return (
    <form
      className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1.5fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        ir({ ...filtros, placa, trabajo, ciudad });
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${uid}-placa`} className="text-xs text-muted-foreground">Placa</Label>
        <Input id={`${uid}-placa`} value={placa} onChange={(e) => setPlaca(e.target.value)} placeholder="ABC123" className="h-9" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${uid}-trabajo`} className="text-xs text-muted-foreground">Trabajo</Label>
        <Input id={`${uid}-trabajo`} value={trabajo} onChange={(e) => setTrabajo(e.target.value)} placeholder="Aceite, frenos…" className="h-9" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${uid}-ciudad`} className="text-xs text-muted-foreground">Ciudad</Label>
        <Select value={ciudad || TODAS} onValueChange={(v) => setCiudad(v === TODAS ? "" : v)}>
          <SelectTrigger id={`${uid}-ciudad`} className="h-9">
            <SelectValue placeholder="Todas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas</SelectItem>
            {ciudades.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pendiente}>{pendiente ? "Buscando…" : "Aplicar"}</Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pendiente}
          onClick={() => {
            setPlaca("");
            setTrabajo("");
            setCiudad("");
            ir({ ...filtros, placa: "", trabajo: "", ciudad: "" });
          }}
        >
          Limpiar
        </Button>
      </div>
    </form>
  );
}

// ── Trabajos de un vehículo (fila abierta) ──────────────────────────────────────────────────────────────────────

function TrabajosVehiculo({
  v,
  canLog,
  facturas,
}: {
  v: VehiculoTablero;
  canLog: boolean;
  facturas: PreventivoPosterior[] | null;
}) {
  // Preseleccionados: lo que conviene juntar en una parada o, si no hay sugerencia, lo vencido y urgente.
  const sugeridos = paraJuntar(v.items, v.kmPorDia);
  const iniciales = (sugeridos.length ? sugeridos : v.items.filter((a) => ["VENCIDO", "URGENTE"].includes(urgencia(a)))).map(
    (a) => a.plan_item_id
  );
  const [marcados, setMarcados] = useState<number[]>(iniciales);
  const marcar = (id: number, si: boolean) => setMarcados((m) => (si ? [...m, id] : m.filter((x) => x !== id)));

  const casilla = (id: number, etiqueta: string) =>
    canLog ? (
      <Checkbox checked={marcados.includes(id)} onCheckedChange={(si) => marcar(id, si === true)} aria-label={`Seleccionar ${etiqueta}`} />
    ) : null;

  if (v.items.length === 0 && v.sinRegistro.length === 0)
    return <p className="text-sm text-muted-foreground">Este vehículo no tiene trabajos del plan para mostrar.</p>;

  return (
    <div className="space-y-3">
      {sugeridos.length > 0 && (
        <p className="rounded-md border border-info/40 bg-info-soft px-3 py-2 text-sm">
          Los marcados vencen en menos de 15 días entre sí: puedes hacerlos en una sola parada.
        </p>
      )}
      {v.items.length > 0 && (
        <ul className="divide-y">
          {v.items.map((a) => {
            const e = ESTADO[urgencia(a)];
            const candidatos = facturas && urgencia(a) !== "AL_DIA" ? preventivosPosteriores(a, facturas) : [];
            return (
              <li key={a.plan_item_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                {casilla(a.plan_item_id, a.descripcion)}
                <StatusBadge tone={e.tono}>{e.texto}</StatusBadge>
                <span className="min-w-0 flex-1 basis-48">{a.descripcion}</span>
                <span className="tabular-nums text-muted-foreground">
                  {plazo(a, v.kmPorDia)}
                  {a.intervalo_km > 0 && a.km_proximo != null ? ` · a los ${km(a.km_proximo)}` : ""}
                </span>
                {candidatos.length > 0 && <LigarPreventivo vehicleId={a.vehicle_id} planItemId={a.plan_item_id} registros={candidatos} />}
              </li>
            );
          })}
        </ul>
      )}
      {v.sinRegistro.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground">Nunca registrados: el plan no sabe cuándo tocan.</p>
          <ul className="divide-y">
            {v.sinRegistro.map((t) => (
              <li key={t.plan_item_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                {casilla(t.plan_item_id, t.descripcion)}
                <StatusBadge tone="neutral">Sin registro</StatusBadge>
                <span className="min-w-0 flex-1 basis-48">{t.descripcion}</span>
                <span className="text-muted-foreground">
                  {t.intervalo_km > 0 ? `Cada ${km(t.intervalo_km)}` : `Cada ${t.intervalo_dias} días`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canLog &&
          (marcados.length > 0 ? (
            <Button asChild size="sm">
              <Link href={urlRegistrar(v.id, marcados)}>
                <ClipboardCheck className="mr-1 h-4 w-4" aria-hidden="true" />
                Registrar los seleccionados ({marcados.length})
              </Link>
            </Button>
          ) : (
            <Button size="sm" disabled>Marca al menos un trabajo para registrarlo</Button>
          ))}
        <Button asChild size="sm" variant="outline">
          <Link href={`/vehiculos/${v.id}`}>Ver ficha</Link>
        </Button>
        {canLog && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/mantenimientos?mPlaca=${encodeURIComponent(v.placa)}`}>Ver historial</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

function BotonAbrir({ abierto, onClick, controla, etiqueta }: { abierto: boolean; onClick: () => void; controla: string; etiqueta: string }) {
  const Icono = abierto ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={abierto}
      aria-controls={controla}
      aria-label={`${abierto ? "Cerrar" : "Ver"} trabajos de ${etiqueta}`}
      className="inline-flex h-touch w-touch items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icono className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

// ── Vista por vehículo ──────────────────────────────────────────────────────────────────────────────────────────

function PorVehiculo({ vehiculos, canLog, facturas }: { vehiculos: VehiculoTablero[]; canLog: boolean; facturas: PreventivoPosterior[] | null }) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const alternar = (id: string) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return (
    <>
      {/* Escritorio y tableta: tabla con una fila por vehículo. */}
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">Plan preventivo por vehículo</caption>
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-12"><span className="sr-only">Abrir</span></th>
              <th scope="col" className="px-3 py-2">Placa</th>
              <th scope="col" className="px-3 py-2">Ciudad</th>
              <th scope="col" className="px-3 py-2">Lo más urgente</th>
              <th scope="col" className="px-3 py-2">Atraso o plazo</th>
              <th scope="col" className="px-3 py-2 text-right">Vencidos</th>
              <th scope="col" className="px-3 py-2 text-right">Kilometraje</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {vehiculos.map((v) => {
              const m = masUrgente(v);
              const abierto = abiertos.has(v.id);
              const panel = `plan-${v.id}`;
              return (
                <Fragment key={v.id}>
                  <tr className="cursor-pointer hover:bg-muted/30" onClick={() => alternar(v.id)}>
                    <td className="px-1" onClick={(e) => e.stopPropagation()}>
                      <BotonAbrir abierto={abierto} onClick={() => alternar(v.id)} controla={panel} etiqueta={v.placa} />
                    </td>
                    <th scope="row" className="px-3 py-2 text-left font-semibold">{v.placa}</th>
                    <td className="px-3 py-2 text-muted-foreground">{v.centro_operativo ?? "—"}</td>
                    <td className="px-3 py-2">
                      {m ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <StatusBadge tone={ESTADO[m.estado].tono}>{ESTADO[m.estado].texto}</StatusBadge>
                          <span>{m.texto}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Sin plan calculado</span>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">{m?.plazo ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{v.vencidos > 0 ? <span className="font-semibold text-destructive">{v.vencidos}</span> : 0}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{v.km_actual != null ? km(v.km_actual) : "Sin lectura"}</td>
                  </tr>
                  {abierto && (
                    <tr id={panel}>
                      <td colSpan={7} className="bg-muted/20 px-4 py-3">
                        <TrabajosVehiculo v={v} canLog={canLog} facturas={facturas} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Celular: tarjeta compacta por vehículo. */}
      <ul className="space-y-2 md:hidden">
        {vehiculos.map((v) => {
          const m = masUrgente(v);
          const abierto = abiertos.has(v.id);
          const panel = `plan-movil-${v.id}`;
          return (
            <li key={v.id} className="rounded-lg border bg-card p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 font-semibold">
                    {v.placa}
                    <span className="text-xs font-normal text-muted-foreground">
                      {v.centro_operativo ?? "Sin ciudad"} · {v.km_actual != null ? km(v.km_actual) : "Sin lectura de km"}
                    </span>
                  </p>
                  {m ? (
                    <>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                        <StatusBadge tone={ESTADO[m.estado].tono}>{ESTADO[m.estado].texto}</StatusBadge>
                        <span className="[overflow-wrap:anywhere]">{m.texto}</span>
                      </p>
                      <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                        {m.plazo}
                        {v.vencidos > 0 ? ` · ${v.vencidos} vencido${v.vencidos === 1 ? "" : "s"}` : ""}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">Sin plan calculado</p>
                  )}
                </div>
                <BotonAbrir abierto={abierto} onClick={() => alternar(v.id)} controla={panel} etiqueta={v.placa} />
              </div>
              {abierto && (
                <div id={panel} className="mt-3 border-t pt-3">
                  <TrabajosVehiculo v={v} canLog={canLog} facturas={facturas} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ── Vista por trabajo ───────────────────────────────────────────────────────────────────────────────────────────

function PorTrabajo({ trabajos, canLog }: { trabajos: FilaTrabajo[]; canLog: boolean }) {
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const alternar = (id: number) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return (
    <ul className="divide-y rounded-lg border">
      {trabajos.map((t) => {
        const abierto = abiertos.has(t.plan_item_id);
        const panel = `trabajo-${t.plan_item_id}`;
        return (
          <li key={t.plan_item_id} className="px-2 py-1">
            <div className="flex flex-wrap items-center gap-2">
              <BotonAbrir abierto={abierto} onClick={() => alternar(t.plan_item_id)} controla={panel} etiqueta={t.descripcion} />
              <button type="button" onClick={() => alternar(t.plan_item_id)} className="min-w-0 flex-1 basis-48 text-left text-sm font-medium">
                {t.descripcion}
              </button>
              <span className="flex flex-wrap gap-1 text-xs">
                {t.vencidos > 0 && <StatusBadge tone="danger">{t.vencidos} vencidos</StatusBadge>}
                {t.urgentes > 0 && <StatusBadge tone="danger" icon={null}>{t.urgentes} urgentes</StatusBadge>}
                {t.sinRegistro > 0 && <StatusBadge tone="neutral">{t.sinRegistro} sin registro</StatusBadge>}
                <span className="self-center text-muted-foreground">{t.vehiculos.length} vehículos</span>
              </span>
            </div>
            {abierto && (
              <ul id={panel} className="mb-2 ml-2 divide-y border-l pl-3 sm:ml-12">
                {t.vehiculos.map((x) => {
                  const estado = x.alerta ? urgencia(x.alerta) : "SIN_REGISTRO";
                  return (
                    <li key={x.vehicle_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                      <StatusBadge tone={ESTADO[estado].tono}>{ESTADO[estado].texto}</StatusBadge>
                      <Link href={`/vehiculos/${x.vehicle_id}`} className="font-semibold underline-offset-4 hover:underline">{x.placa}</Link>
                      <span className="text-muted-foreground">{x.centro_operativo ?? ""}</span>
                      <span className="flex-1 tabular-nums text-muted-foreground">{x.alerta ? plazo(x.alerta, x.kmPorDia) : "Nunca registrado"}</span>
                      {canLog && (
                        <Button asChild size="sm" variant="outline">
                          <Link href={urlRegistrar(x.vehicle_id, [t.plan_item_id])}>Registrar</Link>
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ── Tablero ─────────────────────────────────────────────────────────────────────────────────────────────────────

export function PlanPreventivoTablero({
  filtros,
  resumen,
  ciudades,
  vehiculos,
  trabajos,
  canLog,
  facturas,
}: {
  filtros: FiltrosPlan;
  resumen: Resumen;
  ciudades: string[];
  vehiculos: VehiculoTablero[];
  trabajos: FilaTrabajo[];
  canLog: boolean;
  /** Preventivos posteriores para «ligar»; null si quien mira no puede registrar. */
  facturas: PreventivoPosterior[] | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const ir = (f: FiltrosPlan) => startTransition(() => router.push(`/proximos-mantenimientos${aQuery(f)}`));
  const hayFiltros = Boolean(filtros.placa || filtros.trabajo || filtros.ciudad);
  const vacio = filtros.vista === "vehiculo" ? vehiculos.length === 0 : trabajos.length === 0;

  return (
    <div className="space-y-4">
      <Filtros filtros={filtros} ciudades={ciudades} />
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <SegmentedControl<PestanaPlan>
          aria-label="Estado"
          value={filtros.pestana}
          onValueChange={(pestana) => ir({ ...filtros, pestana })}
          className="max-w-full overflow-x-auto"
          options={[
            { value: "todos", label: `Todos (${resumen.vehiculos})` },
            { value: "vencidos", label: `Vencidos (${resumen.conVencidos})` },
            { value: "al-dia", label: `Al día (${resumen.alDia})` },
            { value: "sin-registro", label: `Sin registro (${resumen.conSinRegistro})` },
          ]}
        />
        <SegmentedControl<VistaPlan>
          aria-label="Agrupar"
          value={filtros.vista}
          onValueChange={(vista) => ir({ ...filtros, vista })}
          options={[
            { value: "vehiculo", label: "Por vehículo" },
            { value: "trabajo", label: "Por trabajo" },
          ]}
        />
      </div>
      {vacio ? (
        <EmptyState
          title={hayFiltros || filtros.pestana !== "todos" ? "Nada coincide con lo que buscas" : "No hay vehículos con plan"}
          description={
            hayFiltros || filtros.pestana !== "todos"
              ? "Cambia la pestaña o limpia los filtros."
              : "Cuando un vehículo tenga trabajos del plan aparecerá aquí."
          }
        />
      ) : filtros.vista === "vehiculo" ? (
        <PorVehiculo vehiculos={vehiculos} canLog={canLog} facturas={facturas} />
      ) : (
        <PorTrabajo trabajos={trabajos} canLog={canLog} />
      )}
    </div>
  );
}
