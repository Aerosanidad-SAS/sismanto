"use client";

import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { format, parse } from "date-fns";
import { DateField } from "@/components/forms/date-field";
import {
  maintenanceSchema,
  supplierSchema,
  type MaintenanceFormData,
  type MaintenanceFormInput,
  type SupplierFormData,
} from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  crearMantenimiento,
  subirSoporteMantenimiento,
  getUltimoKilometrajeVehiculo,
  getNovedadesAbiertasPorVehiculo,
  getTrabajosPlan,
} from "@/app/api/actions/mantenimientos";
import { TrabajosPlanCasillas } from "@/components/mantenimientos/trabajos-plan-casillas";
import { leerItemsDeUrl } from "@/lib/tablero-plan";
import { exigeKm, marcadosValidos, type TrabajoRegistro } from "@/lib/registro-plan";
import { crearProveedor } from "@/app/api/actions/proveedores";
import { formatCurrency } from "@/lib/utils";
import { SOPORTE_FORMATOS, SOPORTE_TAMANO_MAXIMO } from "@/lib/soporte-mantenimiento";
import type { Vehicle, MaintenanceCategory, Supplier } from "@/types";
import { Plus } from "lucide-react";
import { toast } from "@/components/ui/toaster";

interface MaintenanceFormProps {
  vehicles: Pick<Vehicle, "id" | "placa">[];
  categories: Record<string, MaintenanceCategory[]>;
  proveedores?: Supplier[];
  puedeCrearProveedor?: boolean;
}

export function MaintenanceForm({
  vehicles,
  categories,
  proveedores: initialProveedores = [],
  puedeCrearProveedor = false,
}: MaintenanceFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefillVehicleId = searchParams.get("vehicleId") || undefined;
  const prefillIncidentId = searchParams.get("incidentId");
  // Desde Plan preventivo: «Registrar los seleccionados» llega con ?vehicleId=…&tipo=PREVENTIVO&items=1,2.
  const prefillTipo = searchParams.get("tipo") === "CORRECTIVO" ? "CORRECTIVO" : "PREVENTIVO";
  const prefillItems = leerItemsDeUrl(searchParams.get("items"));
  const [trabajos, setTrabajos] = useState<TrabajoRegistro[] | null>(null);
  const [marcados, setMarcados] = useState<number[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [soporte, setSoporte] = useState<File | null>(null);
  const [errorSoporte, setErrorSoporte] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ultimoKm, setUltimoKm] = useState<number | null>(null);
  const [novedadesAbiertas, setNovedadesAbiertas] = useState<
    Array<{ id: number; descripcion: string; severidad: string }>
  >([]);
  const [proveedores, setProveedores] = useState<Supplier[]>(initialProveedores);
  const [showNuevoProveedor, setShowNuevoProveedor] = useState(false);
  const [nuevoProveedorError, setNuevoProveedorError] = useState<string | null>(null);
  const [creandoProveedor, setCreandoProveedor] = useState(false);

  const {
    register: registerProv,
    handleSubmit: handleSubmitProv,
    reset: resetProv,
    formState: { errors: errorsProv },
  } = useForm<SupplierFormData>({
    resolver: zodResolver(supplierSchema),
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<MaintenanceFormInput, unknown, MaintenanceFormData>({
    resolver: zodResolver(maintenanceSchema),
    defaultValues: {
      fecha: new Date(),
      tipo: prefillTipo,
      tiempoFueraServicioHoras: 0,
      vehicleId: prefillVehicleId,
    },
  });

  const vehicleId = watch("vehicleId");
  const tipo = watch("tipo");
  const supplierId = watch("supplierId");

  const cerrarNuevoProveedor = () => {
    setShowNuevoProveedor(false);
    setNuevoProveedorError(null);
    resetProv();
  };

  const onCrearProveedor = async (data: SupplierFormData) => {
    setCreandoProveedor(true);
    setNuevoProveedorError(null);
    try {
      const result = await crearProveedor(data, { categoriaCodigo: "MANTENIMIENTO_VEHICULOS" });
      if (result.error) {
        setNuevoProveedorError(result.error);
      } else if ((result as any).data) {
        const nuevo = (result as any).data as Supplier;
        setProveedores((prev) => [...prev, nuevo].sort((a, b) => a.nombre.localeCompare(b.nombre)));
        setValue("supplierId", nuevo.id);
        setValue("proveedor", nuevo.nombre);
        cerrarNuevoProveedor();
      }
    } catch {
      setNuevoProveedorError("No se pudo crear el proveedor. Inténtalo de nuevo.");
    } finally {
      setCreandoProveedor(false);
    }
  };

  // Cargar último kilometraje y novedades cuando se selecciona un vehículo
  useEffect(() => {
    if (vehicleId) {
      getUltimoKilometrajeVehiculo(vehicleId).then(setUltimoKm);
      setTrabajos(null);
      getTrabajosPlan(vehicleId)
        .then((t) => {
          setTrabajos(t);
          // Las casillas de la URL solo valen para el vehículo con el que se llegó.
          setMarcados(vehicleId === prefillVehicleId ? marcadosValidos(t, prefillItems) : []);
        })
        .catch(() => setTrabajos([]));
      getNovedadesAbiertasPorVehiculo(vehicleId).then((novedades) => {
        setNovedadesAbiertas(novedades);
        // Viene desde "Cerrar novedad" en /novedades: preseleccionar esa novedad
        if (prefillIncidentId && novedades.some((n) => String(n.id) === prefillIncidentId)) {
          setValue("incidentId", Number(prefillIncidentId));
        }
      });
    } else {
      setUltimoKm(null);
      setNovedadesAbiertas([]);
      setTrabajos(null);
      setMarcados([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId]);

  const onSubmit = async (data: MaintenanceFormData) => {
    setIsSubmitting(true);
    setError(null);

    try {
      let soportePath: string | undefined;
      if (soporte) {
        const fd = new FormData();
        fd.append("soporte", soporte);
        const subida = await subirSoporteMantenimiento(fd);
        if ("error" in subida) {
          setError(subida.error);
          return;
        }
        soportePath = subida.path;
      }
      const result = await crearMantenimiento({ ...data, soportePath, planItemIds: marcados });
      if (result.error) {
        setError(result.error);
      } else {
        const n = marcados.length;
        toast({
          title: "Registro guardado",
          description: n ? `${n} ${n === 1 ? "trabajo" : "trabajos"} del plan al día.` : undefined,
          tone: "success",
        });
        router.push("/mantenimientos");
        router.refresh();
      }
    } catch (err) {
      setError("No se pudo guardar el mantenimiento. Inténtalo de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Aplanar categorías para el select
  const categoriasLista = Object.values(categories).flat();

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {/* Vehículo */}
        <div>
          <Label htmlFor="vehicleId">Vehículo *</Label>
          <Select
            value={vehicleId || ""}
            onValueChange={(value) => setValue("vehicleId", value)}
          >
            <SelectTrigger className="mt-1">
              <SelectValue placeholder="Elige un vehículo" />
            </SelectTrigger>
            <SelectContent>
              {vehicles.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.placa}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.vehicleId && (
            <p className="text-sm text-red-600 mt-1">
              {errors.vehicleId.message}
            </p>
          )}
          {ultimoKm !== null && (
            <p className="text-sm text-muted-foreground mt-1">
              Último kilometraje registrado: {ultimoKm.toLocaleString("es-CO")} km
            </p>
          )}
        </div>

        {/* Fecha */}
        <div>
          <Label htmlFor="fecha">Fecha *</Label>
          <DateField
            id="fecha"
            value={watch("fecha") ? format(watch("fecha"), "yyyy-MM-dd") : ""}
            onChange={(v) => setValue("fecha", v ? parse(v, "yyyy-MM-dd", new Date()) : (undefined as unknown as Date))}
            max={format(new Date(), "yyyy-MM-dd")}
          />
          {errors.fecha && (
            <p className="text-sm text-red-600 mt-1">
              {errors.fecha.message}
            </p>
          )}
        </div>

        {/* Kilometraje */}
        <div>
          <Label htmlFor="kilometrajeActual">Kilometraje Actual *</Label>
          <Input
            id="kilometrajeActual"
            type="number"
            {...register("kilometrajeActual", {
              valueAsNumber: true,
            })}
            className="mt-1"
            placeholder="0"
          />
          {errors.kilometrajeActual && (
            <p className="text-sm text-red-600 mt-1">
              {errors.kilometrajeActual.message}
            </p>
          )}
        </div>

        {/* Tipo */}
        <div>
          <Label>Tipo de Mantenimiento *</Label>
          <RadioGroup
            value={tipo}
            onValueChange={(value) =>
              setValue("tipo", value as "PREVENTIVO" | "CORRECTIVO")
            }
            className="mt-2"
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="PREVENTIVO" id="preventivo" />
              <Label htmlFor="preventivo" className="font-normal cursor-pointer">
                Preventivo
              </Label>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="CORRECTIVO" id="correctivo" />
              <Label htmlFor="correctivo" className="font-normal cursor-pointer">
                Correctivo
              </Label>
            </div>
          </RadioGroup>
          {errors.tipo && (
            <p className="text-sm text-red-600 mt-1">
              {errors.tipo.message}
            </p>
          )}
        </div>

        {/* Categoría */}
        <div>
          <Label htmlFor="categoriaId">Categoría *</Label>
          <Select
            onValueChange={(value) =>
              setValue("categoriaId", parseInt(value))
            }
          >
            <SelectTrigger className="mt-1">
              <SelectValue placeholder="Elige una categoría" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(categories).map(([grupo, cats]) => (
                <div key={grupo}>
                  <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                    {grupo}
                  </div>
                  {cats.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id.toString()}>
                      {cat.nombre}
                    </SelectItem>
                  ))}
                </div>
              ))}
            </SelectContent>
          </Select>
          {errors.categoriaId && (
            <p className="text-sm text-red-600 mt-1">
              {errors.categoriaId.message}
            </p>
          )}
        </div>

        {/* Proveedor */}
        <div>
          <Label htmlFor="supplierId">Proveedor *</Label>
          {proveedores.length > 0 ? (
            <div className="mt-1 space-y-2">
              <Select
                value={supplierId ? String(supplierId) : ""}
                onValueChange={(v) => {
                  const id = parseInt(v);
                  setValue("supplierId", id);
                  const p = proveedores.find((x) => x.id === id);
                  if (p) setValue("proveedor", p.nombre);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Elige un proveedor" />
                </SelectTrigger>
                <SelectContent>
                  {proveedores.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {puedeCrearProveedor && (
                <button
                  type="button"
                  onClick={() => setShowNuevoProveedor(true)}
                  className="text-xs text-blue-600 hover:underline flex items-center gap-1"
                >
                  <Plus className="h-3 w-3" /> Crear nuevo proveedor
                </button>
              )}
            </div>
          ) : (
            <div className="mt-1 space-y-2">
              <Input
                id="proveedor"
                {...register("proveedor")}
                className="mt-1"
                placeholder="Nombre del proveedor"
              />
              {puedeCrearProveedor && (
                <button
                  type="button"
                  onClick={() => setShowNuevoProveedor(true)}
                  className="text-xs text-blue-600 hover:underline flex items-center gap-1"
                >
                  <Plus className="h-3 w-3" /> Crear y agregar proveedor
                </button>
              )}
            </div>
          )}
          {errors.proveedor && (
            <p className="text-sm text-red-600 mt-1">
              {errors.proveedor.message}
            </p>
          )}

          {/* Dialog crear proveedor */}
          <Dialog open={showNuevoProveedor} onOpenChange={(abierto) => !abierto && cerrarNuevoProveedor()}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Nuevo Proveedor</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  // El diálogo está dentro del formulario de mantenimiento: sin esto, crear el proveedor también lo enviaría.
                  e.stopPropagation();
                  void handleSubmitProv(onCrearProveedor)(e);
                }}
                className="space-y-4"
              >
                {nuevoProveedorError && (
                  <p className="text-sm text-red-600">{nuevoProveedorError}</p>
                )}
                <div>
                  <Label htmlFor="np-nombre">Nombre *</Label>
                  <Input
                    id="np-nombre"
                    {...registerProv("nombre")}
                    className="mt-1"
                    placeholder="Nombre del proveedor"
                  />
                  {errorsProv.nombre && (
                    <p className="text-xs text-red-600 mt-1">{errorsProv.nombre.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="np-nit">NIT</Label>
                  <Input id="np-nit" {...registerProv("nit")} className="mt-1" placeholder="900.000.000-0" />
                </div>
                <div>
                  <Label htmlFor="np-telefono">Teléfono *</Label>
                  <Input id="np-telefono" {...registerProv("telefono")} className="mt-1" placeholder="3001234567" />
                  {errorsProv.telefono && <p className="text-xs text-red-600 mt-1">{errorsProv.telefono.message}</p>}
                </div>
                <div>
                  <Label htmlFor="np-ciudad">Ciudad *</Label>
                  <Input id="np-ciudad" {...registerProv("ciudad")} className="mt-1" placeholder="Bogotá" />
                  {errorsProv.ciudad && <p className="text-xs text-red-600 mt-1">{errorsProv.ciudad.message}</p>}
                </div>
                <div>
                  <Label htmlFor="np-servicio">Servicio *</Label>
                  <Input id="np-servicio" {...registerProv("servicio")} className="mt-1" placeholder="Mecánica, Llantas, Carrocería…" />
                  {errorsProv.servicio && <p className="text-xs text-red-600 mt-1">{errorsProv.servicio.message}</p>}
                </div>
                <div>
                  <Label htmlFor="np-direccion">Dirección *</Label>
                  <Input id="np-direccion" {...registerProv("direccion")} className="mt-1" placeholder="Calle 80 # 12-34" />
                  {errorsProv.direccion && <p className="text-xs text-red-600 mt-1">{errorsProv.direccion.message}</p>}
                </div>
                <div>
                  <Label htmlFor="np-contacto">Contacto adicional</Label>
                  <Input id="np-contacto" {...registerProv("contacto")} className="mt-1" placeholder="Email u otro teléfono" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={cerrarNuevoProveedor}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={creandoProveedor}>
                    {creandoProveedor ? "Creando..." : "Crear Proveedor"}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {/* Valor */}
        <div>
          <Label htmlFor="valor">Valor (COP) *</Label>
          <Input
            id="valor"
            type="number"
            step="0.01"
            {...register("valor", {
              valueAsNumber: true,
            })}
            className="mt-1"
            placeholder="0"
          />
          {errors.valor && (
            <p className="text-sm text-red-600 mt-1">
              {errors.valor.message}
            </p>
          )}
        </div>

        {/* Número de Factura */}
        <div>
          <Label htmlFor="numeroFactura">Número de Factura</Label>
          <Input
            id="numeroFactura"
            {...register("numeroFactura")}
            className="mt-1"
            placeholder="Opcional"
          />
        </div>

        {/* Tiempo fuera de servicio */}
        <div>
          <Label htmlFor="tiempoFueraServicioHoras">
            Tiempo Fuera de Servicio (horas)
          </Label>
          <Input
            id="tiempoFueraServicioHoras"
            type="number"
            step="0.01"
            {...register("tiempoFueraServicioHoras", {
              // Vacío cuenta como 0: con `valueAsNumber` queda NaN y el guardado se bloqueaba sin mostrar el motivo.
              setValueAs: (v) => (v === "" || v == null ? 0 : Number(v)),
            })}
            className="mt-1"
            placeholder="0"
          />
          {errors.tiempoFueraServicioHoras && (
            <p className="text-sm text-red-600 mt-1">{errors.tiempoFueraServicioHoras.message}</p>
          )}
        </div>
      </div>

      {/* Trabajos del plan preventivo que cubrió: quedan al día con este registro. */}
      {vehicleId && (
        <TrabajosPlanCasillas
          trabajos={trabajos}
          marcados={marcados}
          onChange={setMarcados}
          exigeKm={trabajos ? exigeKm(trabajos, marcados) : false}
        />
      )}

      {/* Soporte */}
      <div>
        <Label htmlFor="soporte">Soporte (factura, orden de trabajo o foto)</Label>
        <Input
          id="soporte"
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          className="mt-1"
          aria-describedby="soporte-ayuda"
          onChange={(e) => {
            const archivo = e.target.files?.[0] ?? null;
            if (archivo && archivo.size > SOPORTE_TAMANO_MAXIMO) {
              setSoporte(null);
              setErrorSoporte("El soporte no puede pesar más de 8 MB");
              e.target.value = "";
              return;
            }
            setErrorSoporte(null);
            setSoporte(archivo);
          }}
        />
        <p id="soporte-ayuda" className="mt-1 text-xs text-muted-foreground">
          {SOPORTE_FORMATOS}, máximo 8 MB.
        </p>
        {errorSoporte && (
          <p role="alert" className="mt-1 text-sm text-red-600">
            {errorSoporte}
          </p>
        )}
        {watch("tipo") === "CORRECTIVO" && !soporte && (
          <p className="mt-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-foreground">
            Un correctivo sin soporte se guarda, pero queda marcado «sin soporte» en el historial: sin él no se recupera el costo
            (regla de Airplan).
          </p>
        )}
      </div>

      {/* Descripción */}
      <div>
        <Label htmlFor="descripcionTrabajo">Descripción del Trabajo *</Label>
        <Textarea
          id="descripcionTrabajo"
          {...register("descripcionTrabajo")}
          className="mt-1"
          placeholder="Describe el trabajo realizado…"
          rows={4}
        />
        {errors.descripcionTrabajo && (
          <p className="text-sm text-red-600 mt-1">
            {errors.descripcionTrabajo.message}
          </p>
        )}
      </div>

      {/* Notas adicionales */}
      <div>
        <Label htmlFor="notasAdicionales">Notas Adicionales</Label>
        <Textarea
          id="notasAdicionales"
          {...register("notasAdicionales")}
          className="mt-1"
          placeholder="Información adicional..."
          rows={3}
        />
      </div>

      {/* Novedad que cierra */}
      {novedadesAbiertas.length > 0 && (
        <div>
          <Label htmlFor="incidentId">
            Cerrar Novedad (Opcional)
          </Label>
          <Select
            value={watch("incidentId") ? String(watch("incidentId")) : ""}
            onValueChange={(value) =>
              setValue("incidentId", parseInt(value))
            }
          >
            <SelectTrigger className="mt-1">
              <SelectValue placeholder="Elige una novedad para cerrar" />
            </SelectTrigger>
            <SelectContent>
              {novedadesAbiertas.map((novedad) => (
                <SelectItem
                  key={novedad.id}
                  value={novedad.id.toString()}
                >
                  {novedad.descripcion.substring(0, 50)}... ({novedad.severidad})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md">
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.back()}
          disabled={isSubmitting}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Guardando..." : "Guardar Mantenimiento"}
        </Button>
      </div>
    </form>
  );
}
