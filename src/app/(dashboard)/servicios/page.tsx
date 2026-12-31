import Link from "next/link";
import { redirigir } from "@/lib/redirigir";
import { hoyBogota } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import {
  buscarServicios,
  contarVistasServicios,
  getMovilesEnServicio,
  getOpcionesFiltroServicios,
  getServiciosMedicos,
} from "@/app/api/actions/servicios-medicos";
import { getResumenOperativoDiario } from "@/app/api/actions/estadisticas-servicios";
import { getClientes } from "@/app/api/actions/clientes";
import { getOpcionesServicio } from "@/app/api/actions/servicios-opciones";
import { getEpsCatalog } from "@/app/api/actions/pacientes";
import { getCamposObligatoriosModulo, getCamposRequeridosServicios } from "@/app/api/actions/campos-obligatorios";
import { getMisPermisos, getProfile, requirePermiso } from "@/app/api/actions/auth";
import { getFleetWithAssignments, getUsuariosPorRol } from "@/app/api/actions/regulacion";
import { ServiciosTabla } from "@/components/servicios/servicios-tabla";
import { ServiciosPorOvem } from "@/components/servicios/servicios-por-ovem";
import { nombresPorUsuario, turnoPorVehiculo } from "@/lib/servicios-por-ovem";
import { MisServicios } from "@/components/servicios/mis-servicios";
import { ResumenOperativo } from "@/components/gerencial/resumen-operativo";
import { centroVisible } from "@/lib/auth-utils";
import { ciudadDeCentro } from "@/lib/servicios-centro";
import { ciudadRegistroDePerfil, filtrosAQuery, leerFiltros, UNIDADES_SIN_GESTIONAR } from "@/lib/servicios-lista";
import { ServiciosFiltros } from "@/components/servicios/servicios-filtros";
import { ServiciosPaginacion } from "@/components/servicios/servicios-paginacion";
import { ExportarServicios } from "@/components/servicios/exportar-servicios";
import { AvisosServicios } from "@/components/servicios/avisos-servicios";
import { VistasServicios, vistaActiva } from "@/components/servicios/vistas-servicios";
import { VENTANA_ABIERTOS_DIAS } from "@/lib/servicios-abiertos";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

export const metadata = { title: "Servicios" };

// Por rol a propósito: es la vista de la tripulación (médico y auxiliar ven lo que les asignaron), no un permiso.
// El ADMIN ve todos los servicios activos, agrupados por OVEM y sin botones de paso.
const ROLES_MIS_SERVICIOS = ["MEDICO", "AUXILIAR_ENFERMERIA", "ADMIN"];

async function getVehiculosActivos() {
  try {
    const supabase = createClient();
    let query = soloEnCirculacion(supabase.from("vehicles").select("id, placa, centro_operativo"))
      .eq("estado_actual", "OPERATIVO")
      .order("placa");
    const centro = centroVisible(await getProfile());
    if (centro) query = query.eq("centro_operativo", centro.codigo);
    const { data } = await query;
    return data || [];
  } catch {
    return [];
  }
}

export default async function ServiciosPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const hoyIso = hoyBogota();
  const { filtros, pagina } = leerFiltros(searchParams);
  const profile = await requirePermiso("menu.servicios");
  // Con centro asignado (Regulación, Coordinación…) la lista es de su ciudad y nada más: sin selector ni resumen de la otra.
  const centroDelPerfil = centroVisible(profile);
  const ciudadFija = centroDelPerfil ? ciudadDeCentro(centroDelPerfil.codigo) : null;
  const mostrarMisServicios = ROLES_MIS_SERVICIOS.includes(profile?.role_codigo ?? "");
  const permisos = await getMisPermisos();
  const mostrarResumen = permisos.includes("servicios.ver.resumen_operativo");
  const puedeArmarTripulacion = permisos.includes("servicios.editar.servicios");
  const [
    { servicios, total, error: errorLista, fueraDeRango },
    opciones,
    misServicios,
    vehiculos,
    clientes,
    flota,
    medicosDisponibles,
    reguladoresDisponibles,
    ovemsDisponibles,
    auxiliaresDisponibles,
    resumenHoy,
    opcionesCampos,
    epsOptions,
    camposPacienteObligatorios,
    movilesOcupados,
    conteoVistas,
    requeridosFinalizar,
  ] =
    await Promise.all([
      buscarServicios(filtros, pagina),
      getOpcionesFiltroServicios(),
      // "Mis servicios" sigue siendo la lista corta de lo asignado a médico/auxiliar.
      mostrarMisServicios ? getServiciosMedicos() : Promise.resolve([]),
      getVehiculosActivos(),
      getClientes(),
      getFleetWithAssignments(),
      getUsuariosPorRol("MEDICO"),
      getUsuariosPorRol("REGULACION"),
      // Para «Asignar tripulación» desde el formulario: solo se cargan para quien puede armarla (Regulación, Analista, Admin).
      puedeArmarTripulacion ? getUsuariosPorRol("OVEM") : Promise.resolve([]),
      puedeArmarTripulacion ? getUsuariosPorRol("AUXILIAR_ENFERMERIA") : Promise.resolve([]),
      mostrarResumen ? getResumenOperativoDiario({ desde: hoyIso, hasta: hoyIso }) : Promise.resolve(null),
      getOpcionesServicio(),
      // Para crear un paciente nuevo sin salir del formulario de servicio.
      getEpsCatalog(),
      getCamposObligatoriosModulo("pacientes"),
      // Móviles con servicio en curso: verde (libre) o rojo (ocupado) en el selector de móvil del formulario.
      getMovilesEnServicio().catch(() => [] as string[]),
      contarVistasServicios(filtros.ciudad).catch(() => ({ hoy: 0, estancados: 0 })),
      // Para que médico y auxiliar vean en su tarjeta qué les falta antes de poder finalizar.
      mostrarMisServicios ? getCamposRequeridosServicios() : Promise.resolve({} as Record<string, string[]>),
    ]);
  if (fueraDeRango) return redirigir(`/servicios${filtrosAQuery(filtros)}`);
  const puedeEditar = permisos.includes("servicios.editar.desde_lista");
  const etapasVisibles = Object.fromEntries((servicios as { id: number; etapa: string }[]).map((s) => [s.id, s.etapa]));

  // Tripulación activa hoy por vehículo (armada en Regulación) — para
  // autocompletar al elegir el móvil en el formulario de servicio.
  const tripulacionPorVehiculo: Record<
    string,
    { ovem?: { user_id: string; nombre_completo: string | null; email: string | null }; medico?: { user_id: string; nombre_completo: string | null; email: string | null }; auxiliar?: { user_id: string; nombre_completo: string | null; email: string | null } }
  > = {};
  for (const v of flota as any[]) {
    const entry: (typeof tripulacionPorVehiculo)[string] = {};
    for (const a of v.assignments ?? []) {
      if (a.rol_en_turno === "OVEM") entry.ovem = a.driver;
      if (a.rol_en_turno === "MEDICO") entry.medico = a.driver;
      if (a.rol_en_turno === "AUXILIAR_ENFERMERIA") entry.auxiliar = a.driver;
    }
    tripulacionPorVehiculo[v.id] = entry;
  }

  const bloqueMisServicios = mostrarMisServicios && (
    <div>
      <h2 className="text-xl mb-3">{profile?.role_codigo === "ADMIN" ? "Servicios por OVEM" : "Mis servicios asignados"}</h2>
      {profile?.role_codigo === "ADMIN" ? (
        <ServiciosPorOvem servicios={misServicios as any} nombres={nombresPorUsuario(ovemsDisponibles)} turno={turnoPorVehiculo(flota as any)} />
      ) : (
        <MisServicios servicios={misServicios as any} requeridos={requeridosFinalizar} />
      )}
    </div>
  );

  return (
    // En pantallas grandes, -mx-4 recorta el relleno de 32 px del layout a 16 px (la lista necesita ancho).
    // Bajo lg no se recorta: el relleno ya es de 16 px y el contenido no debe quedar pegado al borde.
    <div className="space-y-4 lg:-mx-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl">Servicios registrados</h1>
          {permisos.includes("configuracion.pantalla.admin_campos_obligatorios") && (
            <Link href="/servicios/configuracion" className="text-sm text-muted-foreground underline">
              Configurar opciones del formulario
            </Link>
          )}
        </div>
        <AvisosServicios etapasVisibles={etapasVisibles} />
      </div>

      {/* Compacto: la lista de servicios es lo que se viene a ver. Con centro asignado solo muestra su ciudad. */}
      {resumenHoy && <ResumenOperativo inicial={resumenHoy} ciudad={ciudadFija?.clave ?? filtros.ciudad ?? ""} />}

      {bloqueMisServicios}

      <VistasServicios activa={vistaActiva(filtros, hoyIso, VENTANA_ABIERTOS_DIAS)} hoy={hoyIso} dias={VENTANA_ABIERTOS_DIAS} conteo={conteoVistas} />

      <Card>
        <CardContent className="space-y-3 p-4">
          <ServiciosFiltros
            key={JSON.stringify(filtros)}
            inicial={filtros}
            ciudadFija={ciudadFija !== null}
            clientes={opciones.clientes}
            origenes={opciones.origenes}
            destinos={opciones.destinos}
          />
          {Number(filtros.sinGestionar) > 0 && (
            <p role="status" className="rounded-md border border-warning bg-warning-soft p-3 text-sm text-warning-foreground">
              Estás viendo los servicios en PROGRAMADO o CURSO con más de {filtros.sinGestionar}{" "}
              {(UNIDADES_SIN_GESTIONAR.find((u) => u.clave === filtros.sinGestionarUnidad) ?? UNIDADES_SIN_GESTIONAR[0]).nombre.toLowerCase()} sin cerrarse. Para
              finalizar uno hacen falta la llegada y la salida reales de cada tramo; si nunca se hizo o no se puede reconstruir, cancélalo con su
              motivo. Una vez cerrado, solo el Administrador puede reabrirlo.
            </p>
          )}
          {errorLista && (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
              No se pudo cargar la lista de servicios: {errorLista}
            </p>
          )}
          <ServiciosTabla
            barra={<ServiciosPaginacion filtros={filtros} pagina={pagina} total={total} />}
            acciones={<ExportarServicios filtros={filtros} />}
            servicios={servicios as any}
            vehiculos={vehiculos}
            movilesOcupados={movilesOcupados}
            clientes={clientes.map((c) => c.nombre)}
            viewerRole={profile?.role_codigo}
            permisos={permisos}
            viewerNombreCompleto={profile?.nombre_completo ?? profile?.email ?? null}
            puedeEditar={puedeEditar}
            puedeCrear={permisos.includes("servicios.crear.medical_services_centro")}
            medicosDisponibles={medicosDisponibles}
            ovemsDisponibles={ovemsDisponibles}
            auxiliaresDisponibles={auxiliaresDisponibles}
            reguladoresDisponibles={reguladoresDisponibles}
            tripulacionPorVehiculo={tripulacionPorVehiculo}
            ciudadDefault={profile?.ciudad}
            ciudadRegistroDefault={ciudadRegistroDePerfil(profile)}
            opciones={opcionesCampos}
            epsOptions={epsOptions}
            camposPacienteObligatorios={camposPacienteObligatorios}
          />
          {total > 0 && <ServiciosPaginacion filtros={filtros} pagina={pagina} total={total} />}
        </CardContent>
      </Card>

    </div>
  );
}
