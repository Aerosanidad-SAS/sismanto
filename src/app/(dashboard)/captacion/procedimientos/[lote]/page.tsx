import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermiso } from "@/app/api/actions/auth";
import { getCatalogosCaptacion } from "@/app/api/actions/captacion";
import { getLoteEditable } from "@/app/api/actions/captacion-procedimientos";
import { FormularioProcedimientos } from "@/components/captacion/formulario-procedimientos";

export const metadata = { title: "Editar registro de procedimientos" };

export default async function EditarProcedimientosPage(props: { params: Promise<{ lote: string }> }) {
  await requirePermiso("captacion.pantalla.captacion_informes");
  const { lote } = await props.params;
  const [registro, catalogos] = await Promise.all([getLoteEditable(lote), getCatalogosCaptacion()]);
  if (!registro) notFound();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/captacion/procedimientos" className="text-sm text-muted-foreground underline">
          ← Volver a los registros
        </Link>
        <h1 className="mt-2 text-3xl">Editar registro</h1>
      </div>
      <FormularioProcedimientos
        aeropuertos={catalogos.aeropuertosAtencion}
        modo={!registro.paciente ? "externo" : registro.lineas.length === 0 ? "emergencia" : "procedimiento"}
        inicial={registro}
      />
    </div>
  );
}
