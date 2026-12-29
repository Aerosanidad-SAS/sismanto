import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";
import { cronAutorizado } from "@/lib/cron-auth";
import { leerIntegracionesGuardadas, valorIntegracion } from "@/lib/integraciones-servidor";
import { posicionesProtrack } from "@/lib/gps/protrack";
import { construirFila, imeiGpsValido, type EstadoPrevio, type FilaEstadoGps } from "@/lib/gps/estado";

export const maxDuration = 60;

/**
 * Lee ProTrack365 para todos los vehículos con GPS y guarda el último estado en `vehicle_gps_estado` (migración 162,
 * issue #337). Lo dispara la GitHub Action `.github/workflows/leer-gps.yml` (Vercel Hobby solo permite crons diarios),
 * por eso no está en vercel.json. Si ProTrack365 falla no se toca la tabla: cada fila conserva su `consultado_at`.
 * No guarda ni devuelve IMEI ni credenciales. GET y POST, como los demás crons.
 */
async function ejecutar(request: NextRequest): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  if (!cronAutorizado(request.headers.get("authorization"), cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const guardados = await leerIntegracionesGuardadas();
  const [cuenta, llave] = await Promise.all([valorIntegracion("protrack_cuenta", guardados), valorIntegracion("protrack_api_key", guardados)]);
  if (!cuenta || !llave) return NextResponse.json({ error: "ProTrack365 no está configurado (Administración → Integraciones)" }, { status: 503 });

  const supabase = createAdminClient() as any;
  // FDC (159): un vendido ya no se sigue por GPS.
  const { data: vehiculos, error } = await soloEnCirculacion(supabase.from("vehicles").select("id, imei_gps")).not("imei_gps", "is", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const conGps: { id: string; imei: string }[] = [];
  let sinGps = 0;
  for (const v of (vehiculos ?? []) as { id: string; imei_gps: string | null }[]) {
    const imei = imeiGpsValido(v.imei_gps);
    if (imei) conGps.push({ id: v.id, imei });
    else sinGps++;
  }
  if (conGps.length === 0) return NextResponse.json({ ok: true, consultados: 0, guardados: 0, sinGps });

  const lectura = await posicionesProtrack(cuenta, llave, conGps.map((v) => v.imei));
  if ("error" in lectura) return NextResponse.json({ ok: false, error: lectura.error, consultados: conGps.length }, { status: 502 });

  const { data: previos, error: errPrevios } = await supabase
    .from("vehicle_gps_estado")
    .select("vehicle_id, velocidad_kmh, leido_at, detenido_desde");
  if (errPrevios) return NextResponse.json({ error: errPrevios.message }, { status: 500 });
  const previoDe = new Map<string, EstadoPrevio>();
  for (const p of (previos ?? []) as { vehicle_id: string; velocidad_kmh: number | null; leido_at: string | null; detenido_desde: string | null }[]) {
    previoDe.set(p.vehicle_id, {
      velocidadKmh: p.velocidad_kmh === null ? null : Number(p.velocidad_kmh),
      leidoAt: p.leido_at ? new Date(p.leido_at) : null,
      detenidoDesde: p.detenido_desde ? new Date(p.detenido_desde) : null,
    });
  }

  const posicionDe = new Map(lectura.posiciones.map((p) => [p.imei, p.posicion]));
  const ahora = new Date();
  const filas: FilaEstadoGps[] = [];
  for (const v of conGps) {
    const pos = posicionDe.get(v.imei);
    if (!pos) continue;
    filas.push(
      construirFila(
        v.id,
        previoDe.get(v.id) ?? null,
        { velocidadKmh: pos.velocidadKmh, leidoAt: pos.reportadaEn ? new Date(pos.reportadaEn) : null, latitud: pos.latitud, longitud: pos.longitud },
        ahora,
      ),
    );
  }

  if (filas.length > 0) {
    const { error: errGuardar } = await supabase.from("vehicle_gps_estado").upsert(filas, { onConflict: "vehicle_id" });
    if (errGuardar) return NextResponse.json({ error: errGuardar.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, consultados: conGps.length, guardados: filas.length, sinRespuesta: conGps.length - filas.length, sinGps });
}

export const GET = ejecutar;
export const POST = ejecutar;
