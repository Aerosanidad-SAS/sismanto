import assert from "node:assert/strict";
import { test } from "node:test";

import { puedeCrearServicio } from "@/lib/auth-utils";

// Debe coincidir con la política medical_services_insert (migración 160).
test("solo Admin, Regulación y Analista registran servicios nuevos", () => {
  for (const rol of ["ADMIN", "REGULACION", "ANALISTA"]) assert.equal(puedeCrearServicio(rol), true, rol);
  for (const rol of ["MEDICO", "AUXILIAR_ENFERMERIA", "OVEM", "COORDINACION", "VISTA", "GERENCIAL", "MANTENIMIENTO", undefined, null]) {
    assert.equal(puedeCrearServicio(rol), false, String(rol));
  }
});
