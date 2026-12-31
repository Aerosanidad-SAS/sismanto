import { requirePermiso } from "@/app/api/actions/auth";
import { getCatalogosCaptacion, getUsuarioCaptacion } from "@/app/api/actions/captacion";
import { FormularioProcedimientos } from "@/components/captacion/formulario-procedimientos";

export const metadata = { title: "Nuevo registro de procedimientos" };

export default async function NuevoProcedimientoExternoPage() {
  await requirePermiso("captacion.pantalla.captacion_informes");
  const [catalogos, usuario] = await Promise.all([getCatalogosCaptacion(), getUsuarioCaptacion()]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">Nuevo registro de procedimientos</h1>
        <p className="mt-2 text-muted-foreground">Los campos con * son obligatorios. No se piden datos del paciente.</p>
      </div>
      <FormularioProcedimientos aeropuertos={catalogos.aeropuertosAtencion} sede={usuario.sede} />
    </div>
  );
}
