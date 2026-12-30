import Link from "next/link";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { getCatalogosCaptacion, getUsuarioCaptacion } from "@/app/api/actions/captacion";
import { getProcedimientosExternos } from "@/app/api/actions/captacion-procedimientos";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListaProcedimientos } from "@/components/captacion/lista-procedimientos";
import { agruparPorLote } from "@/lib/captacion-procedimientos";

export const metadata = { title: "Procedimientos y ambulancias externas" };

interface Props {
  searchParams: Promise<{ desde?: string; hasta?: string; aeropuerto?: string }>;
}

export default async function ProcedimientosExternosPage(props: Props) {
  const searchParams = await props.searchParams;
  // Mismos roles que la captación completa: puede_captacion() en la base (migración 080).
  const profile = await requirePermiso("captacion.pantalla.captacion_informes");

  const [filas, catalogos, usuario] = await Promise.all([getProcedimientosExternos(searchParams), getCatalogosCaptacion(), getUsuarioCaptacion()]);

  return (
    <div className="space-y-8">
      <div>
        <Link href="/captacion" className="text-sm text-muted-foreground underline">
          ← Captación aeroportuaria
        </Link>
        <h1 className="mt-2 text-3xl">Procedimientos y ambulancias externas</h1>
        <p className="mt-2 text-muted-foreground">
          Registros de solo procedimiento, solo emergencia o ambulancia externa, sin la captación completa del paciente.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registros</CardTitle>
          <CardDescription>Se muestran los más recientes que cumplan los filtros (hasta 1000 líneas).</CardDescription>
        </CardHeader>
        <CardContent>
          <ListaProcedimientos
            lotes={agruparPorLote(filas)}
            aeropuertos={catalogos.aeropuertosAtencion}
            filtros={searchParams}
            usuario={usuario}
            esAdmin={(await getMisPermisos()).includes("captacion.gestionar")}
          />
        </CardContent>
      </Card>
    </div>
  );
}
