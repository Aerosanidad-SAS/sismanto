"use client";

import { hoyBogota, sumarDias } from "@/lib/fechas";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { SIN_FILTROS, filtrarEquipos, hayFiltros, valoresDistintos, type FiltrosEquipos } from "@/lib/equipos-filtros";
import { checklistParaEquipo, type CatalogoChecklists } from "@/lib/biomedico-checklist";
import { TIPOS_MANTENIMIENTO_BIOMEDICO } from "@/lib/biomedico-fechas";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateShort } from "@/lib/utils";
import { DateField } from "@/components/forms/date-field";
import { DocumentosEquipo } from "@/components/equipos/documentos-equipo";
import { FotoEquipo } from "@/components/equipos/foto-equipo";
import {
  biomedicalEquipmentSchema,
  biomedicalMaintenanceSchema,
  type BiomedicalEquipmentFormData,
  type BiomedicalMaintenanceFormData,
} from "@/lib/validations";
import {
  crearEquipoBiomedico,
  actualizarEquipoBiomedico,
  crearMantenimientoBiomedico,
  generarHojaVidaPdf,
  getHojaDeVida,
} from "@/app/api/actions/inventario-biomedico";
import { getPlantillasBiomedicas } from "@/app/api/actions/biomedico-plantillas";
import { plantillasDelCampo, type PlantillaTexto } from "@/lib/biomedico-plantillas";
import { SelectorPlantilla } from "@/components/equipos/selector-plantilla";
import { ProveedorDeLista, type ProveedorOpcion } from "@/components/proveedores/proveedor-de-lista";

export interface EquipoRow {
  id: number;
  supplier_id?: number | null;
  placa_equipo: string;
  equipo: string;
  marca: string | null;
  modelo: string | null;
  serie: string | null;
  registro_invima: string | null;
  riesgo: string | null;
  ultimo_mantenimiento: string | null;
  proximo_mantenimiento: string | null;
  ultima_calibracion: string | null;
  proxima_calibracion: string | null;
  vencimiento_parche_adulto: string | null;
  vencimiento_parche_pediatrico: string | null;
  ubicacion_interna: string | null;
  aeropuerto: string | null;
  ciudad: string | null;
  area: string | null;
  imagen_url: string | null;
  descripcion: string | null;
  instrucciones_uso: string | null;
  [key: string]: unknown;
}

export interface MantenimientoBioRow {
  id: number;
  equipment_id: number;
  orden_numero: string | null;
  fecha_mantenimiento: string;
  tipo_mantenimiento: string | null;
  descripcion_falla: string | null;
  obs_apto: boolean;
  obs_averiado: boolean;
  realizo_nombre: string;
  reviso_nombre: string | null;
  observaciones: string | null;
  biomedical_equipment?: { placa_equipo: string; equipo: string } | null;
  [key: string]: unknown;
}

const CAMPOS_EQUIPO: { name: keyof BiomedicalEquipmentFormData; label: string; type?: string }[] = [
  { name: "marca", label: "Marca" },
  { name: "modelo", label: "Modelo" },
  { name: "serie", label: "Serie" },
  { name: "registro_invima", label: "Registro INVIMA" },
  { name: "riesgo", label: "Clasificación de riesgo" },
  { name: "ultimo_mantenimiento", label: "Último mantenimiento", type: "date" },
  { name: "proximo_mantenimiento", label: "Próximo mantenimiento", type: "date" },
  { name: "ultima_calibracion", label: "Última calibración", type: "date" },
  { name: "proxima_calibracion", label: "Próxima calibración", type: "date" },
  { name: "vencimiento_parche_adulto", label: "Vencimiento parche adulto (solo BIOMÉDICA)", type: "date" },
  { name: "vencimiento_parche_pediatrico", label: "Vencimiento parche pediátrico (solo BIOMÉDICA)", type: "date" },
  { name: "frec_mantenimiento", label: "Frecuencia mantenimiento" },
  { name: "frec_calibracion", label: "Frecuencia calibración" },
  { name: "ubicacion_interna", label: "Ubicación interna" },
  { name: "aeropuerto", label: "Aeropuerto" },
  { name: "departamento", label: "Departamento" },
  { name: "ciudad", label: "Ciudad" },
  { name: "adquisicion", label: "Forma de adquisición" },
  { name: "area", label: "Área" },
  { name: "voltaje", label: "Voltaje" },
  { name: "corriente", label: "Corriente" },
  { name: "potencia", label: "Potencia" },
  { name: "frecuencia", label: "Frecuencia" },
  { name: "humedad", label: "Humedad" },
  { name: "dimensiones", label: "Dimensiones" },
  { name: "peso", label: "Peso" },
  { name: "temperatura", label: "Temperatura" },
  { name: "fecha_compra", label: "Fecha de compra", type: "date" },
  { name: "proveedor_contacto", label: "Contacto del proveedor" },
  { name: "operador", label: "Operador" },
];

interface EquiposTablaProps {
  equipos: EquipoRow[];
  puedeEditar: boolean;
  /** Listas de chequeo por tipo de equipo (migración 097); vacío = el mantenimiento se registra sin checklist. */
  checklists?: CatalogoChecklists;
  /** Proveedores de la categoría Biomédica (migración 174). */
  proveedores?: ProveedorOpcion[];
}

export function EquiposTabla({ equipos, puedeEditar, checklists = {}, proveedores = [] }: EquiposTablaProps) {
  const router = useRouter();
  const [filtros, setFiltros] = useState<FiltrosEquipos>(SIN_FILTROS);
  const [dialogEquipo, setDialogEquipo] = useState(false);
  const [dialogMantenimiento, setDialogMantenimiento] = useState(false);
  const [hojaDeVida, setHojaDeVida] = useState<EquipoRow | null>(null);
  const [editando, setEditando] = useState<EquipoRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  // Checklist del mantenimiento que se está registrando: la lista del tipo de equipo y los ítems que «cumplen».
  const [checklistMant, setChecklistMant] = useState<ReturnType<typeof checklistParaEquipo>>(null);
  const [chkCumple, setChkCumple] = useState<Set<string>>(new Set());

  const formEquipo = useForm<BiomedicalEquipmentFormData>({
    resolver: zodResolver(biomedicalEquipmentSchema),
  });
  const formMant = useForm<BiomedicalMaintenanceFormData>({
    resolver: zodResolver(biomedicalMaintenanceSchema),
  });

  // Plantillas de texto del mantenimiento (migración 098): se leen la primera vez que se abre el registro.
  const [plantillas, setPlantillas] = useState<{ plantillas: PlantillaTexto[]; puedeEditar: boolean }>({
    plantillas: [],
    puedeEditar: false,
  });
  const [plantillasCargadas, setPlantillasCargadas] = useState(false);
  useEffect(() => {
    if (!dialogMantenimiento || plantillasCargadas) return;
    setPlantillasCargadas(true);
    getPlantillasBiomedicas().then(setPlantillas);
  }, [dialogMantenimiento, plantillasCargadas]);

  const filtrados = useMemo(() => filtrarEquipos(equipos, filtros), [equipos, filtros]);
  const areas = useMemo(() => valoresDistintos(equipos, (e) => e.area), [equipos]);
  const tiposEquipo = useMemo(() => valoresDistintos(equipos, (e) => e.equipo), [equipos]);
  const aeropuertos = useMemo(() => valoresDistintos(equipos, (e) => e.aeropuerto), [equipos]);
  const cambiar = (parcial: Partial<FiltrosEquipos>) => setFiltros((f) => ({ ...f, ...parcial }));

  // El historial se pide por equipo al abrir su hoja de vida: con una lista global recortada, los equipos con
  // mantenimientos antiguos salían en cero. `equipos` cambia tras guardar (router.refresh), así que se vuelve a pedir.
  const [historial, setHistorial] = useState<{ id: number; filas: MantenimientoBioRow[] | null } | null>(null);
  useEffect(() => {
    if (!hojaDeVida) {
      setHistorial(null);
      return;
    }
    const id = hojaDeVida.id;
    let vigente = true;
    const guardar = (filas: MantenimientoBioRow[] | null) => {
      if (vigente) setHistorial({ id, filas });
    };
    getHojaDeVida(id).then(
      (hoja) => guardar(hoja ? (hoja.mantenimientos as MantenimientoBioRow[]) : null),
      () => guardar(null),
    );
    return () => {
      vigente = false;
    };
  }, [hojaDeVida, equipos]);
  const cargandoHistorial = Boolean(hojaDeVida) && historial?.id !== hojaDeVida?.id;
  const falloHistorial = !cargandoHistorial && historial?.filas === null;
  const historialEquipo = cargandoHistorial ? [] : (historial?.filas ?? []);

  const abrirNuevoEquipo = () => {
    setEditando(null);
    setError(null);
    formEquipo.reset({} as BiomedicalEquipmentFormData);
    setDialogEquipo(true);
  };

  const abrirEdicionEquipo = (e: EquipoRow) => {
    setEditando(e);
    setError(null);
    const valores: Record<string, unknown> = { placa_equipo: e.placa_equipo, equipo: e.equipo };
    for (const campo of CAMPOS_EQUIPO) valores[campo.name] = e[campo.name] ?? "";
    valores.proveedor_nombre = e.proveedor_nombre ?? "";
    valores.supplier_id = e.supplier_id ?? null;
    valores.observaciones = e.observaciones ?? "";
    valores.descripcion = e.descripcion ?? "";
    valores.instrucciones_uso = e.instrucciones_uso ?? "";
    formEquipo.reset(valores as BiomedicalEquipmentFormData);
    setDialogEquipo(true);
  };

  const abrirNuevoMantenimiento = (e: EquipoRow) => {
    setError(null);
    formMant.reset({
      equipment_id: e.id,
      fecha_mantenimiento: hoyBogota(),
      obs_apto: true,
      obs_averiado: false,
      obs_reparacion: false,
      obs_baja: false,
      obs_partes: true,
    } as BiomedicalMaintenanceFormData);
    // Como SISRES: todos los ítems arrancan en «Cumple»; se desmarca lo que no cumple.
    const lista = checklistParaEquipo(e.equipo, checklists);
    setChecklistMant(lista);
    setChkCumple(new Set(lista?.items ?? []));
    setDialogMantenimiento(true);
  };

  const onSubmitEquipo = async (values: BiomedicalEquipmentFormData) => {
    setGuardando(true);
    setError(null);
    const res = editando
      ? await actualizarEquipoBiomedico(editando.id, values)
      : await crearEquipoBiomedico(values);
    setGuardando(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setDialogEquipo(false);
    router.refresh();
  };

  const onSubmitMantenimiento = async (values: BiomedicalMaintenanceFormData) => {
    setGuardando(true);
    setError(null);
    const res = await crearMantenimientoBiomedico(
      values,
      checklistMant ? { todos: checklistMant.items, marcados: Array.from(chkCumple) } : undefined
    );
    setGuardando(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setDialogMantenimiento(false);
    router.refresh();
  };

  const handleDescargarPdf = async (equipmentId: number) => {
    setDescargandoPdf(true);
    const res = await generarHojaVidaPdf(equipmentId);
    setDescargandoPdf(false);
    if ("error" in res && res.error) {
      alert(res.error);
      return;
    }
    if (!("data" in res) || !res.data) return;
    const bytes = Uint8Array.from(atob(res.data), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename ?? "hoja-vida.pdf";
    a.click();
    URL.revokeObjectURL(url);
  };

  const estadoMantenimiento = (e: EquipoRow) => {
    if (!e.proximo_mantenimiento) return <Badge variant="outline">Sin programar</Badge>;
    const hoy = hoyBogota();
    if (e.proximo_mantenimiento < hoy) return <Badge variant="destructive">Vencido</Badge>;
    const en30 = sumarDias(hoyBogota(), 30);
    if (e.proximo_mantenimiento <= en30) return <Badge variant="default">Próximo</Badge>;
    return <Badge variant="success">Al día</Badge>;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="Buscar por placa, equipo, marca, serie, área o ciudad…"
            value={filtros.buscar}
            onChange={(e) => cambiar({ buscar: e.target.value })}
            className="sm:w-72"
          />
          <select
            aria-label="Área"
            value={filtros.area}
            onChange={(e) => cambiar({ area: e.target.value })}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Área: todas</option>
            {areas.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <Input
            list="lista-tipos-equipo"
            placeholder="Tipo de equipo"
            aria-label="Tipo de equipo"
            value={filtros.equipo}
            onChange={(e) => cambiar({ equipo: e.target.value })}
            className="sm:w-48"
          />
          <datalist id="lista-tipos-equipo">
            {tiposEquipo.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <select
            aria-label="Sanidad (aeropuerto)"
            value={filtros.aeropuerto}
            onChange={(e) => cambiar({ aeropuerto: e.target.value })}
            className="h-10 max-w-[14rem] rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Sanidad: todas</option>
            {aeropuertos.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          {hayFiltros(filtros) && (
            <Button type="button" variant="outline" size="sm" onClick={() => setFiltros(SIN_FILTROS)}>
              ✕ Limpiar
            </Button>
          )}
          <span className="text-sm text-muted-foreground">
            {filtrados.length} de {equipos.length}
          </span>
        </div>
        {puedeEditar && <Button onClick={abrirNuevoEquipo}>Nuevo equipo</Button>}
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Placa</TableHead>
              <TableHead>Equipo</TableHead>
              <TableHead>Marca / Modelo</TableHead>
              <TableHead>Ubicación</TableHead>
              <TableHead>Próx. mantenimiento</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtrados.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground">
                  Sin equipos registrados
                </TableCell>
              </TableRow>
            )}
            {filtrados.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="font-medium">{e.placa_equipo}</TableCell>
                <TableCell>{e.equipo}</TableCell>
                <TableCell>{[e.marca, e.modelo].filter(Boolean).join(" / ") || "—"}</TableCell>
                <TableCell>{[e.area, e.ciudad].filter(Boolean).join(" · ") || "—"}</TableCell>
                <TableCell>
                  {e.proximo_mantenimiento ? formatDateShort(e.proximo_mantenimiento) : "—"}
                </TableCell>
                <TableCell>{estadoMantenimiento(e)}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setHojaDeVida(e)}>
                      Hoja de vida
                    </Button>
                    {puedeEditar && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => abrirNuevoMantenimiento(e)}>
                          + Mantenimiento
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => abrirEdicionEquipo(e)}>
                          Editar
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Hoja de vida — ficha + historial */}
      <Dialog open={Boolean(hojaDeVida)} onOpenChange={(open) => !open && setHojaDeVida(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <DialogTitle>
                Hoja de vida — {hojaDeVida?.equipo} ({hojaDeVida?.placa_equipo})
              </DialogTitle>
              <DialogDescription>Ficha técnica e historial de mantenimientos del equipo.</DialogDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={descargandoPdf}
              onClick={() => hojaDeVida && handleDescargarPdf(hojaDeVida.id)}
            >
              {descargandoPdf ? "Generando…" : "Descargar PDF"}
            </Button>
          </DialogHeader>
          {hojaDeVida && (
            <Tabs defaultValue="ficha">
              <TabsList>
                <TabsTrigger value="ficha">Ficha técnica</TabsTrigger>
                <TabsTrigger value="historial">
                  Mantenimientos ({cargandoHistorial ? "…" : falloHistorial ? "?" : historialEquipo.length})
                </TabsTrigger>
                <TabsTrigger value="documentos">Documentos</TabsTrigger>
              </TabsList>
              <TabsContent value="documentos">
                <DocumentosEquipo equipmentId={hojaDeVida.id} />
              </TabsContent>
              <TabsContent value="ficha">
                <FotoEquipo equipmentId={hojaDeVida.id} ruta={hojaDeVida.imagen_url} />
                <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                  {[
                    ["Marca", hojaDeVida.marca],
                    ["Modelo", hojaDeVida.modelo],
                    ["Serie", hojaDeVida.serie],
                    ["Registro INVIMA", hojaDeVida.registro_invima],
                    ["Riesgo", hojaDeVida.riesgo],
                    ["Área", hojaDeVida.area],
                    ["Ubicación interna", hojaDeVida.ubicacion_interna],
                    ["Aeropuerto", hojaDeVida.aeropuerto],
                    ["Ciudad", hojaDeVida.ciudad],
                    ["Último mantenimiento", hojaDeVida.ultimo_mantenimiento],
                    ["Próximo mantenimiento", hojaDeVida.proximo_mantenimiento],
                    ["Última calibración", hojaDeVida.ultima_calibracion],
                    ["Próxima calibración", hojaDeVida.proxima_calibracion],
                    ["Vencimiento parche adulto", hojaDeVida.vencimiento_parche_adulto],
                    ["Vencimiento parche pediátrico", hojaDeVida.vencimiento_parche_pediatrico],
                    ["Voltaje", hojaDeVida.voltaje as string | null],
                    ["Dimensiones", hojaDeVida.dimensiones as string | null],
                    ["Peso", hojaDeVida.peso as string | null],
                    ["Proveedor", hojaDeVida.proveedor_nombre as string | null],
                    ["Operador", hojaDeVida.operador as string | null],
                  ].map(([label, valor]) => (
                    <div key={label as string}>
                      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                      <dd className="text-sm">{(valor as string) || "—"}</dd>
                    </div>
                  ))}
                </dl>
                {(hojaDeVida.descripcion || hojaDeVida.instrucciones_uso) && (
                  <div className="mt-4 space-y-3 border-t pt-4">
                    {hojaDeVida.descripcion && (
                      <div>
                        <dt className="text-xs font-medium text-muted-foreground">Descripción</dt>
                        <dd className="whitespace-pre-wrap text-sm">{hojaDeVida.descripcion}</dd>
                      </div>
                    )}
                    {hojaDeVida.instrucciones_uso && (
                      <div>
                        <dt className="text-xs font-medium text-muted-foreground">Instrucciones de uso</dt>
                        <dd className="whitespace-pre-wrap text-sm">{hojaDeVida.instrucciones_uso}</dd>
                      </div>
                    )}
                  </div>
                )}
              </TabsContent>
              <TabsContent value="historial">
                {cargandoHistorial ? (
                  <p className="py-4 text-center text-sm text-muted-foreground" role="status">
                    Cargando mantenimientos…
                  </p>
                ) : falloHistorial ? (
                  <p className="py-4 text-center text-sm text-destructive" role="alert">
                    No se pudieron cargar los mantenimientos. Cierra la hoja de vida y vuelve a abrirla.
                  </p>
                ) : historialEquipo.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    Sin mantenimientos registrados para este equipo
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Orden</TableHead>
                        <TableHead>Tipo</TableHead>
                        <TableHead>Resultado</TableHead>
                        <TableHead>Realizó</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {historialEquipo.map((m) => (
                        <TableRow key={m.id}>
                          <TableCell>{formatDateShort(m.fecha_mantenimiento)}</TableCell>
                          <TableCell>{m.orden_numero ?? "—"}</TableCell>
                          <TableCell>{m.tipo_mantenimiento ?? "—"}</TableCell>
                          <TableCell>
                            <Badge variant={m.obs_averiado ? "destructive" : m.obs_apto ? "success" : "outline"}>
                              {m.obs_averiado ? "Averiado" : m.obs_apto ? "Apto" : "Revisar"}
                            </Badge>
                          </TableCell>
                          <TableCell>{m.realizo_nombre}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      {/* Alta / edición de equipo */}
      <Dialog open={dialogEquipo} onOpenChange={setDialogEquipo}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editando ? "Editar equipo" : "Nuevo equipo biomédico"}</DialogTitle>
            <DialogDescription>La placa del equipo no puede repetirse en el inventario.</DialogDescription>
          </DialogHeader>
          <form onSubmit={formEquipo.handleSubmit(onSubmitEquipo)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="placa_equipo">Placa del equipo *</Label>
                <Input id="placa_equipo" {...formEquipo.register("placa_equipo")} disabled={Boolean(editando)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="equipo">Nombre del equipo *</Label>
                <Input id="equipo" {...formEquipo.register("equipo")} />
              </div>
              {CAMPOS_EQUIPO.map((campo) => (
                <div key={campo.name} className="space-y-1">
                  <Label htmlFor={campo.name}>{campo.label}</Label>
                  <Input id={campo.name} type={campo.type ?? "text"} {...formEquipo.register(campo.name)} />
                </div>
              ))}
              <div className="space-y-1">
                <Label htmlFor="supplier_id">Proveedor</Label>
                <ProveedorDeLista
                  id="supplier_id"
                  categoria="Biomédica"
                  proveedores={proveedores}
                  supplierId={formEquipo.watch("supplier_id")}
                  textoAnterior={formEquipo.watch("proveedor_nombre") as string | undefined}
                  onChange={(sid, nombre) => {
                    formEquipo.setValue("supplier_id", sid, { shouldDirty: true });
                    formEquipo.setValue("proveedor_nombre", nombre ?? "", { shouldDirty: true });
                  }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="observaciones">Observaciones</Label>
              <Textarea id="observaciones" rows={2} {...formEquipo.register("observaciones")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="descripcion">Descripción</Label>
              <Textarea id="descripcion" rows={2} {...formEquipo.register("descripcion")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="instrucciones_uso">Instrucciones de uso</Label>
              <Textarea id="instrucciones_uso" rows={3} {...formEquipo.register("instrucciones_uso")} />
            </div>

            {(error || Object.values(formEquipo.formState.errors)[0]?.message) && (
              <p className="text-sm text-destructive">
                {error ?? String(Object.values(formEquipo.formState.errors)[0]?.message)}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogEquipo(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={guardando}>
                {guardando ? "Guardando…" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Registro de mantenimiento */}
      <Dialog open={dialogMantenimiento} onOpenChange={setDialogMantenimiento}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Registrar mantenimiento biomédico</DialogTitle>
            <DialogDescription>
              Al guardar, la fecha de último mantenimiento del equipo se actualiza automáticamente.
            </DialogDescription>
          </DialogHeader>
          {/* Documentos del equipo (INVIMA, manuales…): se guardan al subirlos, aparte del mantenimiento. */}
          {dialogMantenimiento && formMant.getValues("equipment_id") ? (
            <DocumentosEquipo equipmentId={formMant.getValues("equipment_id")} />
          ) : null}
          <form onSubmit={formMant.handleSubmit(onSubmitMantenimiento)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="fecha_mantenimiento">Fecha *</Label>
                <DateField
                  id="fecha_mantenimiento"
                  value={formMant.watch("fecha_mantenimiento") ?? ""}
                  onChange={(v) => formMant.setValue("fecha_mantenimiento", v)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="orden_numero">Número de orden</Label>
                <Input id="orden_numero" {...formMant.register("orden_numero")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="tipo_mantenimiento">Tipo</Label>
                <select
                  id="tipo_mantenimiento"
                  {...formMant.register("tipo_mantenimiento")}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Sin especificar</option>
                  {TIPOS_MANTENIMIENTO_BIOMEDICO.map((t) => (
                    <option key={t} value={t}>
                      {t[0] + t.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="codigo_institucional">Código institucional</Label>
                <Input id="codigo_institucional" {...formMant.register("codigo_institucional")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ubicacion">Ubicación</Label>
                <Input id="ubicacion" {...formMant.register("ubicacion")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sanidad">Sanidad</Label>
                <Input id="sanidad" {...formMant.register("sanidad")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="realizo_nombre">Realizó *</Label>
                <Input id="realizo_nombre" {...formMant.register("realizo_nombre")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="realizo_cargo">Cargo de quien realizó</Label>
                <Input id="realizo_cargo" {...formMant.register("realizo_cargo")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reviso_nombre">Revisó</Label>
                <Input id="reviso_nombre" {...formMant.register("reviso_nombre")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reviso_cargo">Cargo de quien revisó</Label>
                <Input id="reviso_cargo" {...formMant.register("reviso_cargo")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="repuesto">Repuesto</Label>
                <Input id="repuesto" {...formMant.register("repuesto")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="referencia_serial">Referencia / serial del repuesto</Label>
                <Input id="referencia_serial" {...formMant.register("referencia_serial")} />
              </div>
            </div>

            {checklistMant && (
              <fieldset className="space-y-2 rounded-md border border-border p-3">
                <legend className="px-1 text-sm font-medium">
                  Lista de chequeo{checklistMant.esGeneral ? " (general)" : ""} — {chkCumple.size} de{" "}
                  {checklistMant.items.length} cumplen
                </legend>
                <p className="text-xs text-muted-foreground">Desmarca los ítems que no cumplen.</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {checklistMant.items.map((item) => (
                    <label key={item} className="flex items-start gap-2 text-sm">
                      <Checkbox
                        className="mt-0.5"
                        checked={chkCumple.has(item)}
                        onCheckedChange={(v) =>
                          setChkCumple((prev) => {
                            const next = new Set(prev);
                            if (v === true) next.add(item);
                            else next.delete(item);
                            return next;
                          })
                        }
                      />
                      {item}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ["obs_apto", "Apto"],
                  ["obs_averiado", "Averiado"],
                  ["obs_reparacion", "Requiere reparación"],
                  ["obs_baja", "Dar de baja"],
                  ["obs_partes", "Partes completas"],
                ] as const
              ).map(([name, label]) => (
                <label key={name} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={Boolean(formMant.watch(name))}
                    onCheckedChange={(v) => formMant.setValue(name, v === true)}
                  />
                  {label}
                </label>
              ))}
            </div>

            {(
              [
                ["descripcion_falla", "descripcion_falla", "Descripción de la falla / actividad realizada"],
                ["observaciones", "observaciones_mant", "Observaciones"],
                ["obs_reparaciones", "obs_reparaciones", "Observaciones de reparación"],
              ] as const
            ).map(([campo, id, etiqueta]) => (
              <div key={campo} className="space-y-1">
                <Label htmlFor={id}>{etiqueta}</Label>
                <SelectorPlantilla
                  plantillas={plantillasDelCampo(plantillas.plantillas, campo)}
                  puedeEditar={plantillas.puedeEditar}
                  valorActual={formMant.watch(campo)}
                  onAplicar={(texto) => formMant.setValue(campo, texto, { shouldDirty: true })}
                />
                <Textarea id={id} rows={2} {...formMant.register(campo)} />
              </div>
            ))}

            {(error || Object.values(formMant.formState.errors)[0]?.message) && (
              <p className="text-sm text-destructive">
                {error ?? String(Object.values(formMant.formState.errors)[0]?.message)}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogMantenimiento(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={guardando}>
                {guardando ? "Guardando…" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
