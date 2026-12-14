"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { marcarPasoServicio, cambiarEtapaServicio, devolverPasoServicio, getDetalleServicioTripulacion } from "@/app/api/actions/servicios-medicos";
import { textoParada } from "@/lib/servicio-detalle";
import { estadoOperativo, pasoADevolver, pasosPorTipo, type CampoPasoServicio } from "@/lib/estado-servicio";
import { porConfirmar } from "@/lib/servicios-confirmacion";
import { errorDeCambioEtapa, MOTIVO_MAX, MOTIVO_MIN } from "@/lib/servicios-etapas";
import { hoyBogota } from "@/lib/fechas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Undo2, MapPin, CheckCircle2, Circle, Clock, Navigation, ChevronDown, ChevronUp, Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import { camposFaltantesParaFinalizar } from "@/lib/servicio-campos-requeridos";

interface ServicioAsignado {
  id: number;
  tipo_servicio: string;
  nombre_completo: string;
  etapa: string;
  ciudad_origen: string | null;
  direccion_origen: string | null;
  ciudad_intermedia?: string | null;
  direccion_intermedia?: string | null;
  ciudad_destino: string | null;
  direccion_destino: string | null;
  /** Cuándo está programado el servicio (instante ISO); puede faltar en servicios sin hora. */
  fecha_hora_programacion?: string | null;
  vehicle_id?: string | null;
  /** Cuándo confirmó Regulación la asignación (#383); null = por confirmar. */
  confirmado_at?: string | null;
  fecha_hora_inicio_desplazamiento: string | null;
  fecha_hora_llegada_origen: string | null;
  fecha_hora_salida_origen: string | null;
  fecha_hora_llegada_destino: string | null;
  fecha_hora_salida_destino: string | null;
  [key: string]: unknown;
}

interface MisServiciosProps {
  servicios: ServicioAsignado[];
  /** El Administrador ve todos los servicios activos (no solo los suyos) y lo que marque queda a su nombre. */
  modoAdmin?: boolean;
  /** Vista del portal OVEM. Fuera de él (y sin `modoAdmin`) quien mira es Médico o Auxiliar y puede marcar FALLIDO. */
  portalOvem?: boolean;
  /** Campos requeridos para finalizar, por tipo de servicio (Configuración → Campos requeridos). */
  requeridos?: Record<string, string[]>;
}

/** Paso pendiente de confirmar: los que abren o cierran una etapa piden un segundo toque. */
interface Confirmacion {
  servicioId: number;
  clave: string;
}

/** Paciente y diagnóstico de un servicio, cargados al abrir su detalle (ver `getDetalleServicioTripulacion`). */
interface DetalleServicio {
  cargando: boolean;
  error?: string;
  datos?: { nombre: string; cedula: string; diagnostico: string; notas: string };
}

const MENSAJE_SIN_CONEXION =
  "No se pudo registrar: revisa tu señal e inténtalo de nuevo. Si el botón sigue disponible, el paso no quedó guardado.";

function horaCorta(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Bogota",
  });
}

const ZONA = "America/Bogota";

/** «Hoy 14:30», «Mañana 08:00» o «13 oct 14:30», en hora de Colombia. Vacío si no hay hora programada. */
function programacionTexto(iso: string | null | undefined, ahora: Date = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dia = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: ZONA });
  const hora = horaCorta(iso);
  const manana = new Date(ahora.getTime() + 24 * 60 * 60 * 1000);
  if (dia(d) === dia(ahora)) return `Hoy ${hora}`;
  if (dia(d) === dia(manana)) return `Mañana ${hora}`;
  const fecha = d.toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: ZONA }).replace(".", "");
  return `${fecha} ${hora}`;
}

/** Enlace de Google Maps con la ruta hacia una parada (abre la app de mapas del teléfono). Null si no hay dirección. */
function urlRuta(direccion: string | null | undefined, ciudad: string | null | undefined): string | null {
  const destino = [direccion, ciudad].filter((x) => x && String(x).trim()).join(", ");
  if (!destino) return null;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destino)}`;
}

function EnlaceRuta({ href, parada }: { href: string | null; parada: string }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Ir: cómo llegar al ${parada}`}
      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-3 text-sm font-medium text-primary"
    >
      <Navigation className="h-4 w-4" aria-hidden="true" />
      Ir
    </a>
  );
}

export function MisServicios({ servicios, modoAdmin = false, portalOvem = false, requeridos = {} }: MisServiciosProps) {
  const router = useRouter();
  const [loadingId, setLoadingId] = useState<number | null>(null);
  /** El error vive pegado a la tarjeta que falló, no arriba de la lista (fuera de pantalla en el celular). */
  const [error, setError] = useState<{ servicioId: number; mensaje: string } | null>(null);
  const [confirmar, setConfirmar] = useState<Confirmacion | null>(null);
  /** Servicio con el detalle abierto (uno a la vez: en el celular dos abiertos empujan los botones fuera de pantalla). */
  const [abierto, setAbierto] = useState<number | null>(null);
  const [detalles, setDetalles] = useState<Record<number, DetalleServicio>>({});

  const alternarDetalle = async (id: number) => {
    if (abierto === id) {
      setAbierto(null);
      return;
    }
    setAbierto(id);
    if (detalles[id]?.datos) return;
    setDetalles((d) => ({ ...d, [id]: { cargando: true } }));
    try {
      const r = await getDetalleServicioTripulacion(id);
      setDetalles((d) => ({ ...d, [id]: "error" in r ? { cargando: false, error: r.error } : { cargando: false, datos: r } }));
    } catch {
      setDetalles((d) => ({ ...d, [id]: { cargando: false, error: MENSAJE_SIN_CONEXION } }));
    }
  };

  const activos = servicios.filter((s) => s.etapa === "PROGRAMADO" || s.etapa === "CURSO");

  /** Ejecuta la acción de servidor; si la red falla (lanza) o el servidor responde error, deja el aviso en la tarjeta. */
  const ejecutar = async (s: ServicioAsignado, accion: () => Promise<{ error?: string; aviso?: string } | undefined>) => {
    setLoadingId(s.id);
    setError(null);
    setConfirmar(null);
    try {
      const result = await accion();
      if (result?.error) setError({ servicioId: s.id, mensaje: result.error });
      else {
        // Guardó, pero no pudo finalizar: el aviso dice qué le falta y quién lo completa.
        if (result?.aviso) setError({ servicioId: s.id, mensaje: result.aviso });
        router.refresh();
      }
    } catch {
      setError({ servicioId: s.id, mensaje: MENSAJE_SIN_CONEXION });
    } finally {
      setLoadingId(null);
    }
  };

  /** Servicio cuyo «volver al paso anterior» está abierto, con el motivo que se está escribiendo. */
  const [devolviendo, setDevolviendo] = useState<{ servicioId: number; motivo: string } | null>(null);

  const devolverPaso = (s: ServicioAsignado, motivo: string) =>
    ejecutar(s, async () => {
      const r = await devolverPasoServicio(s.id, s.etapa, motivo);
      if (!r?.error) setDevolviendo(null);
      return r;
    });

  /** Servicio cuyo «No se pudo atender» está abierto, con el motivo que se está escribiendo. */
  const [fallando, setFallando] = useState<{ servicioId: number; motivo: string } | null>(null);
  const puedeMarcarFallido = !modoAdmin && !portalOvem;

  const marcarFallido = (s: ServicioAsignado, motivo: string) =>
    ejecutar(s, async () => {
      const r = await cambiarEtapaServicio(s.id, s.etapa, "FALLIDO", motivo);
      if (!r?.error) setFallando(null);
      return r;
    });

  const avanzarPaso = (s: ServicioAsignado, campo: CampoPasoServicio, etapaNueva?: string) =>
    ejecutar(s, () => marcarPasoServicio(s.id, s.etapa, campo, etapaNueva));

  const avanzarEtapa = (s: ServicioAsignado, etapaNueva: string) =>
    ejecutar(s, () => cambiarEtapaServicio(s.id, s.etapa, etapaNueva));

  if (activos.length === 0) {
    return (
      <Card>
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">
          {modoAdmin ? (
            "No hay servicios programados ni en curso en este momento."
          ) : (
            // Los servicios llegan por la tripulación del móvil (migración 053): si Regulación no te armó en el móvil, no aparece nada.
            <>
              No tienes servicios asignados. ¿Esperabas uno? Pídele a Regulación que revise la tripulación del móvil de hoy.
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  /**
   * Botón principal de la tarjeta. Los pasos que cambian la etapa del servicio (iniciar o finalizar) piden
   * confirmación en el mismo lugar: la acción de servidor no tiene «deshacer», así que se previene antes.
   */
  const boton = (s: ServicioAsignado, clave: string, texto: string, pideConfirmar: boolean, accion: () => void) => {
    const ocupado = loadingId === s.id;
    const enConfirmacion = confirmar?.servicioId === s.id && confirmar.clave === clave;
    if (pideConfirmar && enConfirmacion) {
      return (
        <div className="space-y-2" role="group" aria-label={`Confirmar: ${texto}`}>
          <p className="text-sm font-medium text-foreground">¿Confirmas «{texto}»? Queda registrada la hora actual.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" className="h-auto py-4 text-base" disabled={ocupado} onClick={accion}>
              {ocupado ? "Guardando..." : "Sí, registrar"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-auto py-4 text-base"
              disabled={ocupado}
              onClick={() => setConfirmar(null)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      );
    }
    return (
      <Button
        className="h-auto w-full py-4 text-lg font-semibold"
        disabled={ocupado}
        onClick={() => (pideConfirmar ? setConfirmar({ servicioId: s.id, clave }) : accion())}
      >
        {ocupado ? "Guardando..." : texto}
      </Button>
    );
  };

  return (
    <div className="space-y-4">
      {modoAdmin && (
        <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
          Ves los servicios programados y en curso de todos los centros. Si marcas un paso aquí, queda en la bitácora a tu
          nombre como Administrador, no a nombre de la tripulación.
        </p>
      )}
      {activos.map((s) => {
        const pasos = pasosPorTipo(s.tipo_servicio);
        const estado = estadoOperativo(s);
        const completados = pasos.filter((p) => s[p.campo]).length;
        const siguientePaso = pasos.find((p) => !s[p.campo]);
        const errorDeEsta = error?.servicioId === s.id ? error.mensaje : null;
        const cuando = programacionTexto(s.fecha_hora_programacion);
        // Médico y auxiliar ven solo lo que les toca a ellos; lo de Regulación u OVEM no es suyo para resolver.
        const faltan = puedeMarcarFallido ? camposFaltantesParaFinalizar(s.tipo_servicio, s, requeridos[s.tipo_servicio] ?? [], "TRIPULACION") : [];

        return (
          <Card key={s.id}>
            <CardHeader className="space-y-3 pb-3">
              {/* Progreso del servicio: solo la etapa actual lleva nombre; las
                  demás son puntos, para que quepa en la pantalla del celular.
                  La lista de hitos de abajo es la que comunica el detalle. */}
              {pasos.length > 0 && (
                <div
                  className="flex items-center gap-1"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={pasos.length}
                  aria-valuenow={completados}
                  aria-label={`Paso ${completados} de ${pasos.length}: ${estado.etiqueta}`}
                >
                  {completados === 0 && (
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                      {estado.etiqueta}
                    </span>
                  )}
                  {pasos.map((p, i) => {
                    const hecho = i < completados;
                    const actual = i === completados - 1;
                    return (
                      <Fragment key={p.campo}>
                        {i > 0 && (
                          <span className={cn("h-0.5 flex-1", hecho ? "bg-primary" : "bg-muted")} />
                        )}
                        {actual ? (
                          <span className="shrink-0 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
                            {p.estado}
                          </span>
                        ) : (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-2.5 w-2.5 shrink-0 rounded-full",
                              hecho ? "bg-primary" : "bg-muted"
                            )}
                          />
                        )}
                      </Fragment>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() => alternarDetalle(s.id)}
                aria-expanded={abierto === s.id}
                aria-controls={`detalle-servicio-${s.id}`}
                className="flex min-h-11 w-full items-start justify-between gap-2 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="min-w-0">
                  <CardTitle className="text-base">{s.tipo_servicio}</CardTitle>
                  {porConfirmar(s, hoyBogota()) && (
                    <span className="mt-1 inline-block rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                      Por confirmar
                    </span>
                  )}
                  {cuando && (
                    <span suppressHydrationWarning className="mt-1 flex items-center gap-1 text-base font-semibold text-foreground">
                      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {cuando}
                    </span>
                  )}
                  <span className="block truncate text-sm text-muted-foreground">{s.nombre_completo}</span>
                  <span className="mt-1 block text-sm font-medium text-primary">
                    {abierto === s.id ? "Ocultar paciente y diagnóstico" : "Ver paciente y diagnóstico"}
                  </span>
                </span>
                {abierto === s.id ? (
                  <ChevronUp className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronDown className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {abierto === s.id && (
                <div id={`detalle-servicio-${s.id}`} className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
                  {detalles[s.id]?.cargando && <p className="text-muted-foreground">Cargando…</p>}
                  {detalles[s.id]?.error && (
                    <p role="alert" className="text-destructive">
                      {detalles[s.id]?.error}
                    </p>
                  )}
                  {detalles[s.id]?.datos && (
                    <dl className="space-y-1 [overflow-wrap:anywhere]">
                      {(
                        [
                          ["Paciente", detalles[s.id]!.datos!.nombre],
                          ["Cédula", detalles[s.id]!.datos!.cedula],
                          ["Diagnóstico", detalles[s.id]!.datos!.diagnostico],
                          ["Notas de ubicación", detalles[s.id]!.datos!.notas],
                        ] as const
                      ).map(([rotulo, valor]) => (
                        <div key={rotulo}>
                          <dt className="inline text-muted-foreground">{rotulo}: </dt>
                          <dd className="inline">{valor || <span className="text-muted-foreground">Sin registrar</span>}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              )}
              {(s.ciudad_origen || s.direccion_origen || s.ciudad_destino || s.direccion_destino) && (
                <div className="space-y-2 text-sm">
                  {(
                    [
                      { rotulo: "Origen", dir: s.direccion_origen, ciudad: s.ciudad_origen },
                      { rotulo: "Punto intermedio", dir: s.direccion_intermedia, ciudad: s.ciudad_intermedia },
                      { rotulo: "Destino", dir: s.direccion_destino, ciudad: s.ciudad_destino },
                    ] as const
                  )
                    .filter((p) => p.dir || p.ciudad)
                    .map((p) => (
                      <div key={p.rotulo} className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2">
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <p className="[overflow-wrap:anywhere]">
                            <span className="text-muted-foreground">{p.rotulo}: </span>
                            {textoParada(p.dir, p.ciudad)}
                            {!p.dir && (
                              <span className="ml-1 rounded bg-warning-soft px-1 text-warning-foreground">sin dirección: pídela a Regulación</span>
                            )}
                          </p>
                        </div>
                        <EnlaceRuta href={urlRuta(p.dir, p.ciudad)} parada={p.rotulo.toLowerCase()} />
                      </div>
                    ))}
                </div>
              )}

              {faltan.length > 0 && (
                <p className="rounded-md border border-warning bg-warning-soft p-3 text-sm text-warning-foreground">
                  <span className="font-semibold">Falta: {faltan.join(", ")}.</span> Sin esto el servicio no se puede finalizar.
                  Complétalo con «Editar servicio» en la lista de servicios.
                </p>
              )}

              {pasos.length > 0 ? (
                <div className="space-y-3">
                  <ul className="space-y-1 text-sm">
                    {pasos.map((p) => {
                      const valor = s[p.campo] as string | null;
                      return (
                        <li
                          key={p.campo}
                          className={cn("flex items-center gap-2", valor ? "text-success" : "text-muted-foreground")}
                        >
                          {valor ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          ) : (
                            <Circle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {p.hito}
                            {valor && ` — ${horaCorta(valor)}`}
                            <span className="sr-only">{valor ? " (hecho)" : " (pendiente)"}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {siguientePaso ? (
                    boton(
                      s,
                      siguientePaso.campo,
                      siguientePaso.accion,
                      Boolean(siguientePaso.etapaDestino),
                      () => avanzarPaso(s, siguientePaso.campo, siguientePaso.etapaDestino)
                    )
                  ) : (
                    <p className="text-sm text-success flex items-center gap-1">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Todos los pasos registrados
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  {s.etapa === "PROGRAMADO" &&
                    boton(s, "iniciar", "Iniciar atención", true, () => avanzarEtapa(s, "CURSO"))}
                  {s.etapa === "CURSO" &&
                    boton(s, "finalizar", "Finalizar atención", true, () => avanzarEtapa(s, "FINALIZADO"))}
                </div>
              )}

              {(() => {
                const atras = pasoADevolver(s);
                if (!atras) return null;
                const abierto = devolviendo?.servicioId === s.id;
                if (!abierto) {
                  return (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto w-full gap-2 py-3 text-muted-foreground"
                      onClick={() => setDevolviendo({ servicioId: s.id, motivo: "" })}
                    >
                      <Undo2 className="h-4 w-4" aria-hidden="true" /> Me equivoqué: volver al paso anterior
                    </Button>
                  );
                }
                const ocupado = loadingId === s.id;
                const motivo = devolviendo?.motivo ?? "";
                return (
                  <div className="space-y-2 rounded-md border p-3" role="group" aria-label="Volver al paso anterior">
                    <p className="text-sm font-medium">
                      {atras.hito ? `Se borra «${atras.hito}»` : "El servicio vuelve a programado"}
                      {atras.hito && atras.etapaNueva ? " y el servicio vuelve a programado" : ""}. Cuéntanos qué pasó:
                    </p>
                    <Textarea
                      value={motivo}
                      onChange={(e) => setDevolviendo({ servicioId: s.id, motivo: e.target.value })}
                      placeholder="Ej: toqué el botón sin querer"
                      rows={2}
                      autoFocus
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        className="h-auto py-3"
                        disabled={ocupado || motivo.trim().length < 5}
                        onClick={() => devolverPaso(s, motivo)}
                      >
                        {ocupado ? "Guardando..." : "Volver atrás"}
                      </Button>
                      <Button type="button" variant="outline" className="h-auto py-3" disabled={ocupado} onClick={() => setDevolviendo(null)}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                );
              })()}

              {puedeMarcarFallido &&
                (() => {
                  if (fallando?.servicioId !== s.id) {
                    return (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-auto w-full gap-2 py-3"
                        disabled={loadingId === s.id}
                        onClick={() => {
                          setConfirmar(null);
                          setFallando({ servicioId: s.id, motivo: "" });
                        }}
                      >
                        <Ban className="h-4 w-4" aria-hidden="true" /> No se pudo atender
                      </Button>
                    );
                  }
                  const ocupado = loadingId === s.id;
                  // Mismas reglas que aplica el servidor (el rol no cambia el límite del motivo).
                  const falta = errorDeCambioEtapa(s.etapa, "FALLIDO", null, fallando.motivo);
                  return (
                    <div className="space-y-2 rounded-md border p-3" role="group" aria-label="No se pudo atender">
                      <label htmlFor={`motivo-fallido-${s.id}`} className="block text-sm font-medium">
                        El servicio quedará como FALLIDO y saldrá de tu lista. Cuéntanos por qué (mínimo {MOTIVO_MIN} caracteres):
                      </label>
                      <Textarea
                        id={`motivo-fallido-${s.id}`}
                        value={fallando.motivo}
                        onChange={(e) => setFallando({ servicioId: s.id, motivo: e.target.value })}
                        placeholder="Ej: no había nadie en la dirección"
                        maxLength={MOTIVO_MAX}
                        rows={2}
                        autoFocus
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="destructive"
                          className="h-auto py-3"
                          disabled={ocupado || falta !== null}
                          onClick={() => marcarFallido(s, fallando.motivo.trim())}
                        >
                          {ocupado ? "Guardando..." : "Marcar fallido"}
                        </Button>
                        <Button type="button" variant="outline" className="h-auto py-3" disabled={ocupado} onClick={() => setFallando(null)}>
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  );
                })()}

              {errorDeEsta && (
                <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                  {errorDeEsta}
                </p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
