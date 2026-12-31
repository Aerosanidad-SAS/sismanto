import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { renderToBuffer } from "@/lib/pdf/render";
import { NextResponse } from "next/server";
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { getDatosInformeCaptacion } from "@/app/api/actions/captacion";
import { auditar } from "@/lib/auditoria";
import {
  calcularInformeAcm,
  calcularInformeAerocivil,
  calcularInformePae,
  calcularInformePme,
} from "@/lib/informes-captacion";
import { EXPORT_INFORMES_MAX_FILAS, validarRangoExport } from "@/lib/informes-captacion-export";
import { nombreArchivoPdf, parsearInformePdf, validarParametrosPdf } from "@/lib/informes-captacion-pdf";
import { InformeAcmPdf, InformeAerocivilPdf, InformePaePdf, InformePmePdf } from "@/lib/pdf/informes-captacion";

// Un informe de captación en PDF (no editable, para enviar a la Aerocivil / al aeropuerto):
// ?informe=acm|aerocivil|pme|pae&desde&hasta&aeropuerto. Mismas cifras que la pantalla y el Excel. Los roles se revisan
// aquí y otra vez dentro de getDatosInformeCaptacion (y la base los exige con RLS).

const error = (mensaje: string, status: number) => NextResponse.json({ error: mensaje }, { status });

export async function GET(request: Request) {
  const perfil = await getProfile();
  if (!perfil || !(await getMisPermisos()).includes("captacion.acceso")) return error("Sin permisos", 403);

  const p = new URL(request.url).searchParams;
  const desde = p.get("desde");
  const hasta = p.get("hasta");
  const aeropuerto = (p.get("aeropuerto") ?? "").trim().slice(0, 150);
  const errorParams = validarParametrosPdf(p.get("informe"), desde, hasta) ?? validarRangoExport(desde, hasta);
  const informe = parsearInformePdf(p.get("informe"));
  if (errorParams || !informe || !desde || !hasta) return error(errorParams ?? "Parámetros inválidos", 400);

  const datos = await getDatosInformeCaptacion(desde, hasta, aeropuerto || undefined);
  if ("error" in datos) return error(datos.error, datos.error === "Sin permisos" ? 403 : 400);
  if (datos.filas.length > EXPORT_INFORMES_MAX_FILAS) {
    return error(`El período tiene más de ${EXPORT_INFORMES_MAX_FILAS} captaciones: acórtalo para exportar`, 413);
  }

  // El logo es opcional: si el archivo no está en el despliegue, el PDF sale igual, sin logo.
  const logo = await readFile(path.join(process.cwd(), "public", "brand", "aerosanidad-pdf.png")).catch(() => undefined);
  const comunes = { desde, hasta, aeropuerto, logo };
  const documentos = {
    acm: () => createElement(InformeAcmPdf, { ...comunes, d: calcularInformeAcm(datos.filas, datos.externos) }),
    aerocivil: () => createElement(InformeAerocivilPdf, { ...comunes, d: calcularInformeAerocivil(datos.filas, datos.externos) }),
    pme: () => createElement(InformePmePdf, { ...comunes, d: calcularInformePme(datos.filas, datos.externos) }),
    pae: () => createElement(InformePaePdf, { ...comunes, d: calcularInformePae(datos.filas, datos.aerolineas) }),
  };

  let buffer: Buffer;
  try {
    // Los componentes devuelven un <Document>; el tipo de createElement no lo sabe (mismo cast que el PDF de captación).
    buffer = await renderToBuffer(documentos[informe]() as unknown as ReactElement<DocumentProps>);
  } catch (e) {
    console.error("[informes-captacion/pdf]", e);
    return error("No se pudo generar el PDF. Inténtalo de nuevo.", 500);
  }

  const archivo = nombreArchivoPdf(informe, desde, hasta);
  await auditar(
    "EXPORTAR",
    "captacion",
    "",
    `Informe ${informe.toUpperCase()} en PDF del ${desde} al ${hasta}; ${aeropuerto ? `aeropuerto ${aeropuerto}` : "todos los aeropuertos"}: ${datos.filas.length} captaciones`,
  );

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${archivo}"`,
      "Cache-Control": "no-store",
    },
  });
}
