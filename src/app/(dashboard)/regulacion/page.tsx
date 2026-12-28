import { redirect } from "next/navigation";
import {
  getFleetWithAssignments,
  getTableroRegulacion,
  getUsuariosPorRol,
} from "@/app/api/actions/regulacion";
import { getProfile } from "@/app/api/actions/auth";
import { RegulacionFleet } from "@/components/regulacion/regulacion-fleet";
import { ServiciosDelDia, type ServicioDelDia } from "@/components/regulacion/servicios-del-dia";
import { MantenimientoCard, VencimientosCard } from "@/components/regulacion/alertas-flota";
import { BarraTablero } from "@/components/regulacion/barra-tablero";
import { estadoParaAvisos } from "@/lib/avisos-sala";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvisosServicios } from "@/components/servicios/avisos-servicios";
import { ProgramacionDiaria } from "@/components/regulacion/programacion-diaria";
import { SolicitudesAsignacion } from "@/components/regulacion/solicitudes-asignacion";
import { getSolicitudesAsignacionPendientes } from "@/app/api/actions/solicitudes-asignacion";
import { SolicitudesNoApto } from "@/components/regulacion/solicitudes-no-apto";
import { getSolicitudesNoAptoPendientes } from "@/app/api/actions/solicitudes-no-apto";
import { getProgramacionDelDia } from "@/app/api/actions/programacion";
import { TableroVehiculosCard } from "@/components/regulacion/tablero-vehiculos";
import { getTableroVehiculos } from "@/app/api/actions/tablero-vehiculos";
import { PreoperacionalHoyCard } from "@/components/regulacion/preoperacional-hoy";
import { getPreoperacionalHoy } from "@/app/api/actions/preoperacional-pendiente";
import { CierresTurnoHoyCard } from "@/components/regulacion/cierres-turno-hoy";
import { getCierresDeTurnoHoy } from "@/app/api/actions/cierre-turno";
import { HelpTrigger } from "@/components/ui/help-trigger";
import { centroVisible, veSoloSuCentro } from "@/lib/auth-utils";
import { ciudadDeCentro } from "@/lib/servicios-centro";
import { FiltroCiudadUrl } from "@/components/servicios/filtro-ciudad";
import { prefijoCiudad } from "@/lib/servicios-lista";
import { EntregaTurnoCard } from "@/components/regulacion/entrega-turno";
import { getEntregasTurno } from "@/app/api/actions/entrega-turno";

export const metadata = { title: "Sala de control" };

const ROLES_PERMITIDOS = ["ADMIN", "REGULACION", "ANALISTA"];

// La sala de control lee ~15 consultas por carga y desde aquí se programan titulares y se traspasan servicios (acciones de servidor):
// se sube el tope por defecto de la función (60 s es el máximo de Hobby).
export const maxDuration = 60;

export default async function RegulacionPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const pedida = Array.isArray(searchParams.ciudad) ? searchParams.ciudad[0] : searchParams.ciudad;
  const profile = await getProfile();
  if (!profile || !ROLES_PERMITIDOS.includes(profile.role_codigo)) {
    redirect("/");
  }
  // Con centro asignado (Regulación) la sala es de su ciudad y nada más: las consultas ya la recortan y el selector sobra.
  const centro = centroVisible(profile);
  const ciudadFija = centro ? ciudadDeCentro(centro.codigo) : null;
  const prefijoDeCiudad = ciudadFija ? null : prefijoCiudad(pedida);

  const diaPedido = Array.isArray(searchParams.dia) ? searchParams.dia[0] : searchParams.dia;
  const [tablero, fleet, ovemUsers, medicoUsers, auxiliarUsers, preoperacional, programacion, solicitudesNoApto, cierresTurno, solicitudesAsignacion] = await Promise.all([
    getTableroRegulacion(),
    getFleetWithAssignments(),
    getUsuariosPorRol("OVEM"),
    getUsuariosPorRol("MEDICO"),
    getUsuariosPorRol("AUXILIAR_ENFERMERIA"),
    getPreoperacionalHoy(),
    getProgramacionDelDia(diaPedido ?? ""),
    getSolicitudesNoAptoPendientes(),
    getCierresDeTurnoHoy(),
    getSolicitudesAsignacionPendientes(),
  ]);

  // Después del Promise.all: getProgramacionDelDia materializa la programación de hoy y el tablero la lee.
  const tableroVehiculos = await getTableroVehiculos();

  // Entrega de turno: lo que se muestra a quien recibe son los programados de hoy y cualquiera con tripulación asignada.
  const puedeEntregar = profile.role_codigo === "ADMIN" || profile.role_codigo === "REGULACION";
  const entregas = puedeEntregar ? await getEntregasTurno() : null;
  const programados = new Map(tableroVehiculos.filas.map((f) => [f.vehicleId, f.conductores]));
  const flotaEntregada = (fleet as { id: string; placa: string; assignments: { driver?: { nombre_completo: string | null; email: string | null } }[] }[])
    .filter((v) => programados.has(v.id) || v.assignments.length > 0)
    .map((v) => ({
      placa: v.placa,
      personas: Array.from(
        new Set([...(programados.get(v.id) ?? []), ...v.assignments.map((a) => a.driver?.nombre_completo || a.driver?.email || "")].filter(Boolean))
      ),
    }));

  const vehiculosOperativos = (fleet as { id: string; placa: string; estado_actual: string }[])
    .filter((v) => v.estado_actual === "OPERATIVO")
    .map((v) => ({ id: v.id, placa: v.placa }));

  // Etapa de cada servicio visible: AvisosServicios avisa cuando uno pasa a CURSO o FINALIZADO entre refrescos.
  const etapasVisibles = Object.fromEntries(
    (tablero.servicios as { id: number; etapa: string }[]).map((s) => [s.id, s.etapa])
  );

  // Foto de estado de cada servicio visible: AvisosServicios la compara entre refrescos para el toast y el sonido por categoría.
  const ahoraServidor = Date.now();
  const estadosSala = Object.fromEntries(
    (tablero.servicios as (ServicioDelDia & { placa: string | null })[]).map((s) => [s.id, estadoParaAvisos(s, ahoraServidor)])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl">Sala de control</h1>
            <HelpTrigger text="Vista del día para despacho: servicios con su estado en vivo, alertas de la flota y armado de tripulaciones. El estado de cada servicio lo mueve la tripulación desde Mis servicios." />
          </div>
          <p className="mt-2 text-muted-foreground">
            {profile.centro_nombre ? `Centro ${profile.centro_nombre}` : "Todos los centros"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!ciudadFija && <FiltroCiudadUrl />}
          {/* Alertas sonoras 60/30/15 min y avisos de servicio: antes solo estaban en /servicios. */}
          <AvisosServicios etapasVisibles={etapasVisibles} estadosSala={estadosSala} />
          <BarraTablero
            vehiculos={vehiculosOperativos}
            reportadoPor={profile.nombre_completo ?? profile.email ?? ""}
          />
          <Button asChild>
            <Link href="/servicios?nuevo=1">
              <Plus className="mr-1 h-4 w-4" aria-hidden />
              Nuevo servicio
            </Link>
          </Button>
        </div>
      </div>

      {veSoloSuCentro(profile.role_codigo) && !profile.operational_center_id && (
        <div className="rounded-md border border-warning/50 bg-warning-soft p-3 text-sm text-foreground">
          Tu usuario no tiene centro operativo asignado, así que ves la operación de todos los
          centros. Pide al administrador que te lo asigne en Administración → Usuarios.
        </div>
      )}

      {entregas && (
        <EntregaTurnoCard
          entregas={entregas}
          userId={profile.user_id}
          esRegulador={profile.role_codigo === "REGULACION"}
          flota={flotaEntregada}
        />
      )}

      <SolicitudesAsignacion
        solicitudes={solicitudesAsignacion}
        puedeResolver={profile.role_codigo === "ADMIN" || profile.role_codigo === "REGULACION"}
      />

      <SolicitudesNoApto solicitudes={solicitudesNoApto} puedeResolver={profile.role_codigo === "ADMIN"} />

      {/* Como en el diseño «Sala de control»: primero la flota (qué vehículo hace qué) y debajo los servicios del día. */}
      <TableroVehiculosCard
        tablero={tableroVehiculos}
        puedeProgramar={profile.role_codigo === "ADMIN" || profile.role_codigo === "REGULACION"}
      />

      <ServiciosDelDia
        antiguosSinCerrar={tablero.antiguosSinCerrar}
        servicios={(tablero.servicios as ServicioDelDia[]).filter(
          (s) => !prefijoDeCiudad || (s.ciudad_registro ?? "").toLowerCase().startsWith(prefijoDeCiudad)
        )}
      />

      <PreoperacionalHoyCard datos={preoperacional} />

      <CierresTurnoHoyCard datos={cierresTurno} />

      <div className="grid gap-4 md:grid-cols-2">
        <VencimientosCard vencimientos={tablero.vencimientos} />
        <MantenimientoCard mantenimiento={tablero.mantenimiento} />
      </div>

      <div id="programacion-diaria" className="scroll-mt-4">
        <ProgramacionDiaria datos={programacion} />
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-xl">Tripulaciones de hoy</h2>
          <HelpTrigger text="Asigna cada mañana el OVEM, el médico y el auxiliar de cada vehículo. Al asignar un servicio a un vehículo, su tripulación queda como responsable y lo ve en Mis servicios." />
        </div>
        <RegulacionFleet
          fleet={fleet}
          ovemUsers={ovemUsers}
          medicoUsers={medicoUsers}
          auxiliarUsers={auxiliarUsers}
          mostrarResumen={false}
        />
      </div>
    </div>
  );
}
