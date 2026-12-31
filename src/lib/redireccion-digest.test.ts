import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { destinoDeDigest, digestDeRedireccion } from "./redireccion-digest";

test("el destino va y vuelve en el digest", () => {
  for (const d of ["/", "/servicios"]) assert.equal(destinoDeDigest(digestDeRedireccion(d), "?tab=x"), d);
});

test("los valores de los filtros no van en el digest: los pone el navegador, sin la página que ya no existe", () => {
  const digest = digestDeRedireccion("/pacientes?q=PRUEBA+PEREZ&eps=SURA");
  assert.doesNotMatch(digest, /PRUEBA|PEREZ|SURA/);
  assert.equal(destinoDeDigest(digest, "?q=PRUEBA+PEREZ&eps=SURA&pagina=999"), "/pacientes?q=PRUEBA+PEREZ&eps=SURA");
});

test("un error de verdad no redirige, y nunca se sale de la app", () => {
  for (const d of [undefined, "", "1234567890", "NEXT_REDIRECT;replace;/x;307;"]) assert.equal(destinoDeDigest(d, ""), null);
  for (const d of ["https://otro.example", "//otro.example", "/\\otro.example", "/\t/otro.example", "/\n/otro.example", "javascript:alert(1)", ""]) {
    assert.equal(destinoDeDigest(digestDeRedireccion(d), ""), null, d);
  }
});

test("las páginas del dashboard redirigen con redirigir(): redirect() las tumba al abrir el enlace directo", () => {
  const malas: string[] = [];
  const recorrer = (dir: string) => {
    for (const n of readdirSync(dir)) {
      const r = join(dir, n);
      if (statSync(r).isDirectory()) recorrer(r);
      else if (n === "page.tsx" && /\bredirect\(/.test(readFileSync(r, "utf8"))) malas.push(r);
    }
  };
  recorrer("src/app/(dashboard)");
  assert.deepEqual(malas, []);
});
