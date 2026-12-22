/**
 * Traduce la cédula de un paciente a su `id` en Goujana consultando su API (SISRES: includes/goujanaApi.php).
 * SOLO SERVIDOR: lee GOUJANA_API_TOKEN. No importarlo desde componentes cliente.
 *
 * Sin token, o si la API falla, quien llama usa la búsqueda por URL: el botón nunca se rompe por una falla de Goujana.
 * Solo se piden `id` e `identification`. Nunca se registra el token, el documento, la URL ni el cuerpo de la respuesta.
 */
import { GOUJANA_BASE_URL, goujanaDocumentoNormalizado, type MotivoGoujana } from "./goujana";

const TIMEOUT_MS = 4000; // quien atiende está esperando a que abra
const CACHE_ENCONTRADO_MS = 90 * 24 * 60 * 60 * 1000;
const CACHE_NO_ENCONTRADO_MS = 15 * 60 * 1000;

export interface OpcionesGoujana {
  token?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export type ConsultaGoujana = { estado: "ok"; id: number } | { estado: "no_existe" } | { estado: "error"; detalle: string };

export interface ResolucionGoujana {
  id: number | null;
  motivo: MotivoGoujana;
  detalle?: string;
}

/** Token sin espacios ni saltos de línea sobrantes (un pegado con "\n" rompería la cabecera). */
function tokenGoujana(explicito?: string): string {
  return (explicito ?? process.env.GOUJANA_API_TOKEN ?? "").trim();
}

export function goujanaTokenDisponible(): boolean {
  return tokenGoujana() !== "";
}

/**
 * Consulta la API. `doc` ya viene normalizado. Un error (red, 401, 5xx, respuesta rara) NO es "no existe": no se cachea
 * como ausencia. `detalle` solo lleva textos fijos: nunca la excepción cruda, que podría incluir la URL con la cédula.
 */
export async function consultarIdGoujana(doc: string, opts: OpcionesGoujana = {}): Promise<ConsultaGoujana> {
  const token = tokenGoujana(opts.token);
  if (token === "") return { estado: "error", detalle: "sin token" };

  const url =
    `${GOUJANA_BASE_URL}/api/v1/history_clinic/patient/` +
    `?identification__exact=${encodeURIComponent(doc)}&_fields=${encodeURIComponent("id,identification")}`;

  let cuerpo: unknown;
  try {
    const res = await (opts.fetchFn ?? fetch)(url, {
      headers: { "X-API-Token": token, Accept: "application/json" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
    });
    if (res.status !== 200) {
      return { estado: "error", detalle: res.status === 401 ? "token rechazado (401)" : `HTTP ${res.status}` };
    }
    cuerpo = await res.json();
  } catch (e) {
    const nombre = (e as { name?: string } | null)?.name;
    if (nombre === "TimeoutError" || nombre === "AbortError") return { estado: "error", detalle: "tiempo agotado" };
    return { estado: "error", detalle: nombre === "SyntaxError" ? "respuesta inesperada" : "sin conexión" };
  }

  const filas = (cuerpo as { results?: unknown } | null)?.results;
  if (!Array.isArray(filas)) return { estado: "error", detalle: "respuesta inesperada" };

  const buscado = doc.toLowerCase();
  for (const fila of filas as ({ id?: unknown; identification?: unknown } | null)[]) {
    // Coincidencia EXACTA del documento: nunca se toma "el primer resultado" a ciegas.
    const id = Number(fila?.id);
    if (String(fila?.identification ?? "").toLowerCase() === buscado && Number.isSafeInteger(id) && id > 0) {
      return { estado: "ok", id };
    }
  }
  return { estado: "no_existe" };
}

/**
 * `id` del paciente en Goujana para una cédula, o `id: null` con el motivo. Usa y mantiene la caché `goujana_paciente`
 * (migración 167) si existe: un id encontrado vale 90 días; un "no existe" se vuelve a consultar a los 15 minutos.
 * `admin` es el cliente con clave de servicio (la tabla no tiene políticas para nadie más).
 */
export async function resolverIdGoujana(
  admin: unknown,
  cedula: string | null | undefined,
  opts: OpcionesGoujana & { ahora?: () => number } = {},
): Promise<ResolucionGoujana> {
  const doc = goujanaDocumentoNormalizado(cedula);
  if (doc === null) return { id: null, motivo: "cedula_invalida" };
  if (tokenGoujana(opts.token) === "") return { id: null, motivo: "sin_token" };

  const ahora = opts.ahora ?? Date.now;
  // Tabla fuera de database.types.ts: cast puntual. Supabase devuelve `error` en vez de lanzar.
  const tabla = () => (admin as any).from("goujana_paciente");

  let enCache: { goujana_id: number | null; consultado_en: string } | null = null;
  let cacheOk = false;
  try {
    const { data, error } = await tabla().select("goujana_id, consultado_en").eq("documento", doc).maybeSingle();
    if (error) console.error("[goujana] caché no disponible:", error.code);
    else {
      enCache = data;
      cacheOk = true;
    }
  } catch {
    console.error("[goujana] caché no disponible");
  }

  if (enCache) {
    const edad = ahora() - Date.parse(enCache.consultado_en);
    if (enCache.goujana_id !== null && edad < CACHE_ENCONTRADO_MS) return { id: enCache.goujana_id, motivo: "ok" };
    if (enCache.goujana_id === null && edad < CACHE_NO_ENCONTRADO_MS) return { id: null, motivo: "no_existe" };
  }

  const r = await consultarIdGoujana(doc, opts);
  if (r.estado === "error") {
    // Un id viejo sigue siendo mejor que nada (los ids de Goujana no cambian).
    if (enCache && enCache.goujana_id !== null) return { id: enCache.goujana_id, motivo: "ok" };
    console.error("[goujana] consulta fallida:", r.detalle);
    return { id: null, motivo: "api_error", detalle: r.detalle };
  }

  const id = r.estado === "ok" ? r.id : null;
  if (cacheOk) {
    try {
      const { error } = await tabla().upsert(
        { documento: doc, goujana_id: id, consultado_en: new Date(ahora()).toISOString() },
        { onConflict: "documento" },
      );
      // Solo el código: el mensaje o el detalle de Postgres pueden traer la fila (la cédula).
      if (error) console.error("[goujana] no se pudo guardar en caché:", error.code);
    } catch {
      console.error("[goujana] no se pudo guardar en caché");
    }
  }
  return { id, motivo: id !== null ? "ok" : "no_existe" };
}
