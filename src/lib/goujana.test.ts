import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { ACCIONES_AUDITORIA } from "./auditoria-lista";
import {
  goujanaDocumentoNormalizado,
  goujanaUrlPaciente,
  goujanaUrlPacienteDirecto,
  puedeAbrirHcGoujana,
  ROLES_HC_GOUJANA,
} from "./goujana";
import { consultarIdGoujana, goujanaTokenDisponible, resolverIdGoujana } from "./goujana-servidor";

// Documentos y token ficticios.
const DOC = "TEST-123";
const TOKEN = "token-de-prueba";
const AHORA = Date.parse("2026-01-01T12:00:00Z");
const MIN = 60_000;
const DIA = 24 * 60 * MIN;

/** fetch simulado que anota cada llamada. */
function api(status: number, cuerpo: unknown) {
  const llamadas: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    llamadas.push({ url, init });
    return new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), { status });
  }) as unknown as typeof fetch;
  return { fetchFn, llamadas };
}
const encontrado = (id: number, identification = DOC) => ({ results: [{ id, identification }] });

/** Cliente Supabase mínimo para la tabla goujana_paciente. */
function bd(fila: { goujana_id: number | null; hace: number } | null, fallos: { leer?: boolean; escribir?: boolean } = {}) {
  const usos = { lecturas: 0, escrituras: [] as { documento: string; goujana_id: number | null }[] };
  const admin = {
    from(tabla: string) {
      assert.equal(tabla, "goujana_paciente");
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              usos.lecturas++;
              if (fallos.leer) return { data: null, error: { code: "42P01" } };
              const data = fila && { goujana_id: fila.goujana_id, consultado_en: new Date(AHORA - fila.hace).toISOString() };
              return { data, error: null };
            },
          }),
        }),
        upsert: async (v: { documento: string; goujana_id: number | null }) => {
          usos.escrituras.push(v);
          return { error: fallos.escribir ? { code: "42501" } : null };
        },
      };
    },
  };
  return { admin, usos };
}
const resolver = (admin: unknown, fetchFn: typeof fetch, doc: string = DOC) =>
  resolverIdGoujana(admin, doc, { token: TOKEN, fetchFn, ahora: () => AHORA });

describe("goujana: documento, enlaces y roles", () => {
  it("normaliza quitando espacios, puntos y comas", () => {
    assert.equal(goujanaDocumentoNormalizado(" 1.234,567\t8\n"), "12345678");
    assert.equal(goujanaDocumentoNormalizado("AB-12"), "AB-12");
    assert.equal(goujanaDocumentoNormalizado("1".repeat(20)), "1".repeat(20));
    for (const malo of [null, undefined, "", " . , ", "1".repeat(21), "12/3", "12?q=1", "12ñ", "12_3"]) {
      assert.equal(goujanaDocumentoNormalizado(malo), null, String(malo));
    }
  });

  it("arma los enlaces de búsqueda y directo", () => {
    assert.equal(goujanaUrlPaciente("1.000"), "https://goujana.co/admin/history_clinic/patient/?q=1000");
    assert.equal(goujanaUrlPaciente("no sirve!"), null);
    assert.equal(
      goujanaUrlPacienteDirecto(7),
      "https://goujana.co/admin/history_clinic/patient/7/change/?_company_id=1&_client_id=7&_user_id=7&_user_db_id=9809",
    );
  });

  it("solo los cuatro roles equivalentes a SISRES", () => {
    assert.deepEqual([...ROLES_HC_GOUJANA], ["ADMIN", "COORDINACION", "MEDICO", "AUXILIAR_ENFERMERIA"]);
    for (const r of ROLES_HC_GOUJANA) assert.ok(puedeAbrirHcGoujana(r));
    for (const r of ["ANALISTA", "REGULACION", "VISTA", "TECNICO", "AEROPUERTO", "admin", "", null, undefined]) {
      assert.equal(puedeAbrirHcGoujana(r), false, String(r));
    }
  });
});

describe("goujana: API", () => {
  it("200: devuelve el id y manda el token solo en la cabecera", async () => {
    const { fetchFn, llamadas } = api(200, encontrado(55));
    assert.deepEqual(await consultarIdGoujana(DOC, { token: ` ${TOKEN}\n`, fetchFn }), { estado: "ok", id: 55 });
    const { url, init } = llamadas[0];
    assert.equal(url, "https://goujana.co/api/v1/history_clinic/patient/?identification__exact=TEST-123&_fields=id%2Cidentification");
    assert.equal((init.headers as Record<string, string>)["X-API-Token"], TOKEN);
    assert.equal(init.redirect, "manual");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
  });

  it("coincidencia exacta, sin distinguir mayúsculas y con id positivo", async () => {
    const consultar = (cuerpo: unknown) => consultarIdGoujana(DOC, { token: TOKEN, fetchFn: api(200, cuerpo).fetchFn });
    assert.deepEqual(await consultar(encontrado(3, "test-123")), { estado: "ok", id: 3 });
    assert.deepEqual(await consultar(encontrado(3, "TEST-1234")), { estado: "no_existe" });
    assert.deepEqual(await consultar(encontrado(0)), { estado: "no_existe" });
    assert.deepEqual(await consultar({ results: [] }), { estado: "no_existe" });
    assert.deepEqual(await consultar({ results: [null, { id: 1, identification: "otro" }, { id: 9, identification: DOC }] }), { estado: "ok", id: 9 });
  });

  it("401, 500, redirección, respuesta rara y red caída son error con texto fijo", async () => {
    const casos: [number, unknown, string][] = [
      [401, { error: "Invalid Sofisis API token" }, "token rechazado (401)"],
      [500, "boom", "HTTP 500"],
      [302, "", "HTTP 302"],
      [200, "<html>", "respuesta inesperada"],
      [200, { detail: "x" }, "respuesta inesperada"],
      [200, null, "respuesta inesperada"],
    ];
    for (const [status, cuerpo, detalle] of casos) {
      const r = await consultarIdGoujana(DOC, { token: TOKEN, fetchFn: api(status, cuerpo).fetchFn });
      assert.deepEqual(r, { estado: "error", detalle }, `${status}`);
    }
    const caida = (async (url: string) => {
      throw new TypeError(`fetch failed ${url}`);
    }) as unknown as typeof fetch;
    assert.deepEqual(await consultarIdGoujana(DOC, { token: TOKEN, fetchFn: caida }), { estado: "error", detalle: "sin conexión" });
  });

  it("timeout: se aborta y se informa como tiempo agotado", async () => {
    const lenta = ((_url: string, init: RequestInit) =>
      new Promise((_ok, mal) => {
        const vivo = setTimeout(() => mal(new Error("no abortó")), 2000);
        init.signal!.addEventListener("abort", () => {
          clearTimeout(vivo);
          mal(init.signal!.reason);
        });
      })) as unknown as typeof fetch;
    const r = await consultarIdGoujana(DOC, { token: TOKEN, fetchFn: lenta, timeoutMs: 10 });
    assert.deepEqual(r, { estado: "error", detalle: "tiempo agotado" });
  });

  it("token: el de entorno se recorta y en blanco no cuenta", () => {
    const antes = process.env.GOUJANA_API_TOKEN;
    try {
      process.env.GOUJANA_API_TOKEN = "  \n";
      assert.equal(goujanaTokenDisponible(), false);
      process.env.GOUJANA_API_TOKEN = " x ";
      assert.equal(goujanaTokenDisponible(), true);
    } finally {
      if (antes === undefined) delete process.env.GOUJANA_API_TOKEN;
      else process.env.GOUJANA_API_TOKEN = antes;
    }
  });
});

describe("goujana: caché", () => {
  it("cédula no válida o sin token: ni caché ni API", async () => {
    const { admin, usos } = bd({ goujana_id: 1, hace: 0 });
    const { fetchFn, llamadas } = api(200, encontrado(1));
    assert.deepEqual(await resolver(admin, fetchFn, "!!"), { id: null, motivo: "cedula_invalida" });
    assert.deepEqual(await resolverIdGoujana(admin, DOC, { token: " ", fetchFn }), { id: null, motivo: "sin_token" });
    assert.equal(usos.lecturas + llamadas.length, 0);
  });

  it("un id encontrado vale 90 días; después se vuelve a consultar", async () => {
    const { fetchFn, llamadas } = api(200, encontrado(8));
    assert.deepEqual(await resolver(bd({ goujana_id: 4, hace: 90 * DIA - MIN }).admin, fetchFn), { id: 4, motivo: "ok" });
    assert.equal(llamadas.length, 0);
    const vencida = bd({ goujana_id: 4, hace: 90 * DIA + MIN });
    assert.deepEqual(await resolver(vencida.admin, fetchFn), { id: 8, motivo: "ok" });
    assert.equal(llamadas.length, 1);
    assert.equal(vencida.usos.escrituras[0].goujana_id, 8);
  });

  it("un «no existe» vale 15 minutos", async () => {
    const { fetchFn, llamadas } = api(200, encontrado(8));
    assert.deepEqual(await resolver(bd({ goujana_id: null, hace: 14 * MIN }).admin, fetchFn), { id: null, motivo: "no_existe" });
    assert.equal(llamadas.length, 0);
    assert.deepEqual(await resolver(bd({ goujana_id: null, hace: 16 * MIN }).admin, fetchFn), { id: 8, motivo: "ok" });
  });

  it("guarda el «no existe» con el documento normalizado", async () => {
    const { admin, usos } = bd(null);
    assert.deepEqual(await resolver(admin, api(200, { results: [] }).fetchFn, " TEST.-123 "), { id: null, motivo: "no_existe" });
    assert.equal(usos.escrituras.length, 1);
    assert.equal(usos.escrituras[0].documento, DOC);
    assert.equal(usos.escrituras[0].goujana_id, null);
  });

  it("API caída: usa el id viejo; sin id, api_error sin guardarlo como «no existe»", async () => {
    const vieja = bd({ goujana_id: 4, hace: 200 * DIA });
    assert.deepEqual(await resolver(vieja.admin, api(500, "").fetchFn), { id: 4, motivo: "ok" });
    const ausente = bd({ goujana_id: null, hace: DIA });
    assert.deepEqual(await resolver(ausente.admin, api(500, "").fetchFn), { id: null, motivo: "api_error", detalle: "HTTP 500" });
    assert.equal(vieja.usos.escrituras.length + ausente.usos.escrituras.length, 0);
  });

  it("tabla ausente, error al guardar o cliente que lanza: sigue sin caché", async () => {
    const sinTabla = bd(null, { leer: true });
    assert.deepEqual(await resolver(sinTabla.admin, api(200, encontrado(2)).fetchFn), { id: 2, motivo: "ok" });
    assert.equal(sinTabla.usos.escrituras.length, 0);
    assert.deepEqual(await resolver(bd(null, { escribir: true }).admin, api(200, encontrado(2)).fetchFn), { id: 2, motivo: "ok" });
    const roto = { from: () => { throw new Error("sin conexión"); } };
    assert.deepEqual(await resolver(roto, api(200, encontrado(2)).fetchFn), { id: 2, motivo: "ok" });
  });
});

describe("migraciones 167 y 168", () => {
  const leer = (n: string) =>
    readFileSync(`scripts/migrations/${n}`, "utf8").split(/\r?\n/).filter((l) => !l.trimStart().startsWith("--")).join("\n");

  it("167: tabla solo para la clave de servicio, sin políticas propias ni DROP", () => {
    const sql = leer("167_goujana_paciente.sql");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.goujana_paciente/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(sql, /REVOKE ALL ON public\.goujana_paciente FROM anon, authenticated;/);
    assert.match(sql, /aplicar_politica_rol_restringido\('goujana_paciente'\)/);
    assert.doesNotMatch(sql, /CREATE POLICY|\bDROP\b|TO (anon|authenticated|public)\b/i);
  });

  it("168: conserva las 8 acciones anteriores y suma CONSULTAR, igual que la aplicación", () => {
    const lista = /CHECK \(action IN \(([^)]*)\)\)/.exec(leer("168_audit_log_consultar.sql"));
    assert.ok(lista);
    const acciones = lista[1].split(",").map((a) => a.trim().replace(/'/g, ""));
    assert.deepEqual(acciones, ["INSERTAR", "MODIFICAR", "ELIMINAR", "LOGIN", "LOGOUT", "NOTIFICAR", "ERROR", "EXPORTAR", "CONSULTAR"]);
    assert.deepEqual([...ACCIONES_AUDITORIA], acciones);
  });
});
