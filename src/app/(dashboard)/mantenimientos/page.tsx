import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatNumber } from "@/lib/utils";
import { ClipboardList, Plus, Upload } from "lucide-react";
import { MantenimientoFiltrosForm } from "@/components/mantenimientos/mantenimiento-filtros";
import { MantenimientosTabla } from "@/components/mantenimientos/mantenimientos-tabla";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { esPaginaFueraDeRango, mensajeErrorLista } from "@/lib/errores-lista";

export const metadata = { title: "Mantenimientos" };

const POR_PAGINA = 100;

async function fetchCategorias() {
  try {
    const supabase = createClient();
    const { data } = await supabase
      .from("maintenance_categories")
      .select("id, nombre, grupo_padre")
      .eq("activo", true)
      .order("grupo_padre")
      .order("nombre");
    return (data || []) as { id: number; nombre: string; grupo_padre: string | null }[];
  } catch {
    return [];
  }
}

async function fetchMantenimientos(searchParams: {
  mPlaca?: string;
  mDesde?: string;
  mHasta?: string;
  mCat?: string;
  mTipo?: string;
  mProv?: string;
  mFac?: string;
  mSoporte?: string;
  mEstado?: string;
  mSinFac?: string;
}, pagina: number) {
  const vacio = { filas: [], total: 0, error: null, fueraDeRango: false };
  try {
    const supabase = createClient();
    let vehicleIdsFilter: string[] | null = null;
    const placaQ = searchParams.mPlaca?.trim();
    if (placaQ) {
      const { data: pv } = await supabase.from("vehicles").select("id").ilike("placa", `%${placaQ}%`);
      vehicleIdsFilter = (pv || []).map((v: { id: string }) => v.id);
      if (vehicleIdsFilter.length === 0) return vacio;
    }

    let categoriaIds: number[] | null = null;
    const catQ = searchParams.mCat?.trim();
    if (catQ) {
      const { data: cats } = await supabase.from("maintenance_categories").select("id").ilike("nombre", `%${catQ}%`);
      categoriaIds = (cats || []).map((c: { id: number }) => c.id);
      if (categoriaIds.length === 0) return vacio;
    }

    let q = supabase
      .from("maintenance_records")
      .select(
        `
        *,
        vehicles!inner(placa),
        maintenance_categories(nombre)
      `,
        { count: "exact" }
      )
      .order("fecha", { ascending: false })
      .order("id_manto", { ascending: false })
      .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);

    if (vehicleIdsFilter) q = q.in("vehicle_id", vehicleIdsFilter);
    const desde = searchParams.mDesde?.trim();
    const hasta = searchParams.mHasta?.trim();
    if (desde) q = q.gte("fecha", desde);
    if (hasta) q = q.lte("fecha", hasta);
    const tipo = searchParams.mTipo?.trim();
    if (tipo === "PREVENTIVO" || tipo === "CORRECTIVO") q = q.eq("tipo", tipo);
    const prov = searchParams.mProv?.trim();
    if (prov) q = q.ilike("proveedor", `%${prov}%`);
    const fac = searchParams.mFac?.trim();
    if (fac) q = q.ilike("numero_factura", `%${fac}%`);
    if (categoriaIds) q = q.in("categoria_id", categoriaIds);
    // «Sin soporte»: correctivos registrados con la regla de Airplan (migración 139) que no tienen archivo.
    if (searchParams.mSoporte === "sin") q = q.eq("requiere_soporte", true).is("soporte_path", null);
    // Aprobación (migración 175) y «sin factura»: ni número, ni factura procesada, ni soporte.
    const estado = searchParams.mEstado?.trim();
    if (estado === "PENDIENTE" || estado === "APROBADO" || estado === "RECHAZADO") q = (q as any).eq("estado_aprobacion", estado);
    if (searchParams.mSinFac === "1") q = q.is("numero_factura", null).is("invoice_job_id", null).is("soporte_path", null);

    const { data, count, error } = await q;
    const filas = data || [];
    const fueraDeRango = esPaginaFueraDeRango(pagina, filas.length, error);
    return { filas, total: count ?? 0, fueraDeRango, error: error && !fueraDeRango ? mensajeErrorLista(error) : null };
  } catch {
    return { ...vacio, error: "no se pudo consultar. Vuelve a intentarlo." };
  }
}

export default async function MantenimientosPage(
  props: {
    searchParams: Promise<{
      mPlaca?: string;
      mDesde?: string;
      mHasta?: string;
      mCat?: string;
      mTipo?: string;
      mProv?: string;
      mFac?: string;
      mSoporte?: string;
      mEstado?: string;
      mSinFac?: string;
      mPagina?: string;
    }>;
  }
) {
  const searchParams = await props.searchParams;
  await requirePermiso("mantenimiento.pantalla.mantenimientos");
  const p = Number(searchParams.mPagina);
  const pagina = Number.isInteger(p) && p > 0 ? p : 1;
  const [{ filas: mantenimientos, total, error: errorLista, fueraDeRango }, categories] = await Promise.all([
    fetchMantenimientos(searchParams, pagina),
    fetchCategorias(),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const enlacePagina = (n: number) => {
    const qs = new URLSearchParams(
      Object.entries(searchParams).filter(([k, v]) => k !== "mPagina" && typeof v === "string") as [string, string][]
    );
    if (n > 1) qs.set("mPagina", String(n));
    return `/mantenimientos${qs.toString() ? `?${qs.toString()}` : ""}`;
  };
  // Una página que ya no existe (filtros nuevos, dirección escrita a mano) vuelve a la primera.
  if (fueraDeRango) redirect(enlacePagina(1));

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl">Mantenimientos</h1>
          <p className="mt-2 text-muted-foreground">
            Historial completo — filtre por placa, fechas, categoría, tipo, proveedor y factura.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(await getMisPermisos()).includes("mantenimiento.pantalla.mantenimientos_pendientes") && (
            <Link href="/mantenimientos/pendientes">
              <Button variant="outline">
                <ClipboardList className="mr-2 h-4 w-4" />
                Anotar trabajo
              </Button>
            </Link>
          )}
          <Link href="/mantenimientos/cargar-facturas">
            <Button variant="outline">
              <Upload className="mr-2 h-4 w-4" />
              Cargar Facturas
            </Button>
          </Link>
          <Link href="/mantenimientos/nuevo">
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Nuevo Mantenimiento
            </Button>
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Filtros</CardTitle>
          <CardDescription>Mismos criterios que las columnas de la tabla inferior.</CardDescription>
        </CardHeader>
        <CardContent className="pt-2">
          <MantenimientoFiltrosForm
            inicial={{
              placa: searchParams.mPlaca,
              desde: searchParams.mDesde,
              hasta: searchParams.mHasta,
              categoria: searchParams.mCat,
              tipo: searchParams.mTipo,
              proveedor: searchParams.mProv,
              factura: searchParams.mFac,
              soporte: searchParams.mSoporte,
              estado: searchParams.mEstado,
              sinFactura: searchParams.mSinFac,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Historial ({formatNumber(total)} registros)</CardTitle>
          <CardDescription>
            Categoría, Tipo y Descripción son editables — haz clic sobre ellos para modificar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {errorLista && (
            <p className="mb-4 text-sm text-destructive" role="alert">
              No se pudo cargar el historial: {errorLista}
            </p>
          )}
          {/* La tabla guarda sus filas en estado (edición en celda): la clave la reinicia al filtrar o paginar. */}
          <MantenimientosTabla
            key={enlacePagina(pagina)}
            mantenimientos={mantenimientos as any}
            categories={categories}
            esAdmin={(await getMisPermisos()).includes("mantenimiento.gestionar.aprobacion")}
          />
          {paginas > 1 && (
            <nav aria-label="Páginas de mantenimientos" className="mt-4 flex items-center gap-3 text-sm">
              {pagina > 1 && (
                <Link href={enlacePagina(pagina - 1)} className="underline">
                  Anterior
                </Link>
              )}
              <span className="text-muted-foreground">
                Página {pagina} de {paginas}
              </span>
              {pagina < paginas && (
                <Link href={enlacePagina(pagina + 1)} className="underline">
                  Siguiente
                </Link>
              )}
            </nav>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
