/** @jsxRuntime automatic */
// (Pragma para que las pruebas —tsx con jsx: "preserve" en tsconfig— compilen el JSX igual que Next; no cambia el build.)
import type { ReactNode } from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatoInstante, type Dia } from "@/lib/fechas";
import type { InformeAcm, InformeAerocivil, InformePae, InformePme, TablaCantidad, TablaHMT } from "@/lib/informes-captacion";
import {
  ACM_FILA_MM,
  ACM_SEPARACION_MM,
  altoTarjetaAcm,
  distribuirTarjetas,
  periodoInforme,
  sumaHmt,
  type TarjetaAcm,
} from "@/lib/informes-captacion-pdf";

// Informes de captación en PDF, réplica de tcpdf/Informe{ACM,Aerocivil,PME,PAE}_PDF.php de SISRES (rama
// estadisticas-servicios-2026-11). Se maqueta en mm, como TCPDF, con posición absoluta en los formatos de una hoja.
//
// Diferencia deliberada: SISRES dibuja ACM y Aerocivil para 297 mm de ancho (x hasta 287) sobre hoja carta horizontal
// (279,4 mm), así que su borde derecho sale cortado. Aquí se conserva la estructura y se escala en horizontal (×AJUSTE)
// para que quepa en carta con 10 mm de margen.

// Sin guiones de partición: react-pdf parte palabras («AEROP-UERTO») en las celdas angostas; TCPDF no lo hace. Es un
// ajuste global de react-pdf (aplica a todos sus PDF del proceso): ninguno de los otros formatos depende de partir palabras.
Font.registerHyphenationCallback((palabra) => [palabra]);

const mm = (n: number) => (n * 72) / 25.4;
const TEAL = "#1B6368"; // rgb(27, 99, 104) de SISRES
const GRIS_CABECERA = "#F1F5F9";
const GRIS_TOTAL = "#F8F9FA";
const BORDE = { borderWidth: 0.5, borderColor: "#000", borderStyle: "solid" as const };

const ANCHO_CARTA_H = 279.4;
const MARGEN = 10;
const ANCHO_UTIL = ANCHO_CARTA_H - 2 * MARGEN;
/** SISRES maqueta 277 mm útiles; carta horizontal da 259,4. */
const AJUSTE = ANCHO_UTIL / 277;
const x = (sisres: number) => MARGEN + (sisres - MARGEN) * AJUSTE;
const w = (sisres: number) => sisres * AJUSTE;

const s = StyleSheet.create({
  page: { fontFamily: "Helvetica", fontSize: 7, color: "#000" },
  abs: { position: "absolute" },
  // Margen negativo del grosor del borde: las celdas vecinas comparten línea en vez de dibujar dos.
  celda: { ...BORDE, justifyContent: "center", alignItems: "center", paddingHorizontal: mm(0.8), marginRight: -0.5, marginBottom: -0.5 },
  bold: { fontFamily: "Helvetica-Bold" },
  fila: { flexDirection: "row" },
});

interface Comunes {
  desde: Dia;
  hasta: Dia;
  aeropuerto: string;
  logo?: Buffer;
  /** Momento de generación (inyectable para pruebas). */
  ahora?: Date;
}

/** Celda de tabla: borde fino, texto centrado vertical, cabecera en negrita con fondo gris (como celda() de SISRES). */
function Celda({
  ancho,
  alto,
  children,
  cabecera = false,
  alinear = "center",
  tam,
  fondo,
}: {
  ancho: number;
  alto: number;
  children: ReactNode;
  cabecera?: boolean;
  alinear?: "left" | "center" | "right";
  tam?: number;
  fondo?: string;
}) {
  const estilo = {
    ...s.celda,
    width: mm(ancho),
    height: mm(alto),
    alignItems: (alinear === "left" ? "flex-start" : alinear === "right" ? "flex-end" : "center") as "flex-start" | "flex-end" | "center",
    backgroundColor: fondo ?? (cabecera ? GRIS_CABECERA : undefined),
  };
  return (
    <View style={estilo}>
      <Text style={[{ fontSize: tam ?? (cabecera ? 6.5 : 7), textAlign: alinear }, cabecera ? s.bold : {}]}>{children}</Text>
    </View>
  );
}

function Logo({ logo, izquierda, arriba, ancho }: { logo?: Buffer; izquierda: number; arriba: number; ancho: number }) {
  if (!logo) return null;
  return (
    // eslint-disable-next-line jsx-a11y/alt-text -- el <Image> de react-pdf no es un <img> HTML y no admite alt
    <Image style={[s.abs, { left: mm(izquierda), top: mm(arriba), width: mm(ancho) }]} src={{ data: logo, format: "png" }} />
  );
}

const nombreAeropuerto = (a: string) => (a.trim() ? a.trim().toUpperCase() : "TODOS");

// ─── Aerocivil (formato oficial GSAP2.2-8-02) ───────────────────────────────

export function InformeAerocivilPdf({ d, desde, hasta, aeropuerto, logo }: Comunes & { d: InformeAerocivil }) {
  const periodo = periodoInforme(desde, hasta);
  const h = 6;
  const colsA: [string, number][] = [
    ["HOMBRES", d.hombres],
    ["MUJERES", d.mujeres],
    ["No PASAJEROS", d.pasajeros],
    ["No TRIPULANTES", d.tripulantes],
    ["No EMPLEADOS AEROPUERTO", d.empleados],
    ["No ACCIDENTES", d.accidentes],
    ["No ENFERMOS", d.enfermos],
    ["REMISIONES", d.remisiones],
    ["No VISITANTES", d.visitantes],
  ];
  const wA = ANCHO_UTIL / colsA.length;

  const patologias = Object.entries(d.patologias);
  const porFila = 8;
  const wP = ANCHO_UTIL / porFila;
  const bloquesPat: [string, number][][] = [];
  for (let i = 0; i < patologias.length; i += porFila) bloquesPat.push(patologias.slice(i, i + porFila));
  const yPat = 39 + 2 * h + 4;
  const yBloque = yPat + bloquesPat.length * (11 + h) + 4;
  const yVuelo = yBloque + 2 * h + 4;
  const totalGrupo = sumaHmt(d.grupoEtareo);

  return (
    <Document title="Informe Aerocivil" author="AEROSANIDAD" creator="SISMANTO">
      <Page size="LETTER" orientation="landscape" style={s.page}>
        <Logo logo={logo} izquierda={ANCHO_CARTA_H - MARGEN - 20} arriba={3} ancho={20} />
        <View style={[s.abs, { left: mm(MARGEN), top: mm(6), width: mm(w(230)) }]}>
          <Text style={[s.bold, { fontSize: 10, textAlign: "center", lineHeight: 1.15 }]}>
            SECRETARIA SISTEMAS OPERACIONALES- DIRECCION DE SEGURIDAD Y SUPERVISION GRUPO SANIDAD AEROPORTUARIA
          </Text>
          <Text style={[s.bold, { fontSize: 10, textAlign: "center", lineHeight: 1.15 }]}>INFORME ACTIVIDADES MEDICAS MENSUALES</Text>
        </View>
        <View style={[s.abs, { left: mm(MARGEN), top: mm(21), width: mm(ANCHO_UTIL), borderTopWidth: mm(0.3), borderTopColor: TEAL }]} />

        <Text style={[s.abs, s.bold, { left: mm(MARGEN), top: mm(23.5), fontSize: 9 }]}>AEROPUERTO:   {nombreAeropuerto(aeropuerto)}</Text>
        <Text style={[s.abs, s.bold, { left: mm(MARGEN), top: mm(29.5), fontSize: 9 }]}>TOTAL PACIENTES:</Text>
        <Text style={[s.abs, s.bold, { left: mm(x(55)), top: mm(29.5), fontSize: 9 }]}>{d.totalPacientes}</Text>
        <Text style={[s.abs, s.bold, { left: mm(x(100)), top: mm(29.5), fontSize: 9 }]}>PERIODO</Text>
        <Text style={[s.abs, s.bold, { left: mm(x(125)), top: mm(29.5), fontSize: 9 }]}>{periodo.etiqueta}</Text>
        {periodo.mes && <Text style={[s.abs, s.bold, { left: mm(x(175)), top: mm(29.5), fontSize: 9 }]}>Año: {periodo.anio}</Text>}

        {/* Total atendidos (arriba a la derecha) */}
        <View style={[s.abs, { left: mm(x(220)), top: mm(23) }]}>
          <View style={s.fila}>
            {["SERVICIO MÉDICO", "EXTERNOS", "TOTAL"].map((c) => (
              <Celda key={c} ancho={w(22)} alto={h} cabecera tam={6}>
                {c}
              </Celda>
            ))}
          </View>
          <View style={s.fila}>
            {[d.totalServicio, d.totalExterno, d.totalServicio + d.totalExterno].map((v, i) => (
              <Celda key={i} ancho={w(22)} alto={h}>
                {v}
              </Celda>
            ))}
          </View>
        </View>

        {/* Hombres / mujeres / condiciones */}
        <View style={[s.abs, { left: mm(MARGEN), top: mm(39) }]}>
          <View style={s.fila}>
            {colsA.map(([c]) => (
              <Celda key={c} ancho={wA} alto={h} cabecera tam={5.5}>
                {c}
              </Celda>
            ))}
          </View>
          <View style={s.fila}>
            {colsA.map(([c, v]) => (
              <Celda key={c} ancho={wA} alto={h}>
                {v}
              </Celda>
            ))}
          </View>
        </View>

        {/* Patologías, 8 por fila */}
        <View style={[s.abs, { left: mm(MARGEN), top: mm(yPat) }]}>
          {bloquesPat.map((bloque, i) => (
            <View key={i}>
              <View style={s.fila}>
                {bloque.map(([p]) => (
                  <Celda key={p} ancho={wP} alto={11} cabecera tam={5.8}>
                    {p}
                  </Celda>
                ))}
              </View>
              <View style={s.fila}>
                {bloque.map(([p, n]) => (
                  <Celda key={p} ancho={wP} alto={h}>
                    {n}
                  </Celda>
                ))}
              </View>
            </View>
          ))}
        </View>

        {/* Inyecciones / curaciones / silla / ambulancia */}
        <View style={[s.abs, { left: mm(MARGEN), top: mm(yBloque) }]}>
          <View style={s.fila}>
            {["INYECCIONES", "CURACIONES", "SILLA RUEDAS", "AMBULANCIA"].map((c) => (
              <Celda key={c} ancho={w(22)} alto={h} cabecera>
                {c}
              </Celda>
            ))}
          </View>
          <View style={s.fila}>
            {[d.inyecciones, d.curaciones, d.sillaRuedas, d.ambulancia].map((v, i) => (
              <Celda key={i} ancho={w(22)} alto={h}>
                {v}
              </Celda>
            ))}
          </View>
        </View>

        {/* Tipo de vuelo */}
        <View style={[s.abs, { left: mm(MARGEN), top: mm(yVuelo) }]}>
          <View style={s.fila}>
            <Celda ancho={w(30)} alto={h} cabecera alinear="left">
              TIPO DE VUELO
            </Celda>
            <Celda ancho={w(20)} alto={h} cabecera>
              H
            </Celda>
            <Celda ancho={w(20)} alto={h} cabecera>
              M
            </Celda>
            <Celda ancho={w(18)} alto={h} cabecera>
              T
            </Celda>
          </View>
          {(
            [
              ["Vuelo Comercial", d.vueloComercial],
              ["Vuelo Ambulancia", d.vueloAmbulancia],
            ] as const
          ).map(([rotulo, c]) => (
            <View key={rotulo} style={s.fila}>
              <Celda ancho={w(30)} alto={h} alinear="left">
                {rotulo}
              </Celda>
              <Celda ancho={w(20)} alto={h}>
                {c.H}
              </Celda>
              <Celda ancho={w(20)} alto={h}>
                {c.M}
              </Celda>
              <Celda ancho={w(18)} alto={h}>
                {c.T}
              </Celda>
            </View>
          ))}
        </View>

        {/* Grupo etáreo (H / M, como el formato) */}
        <View style={[s.abs, { left: mm(x(100)), top: mm(yBloque) }]}>
          <View style={s.fila}>
            <Celda ancho={w(45)} alto={h} cabecera alinear="left">
              GRUPO ETÁREO
            </Celda>
            <Celda ancho={w(20)} alto={h} cabecera>
              HOMBRE
            </Celda>
            <Celda ancho={w(20)} alto={h} cabecera>
              MUJER
            </Celda>
          </View>
          {Object.entries(d.grupoEtareo).map(([rango, c]) => (
            <View key={rango} style={s.fila}>
              <Celda ancho={w(45)} alto={h} alinear="left">
                {rango}
              </Celda>
              <Celda ancho={w(20)} alto={h}>
                {c.H}
              </Celda>
              <Celda ancho={w(20)} alto={h}>
                {c.M}
              </Celda>
            </View>
          ))}
          <View style={s.fila}>
            <Celda ancho={w(45)} alto={h} cabecera alinear="left">
              TOTAL
            </Celda>
            <Celda ancho={w(20)} alto={h} cabecera tam={7}>
              {totalGrupo.H}
            </Celda>
            <Celda ancho={w(20)} alto={h} cabecera tam={7}>
              {totalGrupo.M}
            </Celda>
          </View>
        </View>

        {d.ambulanciaExternaSinPaciente > 0 && (
          <Text style={[s.abs, { left: mm(x(190)), top: mm(yBloque), width: mm(ANCHO_CARTA_H - MARGEN - x(190)), fontSize: 6.5, color: "#555" }]}>
            Nota: AMBULANCIA incluye {d.ambulanciaExternaSinPaciente} ambulancia(s) externa(s) registrada(s) sin paciente; no se cuentan como
            pacientes en ningún otro total.
          </Text>
        )}

        <Text style={[s.abs, { left: mm(MARGEN), top: mm(195), fontSize: 9 }]}>NOMBRE DEL MÉDICO: ________________________________________</Text>
        <View style={[s.abs, { left: mm(ANCHO_CARTA_H - MARGEN - 47), top: mm(195), width: mm(47) }]}>
          {["GSAP2.2-8-02", "Versión 01", "Abril 22-08"].map((l) => (
            <Text key={l} style={{ fontSize: 7, fontFamily: "Helvetica-Oblique", color: "#646464", textAlign: "right" }}>
              {l}
            </Text>
          ))}
        </View>
      </Page>
    </Document>
  );
}

// ─── ACM (consolidado, 4 columnas tipo mampostería) ─────────────────────────

const ACM_COLUMNAS = 4;
const ACM_COL_X = [10, 80, 150, 220].map(x);
const ACM_COL_W = w(66);
const ACM_Y_INICIO = 31;
const ACM_Y_FIN = 205;

export function tarjetasAcm(d: InformeAcm): TarjetaAcm[] {
  return [
    { titulo: "Tipo de Atención", modo: "hmt", filas: d.tipoAtencion, extra: d.resultadoAutorizacion },
    { titulo: "Condición", modo: "hmt", filas: d.condicion },
    { titulo: "Condición Accidente de Tránsito", modo: "hmt", filas: d.condicionTransito },
    { titulo: "Identidad", modo: "hmt", filas: d.identidad },
    { titulo: "Accidentes Especiales", modo: "hmt", filas: d.accidentesEspeciales },
    { titulo: "Grupo Etáreo en Años", modo: "hmt", filas: d.grupoEtareo },
    { titulo: "Notificación Obligatoria", modo: "hmt", filas: d.notificacionObligatoria },
    { titulo: "Tipos de Vuelo", modo: "hmt", filas: d.tipoVuelo },
    { titulo: "Patologías más Frecuentes", modo: "cantidad", filas: d.patologiaSistema },
    { titulo: "Otros", modo: "cantidad", filas: d.otraPatologia },
    { titulo: "Post Operatorios Varios", modo: "cantidad", filas: d.postOperatorio },
    { titulo: "Emergencias", modo: "cantidad", filas: d.emergencias },
  ];
}

function TarjetaAcmVista({ t }: { t: TarjetaAcm }) {
  const f = ACM_FILA_MM;
  const hmt = t.modo === "hmt";
  const numW = hmt ? 8 : 12;
  const labelW = ACM_COL_W - (hmt ? 3 * numW : numW);
  const tam = 6.3;
  const filaHmt = (etq: string, c: { H: number; M: number; T: number }, extra = false, fondo?: string, negrita = false) => (
    <View key={`${extra ? ">" : ""}${etq}`} style={s.fila}>
      <Celda ancho={labelW} alto={f} alinear="left" tam={tam} fondo={fondo}>
        {negrita ? <Text style={s.bold}>{etq}</Text> : extra ? `  > ${etq}` : etq}
      </Celda>
      {[c.H, c.M, c.T].map((v, i) => (
        <Celda key={i} ancho={numW} alto={f} tam={tam} fondo={fondo}>
          {negrita ? <Text style={s.bold}>{v}</Text> : v}
        </Celda>
      ))}
    </View>
  );
  return (
    <View wrap={false} style={{ marginBottom: mm(ACM_SEPARACION_MM) }}>
      <View style={[s.celda, { width: mm(ACM_COL_W), height: mm(f + 0.6), backgroundColor: TEAL }]}>
        <Text style={[s.bold, { fontSize: 7, color: "#fff" }]}>{t.titulo.toUpperCase()}</Text>
      </View>
      {hmt && (
        <View style={s.fila}>
          <Celda ancho={labelW} alto={f} cabecera tam={6}>
            {""}
          </Celda>
          {["H", "M", "T"].map((c) => (
            <Celda key={c} ancho={numW} alto={f} cabecera tam={6}>
              {c}
            </Celda>
          ))}
        </View>
      )}
      {hmt
        ? Object.entries(t.filas as TablaHMT).map(([etq, c]) => filaHmt(etq, c))
        : Object.entries(t.filas as TablaCantidad).map(([etq, n]) => (
            <View key={etq} style={s.fila}>
              {/* Las categorías largas («POST OPERATORIOS CARDIOVASCULARES, TORACICAS Y ABDOMINALES») bajan de letra para no cortarse. */}
              <Celda ancho={labelW} alto={f} alinear="left" tam={etq.length > 40 ? 4.6 : tam}>
                {etq}
              </Celda>
              <Celda ancho={numW} alto={f} tam={tam}>
                {n}
              </Celda>
            </View>
          ))}
      {t.extra && Object.entries(t.extra).map(([etq, c]) => filaHmt(etq, c, true))}
      {hmt && filaHmt("TOTAL", sumaHmt(t.filas as TablaHMT), false, GRIS_TOTAL, true)}
    </View>
  );
}

export function InformeAcmPdf({ d, desde, hasta, aeropuerto, logo, ahora = new Date() }: Comunes & { d: InformeAcm }) {
  const periodo = periodoInforme(desde, hasta);
  const tarjetas = tarjetasAcm(d);
  const paginas = distribuirTarjetas(tarjetas.map(altoTarjetaAcm), ACM_COLUMNAS, ACM_Y_FIN - ACM_Y_INICIO);
  const generado = formatoInstante(ahora, { hour12: false });

  return (
    <Document title="Informe ACM" author="AEROSANIDAD" creator="SISMANTO">
      {paginas.map((columnas, p) => (
        <Page key={p} size="LETTER" orientation="landscape" style={s.page}>
          <Logo logo={logo} izquierda={MARGEN} arriba={6} ancho={18} />
          <Text style={[s.abs, s.bold, { left: mm(32), top: mm(7), fontSize: 12, color: TEAL }]}>
            INFORME ACM — CAPTACIÓN DE PACIENTES AEROPORTUARIOS
          </Text>
          <Text style={[s.abs, { left: mm(32), top: mm(13.5), fontSize: 7, color: "#5A5A5A" }]}>Generado: {generado}</Text>
          <View style={[s.abs, { left: mm(MARGEN), top: mm(19), width: mm(ANCHO_UTIL), borderTopWidth: mm(0.3), borderTopColor: TEAL }]} />

          {p === 0 && (
            <>
              <Text style={[s.abs, s.bold, { left: mm(MARGEN), top: mm(22.5), fontSize: 9 }]}>
                {periodo.rango} — {aeropuerto.trim() || "Todos los aeropuertos"}
              </Text>
              <View
                style={[
                  s.abs,
                  { left: mm(ANCHO_CARTA_H - MARGEN - 60), top: mm(21), width: mm(60), height: mm(7), backgroundColor: TEAL, justifyContent: "center" },
                ]}
              >
                <Text style={[s.bold, { fontSize: 10.5, color: "#fff", textAlign: "center" }]}>PACIENTES ATENDIDOS: {d.totalPacientes}</Text>
              </View>
            </>
          )}

          {columnas.map((indices, c) => (
            <View key={c} style={[s.abs, { left: mm(ACM_COL_X[c]), top: mm(ACM_Y_INICIO), width: mm(ACM_COL_W) }]}>
              {indices.map((i) => (
                <TarjetaAcmVista key={i} t={tarjetas[i]} />
              ))}
            </View>
          ))}
        </Page>
      ))}
    </Document>
  );
}

// ─── PME y PAE (carta vertical, tabla simple) ───────────────────────────────

const sv = StyleSheet.create({
  page: { fontFamily: "Helvetica", fontSize: 8.5, paddingTop: mm(30), paddingBottom: mm(20), paddingHorizontal: mm(20) },
  titulo: { fontFamily: "Helvetica-Bold", fontSize: 11, textAlign: "center", marginBottom: mm(1.5) },
  periodo: { fontSize: 9, textAlign: "center", marginBottom: mm(1.5) },
});

function EncabezadoVertical({ logo, ancho, lineas, periodo }: { logo?: Buffer; ancho: number; lineas: string[]; periodo: string }) {
  return (
    <>
      {logo && (
        // eslint-disable-next-line jsx-a11y/alt-text -- el <Image> de react-pdf no es un <img> HTML y no admite alt
        <Image fixed style={[s.abs, { left: mm(15), top: mm(8), width: mm(ancho) }]} src={{ data: logo, format: "png" }} />
      )}
      {lineas.map((l) => (
        <Text key={l} style={sv.titulo}>
          {l}
        </Text>
      ))}
      <Text style={sv.periodo}>{periodo}</Text>
    </>
  );
}

const periodoVertical = (desde: Dia, hasta: Dia) => {
  const p = periodoInforme(desde, hasta);
  return p.mes ? `Periodo: ${p.mes} de ${p.anio}` : `Periodo: ${p.rango.replace(/^Del/, "del")}`;
};

export function InformePmePdf({ d, desde, hasta, aeropuerto, logo }: Comunes & { d: InformePme }) {
  const wDesc = 150;
  const wNum = 25;
  return (
    <Document title="Informe PME" author="AEROSANIDAD" creator="SISMANTO">
      <Page size="LETTER" style={sv.page}>
        <EncabezadoVertical
          logo={logo}
          ancho={26}
          lineas={[`AEROPUERTO ${nombreAeropuerto(aeropuerto)}`, "INFORME MENSUAL DE PROCEDIMIENTOS MEDICOS Y ENFERMERIA"]}
          periodo={periodoVertical(desde, hasta)}
        />
        <View style={{ marginTop: mm(4) }}>
          <View style={s.fila}>
            <Celda ancho={wDesc} alto={8} tam={9} fondo="#fff" cabecera>
              DESCRIPCION
            </Celda>
            <Celda ancho={wNum} alto={8} tam={9} fondo="#fff" cabecera>
              TOTAL
            </Celda>
          </View>
          {Object.entries(d.conteo).map(([desc, n]) => (
            <View key={desc} style={s.fila} wrap={false}>
              <Celda ancho={wDesc} alto={6} alinear="left" tam={8.5}>
                {desc}
              </Celda>
              <Celda ancho={wNum} alto={6} tam={8.5}>
                {n}
              </Celda>
            </View>
          ))}
          <View style={s.fila} wrap={false}>
            <Celda ancho={wDesc} alto={7} alinear="left" cabecera tam={9}>
              TOTALES
            </Celda>
            <Celda ancho={wNum} alto={7} cabecera tam={9}>
              {d.total}
            </Celda>
          </View>
        </View>
      </Page>
    </Document>
  );
}

export function InformePaePdf({ d, desde, hasta, aeropuerto, logo }: Comunes & { d: InformePae }) {
  const wDesc = 110;
  const wNum = 30;
  const fuera = Object.entries(d.fueraCatalogo.detalle).map(([nombre, n]) => `${nombre} (${n})`);
  const columnas = ["EMPLEADOS", "PASAJEROS", "TOTAL"] as const;
  return (
    <Document title="Informe PAE" author="AEROSANIDAD" creator="SISMANTO">
      <Page size="LETTER" style={[sv.page, { paddingTop: mm(28), paddingBottom: mm(15) }]}>
        <EncabezadoVertical
          logo={logo}
          ancho={22}
          lineas={[`AEROPUERTO: ${nombreAeropuerto(aeropuerto)}`, "INFORME DE PACIENTES ATENDIDOS POR EMPRESA"]}
          periodo={periodoVertical(desde, hasta)}
        />
        <View style={{ marginTop: mm(3) }}>
          <View style={s.fila}>
            <Celda ancho={wDesc} alto={6} cabecera tam={8}>
              EMPRESA
            </Celda>
            {columnas.map((c) => (
              <Celda key={c} ancho={wNum} alto={6} cabecera tam={8}>
                {c}
              </Celda>
            ))}
          </View>
          {Object.entries(d.conteo).map(([empresa, c]) => (
            <View key={empresa} style={s.fila} wrap={false}>
              <Celda ancho={wDesc} alto={4.6} alinear="left" tam={7.5}>
                {empresa}
              </Celda>
              {columnas.map((k) => (
                <Celda key={k} ancho={wNum} alto={4.6} tam={7.5}>
                  {c[k]}
                </Celda>
              ))}
            </View>
          ))}
          <View style={s.fila} wrap={false}>
            <Celda ancho={wDesc} alto={6} alinear="left" cabecera tam={8}>
              TOTAL
            </Celda>
            {columnas.map((k) => (
              <Celda key={k} ancho={wNum} alto={6} cabecera tam={8}>
                {d.totalGeneral[k]}
              </Celda>
            ))}
          </View>
        </View>
        {d.fueraCatalogo.total > 0 && (
          <Text style={[s.bold, { fontSize: 7.5, color: "#B42828", marginTop: mm(3) }]}>
            ATENCION: {d.fueraCatalogo.total} registro(s) con aerolínea fuera del catálogo activo, NO incluidos en la tabla: {fuera.join(", ")}.
          </Text>
        )}
      </Page>
    </Document>
  );
}
