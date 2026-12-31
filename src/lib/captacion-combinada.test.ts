import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accionesCaptacion, puedeEditarProcedimientos, type UsuarioCaptacion } from "./captacion-acceso";
import { filaSispro, sugerenciasCierre, type CaptacionParaSispro, type CatalogosSispro } from "./captacion";
import { agruparPorLote, captacionProcedimientosSchema, SIN_PROCEDIMIENTO } from "./captacion-procedimientos";
import { captacionCierreSchema, captacionSchema, captacionSinCierreSchema } from "./validations";

const SEDE = "AEROPUERTO EL CARAÑO";
const COMUNES = ["captacion.acceso", "captacion.editar.propias", "captacion.editar.procedimientos"];
const persona = (user_id: string, permisos: string[], sede: string | null = SEDE): UsuarioCaptacion => ({ user_id, permisos, sede });
const medico = persona("medico", [...COMUNES, "captacion.editar.cierre"]);
const auxiliar = persona("auxiliar", COMUNES);
const de = (autor: string, aeropuerto_atencion = SEDE) => ({ registrado_por_id: autor, aeropuerto_atencion });

describe("quién puede cambiar una captación (captacionAcceso.php de SISRES)", () => {
  it("el médico cierra cualquiera de su sede, pero solo edita las suyas", () => {
    assert.deepEqual(accionesCaptacion(de("auxiliar"), medico), { editar: false, cierre: true, procedimientos: true });
    assert.deepEqual(accionesCaptacion(de("medico"), medico), { editar: true, cierre: true, procedimientos: true });
  });
  it("el auxiliar edita las suyas sin el cierre", () => {
    assert.deepEqual(accionesCaptacion(de("auxiliar"), auxiliar), { editar: true, cierre: false, procedimientos: true });
    assert.deepEqual(accionesCaptacion(de("medico"), auxiliar), { editar: false, cierre: false, procedimientos: true });
  });
  it("en otra sede no se toca nada, salvo agregar procedimientos a la propia", () => {
    assert.deepEqual(accionesCaptacion(de("auxiliar", "OTRO"), medico), { editar: false, cierre: false, procedimientos: false });
    assert.deepEqual(accionesCaptacion(de("medico", "OTRO"), medico), { editar: false, cierre: false, procedimientos: true });
  });
  it("sin sede asignada no se edita ni se cierra", () => {
    assert.deepEqual(accionesCaptacion(de("medico"), { ...medico, sede: null }), { editar: false, cierre: false, procedimientos: true });
    assert.equal(puedeEditarProcedimientos(de("medico"), { ...medico, sede: null }), false);
  });
  it("captacion.editar (Administrador) puede todo; sin captacion.acceso, nada", () => {
    assert.deepEqual(accionesCaptacion(de("otro", "OTRO"), persona("a", ["captacion.acceso", "captacion.editar"], null)), { editar: true, cierre: true, procedimientos: true });
    assert.deepEqual(accionesCaptacion(de("x"), persona("x", ["captacion.editar"])), { editar: false, cierre: false, procedimientos: false });
  });
});

const atencion = {
  fecha_atencion: "2026-12-30T10:00", aeropuerto_atencion: SEDE, tipo_identificacion: "CC", numero_identificacion: "123",
  primer_nombre: "ANA", primer_apellido: "RUIZ", sexo: "F", cie10: "Z000", procedimientos: [],
};
const cierre = {
  nacionalidad: "COLOMBIA", pais_residencia: "COLOMBIA", pais_procedencia: "COLOMBIA", aeropuerto_procedencia: "X", tipo_usuario: "4",
  momento_atencion: "1", motivo_consulta: "4", tipo_egreso: "1", remision: false, recibio_medicamentos: false, uso_dispositivo: false, medico_atendio: "DOC",
};
const errores = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) => (r.success ? [] : r.error!.issues.map((i) => i.path[0]));

describe("esquemas por partes", () => {
  it("las partes 1 y 2 valen sin la 3, y la completa la exige", () => {
    assert.deepEqual(errores(captacionSinCierreSchema.safeParse(atencion)), []);
    assert.ok(errores(captacionSchema.safeParse(atencion)).includes("tipo_usuario"));
    assert.deepEqual(errores(captacionSchema.safeParse({ ...atencion, ...cierre })), []);
    assert.deepEqual(errores(captacionCierreSchema.safeParse(cierre)), []);
  });
  it("un código del cierre sin elegir no pasa", () => {
    assert.deepEqual(errores(captacionCierreSchema.safeParse({ ...cierre, tipo_egreso: "" })), ["tipo_egreso"]);
  });
  it("la aerolínea es obligatoria en vuelo comercial, chárter y ambulancia", () => {
    for (const tipo_vuelo of ["COMERCIAL", "CHARTER", "AMBULANCIA"]) {
      assert.deepEqual(errores(captacionSinCierreSchema.safeParse({ ...atencion, tipo_vuelo })), ["aerolinea"]);
    }
    assert.deepEqual(errores(captacionSinCierreSchema.safeParse({ ...atencion, tipo_vuelo: "NO APLICA" })), []);
  });
});

it("sugiere tipo de usuario y motivo como SISRES, y nada si no hay equivalencia", () => {
  assert.deepEqual(sugerenciasCierre("TRIPULANTE", "ACCIDENTE LABORAL"), { tipo_usuario: "2", motivo_consulta: "2" });
  assert.deepEqual(sugerenciasCierre("", "OTRO"), { tipo_usuario: "", motivo_consulta: "" });
});

describe("solo procedimiento o emergencia", () => {
  const base = { fecha_atencion: "2026-12-30T10:00", aeropuerto_atencion: SEDE, lineas: [] };
  const paciente = { tipo_identificacion: "CC", numero_identificacion: "123", nombre_paciente: "ANA RUIZ" };
  it("una emergencia vale sin procedimientos; sin ninguno de los dos, no", () => {
    assert.deepEqual(errores(captacionProcedimientosSchema.safeParse({ ...base, emergencia_tipo: "CONTINGENCIAS", paciente })), []);
    assert.deepEqual(errores(captacionProcedimientosSchema.safeParse(base)), ["lineas"]);
  });
  it("la línea «NINGUNO» de una emergencia no se muestra", () => {
    const [g] = agruparPorLote([{ id: 1, lote: "a", fecha_atencion: "2026-12-30T15:00:00Z", aeropuerto_atencion: SEDE, procedimiento: SIN_PROCEDIMIENTO, cantidad: 1, emergencia_tipo: "X", notas: null, numero_identificacion: "123", nombre_paciente: "ANA", nombre_registrado_por: null, created_at: "2026-12-30T15:00:00Z" }]);
    assert.deepEqual(g.lineas, []);
    assert.equal(g.totalCantidad, 0);
    assert.equal(g.paciente?.numero, "123");
  });
});

describe("ciudad de procedencia en el reporte SISPRO", () => {
  const cat = { aeropuertos: new Map([["QUIBDO", { ciudad: "QUIBDO", codigo_ciudad: "27001" }]]), paises: new Map(), ips: new Map(), cie10: new Map() } as unknown as CatalogosSispro;
  const fila = (c: object) => filaSispro({ ...atencion, ...cierre, tipo_usuario: 4, momento_atencion: 1, motivo_consulta: 4, tipo_egreso: 1, fecha_atencion: "2026-12-30T15:00:00Z", aeropuerto_procedencia: "QUIBDO", ...c } as unknown as CaptacionParaSispro, 1, cat);
  it("sale la registrada en el cierre; sin ella, la del aeropuerto, como antes", () => {
    const conCiudad = fila({ ciudad_procedencia: "ISTMINA", ciudad_procedencia_codigo: "27361" });
    assert.ok(conCiudad.includes("ISTMINA") && conCiudad.includes("27361") && !conCiudad.includes("27001"));
    assert.ok(fila({}).includes("27001"));
  });
});
