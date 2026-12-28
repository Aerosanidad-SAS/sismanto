import NextLink from "next/link";
import { hoyBogota, sumarDias } from "@/lib/fechas";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import {
  getChecklistsBiomedicos,
  getEquiposBiomedicos,
} from "@/app/api/actions/inventario-biomedico";
import { getMisPermisos, getProfile, requirePermiso } from "@/app/api/actions/auth";
import { getProveedoresPorCategoria } from "@/app/api/actions/proveedores";
import { EquiposTabla } from "@/components/equipos/equipos-tabla";

export const metadata = { title: "Equipos" };

export default async function EquiposPage() {
  await requirePermiso("biomedica.pantalla.equipos_checklists");
  const [profile, equipos, checklists] = await Promise.all([
    getProfile(),
    getEquiposBiomedicos(),
    getChecklistsBiomedicos(),
  ]);
  const permisos = await getMisPermisos();
  const puedeEditar = permisos.includes("biomedica.editar");
  const proveedores = puedeEditar ? await getProveedoresPorCategoria(["BIOMEDICA"]) : [];

  const hoy = hoyBogota();
  const en30dias = sumarDias(hoyBogota(), 30);
  const mantenimientoVencido = equipos.filter(
    (e) => e.proximo_mantenimiento && e.proximo_mantenimiento < hoy
  ).length;
  const mantenimientoProximo = equipos.filter(
    (e) => e.proximo_mantenimiento && e.proximo_mantenimiento >= hoy && e.proximo_mantenimiento <= en30dias
  ).length;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">Equipos biomédicos</h1>
        <p className="mt-2 text-muted-foreground">
          Inventario, mantenimientos y hoja de vida de equipos médicos.{" "}
          <Link href="/equipos/checklists" className="underline">
            Listas de chequeo
          </Link>
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Equipos activos</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{equipos.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Mantenimiento vencido</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">{mantenimientoVencido}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Vence en 30 días</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">{mantenimientoProximo}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Inventario de equipos</CardTitle>
          <CardDescription>
            La hoja de vida de cada equipo reúne su ficha técnica y el historial completo de
            mantenimientos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EquiposTabla
            equipos={equipos}
            puedeEditar={puedeEditar}
            checklists={checklists}
            proveedores={proveedores}
          />
        </CardContent>
      </Card>

      {permisos.includes("biomedica.pantalla.equipos_notificaciones") && (
        <p className="text-sm text-muted-foreground">
          <NextLink href="/equipos/notificaciones" className="underline">
            Avisos de vencimiento por correo (Biomédica / Sistemas)
          </NextLink>
        </p>
      )}
    </div>
  );
}
