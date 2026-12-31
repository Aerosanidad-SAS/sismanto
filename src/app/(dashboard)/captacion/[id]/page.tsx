import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermiso } from "@/app/api/actions/auth";
import { getCamposObligatorios, getCaptacion, getCatalogosCaptacion, getUsuarioCaptacion } from "@/app/api/actions/captacion";
import { AgregarOpcionales } from "@/components/captacion/agregar-opcionales";
import { FormularioCaptacion } from "@/components/captacion/formulario-captacion";
import { Badge } from "@/components/ui/badge";
import { accionesCaptacion } from "@/lib/captacion-acceso";

export default async function CaptacionDetallePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const profile = await requirePermiso("captacion.pantalla.captacion_informes");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [captacion, catalogos, obligatorios, usuario] = await Promise.all([getCaptacion(id), getCatalogosCaptacion(), getCamposObligatorios(), getUsuarioCaptacion()]);
  if (!captacion || !captacion.activo) notFound();
  const puede = accionesCaptacion(captacion, usuario);
  const sinSede = usuario.sede === null && usuario.permisos.includes("captacion.editar.propias") && !usuario.permisos.includes("captacion.editar");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/captacion" className="text-sm text-muted-foreground underline">
          ← Volver a las captaciones
        </Link>
        <h1 className="mt-2 flex flex-wrap items-center gap-3 text-3xl">
          Captación #{captacion.id}
          {captacion.cierre_pendiente && <Badge variant="warning">Pendiente de cierre</Badge>}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Registrada por {captacion.nombre_registrado_por ?? "—"}.
          {!puede.editar && !puede.cierre && (puede.procedimientos ? " Puedes agregar procedimientos o emergencia." : " Solo puedes consultarla.")}
          {!puede.editar && puede.cierre && " Puedes completar o corregir la parte 3 (cierre SISPRO)."}
          {sinSede && " No tienes un aeropuerto de sede asignado: pide a un administrador que lo asigne para poder editar o cerrar."}
        </p>
      </div>
      {!puede.editar && puede.procedimientos && <AgregarOpcionales captacion={captacion} />}
      <FormularioCaptacion
        key={`form-${captacion.updated_at}`}
        catalogos={catalogos}
        inicial={captacion}
        puede={puede}
        medicoPorDefecto={profile.role_codigo === "MEDICO_AEROPUERTO" ? (profile.nombre_completo ?? "") : ""}
        obligatorios={obligatorios}
      />
    </div>
  );
}
