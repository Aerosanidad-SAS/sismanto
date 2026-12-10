import { anioDe, diaDelMes, esDia, formatoDia, mesDe, ultimoDiaDelMesDe, type Dia } from "@/lib/fechas";
import type { HMT, TablaCantidad, TablaHMT } from "@/lib/informes-captacion";

// Piezas puras de los informes de captación en PDF (ACM, Aerocivil, PME, PAE): qué informe se pide, cómo se rotula el
// período, cómo se llama el archivo y cómo se reparten las tarjetas del ACM en columnas. Los formatos replican
// tcpdf/Informe*_PDF.php de SISRES; las cifras salen de informes-captacion.ts, las mismas de la pantalla y el Excel.

export const INFORMES_PDF = ["acm", "aerocivil", "pme", "pae"] as const;
export type InformePdf = (typeof INFORMES_PDF)[number];

const ROTULO_ARCHIVO: Record<InformePdf, string> = { acm: "ACM", aerocivil: "Aerocivil", pme: "PME", pae: "PAE" };

export const MESES_INFORME = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
] as const;

/** Valor de ?informe= → informe válido, o null. */
export function parsearInformePdf(valor: string | null | undefined): InformePdf | null {
  const v = (valor ?? "").trim().toLowerCase();
  return (INFORMES_PDF as readonly string[]).includes(v) ? (v as InformePdf) : null;
}

export interface PeriodoInforme {
  /** Mes calendario completo («NOVIEMBRE») si el rango va del día 1 al último del mismo mes; si no, null. */
  mes: string | null;
  anio: number;
  /** «Del 01/11/2026 al 30/11/2026». */
  rango: string;
  /** Lo que va en la casilla PERIODO de los formatos mensuales: el mes si es completo, si no el rango. */
  etiqueta: string;
}

/**
 * Los informes Aerocivil, PME y PAE de SISRES son mensuales (mes + año). SISMANTO filtra por rango libre: si el rango es
 * un mes calendario completo, el PDF lo rotula igual que SISRES; si no, muestra las fechas exactas para no rotular
 * como «NOVIEMBRE» algo que no cubre el mes entero.
 */
export function periodoInforme(desde: Dia, hasta: Dia): PeriodoInforme {
  const rango = `Del ${formatoDia(desde)} al ${formatoDia(hasta)}`;
  const completo =
    diaDelMes(desde) === 1 && anioDe(desde) === anioDe(hasta) && mesDe(desde) === mesDe(hasta) && hasta === ultimoDiaDelMesDe(desde);
  const mes = completo ? MESES_INFORME[mesDe(desde) - 1] : null;
  return { mes, anio: anioDe(desde), rango, etiqueta: mes ?? `${formatoDia(desde)} a ${formatoDia(hasta)}` };
}

/** Mismo nombre que SISRES: Informe_Aerocivil_2026_11.pdf para un mes completo; Informe_ACM_2026-11-03_a_2026-11-20.pdf para un rango. */
export function nombreArchivoPdf(informe: InformePdf, desde: Dia, hasta: Dia): string {
  const rotulo = ROTULO_ARCHIVO[informe];
  const p = periodoInforme(desde, hasta);
  if (p.mes) return `Informe_${rotulo}_${p.anio}_${String(mesDe(desde)).padStart(2, "0")}.pdf`;
  return `Informe_${rotulo}_${desde}_a_${hasta}.pdf`;
}

/** Valida los parámetros del PDF; devuelve el mensaje de error o null. */
export function validarParametrosPdf(informe: string | null, desde: unknown, hasta: unknown): string | null {
  if (!parsearInformePdf(informe)) return "Informe inválido: usa acm, aerocivil, pme o pae";
  if (!esDia(desde) || !esDia(hasta)) return "Fechas inválidas: usa el formato aaaa-mm-dd";
  if (desde > hasta) return "La fecha inicial es posterior a la final";
  return null;
}

export const sumaHmt = (filas: TablaHMT): HMT =>
  Object.values(filas).reduce<HMT>((a, c) => ({ H: a.H + c.H, M: a.M + c.M, T: a.T + c.T }), { H: 0, M: 0, T: 0 });

export const sumaCantidad = (filas: TablaCantidad): number => Object.values(filas).reduce((a, b) => a + b, 0);

// ─── Tarjetas del ACM (layout de 4 columnas «tipo mampostería» de SISRES) ────

/** Alto de una fila de tarjeta, en mm (el mismo de SISRES). */
export const ACM_FILA_MM = 3.6;
/** Separación vertical entre tarjetas de una misma columna, en mm. */
export const ACM_SEPARACION_MM = 3;

export interface TarjetaAcm {
  titulo: string;
  modo: "hmt" | "cantidad";
  filas: TablaHMT | TablaCantidad;
  /** Filas «> …» bajo las de la tabla que no suman en su TOTAL (resultado de autorización bajo tipo de atención). */
  extra?: TablaHMT;
}

/**
 * Alto de la tarjeta en mm: título (+0,6), cabecera H/M/T y TOTAL solo en modo hmt (en modo cantidad SISRES no pone
 * ni cabecera ni total), una fila por categoría y por extra.
 */
export function altoTarjetaAcm(t: Pick<TarjetaAcm, "modo" | "filas" | "extra">): number {
  const filas = Object.keys(t.filas).length + (t.extra ? Object.keys(t.extra).length : 0) + (t.modo === "hmt" ? 2 : 0);
  return ACM_FILA_MM + 0.6 + filas * ACM_FILA_MM;
}

/**
 * Reparte las tarjetas como SISRES: cada una va a la columna más baja; si no cabe hasta `altoUtil`, se abre página
 * nueva con todas las columnas vacías y la tarjeta queda en esa misma columna. Devuelve páginas → columnas → índices.
 */
export function distribuirTarjetas(altos: readonly number[], columnas: number, altoUtil: number): number[][][] {
  const paginas: number[][][] = [];
  let pagina = Array.from({ length: columnas }, () => [] as number[]);
  let y = new Array<number>(columnas).fill(0);
  paginas.push(pagina);
  altos.forEach((alto, i) => {
    let col = 0;
    for (let c = 1; c < columnas; c++) if (y[c] < y[col]) col = c;
    if (y[col] > 0 && y[col] + alto > altoUtil) {
      pagina = Array.from({ length: columnas }, () => [] as number[]);
      paginas.push(pagina);
      y = new Array<number>(columnas).fill(0);
    }
    pagina[col].push(i);
    y[col] += alto + ACM_SEPARACION_MM;
  });
  return paginas;
}
