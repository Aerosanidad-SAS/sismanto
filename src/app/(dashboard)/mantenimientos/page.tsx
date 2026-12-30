import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatCurrency, formatNumber } from "@/lib/utils";
import { ClipboardList, Plus, Upload } from "lucide-react";
import { FiltrosActivos, FiltrosMovil } from "@/components/mantenimientos/mantenimiento-filtros";
import { MantenimientosTabla, type MantenimientoRow } from "@/components/mantenimientos/mantenimientos-tabla";
import { agruparVisitas, urlHistorial, type Filtros, type Visita } from "@/lib/visitas-mantenimiento";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { mensajeErrorLista } from "@/lib/errores-lista";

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

async function fetchMantenimientos(f: Filtros, pagina: number) {
  const vacio = { visitas: [] as Visita<MantenimientoRow>[], registros: 0, total: 0, error: null as string | null };
  try {
    const supabase = createClient();
    let vehicleIds: string[] | null = null;
    const placaQ = f.mPlaca?.trim();
    if (placaQ) {
      const { data } = await supabase.from("vehicles").select("id").ilike("placa", `%${placaQ}%`);
      vehicleIds = (data || []).map((v: { id: string }) => v.id);
      if (vehicleIds.length === 0) return vacio;
    }
    let categoriaIds: number[] | null = null;
    const catQ = f.mCat?.trim();
    if (catQ) {
      const { data } = await supabase.from("maintenance_categories").select("id").ilike("nombre", `%${catQ}%`);
      categoriaIds = (data || []).map((c: { id: number }) => c.id);
      if (categoriaIds.length === 0) return vacio;
    }

    const consulta = () => {
      let q = (supabase.from("maintenance_records") as any)
        .select("*, vehicles!inner(placa), maintenance_categories(nombre)")
        .order("fecha", { ascending: false })
        .order("id_manto", { ascending: false });
      if (vehicleIds) q = q.in("vehicle_id", vehicleIds);
      if (f.mDesde?.trim()) q = q.gte("fecha", f.mDesde.trim());
      if (f.mHasta?.trim()) q = q.lte("fecha", f.mHasta.trim());
      if (f.mTipo === "PREVENTIVO" || f.mTipo === "CORRECTIVO") q = q.eq("tipo", f.mTipo);
      if (f.mProv?.trim()) q = q.ilike("proveedor", `%${f.mProv.trim()}%`);
      if (f.mFac?.trim()) q = q.ilike("numero_factura", `%${f.mFac.trim()}%`);
      if (categoriaIds) q = q.in("categoria_id", categoriaIds);
      // «Sin soporte»: correctivos registrados con la regla de Airplan (migración 139) que no tienen archivo.
      if (f.mSoporte === "sin") q = q.eq("requiere_soporte", true).is("soporte_path", null);
      // Aprobación (migración 175) y «sin factura»: ni número, ni factura procesada, ni soporte.
      if (f.mEstado === "PENDIENTE" || f.mEstado === "APROBADO" || f.mEstado === "RECHAZADO") q = q.eq("estado_aprobacion", f.mEstado);
      if (f.mSinFac === "1") q = q.is("numero_factura", null).is("invoice_job_id", null).is("soporte_path", null);
      return q;
    };

    // shortcut: trae todo lo filtrado para agrupar y sumar por visita (~1.800 registros hoy). Con más de ~10.000, llevar la agrupación a una vista SQL.
    const TANDA = 1000;
    const filas: MantenimientoRow[] = [];
    for (let desde = 0; ; desde += TANDA) {
      const { data, error } = await consulta().range(desde, desde + TANDA - 1);
      if (error) return { ...vacio, error: mensajeErrorLista(error) };
      filas.push(...((data || []) as MantenimientoRow[]));
      if ((data?.length ?? 0) < TANDA) break;
    }
    const visitas = agruparVisitas(filas);
    return { visitas, registros: filas.length, total: visitas.reduce((s, v) => s + v.total, 0), error: null };
  } catch {
    return { ...vacio, error: "no se pudo consultar. Vuelve a intentarlo." };
  }
}

/** Pendientes de todo el historial, para las pestañas. */
async function contarPendientes() {
  const supabase = createClient();
  const base = () => (supabase.from("maintenance_records") as any).select("id_manto", { count: "exact", head: true });
  const [aprobar, factura, soporte] = await Promise.all([
    base().eq("estado_aprobacion", "PENDIENTE"),
    base().is("numero_factura", null).is("invoice_job_id", null).is("soporte_path", null),
    base().eq("requiere_soporte", true).is("soporte_path", null),
  ]);
  return { aprobar: aprobar.count ?? 0, factura: factura.count ?? 0, soporte: soporte.count ?? 0 };
}

async function contarPlan(ids: number[]) {
  if (!ids.length) return {};
  const { data } = await (createClient() as any).from("vehicle_maintenance_log").select("maintenance_record_id").in("maintenance_record_id", ids);
  const n: Record<number, number> = {};
  for (const { maintenance_record_id: id } of (data || []) as { maintenance_record_id: number }[]) n[id] = (n[id] ?? 0) + 1;
  return n;
}

export default async function MantenimientosPage(props: { searchParams: Promise<Filtros & { mPagina?: string }> }) {
  const { mPagina, ...filtros } = await props.searchParams;
  await requirePermiso("mantenimiento.pantalla.mantenimientos");
  const p = Number(mPagina);
  const pedida = Number.isInteger(p) && p > 0 ? p : 1;
  const [{ visitas, registros, total, error: errorLista }, categories, pendientes, permisos] = await Promise.all([
    fetchMantenimientos(filtros, pedida),
    fetchCategorias(),
    contarPendientes(),
    getMisPermisos(),
  ]);
  const paginas = Math.max(1, Math.ceil(visitas.length / POR_PAGINA));
  // Una página que ya no existe (filtros nuevos, dirección escrita a mano) vuelve a la primera.
  if (pedida > paginas && !errorLista) redirect(urlHistorial(filtros));
  const filas = visitas.slice((pedida - 1) * POR_PAGINA, pedida * POR_PAGINA).flatMap((v) => v.registros);
  const plan = await contarPlan(filas.map((m) => m.id_manto));

  // Cada pestaña es un pendiente; conserva lo que ya se esté filtrando en las columnas.
  const sinPestana = { ...filtros, mEstado: "", mSinFac: "", mSoporte: "" };
  const pestanas = [
    { titulo: "Todos", url: urlHistorial(sinPestana), activa: !filtros.mEstado && !filtros.mSinFac && !filtros.mSoporte, n: null },
    { titulo: "Por aprobar", url: urlHistorial({ ...sinPestana, mEstado: "PENDIENTE" }), activa: filtros.mEstado === "PENDIENTE", n: pendientes.aprobar },
    { titulo: "Sin factura", url: urlHistorial({ ...sinPestana, mSinFac: "1" }), activa: filtros.mSinFac === "1", n: pendientes.factura },
    { titulo: "Sin soporte", url: urlHistorial({ ...sinPestana, mSoporte: "sin" }), activa: filtros.mSoporte === "sin", n: pendientes.soporte },
  ].filter((t) => t.n !== 0 || t.activa);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl">Mantenimientos</h1>
        <div className="flex flex-wrap gap-2">
          {permisos.includes("mantenimiento.pantalla.mantenimientos_pendientes") && (
            <Button asChild variant="outline">
              <Link href="/mantenimientos/pendientes">
                <ClipboardList className="mr-2 h-4 w-4" />
                Anotar trabajo
              </Link>
            </Button>
          )}
          {permisos.includes("mantenimiento.pantalla.facturas") && (
            <Button asChild variant="outline">
              <Link href="/mantenimientos/cargar-facturas">
                <Upload className="mr-2 h-4 w-4" />
                Cargar facturas
              </Link>
            </Button>
          )}
          <Button asChild>
            <Link href="/mantenimientos/nuevo">
              <Plus className="mr-2 h-4 w-4" />
              Nuevo mantenimiento
            </Link>
          </Button>
        </div>
      </div>

      {pestanas.length > 1 && (
        <nav aria-label="Pendientes" className="flex gap-4 overflow-x-auto border-b text-sm">
          {pestanas.map((t) => (
            <Link
              key={t.titulo}
              href={t.url}
              aria-current={t.activa ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 py-2 ${t.activa ? "border-primary font-semibold" : "border-transparent text-muted-foreground"}`}
            >
              {t.titulo}
              {t.n ? ` · ${formatNumber(t.n)}` : ""}
            </Link>
          ))}
        </nav>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <FiltrosMovil filtros={filtros} />
        <FiltrosActivos filtros={filtros} />
        {!errorLista && (
          <p className="ml-auto text-sm text-muted-foreground" aria-live="polite">
            {formatNumber(visitas.length)} {visitas.length === 1 ? "visita" : "visitas"} · {formatNumber(registros)} {registros === 1 ? "trabajo" : "trabajos"} ·{" "}
            <span className="font-semibold text-foreground">{formatCurrency(total)}</span>
          </p>
        )}
      </div>

      {errorLista ? (
        <div role="alert" className="rounded-md border border-destructive/40 p-6 text-center">
          <p className="text-sm text-destructive">No pudimos cargar el historial: {errorLista}</p>
          <Button asChild variant="outline" size="sm" className="mt-3">
            <Link href={urlHistorial(filtros, pedida)}>Reintentar</Link>
          </Button>
        </div>
      ) : (
        // La tabla guarda sus filas en estado (edición en celda): la clave la reinicia al filtrar o paginar.
        <MantenimientosTabla
          key={urlHistorial(filtros, pedida)}
          mantenimientos={filas}
          categories={categories}
          filtros={filtros}
          esAdmin={permisos.includes("mantenimiento.gestionar.aprobacion")}
          planPorRegistro={plan}
        />
      )}

      {paginas > 1 && (
        <nav aria-label="Páginas de mantenimientos" className="flex items-center gap-3 text-sm">
          {pedida > 1 && (
            <Link href={urlHistorial(filtros, pedida - 1)} className="underline">
              Anterior
            </Link>
          )}
          <span className="text-muted-foreground">
            Página {pedida} de {paginas}
          </span>
          {pedida < paginas && (
            <Link href={urlHistorial(filtros, pedida + 1)} className="underline">
              Siguiente
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
