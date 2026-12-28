import assert from "node:assert/strict";
import { test } from "node:test";
import { ciudadDelCatalogo, departamentoUnicoDeCiudad, resolverDepartamento } from "./colombia-geo";
import { createUserAsAdminSchema } from "./validations";
import { datosPersonalesSchema, DATOS_PERSONALES_VACIOS } from "./usuarios-sisres";

test("departamento escrito de cualquier forma se guarda con el nombre oficial; uno inventado no", () => {
  assert.equal(resolverDepartamento("ANTIOQUIA"), "Antioquia");
  assert.equal(resolverDepartamento("bogota"), "Bogotá D.C.");
  assert.equal(resolverDepartamento("Antiokia"), null);
  assert.equal(resolverDepartamento(""), null);
});

test("ciudad del catálogo: vacía pasa, conocida se normaliza, desconocida es null", () => {
  assert.equal(ciudadDelCatalogo(""), "");
  assert.equal(ciudadDelCatalogo("medellin"), "Medellín");
  assert.equal(ciudadDelCatalogo("Medallo"), null);
});

test("crear usuario: la ciudad se valida contra el catálogo en el servidor", () => {
  const base = { email: "a@b.co", password: "12345678", nombreCompleto: "Ana Pérez", roleCodigo: "OVEM" as const };
  const ok = createUserAsAdminSchema.safeParse({ ...base, ciudad: "MEDELLIN" });
  assert.ok(ok.success);
  if (ok.success) assert.equal(ok.data.ciudad, "Medellín");
  assert.ok(createUserAsAdminSchema.safeParse({ ...base, ciudad: "" }).success);
  assert.ok(createUserAsAdminSchema.safeParse(base).success);
  assert.equal(createUserAsAdminSchema.safeParse({ ...base, ciudad: "Medallo" }).success, false);
});

test("datos personales: el departamento se normaliza y un valor viejo no reconocido no impide guardar", () => {
  const ok = datosPersonalesSchema.safeParse({ ...DATOS_PERSONALES_VACIOS, departamento: "antioquia" });
  assert.ok(ok.success);
  if (ok.success) assert.equal(ok.data.departamento, "Antioquia");
  assert.ok(datosPersonalesSchema.safeParse(DATOS_PERSONALES_VACIOS).success);
  const viejo = datosPersonalesSchema.safeParse({ ...DATOS_PERSONALES_VACIOS, departamento: "Antiokia" });
  assert.ok(viejo.success);
  if (viejo.success) assert.equal(viejo.data.departamento, "Antiokia");
});

test("expedición de la cédula: la ciudad tiene que ser del departamento elegido", () => {
  const v = DATOS_PERSONALES_VACIOS;
  const ok = datosPersonalesSchema.safeParse({ ...v, departamentoExpedicion: "antioquia", ciudadExpedicion: "Rionegro" });
  assert.ok(ok.success);
  if (ok.success) assert.equal(ok.data.departamentoExpedicion, "Antioquia");
  assert.equal(datosPersonalesSchema.safeParse({ ...v, departamentoExpedicion: "Cundinamarca", ciudadExpedicion: "Medellín" }).success, false);
  assert.equal(datosPersonalesSchema.safeParse({ ...v, ciudadExpedicion: "Medellín" }).success, false);
  assert.ok(datosPersonalesSchema.safeParse({ ...v, departamentoExpedicion: "Antioquia" }).success);
});

test("migración 169: columnas de expedición aditivas, sin tocar RLS", async () => {
  const { readFileSync } = await import("node:fs");
  const m = readFileSync("scripts/migrations/169_user_expedicion_cedula.sql", "utf8");
  assert.match(m, /ADD COLUMN IF NOT EXISTS departamento_expedicion VARCHAR\(100\)/);
  assert.match(m, /ADD COLUMN IF NOT EXISTS ciudad_expedicion VARCHAR\(100\)/);
  assert.doesNotMatch(m, /DROP POLICY|DISABLE ROW LEVEL/i);
});

test("el departamento de una ciudad solo se deduce si el nombre es único; Armenia no (Quindío o Antioquia)", () => {
  assert.equal(departamentoUnicoDeCiudad("Medellín"), "Antioquia");
  assert.equal(departamentoUnicoDeCiudad("Armenia"), "");
  assert.equal(departamentoUnicoDeCiudad(""), "");
  assert.equal(departamentoUnicoDeCiudad(null), "");
});
