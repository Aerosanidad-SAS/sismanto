import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Decisiones de Daniel que antes eran listas de roles en el código y ahora son permisos sembrados (170 y 172).
// Si alguien cambia la siembra, esta prueba avisa; si Daniel cambia la decisión, se cambian aquí y en una migración.
const otorgados = new Map<string, string[]>();
for (const f of ["170_permisos_por_rol.sql", "172_permisos_servidor_y_menu.sql"]) {
  for (const m of readFileSync(`scripts/migrations/${f}`, "utf8").matchAll(/^\s+\('([a-z_.0-9]+)', '([A-Z_]+)'\)/gm)) {
    otorgados.set(m[1], [...(otorgados.get(m[1]) ?? []), m[2]]);
  }
}
const roles = (codigo: string) => [...new Set(otorgados.get(codigo) ?? [])].sort();

test("pacientes: escriben los de patients_insert/update; desactiva solo ADMIN; exportan ADMIN y COORDINACION", () => {
  assert.deepEqual(roles("pacientes.crear.patients"), ["ADMIN", "ANALISTA", "AUXILIAR_ENFERMERIA", "MEDICO", "REGULACION"]);
  assert.deepEqual(roles("pacientes.eliminar"), ["ADMIN"]); // En SISRES el Regulador no puede (PAC-10)
  // Daniel, 2026-12-09: Regulación y Analista ya no exportan pacientes (tampoco en el Excel de servicios).
  assert.deepEqual(roles("pacientes.ver.pacientes"), ["ADMIN", "COORDINACION"]);
});

test("valoraciones: eliminan ADMIN y ANALISTA; envían certificado quienes las registran", () => {
  assert.deepEqual(roles("pacientes.eliminar.medical_assessments"), ["ADMIN", "ANALISTA"]);
  assert.deepEqual(roles("pacientes.crear.envio_certificado"), ["ADMIN", "ANALISTA", "MEDICO"]);
});

test("servicios: solo ADMIN, Regulación y Analista registran servicios nuevos (migración 160)", () => {
  assert.deepEqual(roles("servicios.crear.medical_services_centro"), ["ADMIN", "ANALISTA", "REGULACION"]);
});

test("clientes y prestadores: escriben ADMIN, ANALISTA y REGULACION; desactivar clientes solo ADMIN (CLI-04/05/06)", () => {
  assert.deepEqual(roles("clientes.crear"), ["ADMIN", "ANALISTA", "REGULACION"]);
  assert.deepEqual(roles("clientes.eliminar"), ["ADMIN"]);
  assert.deepEqual(roles("pacientes.editar.medical_providers"), ["ADMIN", "ANALISTA", "REGULACION"]);
});

test("captación: la usan los roles de captación; editar y eliminar solo ADMIN; aerolíneas ADMIN y ANALISTA", () => {
  assert.deepEqual(roles("captacion.acceso"), ["ADMIN", "ANALISTA", "AUXILIAR_ENFERMERIA", "COORDINACION", "MEDICO", "REGULACION"]);
  assert.deepEqual(roles("captacion.gestionar"), ["ADMIN"]);
  assert.deepEqual(roles("captacion.gestionar.airlines"), ["ADMIN", "ANALISTA"]);
});

test("soporte: gestionan los de es_gestor_tickets() (065); catálogos y borrar tickets solo ADMIN", () => {
  assert.deepEqual(roles("soporte.gestionar_tickets"), ["ADMIN", "ANALISTA", "COORDINACION", "TECNICO"]);
  assert.deepEqual(roles("soporte.configurar_catalogos"), ["ADMIN"]);
  assert.deepEqual(roles("soporte.eliminar"), ["ADMIN"]);
});

test("HC en Goujana: los cargos 1, 2, 5 y 6 de SISRES con act_hc_goujana", () => {
  assert.deepEqual(roles("pacientes.ver.hc_goujana"), ["ADMIN", "AUXILIAR_ENFERMERIA", "COORDINACION", "MEDICO"]);
});

test("capacitaciones: la clave de respuestas solo la leen quienes ven las capacitaciones (ADMIN y COORDINACION)", () => {
  assert.deepEqual(roles("capacitaciones.ver"), ["ADMIN", "COORDINACION"]);
});

test("vehículos y facturas: los botones quedan con los roles de antes; ANALISTA no gana nada (Daniel, 2026-12-28)", () => {
  const ram = ["ADMIN", "MANTENIMIENTO", "REGULACION"];
  assert.deepEqual(roles("vehiculos.ver.ingresos_ficha"), ["ADMIN", "GERENCIAL"]);
  assert.deepEqual(roles("vehiculos.editar.ingresos_ficha"), ["ADMIN"]);
  assert.deepEqual(roles("vehiculos.crear.km_ficha"), ram);
  assert.deepEqual(roles("vehiculos.editar.datos_ficha"), ram);
  assert.deepEqual(roles("vehiculos.editar.estado_operativo"), ram);
  assert.deepEqual(roles("mantenimiento.pantalla.facturas"), ["ADMIN", "MANTENIMIENTO"]);
});
