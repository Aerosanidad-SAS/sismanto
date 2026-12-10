import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  claveDePlantilla,
  enmascararTelefono,
  enviarWhatsappDeRegistro,
  esOtroDocumento,
  esModuloWhatsapp,
  ocultarNumeros,
  puedeEnviarWhatsapp,
  type DependenciasEnvio,
  type IntentoWhatsapp,
} from "./whatsapp-aeroportuaria";
import { campoIntegracion } from "./integraciones";

// Datos inventados: ningún número ni documento es real.
const CELULAR = "300 000 1234";
const DOCUMENTO = "999000111";

interface Registro {
  envios: { telefono: string; plantilla: string; idioma: string }[];
  intentos: IntentoWhatsapp[];
  lecturas: string[];
}

function dependencias(cambios: Partial<DependenciasEnvio> = {}): { deps: DependenciasEnvio; registro: Registro } {
  const registro: Registro = { envios: [], intentos: [], lecturas: [] };
  const deps: DependenciasEnvio = {
    rol: "ADMIN",
    plantilla: async () => ({ nombre: "plantilla_prueba", idioma: "es_CO" }),
    whatsappConfigurado: () => true,
    documentoDelRegistro: async () => {
      registro.lecturas.push("registro");
      return { documento: DOCUMENTO };
    },
    celularDelPaciente: async () => {
      registro.lecturas.push("paciente");
      return { celular: CELULAR };
    },
    enviadoHacePoco: async () => false,
    enviar: async (telefono, plantilla, idioma) => {
      registro.envios.push({ telefono, plantilla, idioma });
      return { ok: true, wamid: "wamid.PRUEBA", error: null };
    },
    registrar: async (intento) => {
      registro.intentos.push(intento);
    },
    ...cambios,
  };
  return { deps, registro };
}

describe("módulos, roles y configuración", () => {
  it("solo reconoce valoracion y captacion", () => {
    assert.equal(esModuloWhatsapp("valoracion"), true);
    assert.equal(esModuloWhatsapp("captacion"), true);
    for (const m of ["pacientes", "", "__proto__", "toString", "constructor", null, 3]) assert.equal(esModuloWhatsapp(m), false, String(m));
  });

  it("en valoraciones envían los roles que editan; VISTA es de solo lectura", () => {
    for (const rol of ["ADMIN", "MEDICO", "ANALISTA"]) assert.equal(puedeEnviarWhatsapp(rol, "valoracion"), true, rol);
    for (const rol of ["VISTA", "REGULACION", "OVEM", "GERENCIAL", "AEROPUERTO", undefined, null]) {
      assert.equal(puedeEnviarWhatsapp(rol, "valoracion"), false, String(rol));
    }
  });

  it("en captación envían los roles que ven la lista", () => {
    for (const rol of ["ADMIN", "ANALISTA", "COORDINACION", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA"]) {
      assert.equal(puedeEnviarWhatsapp(rol, "captacion"), true, rol);
    }
    for (const rol of ["VISTA", "OVEM", "GERENCIAL", "TECNICO", "AEROPUERTO", undefined]) {
      assert.equal(puedeEnviarWhatsapp(rol, "captacion"), false, String(rol));
    }
  });

  it("cada módulo usa su plantilla, que está en Integraciones sin valor por defecto", () => {
    assert.equal(claveDePlantilla("valoracion"), "wa_plantilla_valoracion");
    assert.equal(claveDePlantilla("captacion"), "wa_plantilla_captacion");
    for (const clave of ["wa_plantilla_valoracion", "wa_plantilla_captacion"]) {
      const campo = campoIntegracion(clave);
      assert.ok(campo, clave);
      assert.equal(campo.porDefecto, undefined);
      assert.equal(campo.secreto, false);
    }
    assert.equal(campoIntegracion("wa_idioma_aeroportuaria")?.porDefecto, "es_CO");
  });
});

describe("enmascarado", () => {
  it("deja solo los últimos 4 dígitos del teléfono", () => {
    assert.equal(enmascararTelefono("573000001234"), "********1234");
    assert.equal(enmascararTelefono("123"), "***");
    assert.equal(enmascararTelefono(""), "");
  });

  it("quita las secuencias largas de dígitos de un mensaje de error", () => {
    assert.equal(ocultarNumeros("[131030] Recipient +57 300 000 1234 not allowed"), "[131030] Recipient ****1234 not allowed");
    assert.equal(ocultarNumeros("[132000] Number of parameters does not match"), "[132000] Number of parameters does not match");
  });
});

describe("enviarWhatsappDeRegistro", () => {
  it("envía con la plantilla del módulo y registra el intento con el número enmascarado", async () => {
    const { deps, registro } = dependencias();
    const r = await enviarWhatsappDeRegistro(deps, "valoracion", 7);
    assert.equal(r.ok, true);
    assert.deepEqual(registro.envios, [{ telefono: "573000001234", plantilla: "plantilla_prueba", idioma: "es_CO" }]);
    assert.deepEqual(registro.intentos, [
      { modulo: "valoracion", id: 7, plantilla: "plantilla_prueba", destinatario: "********1234", ok: true, error: null },
    ]);
    assert.match(r.mensaje, /1234/);
  });

  it("rechaza un rol sin acceso sin leer nada", async () => {
    const { deps, registro } = dependencias({ rol: "VISTA" });
    const r = await enviarWhatsappDeRegistro(deps, "valoracion", 7);
    assert.deepEqual(r, { ok: false, mensaje: "Sin permisos" });
    assert.deepEqual(registro, { envios: [], intentos: [], lecturas: [] });
  });

  it("rechaza un módulo o un número de registro inválidos", async () => {
    for (const [modulo, id] of [["pacientes", 1], ["valoracion", 0], ["valoracion", -3], ["captacion", 1.5]] as const) {
      const { deps, registro } = dependencias();
      const r = await enviarWhatsappDeRegistro(deps, modulo, id);
      assert.equal(r.ok, false);
      assert.equal(registro.envios.length + registro.lecturas.length, 0);
    }
  });

  it("sin plantilla configurada lo explica y no llama a Meta ni lee al paciente", async () => {
    const { deps, registro } = dependencias({ plantilla: async () => null });
    const r = await enviarWhatsappDeRegistro(deps, "captacion", 7);
    assert.equal(r.ok, false);
    assert.match(r.mensaje, /Plantilla no configurada/);
    assert.deepEqual(registro, { envios: [], intentos: [], lecturas: [] });
  });

  it("sin credenciales de WhatsApp no simula el envío", async () => {
    const { deps, registro } = dependencias({ whatsappConfigurado: () => false });
    const r = await enviarWhatsappDeRegistro(deps, "captacion", 7);
    assert.equal(r.ok, false);
    assert.match(r.mensaje, /no está configurado/);
    assert.equal(registro.envios.length, 0);
    assert.equal(registro.intentos.length, 0);
  });

  it("explica cada dato que falta sin exponer documento ni celular", async () => {
    const casos: [Partial<DependenciasEnvio>, RegExp][] = [
      [{ documentoDelRegistro: async () => null }, /no existe/],
      [{ documentoDelRegistro: async () => ({ documento: "  " }) }, /no tiene documento/],
      [{ celularDelPaciente: async () => null }, /No se encontró el paciente/],
      [{ celularDelPaciente: async () => ({ celular: null }) }, /no tiene celular/],
      [{ celularDelPaciente: async () => ({ celular: "12345" }) }, /formato válido/],
    ];
    for (const [cambio, esperado] of casos) {
      const { deps, registro } = dependencias(cambio);
      const r = await enviarWhatsappDeRegistro(deps, "valoracion", 7);
      assert.equal(r.ok, false);
      assert.match(r.mensaje, esperado);
      assert.ok(!r.mensaje.includes(DOCUMENTO) && !r.mensaje.includes("12345"), r.mensaje);
      assert.equal(registro.envios.length, 0);
    }
  });

  it("si Meta rechaza el envío, el mensaje y el registro no llevan el número completo", async () => {
    const { deps, registro } = dependencias({
      enviar: async () => ({ ok: false, wamid: null, error: "[131030] Recipient 573000001234 not allowed" }),
    });
    const r = await enviarWhatsappDeRegistro(deps, "valoracion", 7);
    assert.equal(r.ok, false);
    assert.ok(!r.mensaje.includes("573000001234"), r.mensaje);
    assert.equal(registro.intentos.length, 1);
    assert.equal(registro.intentos[0]?.ok, false);
    assert.ok(!JSON.stringify(registro.intentos).includes("573000001234"));
  });
});

describe("destinatario correcto y sin repeticiones", () => {
  it("no envía si ese número es de otro tipo de documento", async () => {
    const { deps, registro } = dependencias({
      documentoDelRegistro: async () => ({ documento: DOCUMENTO, tipo: "PA" }),
      celularDelPaciente: async () => ({ celular: CELULAR, tipoDocumento: "CEDULA CIUDADANIA" }),
    });
    const r = await enviarWhatsappDeRegistro(deps, "captacion", 1);
    assert.equal(r.ok, false);
    assert.match(r.mensaje, /otro tipo de documento/);
    assert.equal(registro.envios.length, 0);
  });

  it("con enlace directo al paciente, o un tipo histórico, no bloquea", () => {
    assert.equal(esOtroDocumento("CC", "CEDULA CIUDADANIA"), false);
    assert.equal(esOtroDocumento("CC", "13"), false);
    assert.equal(esOtroDocumento(null, "PASAPORTE"), false);
    assert.equal(esOtroDocumento("CC", "PASAPORTE"), true);
  });

  it("no repite el envío reciente", async () => {
    const { deps, registro } = dependencias({ enviadoHacePoco: async () => true });
    const r = await enviarWhatsappDeRegistro(deps, "valoracion", 1);
    assert.equal(r.ok, false);
    assert.equal(registro.envios.length, 0);
  });

  it("un fallo de lectura se dice como fallo y no envía", async () => {
    const { deps, registro } = dependencias({
      celularDelPaciente: async () => {
        throw new Error("57014");
      },
    });
    const r = await enviarWhatsappDeRegistro(deps, "valoracion", 1);
    assert.match(r.mensaje, /No se pudo consultar/);
    assert.equal(registro.envios.length, 0);
  });
});
