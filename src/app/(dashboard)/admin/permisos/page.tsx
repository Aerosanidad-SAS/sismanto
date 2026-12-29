import { requirePermiso } from "@/app/api/actions/auth";
import { getRolesYPermisos } from "@/app/api/actions/roles";
import { RolesPermisos } from "@/components/admin/roles-permisos";
import { ErrorState } from "@/components/ui/states";

export default async function PermisosPage() {
  await requirePermiso("usuarios.gestionar_permisos");
  const datos = await getRolesYPermisos();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl">Roles y permisos</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Elige un rol para ver y cambiar lo que puede hacer, y quiénes lo tienen. Los cambios aplican desde la próxima
          pantalla que abra cada persona. Nadie cambia los permisos de su propio rol.
        </p>
      </div>
      {"error" in datos ? (
        <ErrorState title="No se pudieron cargar los roles" description={datos.error} />
      ) : (
        <RolesPermisos {...datos} />
      )}
    </div>
  );
}
