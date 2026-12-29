// Migración 172: cada requireRole([...]) del servidor pasa a requirePermiso("codigo") con un permiso que reciben
// exactamente los mismos roles. Las llamadas se agrupan por módulo, acción y conjunto de roles.
//   node scripts/permisos/generar-172.mjs --inventariar [--aplicar] -> catálogo desde los requireRole (y reescribe el código)
//   node scripts/permisos/generar-172.mjs                            -> regenera el SQL desde servidor-172.json
// Las rutas del menú (rolesDeRuta) se dejan: van a los permisos menu.* de la misma migración.
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { inventario } from "./inventario-servidor.mjs";

const RAIZ = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// Módulo de cada archivo: la primera regla que coincide.
const MODULO_DE_ARCHIVO = [
  [/admin\/permisos|usuarios-|actions\/auth\.ts/, "usuarios"],
  [/admin\/(campos-obligatorios|configuracion-general|entorno|integraciones)|company-settings|checklist-config|carga-masiva|servicios\/configuracion|captacion\/configuracion/, "configuracion"],
  [/soporte\/configuracion|soporte\//, "soporte"],
  [/auditoria/, "auditoria"],
  [/captacion|aerolineas|aeropuertos/, "captacion"],
  [/pacientes|valoraciones/, "pacientes"],
  [/cierre-turno|ovem\.ts|solicitudes-no-apto|siniestros|solicitudes-asignacion/, "ovem"],
  [/combustible/, "combustible"],
  [/equipos|biomedic/, "biomedica"],
  [/farmacia|inventario\/page/, "farmacia"],
  [/formatos-ti/, "formatos_ti"],
  [/comunicaciones|campanas/, "comunicaciones"],
  [/clientes|directorios/, "clientes"],
  [/incidents|novedades/, "novedades"],
  [/mantenimiento|invoice|extract-invoice|pendientes-factura|costos-anuales|proveedores|kpis/, "mantenimiento"],
  [/vehiculo|correccion-km|hoja-de-vida|tablero-vehiculos|regulacion\.ts/, "vehiculos"],
  [/servicio|programacion|entrega-turno|cotizaciones|estadisticas|service-revenue|\(dashboard\)\/page/, "servicios"],
];

const VERBOS = [
  [/^(get|listar|list|buscar|sugerir|contar|url|exportar|descargar|ver)/, "ver"],
  [/^(eliminar|delete|borrar)/, "eliminar"],
  [/^(crear|create|registrar|subir|anotar|importar|cargar|solicitar|submit|report|insert)/, "crear"],
];
const accionDe = (fn) => (/Page$/.test(fn) ? "ver" : (VERBOS.find(([rx]) => rx.test(fn))?.[1] ?? "editar"));

const PALABRAS = {
  get: "ver", list: "listar", create: "crear", update: "actualizar", delete: "eliminar", approve: "aprobar",
  dismiss: "descartar", submit: "enviar", upsert: "guardar", toggle: "cambiar", unassign: "desasignar", report: "reportar",
  close: "cerrar", incident: "novedad", vehicle: "vehículo", invoice: "factura", job: "trabajo", jobs: "trabajos",
  service: "servicio", types: "tipos", revenue: "ingreso", status: "estado", for: "para", review: "revisión",
  daily: "diario", check: "chequeo", fuel: "combustible", log: "registro", road: "vial", accident: "accidente",
  odometer: "odómetro", supply: "dotación", today: "hoy", company: "empresa", logo: "logo", admin: "", action: "",
  extract: "extraer", set: "fijar", type: "tipo", items: "ítems", item: "ítem", config: "configuración",
};
// Lo que la función toca, sin el verbo: crearMantenimiento -> mantenimiento.
const objetoDe = (fn) => fn.replace(/^(get|listar|list|buscar|sugerir|contar|url|exportar|descargar|ver|eliminar|delete|borrar|crear|create|registrar|subir|anotar|importar|cargar|solicitar|submit|report|insert|actualizar|update|cambiar|cerrar|close|guardar|upsert|marcar|aprobar|approve|dismiss|confirmar|resolver|reasignar|asignar|unassign|toggle|corregir|set|extract)/, "")
  .split(/(?=[A-Z])/).map((w) => w.toLowerCase()).filter(Boolean).join("_") || fn.toLowerCase();
const humanizar = (fn) => fn.replace(/Page$/, "").split(/(?=[A-Z])/).map((w) => w.toLowerCase())
  .map((w) => PALABRAS[w] ?? w).filter(Boolean).join(" ");

export function catalogo172() {
  const usos = inventario().filter((u) => !u.ruta);
  const grupos = new Map();
  for (const u of usos) {
    const modulo = MODULO_DE_ARCHIVO.find(([rx]) => rx.test(u.archivo))?.[1];
    if (!modulo) throw new Error(`Sin módulo: ${u.archivo}`);
    const pantalla = u.archivo.endsWith("page.tsx");
    const tipo = pantalla ? "pantalla" : "accion";
    const accion = accionDe(u.funcion);
    const clave = [modulo, tipo, accion, u.roles.join(",")].join("|");
    if (!grupos.has(clave)) grupos.set(clave, { modulo, tipo, accion, roles: u.roles, usos: [] });
    grupos.get(clave).usos.push(u);
  }
  const vistos = new Map();
  const permisos = [...grupos.values()].map((g) => {
    const base = g.tipo === "pantalla"
      ? g.usos[0].archivo.replace(/^src\/app\/\(dashboard\)\/?/, "").replace(/\/?page\.tsx$/, "").replace(/\[|\]/g, "") || "inicio"
      : (g.usos.map((u) => objetoDe(u.funcion)).find((o) => o.includes(g.modulo.slice(0, 6))) ?? objetoDe(g.usos[0].funcion));
    let slug = base.replace(/[^a-z0-9]+/gi, "_").toLowerCase().replace(/^_|_$/g, "");
    const pref = `${g.modulo}.${g.tipo === "pantalla" ? "pantalla" : g.accion}.${slug}`;
    const n = (vistos.get(pref) ?? 0) + 1;
    vistos.set(pref, n);
    const codigo = n === 1 ? pref : `${pref}_${n}`;
    const nombres = [...new Set(g.usos.map((u) => humanizar(u.funcion)))];
    const lista = nombres.length > 4 ? `${nombres.slice(0, 4).join(", ")} y ${nombres.length - 4} más` : nombres.join(", ");
    const descripcion = g.tipo === "pantalla"
      ? `Abrir la pantalla ${g.usos.map((u) => "/" + u.archivo.replace(/^src\/app\/\(dashboard\)\/?/, "").replace(/\/?page\.tsx$/, "")).filter((v, i, a) => a.indexOf(v) === i).join(", ")}`
      : `${lista[0].toUpperCase()}${lista.slice(1)}`;
    return { codigo, modulo: g.modulo, accion: g.tipo === "pantalla" ? "ver" : g.accion, tipo: g.tipo, descripcion, roles: g.roles,
      usos: g.usos.map((u) => ({ archivo: u.archivo, funcion: u.funcion, roles: u.roles })) };
  });
  return permisos.sort((a, b) => a.codigo.localeCompare(b.codigo));
}

function aplicar(permisos) {
  const porArchivo = new Map();
  for (const p of permisos) for (const u of p.usos) {
    if (!porArchivo.has(u.archivo)) porArchivo.set(u.archivo, []);
    porArchivo.get(u.archivo).push({ ...u, codigo: p.codigo });
  }
  for (const [archivo, usos] of porArchivo) {
    const ruta = join(RAIZ, archivo);
    let txt = readFileSync(ruta, "utf8");
    const funcionDe = new Map(usos.map((u) => [u.funcion, u.codigo]));
    // Reemplaza de atrás hacia adelante para no mover índices.
    const hits = [...txt.matchAll(/(?<!function )requireRole\(/g)].reverse();
    for (const m of hits) {
      let i = m.index + m[0].length, prof = 1;
      while (prof > 0) { const c = txt[i++]; if (c === "(") prof++; else if (c === ")") prof--; }
      const arg = txt.slice(m.index + m[0].length, i - 1).trim();
      if (arg.startsWith("rolesDeRuta(")) continue;
      const antes = txt.slice(0, m.index);
      let fn = null;
      for (const f of antes.matchAll(/(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z0-9_]+)|(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*(?:cache\()?async/g)) fn = f[1] ?? f[2];
      const codigo = funcionDe.get(fn);
      if (!codigo) throw new Error(`${archivo}: ${fn} sin código`);
      txt = `${antes}requirePermiso("${codigo}")${txt.slice(i)}`;
    }
    const queda = /(?<!function )requireRole\(/.test(txt);
    txt = txt.replace(/import\s*\{([^}]*)\}\s*from\s*(["'](?:@\/app\/api\/actions\/auth|\.\/auth)["'])/, (_, nombres, desde) => {
      let lista = nombres.split(",").map((s) => s.trim()).filter(Boolean);
      if (!queda) lista = lista.filter((n) => n !== "requireRole");
      if (!lista.includes("requirePermiso")) lista.push("requirePermiso");
      return `import { ${lista.join(", ")} } from ${desde}`;
    });
    writeFileSync(ruta, txt);
  }
  return porArchivo.size;
}

const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;

export function sql172(permisos, menu = []) {
  const todos = [...permisos, ...menu];
  const filas = todos.map((p, i) => `  (${lit(p.codigo)}, ${lit(p.modulo)}, ${lit(p.accion)}, ${lit(p.descripcion)}, false, ${1000 + i}, ${lit(p.tipo)})`);
  const otorgar = todos.flatMap((p) => p.roles.map((r) => `  (${lit(p.codigo)}, ${lit(r)})`));
  return `-- ============================================================
-- Migración 172: permisos del servidor y del menú
--
-- GENERADA por scripts/permisos/generar-172.mjs: no editar a mano. Catálogo y usos en scripts/permisos/servidor-172.json.
--
-- Qué cambia: cada requireRole([...]) del servidor pasa a requirePermiso('codigo'), y cada entrada y pestaña del menú
-- se abre con un permiso menu.<ruta>. Cada permiso se siembra en exactamente los roles que hoy pasan esa verificación,
-- así que nadie gana ni pierde acceso; un rol nuevo solo tiene lo que se le marque en Usuarios y permisos.
--
-- permisos.tipo separa lo que ve quien edita un rol: 'pantalla' (entradas del menú y pantallas), 'accion' (lo que el
-- servidor deja hacer) y 'datos' (las reglas de acceso de la base de la 170, que la pantalla muestra como avanzadas).
--
-- Cambia una regla de la 170: quien gestiona permisos puede otorgar cualquiera, no solo los que tiene su rol.
--
-- Regla nueva: no se cambia el rol de un usuario con un turno abierto (vehicle_assignments activo). El trigger la aplica
-- a cualquier cambio de role_id, venga de la pantalla de roles o de la ficha del usuario.
--
-- Quién puede qué: sin tablas nuevas. permisos y rol_permisos siguen las reglas de la 170.
-- ============================================================

ALTER TABLE permisos ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'datos';
DO $$ BEGIN
  ALTER TABLE permisos ADD CONSTRAINT permisos_tipo_valido CHECK (tipo IN ('pantalla','accion','datos'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
UPDATE permisos SET tipo = 'accion' WHERE accion = 'especial' AND tipo = 'datos';

INSERT INTO permisos (codigo, modulo, accion, descripcion, datos_pacientes, orden, tipo) VALUES
${filas.join(",\n")}
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, accion = EXCLUDED.accion,
  descripcion = EXCLUDED.descripcion, orden = EXCLUDED.orden, tipo = EXCLUDED.tipo;

INSERT INTO rol_permisos (role_id, permiso_codigo)
SELECT r.id, v.codigo FROM (VALUES
${otorgar.join(",\n")}
) AS v(codigo, rol) JOIN roles r ON r.codigo = v.rol
ON CONFLICT DO NOTHING;

-- Lo que un administrador le había ocultado a un rol en el menú (migración 107) se respeta: ese rol no recibe el permiso.
DELETE FROM rol_permisos rp USING roles r, rol_modulo_oculto o, (VALUES
${menu.map((m) => `  (${lit(m.href)}, ${lit(m.codigo)})`).join(",\n")}
) AS v(href, codigo)
WHERE o.role_codigo = r.codigo AND o.role_codigo <> 'ADMIN' AND o.href = v.href AND rp.role_id = r.id AND rp.permiso_codigo = v.codigo;

-- La 170 impedía otorgar un permiso que quien otorga no tiene. Con los permisos del servidor eso deja a ADMIN sin poder
-- armar roles operativos (cerrar turno es solo de OVEM). Quien gestiona permisos ya puede todo lo demás; lo que sigue
-- protegido es su propio rol y el permiso de gestionar de ADMIN.
CREATE OR REPLACE FUNCTION rol_permisos_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fila rol_permisos := COALESCE(NEW, OLD);
  v_rol_codigo TEXT := (SELECT codigo FROM roles WHERE id = v_fila.role_id);
BEGIN
  IF TG_OP = 'DELETE' AND OLD.permiso_codigo = 'usuarios.gestionar_permisos' AND v_rol_codigo = 'ADMIN'
     AND EXISTS (SELECT 1 FROM roles WHERE id = OLD.role_id) THEN
    RAISE EXCEPTION 'El rol ADMIN no puede perder el permiso de gestionar permisos';
  END IF;
  -- Gestionar roles y permisos es solo de ADMIN: quien lo tuviera podría armarse un rol con todo y dárselo a otro.
  IF TG_OP = 'INSERT' AND NEW.permiso_codigo IN ('usuarios.gestionar_permisos', 'menu.admin_permisos')
     AND v_rol_codigo IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Gestionar roles y permisos es solo del rol ADMIN';
  END IF;
  IF auth.uid() IS NOT NULL
     AND v_fila.role_id = (SELECT role_id FROM user_profiles WHERE user_id = auth.uid() AND activo LIMIT 1) THEN
    RAISE EXCEPTION 'No puedes cambiar los permisos de tu propio rol';
  END IF;
  RETURN v_fila;
END $$;

-- Si alguna vez se otorgó a otro rol, se quita (la regla del trigger es la de arriba).
DELETE FROM rol_permisos rp USING roles r
WHERE rp.role_id = r.id AND r.codigo <> 'ADMIN' AND rp.permiso_codigo IN ('usuarios.gestionar_permisos', 'menu.admin_permisos');

CREATE OR REPLACE FUNCTION user_profiles_guardia_turno()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM vehicle_assignments WHERE user_id = NEW.user_id AND activo) THEN
    RAISE EXCEPTION 'Esta persona tiene un turno abierto: ciérralo antes de cambiarle el rol';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_user_profiles_guardia_turno ON user_profiles;
CREATE TRIGGER trg_user_profiles_guardia_turno BEFORE UPDATE OF role_id ON user_profiles FOR EACH ROW
  WHEN (OLD.role_id IS DISTINCT FROM NEW.role_id) EXECUTE FUNCTION user_profiles_guardia_turno();
`;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/").replace(/^\//, "")}`) {
  // El catálogo se toma del código solo con --inventariar (antes de --aplicar); después, servidor-172.json manda.
  const rutaJson = join(RAIZ, "scripts/permisos/servidor-172.json");
  const permisos = process.argv.includes("--inventariar") ? catalogo172() : JSON.parse(readFileSync(rutaJson, "utf8"));
  if (!permisos.length) throw new Error("Catálogo vacío: corre con --inventariar sobre el código con requireRole");
  writeFileSync(rutaJson, JSON.stringify(permisos, null, 2) + "\n");
  console.log(`${permisos.length} permisos para ${permisos.reduce((n, p) => n + p.usos.length, 0)} llamadas`);
  // Menú: roles por ruta de src/lib/navegacion.ts (con tsx). menu-172.json fija la foto con la que se generó la migración.
  const rutaMenu = join(RAIZ, "scripts/permisos/menu-172.json");
  const menu = process.argv.includes("--inventariar") || process.argv.includes("--menu")
    ? JSON.parse(execSync("npx tsx scripts/permisos/menu-172.ts", { cwd: RAIZ, encoding: "utf8" }))
    : JSON.parse(readFileSync(rutaMenu, "utf8"));
  writeFileSync(rutaMenu, JSON.stringify(menu, null, 2) + "\n");
  // Interfaz: permisos de botones y filtros que antes comparaban el rol en la página (sin requireRole que inventariar).
  const interfaz = JSON.parse(readFileSync(join(RAIZ, "scripts/permisos/interfaz-172.json"), "utf8"));
  writeFileSync(join(RAIZ, "scripts/migrations/172_permisos_servidor_y_menu.sql"), sql172([...permisos, ...interfaz], menu));
  console.log(`${interfaz.length} permisos de la interfaz`);
  console.log(`${menu.length} permisos del menú`);
  if (process.argv.includes("--aplicar")) console.log(`${aplicar(permisos)} archivos reescritos`);
}
