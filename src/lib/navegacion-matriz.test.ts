import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { UserRole } from "@/lib/auth-utils";
import { CHAT_IA, MENU, NAV_GROUPS, rolesDeRuta, tienePestanas } from "./navegacion";
import { entradaDePestana, moduloDeRuta, ocultosDeRol, rutasVisibles } from "./permisos";

// Roles por ruta del menú ANTES de la reorganización del 2026-12-28 (commit 509a1ea). La reorganización solo cambia el
// lugar de cada pantalla: si una ruta gana o pierde un rol aquí, es un cambio de permisos y no se cuela por el menú.
// /ai-chat ya listaba a ANALISTA en el menú; lo que cambia para el Analista es la API del chat, no esta lista.
const ROLES_HOY: Record<string, UserRole[]> = {
  "/": ["ADMIN", "GERENCIAL", "MANTENIMIENTO", "ANALISTA", "COORDINACION"],
  "/ovem": ["ADMIN", "OVEM"],
  "/regulacion": ["ADMIN", "REGULACION", "ANALISTA"],
  "/servicios": ["ADMIN", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "ANALISTA", "VISTA", "COORDINACION"],
  "/cotizaciones": ["ADMIN", "REGULACION", "ANALISTA"],
  "/inventario": ["ADMIN", "AUXILIAR_ENFERMERIA", "MEDICO", "FARMACIA"],
  "/farmacia": ["ADMIN", "FARMACIA", "GERENCIAL", "ANALISTA"],
  "/pacientes": ["ADMIN", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "ANALISTA", "COORDINACION", "VISTA"],
  "/valoraciones": ["ADMIN", "MEDICO", "ANALISTA", "VISTA"],
  "/vehiculos": ["ADMIN", "REGULACION", "MANTENIMIENTO", "ANALISTA"],
  "/proximos-mantenimientos": ["ADMIN", "MANTENIMIENTO", "REGULACION", "COORDINACION"],
  "/mantenimientos": ["ADMIN", "MANTENIMIENTO", "ANALISTA"],
  "/novedades": ["ADMIN", "REGULACION", "MANTENIMIENTO", "ANALISTA"],
  "/combustible": ["ADMIN", "GERENCIAL", "ANALISTA"],
  "/equipos": ["ADMIN", "MANTENIMIENTO", "ANALISTA", "VISTA"],
  "/formatos-ti/acta-entrega": ["ADMIN", "ANALISTA"],
  "/formatos-ti/diagnostico": ["ADMIN", "ANALISTA"],
  "/formatos-ti/baja": ["ADMIN", "ANALISTA"],
  "/formatos-ti/prestamo": ["ADMIN", "ANALISTA"],
  "/comunicaciones": ["ADMIN", "ANALISTA"],
  "/capacitaciones": ["ADMIN", "OVEM", "COORDINACION"],
  "/kpis": ["ADMIN", "GERENCIAL", "ANALISTA"],
  "/estadisticas": ["ADMIN", "GERENCIAL", "ANALISTA", "COORDINACION"],
  "/ai-insights": ["ADMIN", "GERENCIAL", "COORDINACION", "ANALISTA"],
  "/ai-chat": ["ADMIN", "GERENCIAL", "ANALISTA"],
  "/configuracion": ["ADMIN", "ANALISTA"],
  "/admin/usuarios": ["ADMIN", "ANALISTA"],
  "/admin/permisos": ["ADMIN"],
  "/auditoria": ["ADMIN"],
  "/admin/integraciones": ["ADMIN"],
  "/admin/configuracion-general": ["ADMIN"],
  "/admin/entorno": ["ADMIN"],
  "/aerolineas": ["ADMIN", "MEDICO", "ANALISTA", "VISTA"],
  "/aeropuertos": ["ADMIN", "MEDICO", "ANALISTA", "VISTA"],
  "/clientes": ["ADMIN", "REGULACION", "ANALISTA"],
  "/proveedores": ["ADMIN", "REGULACION", "ANALISTA"],
  "/captacion": ["ADMIN", "ANALISTA", "COORDINACION", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "OVEM", "MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"],
  "/captacion/procedimientos": ["ADMIN", "ANALISTA", "COORDINACION", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "OVEM", "MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"],
  "/soporte": ["ADMIN", "OVEM", "REGULACION", "GERENCIAL", "MANTENIMIENTO", "COORDINACION", "ANALISTA", "MEDICO", "AUXILIAR_ENFERMERIA", "VISTA", "TECNICO", "AEROPUERTO", "FARMACIA", "MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"],
  "/soporte/gestion": ["ADMIN", "COORDINACION", "ANALISTA", "TECNICO"],
  "/soporte/indicadores": ["ADMIN", "COORDINACION", "ANALISTA", "TECNICO"],
  "/soporte/configuracion": ["ADMIN"],
};

const ordenar = (r: readonly string[]) => [...r].sort();

test("cada ruta conserva exactamente los roles de antes de la reorganización", () => {
  const despues = Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items).map((i) => [i.href, ordenar(i.roles)]));
  const antes = Object.fromEntries(Object.entries(ROLES_HOY).map(([h, r]) => [h, ordenar(r)]));
  assert.deepEqual(despues, antes);
});

test("cada rol ve en el menú las mismas rutas que antes; el Chat IA pasa al botón flotante", () => {
  const roles = new Set(Object.values(ROLES_HOY).flat());
  for (const rol of roles) {
    const antes = Object.entries(ROLES_HOY).filter(([, r]) => r.includes(rol)).map(([h]) => h).filter((h) => h !== CHAT_IA.href);
    const despues = MENU.flatMap((g) => g.entries).flatMap((e) => rutasVisibles(e, ocultosDeRol(rol)).map((i) => i.href));
    assert.deepEqual(ordenar(despues), ordenar(antes), rol);
  }
  assert.equal(MENU.flatMap((g) => g.entries).some((e) => !tienePestanas(e) && e.href === CHAT_IA.href), false);
});

test("casos mixtos: la entrada lleva a la primera pestaña que el rol abre", () => {
  const entrada = (n: string) => MENU.flatMap((g) => g.entries).find((e) => e.name === n)!;
  assert.deepEqual(rutasVisibles(entrada("KPIs de flota"), ocultosDeRol("COORDINACION")).map((i) => i.href), ["/ai-insights"]);
  assert.deepEqual(rutasVisibles(entrada("Captación aeroportuaria"), ocultosDeRol("VISTA")).map((i) => i.href), ["/aerolineas", "/aeropuertos"]);
  assert.deepEqual(rutasVisibles(entrada("Usuarios y permisos"), ocultosDeRol("ANALISTA")).map((i) => i.href), ["/admin/usuarios"]);
  assert.deepEqual(rutasVisibles(entrada("Sistema"), ocultosDeRol("ANALISTA")), []);
  // Una pestaña sin su permiso menu.* (Usuarios y permisos) sale de la barra y del destino de la entrada.
  assert.deepEqual(rutasVisibles(entrada("KPIs de flota"), [...ocultosDeRol("GERENCIAL"), "/kpis"]).map((i) => i.href), ["/ai-insights"]);
});

test("la pestaña activa sale de la URL y la configuración de soporte es de Sistema, no de Soporte técnico", () => {
  assert.equal(entradaDePestana("/captacion/procedimientos")?.name, "Captación aeroportuaria");
  assert.equal(entradaDePestana("/captacion/nueva"), null);
  assert.equal(entradaDePestana("/soporte/configuracion")?.name, "Sistema");
  assert.equal(moduloDeRuta("/soporte/configuracion"), "/soporte/configuracion");
  assert.equal(moduloDeRuta("/captacion/procedimientos/nueva"), "/captacion/procedimientos");
  assert.equal(entradaDePestana("/servicios"), null);
});

test("orden del menú: el del texto de Daniel", () => {
  const nombres = MENU.map((g) => g.label ?? g.entries.map((e) => e.name).join(" + "));
  assert.deepEqual(nombres, [
    "Dashboard + Portal OVEM",
    "Operación médica",
    "Captación aeroportuaria",
    "Pacientes",
    "Flota y equipos",
    "Farmacia",
    "Clientes y comunicaciones",
    "Indicadores",
    "Capacitaciones",
    "Soporte TI",
    "Administración",
  ]);
});

test("Administración → Permisos: un solo grupo sin nombre (su key es «inicio») y ningún nombre de grupo repetido", () => {
  const labels = NAV_GROUPS.map((g) => g.label ?? "inicio");
  assert.equal(new Set(labels).size, labels.length);
});

// Páginas bajo src/app/(dashboard) el 2026-12-28. Ninguna URL anterior puede dar 404: si alguien borra o mueve una, esto
// falla. (/dotacion ya no es página: redirige a /inventario en next.config.)
const PAGINAS = `/ /admin/campos-obligatorios /admin/configuracion-general /admin/entorno /admin/integraciones /admin/permisos
/admin/usuarios /aerolineas /aeropuertos /ai-chat /ai-insights /auditoria /capacitaciones /capacitaciones/[id]
/capacitaciones/evidencia/[assignmentId] /captacion /captacion/[id] /captacion/configuracion /captacion/informes
/captacion/nueva /captacion/procedimientos /captacion/procedimientos/nueva /clientes /combustible /comunicaciones
/configuracion /cotizaciones /equipos /equipos/checklists /equipos/notificaciones /equipos/plantillas /estadisticas
/farmacia /formatos-ti/acta-entrega /formatos-ti/baja /formatos-ti/diagnostico /formatos-ti/prestamo /inventario
/invoices/review /kpis /mantenimientos /mantenimientos/cargar-facturas /mantenimientos/nuevo /mantenimientos/pendientes
/novedades /novedades/[id]/siniestro /ovem /pacientes /proveedores /proximos-mantenimientos /regulacion /servicios
/servicios/[id]/seguimiento /servicios/configuracion /soporte /soporte/configuracion /soporte/gestion /soporte/gestion/[id]
/soporte/indicadores /valoraciones /vehiculos /vehiculos/[id]`.split(/\s+/);

const DIR = "src/app/(dashboard)";
const pagina = (href: string) => join(DIR, href === "/" ? "" : href, "page.tsx");

test("cada ruta del menú, de las pestañas y del chat existe como página", () => {
  const hrefs = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href));
  assert.ok(hrefs.length > 40);
  for (const h of hrefs) {
    assert.ok(existsSync(pagina(h)), `no existe ${pagina(h)}`);
    assert.ok(rolesDeRuta(h).length > 0, h);
  }
});

test("las páginas de antes de la reorganización siguen existiendo", () => {
  assert.equal(PAGINAS.length, 62);
  const faltan = PAGINAS.filter((h) => !existsSync(pagina(h)));
  assert.deepEqual(faltan, []);
  const hoy: string[] = [];
  const recorrer = (d: string) => {
    for (const n of readdirSync(d)) {
      const r = join(d, n);
      if (statSync(r).isDirectory()) recorrer(r);
      else if (n === "page.tsx") hoy.push(r);
    }
  };
  recorrer(DIR);
  assert.ok(hoy.length >= PAGINAS.length);
});

test("/dotacion redirige a /inventario en vez de dar 404", async () => {
  const { default: config } = await import("../../next.config.mjs");
  const reglas = (await config.redirects?.()) ?? [];
  assert.ok(reglas.some((r) => r.source === "/dotacion" && r.destination === "/inventario" && "permanent" in r && r.permanent));
  assert.equal(existsSync(pagina("/dotacion")), false);
});
