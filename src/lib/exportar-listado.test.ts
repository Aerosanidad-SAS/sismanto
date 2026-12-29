import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EXPORT_LISTADO_MAX_CARACTERES,
  EXPORT_LISTADO_MAX_FILAS,
  PERMISO_EXPORTAR,
  armarMatriz,
  exportarCon,
  leerPorLotes,
  puedeExportar,
  type ColumnaExport,
  type Listado,
} from "./exportar-listado";

// Datos inventados.
interface Fila {
  nombre: string;
  cantidad: number | null;
}
const COLUMNAS: ColumnaExport<Fila>[] = [
  { titulo: "Nombre", valor: (f) => f.nombre },
  { titulo: "Cantidad", valor: (f) => f.cantidad },
];

describe("PERMISO_EXPORTAR", () => {
  it("exporta solo quien tiene el permiso del listado; un listado sin exportación no se abre a nadie", () => {
    for (const listado of Object.keys(PERMISO_EXPORTAR) as Listado[]) {
      const codigo = PERMISO_EXPORTAR[listado];
      assert.equal(puedeExportar(codigo ? [codigo] : [], listado), codigo !== null, listado);
      assert.equal(puedeExportar(["clientes.ver"], listado), false, listado);
      assert.equal(puedeExportar([], listado), false, listado);
    }
  });
});

describe("armarMatriz", () => {
  it("pone los títulos y convierte los vacíos en texto vacío", () => {
    assert.deepEqual(armarMatriz(COLUMNAS, [{ nombre: "Uno", cantidad: null }]), [
      ["Nombre", "Cantidad"],
      ["Uno", ""],
    ]);
  });

  it("neutraliza las celdas que Excel leería como fórmula y deja los números como números", () => {
    const filas = ["=1+1", "+57", "-2", "@suma", "\tx"].map((nombre) => ({ nombre, cantidad: -3 }));
    const [, ...datos] = armarMatriz(COLUMNAS, filas);
    assert.deepEqual(
      datos.map((d) => d[0]),
      ["'=1+1", "'+57", "'-2", "'@suma", "'\tx"]
    );
    assert.deepEqual(datos[0]?.[1], -3);
  });

  it("recorta los textos que no caben en una celda", () => {
    const [, fila] = armarMatriz(COLUMNAS, [{ nombre: "x".repeat(40_000), cantidad: 1 }]);
    assert.equal(String(fila?.[0]).length, 32_767);
  });
});

describe("leerPorLotes", () => {
  const origen = (total: number) => {
    const pedidos: [number, number][] = [];
    const leer = async (desde: number, hasta: number) => {
      pedidos.push([desde, hasta]);
      return { data: Array.from({ length: Math.max(0, Math.min(total, hasta + 1) - desde) }, (_, i) => desde + i), error: null };
    };
    return { leer, pedidos };
  };

  it("lee en lotes de 1000 hasta el final", async () => {
    const { leer, pedidos } = origen(2500);
    const r = await leerPorLotes(leer, 10_000);
    assert.equal(r.filas.length, 2500);
    assert.equal(r.truncado, false);
    assert.deepEqual(pedidos, [[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("corta en el tope y avisa solo si de verdad había más", async () => {
    assert.deepEqual(await leerPorLotes(origen(1500).leer, 1500).then((r) => [r.filas.length, r.truncado]), [1500, false]);
    assert.deepEqual(await leerPorLotes(origen(1501).leer, 1500).then((r) => [r.filas.length, r.truncado]), [1500, true]);
  });

  it("falla si la base responde con error", async () => {
    await assert.rejects(leerPorLotes(async () => ({ data: null, error: { message: "x", code: "42501" } }), 10), /42501/);
  });
});

describe("exportarCon", () => {
  function deps(rol: string | undefined) {
    const auditado: string[] = [];
    const permisos = rol === "ADMIN" ? Object.values(PERMISO_EXPORTAR).filter((c): c is NonNullable<typeof c> => c !== null) : [];
    return { auditado, d: { permisos, auditar: async (_listado: Listado, detalle: string) => void auditado.push(detalle) } };
  }

  it("devuelve «Sin permisos» a otro rol sin leer ni auditar", async () => {
    const { d, auditado } = deps("ANALISTA");
    let lecturas = 0;
    const r = await exportarCon(d, "clientes", COLUMNAS, async () => {
      lecturas++;
      return { filas: [], truncado: false };
    });
    assert.deepEqual(r, { error: "Sin permisos" });
    assert.equal(lecturas, 0);
    assert.equal(auditado.length, 0);
  });

  it("arma el archivo y audita solo el conteo", async () => {
    const { d, auditado } = deps("ADMIN");
    const r = await exportarCon(d, "clientes", COLUMNAS, async () => ({ filas: [{ nombre: "Cliente inventado", cantidad: 2 }], truncado: false }));
    assert.ok("matriz" in r);
    assert.equal(r.filas, 1);
    assert.equal(r.archivo, "clientes");
    assert.equal(r.matriz.length, 2);
    assert.deepEqual(auditado, ["Exportación de clientes (1 filas)"]);
  });

  it("aplica el tope de filas y lo deja en la bitácora", async () => {
    const { d, auditado } = deps("ADMIN");
    const filas = Array.from({ length: EXPORT_LISTADO_MAX_FILAS + 5 }, (_, i) => ({ nombre: `n${i}`, cantidad: i }));
    const r = await exportarCon(d, "aeropuertos", COLUMNAS, async () => ({ filas, truncado: false }));
    assert.ok("matriz" in r);
    assert.equal(r.filas, EXPORT_LISTADO_MAX_FILAS);
    assert.equal(r.truncado, true);
    assert.match(auditado[0] ?? "", /truncada/);
  });

  it("corta también por tamaño: la respuesta no puede pasar el límite de la plataforma", async () => {
    const { d, auditado } = deps("ADMIN");
    const filas = Array.from({ length: 500 }, () => ({ nombre: "x".repeat(10_000), cantidad: 1 }));
    const r = await exportarCon(d, "clientes", COLUMNAS, async () => ({ filas, truncado: false }));
    assert.ok("matriz" in r);
    assert.equal(r.truncado, true);
    assert.ok(r.filas > 0 && r.filas < 500);
    assert.equal(r.matriz.length, r.filas + 1);
    assert.ok(JSON.stringify(r.matriz).length <= EXPORT_LISTADO_MAX_CARACTERES + 1_000);
    assert.match(auditado[0] ?? "", new RegExp(`${r.filas} filas, truncada`));
  });

  it("si la lectura falla devuelve un error sin detalles internos y no audita", async () => {
    const { d, auditado } = deps("ADMIN");
    const r = await exportarCon(d, "clientes", COLUMNAS, async () => {
      throw new Error("detalle interno");
    });
    assert.ok("error" in r);
    assert.doesNotMatch(r.error, /detalle interno/);
    assert.equal(auditado.length, 0);
  });
});
