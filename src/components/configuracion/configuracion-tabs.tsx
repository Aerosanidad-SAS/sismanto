"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTabParam } from "@/components/layout/use-tab-param";
import { VehiculosTab } from "./vehiculos-tab";
import { CentrosTab } from "./centros-tab";
import { ProveedoresTab } from "./proveedores-tab";
import { CargaMasivaTab } from "./carga-masiva-tab";
import { ServiciosTab } from "./servicios-tab";
import { ClientesTab, type ClienteRow } from "./clientes-tab";
import { MarcaTab } from "./marca-tab";
import { PreoperacionalTab } from "./preoperacional-tab";
import { CamposRequeridosTab } from "./campos-requeridos-tab";
import type { OperationalCenter, Supplier } from "@/types";
import type { CategoriaProveedor } from "@/lib/categorias-proveedor";

interface ConfiguracionTabsProps {
  vehicles: any[];
  centros: OperationalCenter[];
  proveedores: Supplier[];
  categoriasProveedor: CategoriaProveedor[];
  clientes: ClienteRow[];
  serviceTypes: Array<{ id: number; codigo: string; nombre: string; activo: boolean; orden: number }>;
  logoUrl: string | null;
  /** Permisos de quien ve la pantalla (`mis_permisos()`): cada pestaña y botón pide el de su acción. */
  permisos: readonly string[];
}

const tabItems = [
  { id: "vehiculos", label: "Vehículos" },
  { id: "centros", label: "Centros de Operaciones" },
  { id: "proveedores", label: "Proveedores" },
  { id: "clientes", label: "Clientes" },
  { id: "servicios", label: "Servicios prestados" },
  { id: "carga", label: "Carga Masiva" },
  { id: "marca", label: "Marca" },
];
/** Solo el ADMIN edita la lista maestra del preoperacional (las políticas RLS también lo exigen). */
const TAB_PREOPERACIONAL = { id: "preoperacional", label: "Preoperacional" };
/** Solo ADMIN: qué campos debe tener un servicio para finalizarse (guardarCamposRequeridosServicio también lo exige). */
const TAB_CAMPOS_REQUERIDOS = { id: "campos-requeridos", label: "Campos requeridos" };

export function ConfiguracionTabs({
  vehicles,
  centros,
  proveedores,
  categoriasProveedor,
  clientes,
  serviceTypes,
  logoUrl,
  permisos,
}: ConfiguracionTabsProps) {
  const verPreoperacional = permisos.includes("configuracion.ver.config_preoperacional");
  const verCamposRequeridos = permisos.includes("configuracion.pantalla.admin_campos_obligatorios");
  const tabs = [...tabItems, ...(verPreoperacional ? [TAB_PREOPERACIONAL] : []), ...(verCamposRequeridos ? [TAB_CAMPOS_REQUERIDOS] : [])];
  const [tab, setTab] = useTabParam(
    tabs.map((t) => t.id),
    "vehiculos"
  );

  return (
    <Tabs value={tab} onValueChange={setTab}>
      {/* En móvil las 7 pestañas no caben: la barra se desplaza en horizontal en vez de cortarse. */}
      <TabsList className="mb-4 flex h-auto w-full justify-start overflow-x-auto">
        {tabs.map((t) => (
          <TabsTrigger key={t.id} value={t.id} className="shrink-0 px-4 py-2">
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="vehiculos">
        <VehiculosTab vehicles={vehicles} centros={centros} puedeCorregirPlaca={permisos.includes("vehiculos.editar.placa")} />
      </TabsContent>

      <TabsContent value="centros">
        <CentrosTab centros={centros} />
      </TabsContent>

      <TabsContent value="proveedores">
        <ProveedoresTab proveedores={proveedores} categorias={categoriasProveedor} esAdmin={esAdmin} />
      </TabsContent>

      <TabsContent value="clientes">
        <ClientesTab clientes={clientes} puedeEliminar={permisos.includes("clientes.eliminar")} />
      </TabsContent>

      <TabsContent value="servicios">
        <ServiciosTab initialTypes={serviceTypes} />
      </TabsContent>

      <TabsContent value="carga">
        <CargaMasivaTab />
      </TabsContent>

      <TabsContent value="marca">
        <MarcaTab logoUrl={logoUrl} puedeEditar={permisos.includes("configuracion.editar.grupo")} />
      </TabsContent>

      {verPreoperacional && (
        <TabsContent value="preoperacional">
          <PreoperacionalTab />
        </TabsContent>
      )}
      {verCamposRequeridos && (
        <TabsContent value="campos-requeridos">
          <CamposRequeridosTab />
        </TabsContent>
      )}
    </Tabs>
  );
}
