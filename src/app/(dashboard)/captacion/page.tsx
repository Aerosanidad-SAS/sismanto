import Link from "next/link";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { Button } from "@/components/ui/button";
import { getCaptaciones, getCatalogosCaptacion, getUsuarioCaptacion } from "@/app/api/actions/captacion";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListaCaptaciones } from "@/components/captacion/lista-captaciones";

export const metadata = { title: "Captación" };

interface Props {
  searchParams: Promise<{ buscar?: string; desde?: string; hasta?: string; aeropuerto?: string; pendientes?: string }>;
}

export default async function CaptacionPage(props: Props) {
  const searchParams = await props.searchParams;
  // Mismos roles que puede_captacion() en la base (migración 080).
  const profile = await requirePermiso("captacion.pantalla.captacion_informes");

  const [captaciones, catalogos, usuario] = await Promise.all([getCaptaciones(searchParams), getCatalogosCaptacion(), getUsuarioCaptacion()]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl">Captación aeroportuaria</h1>
          <p className="mt-2 text-muted-foreground">
            Atenciones a pacientes en aeropuertos. Cada registro alimenta el reporte SISPRO del mes.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/captacion/informes">Informes ACM · Aerocivil · PME · PAE</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registros</CardTitle>
          <CardDescription>Se muestran los 500 más recientes que cumplan los filtros.</CardDescription>
        </CardHeader>
        <CardContent>
          <ListaCaptaciones
            captaciones={captaciones}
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
