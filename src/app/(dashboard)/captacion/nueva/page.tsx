import { requirePermiso } from "@/app/api/actions/auth";
import { getCamposObligatorios, getCatalogosCaptacion, getUsuarioCaptacion } from "@/app/api/actions/captacion";
import { NuevaCaptacion } from "@/components/captacion/nueva-captacion";

export default async function NuevaCaptacionPage() {
  const profile = await requirePermiso("captacion.pantalla.captacion_informes");
  const [catalogos, obligatorios, usuario] = await Promise.all([getCatalogosCaptacion(), getCamposObligatorios(), getUsuarioCaptacion()]);
  const esMedico = profile.role_codigo === "MEDICO" || profile.role_codigo === "MEDICO_AEROPUERTO";

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">Nueva captación</h1>
        <p className="mt-2 text-muted-foreground">Los campos con * son obligatorios.</p>
      </div>
      <NuevaCaptacion
        catalogos={catalogos}
        obligatorios={obligatorios}
        medicoPorDefecto={esMedico ? (profile.nombre_completo ?? "") : ""}
        sede={usuario.sede}
        puedeCompleta={usuario.permisos.includes("captacion.crear.completa")}
        puedeCierre={usuario.permisos.includes("captacion.crear.cierre")}
      />
    </div>
  );
}
