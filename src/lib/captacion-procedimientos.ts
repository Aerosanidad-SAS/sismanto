import { z } from "zod";
import { EMERGENCIAS_TIPO, PROCEDIMIENTOS, TIPOS_IDENTIFICACION } from "@/lib/captacion";

// Captación: registro de «solo procedimiento o emergencia»: ambulancias externas y otros procedimientos sin paciente
// (migración 144), o con el paciente cuando se registra desde el formulario de captación (migración 184).
// Un envío = un lote de líneas «procedimiento + cantidad (1–99)»; cada línea es una fila y las une `lote`.
// Todo lo de aquí es puro (sin base de datos) para poder probarlo con datos inventados.

/** Procedimientos que se pueden registrar solos: los del catálogo de captación, sin NINGUNO / NO APLICA. */
export const PROCEDIMIENTOS_EXTERNOS: readonly string[] = PROCEDIMIENTOS.filter((p) => p !== "NINGUNO" && p !== "NO APLICA");

/** Línea con la que se guarda una emergencia sin procedimientos: los informes no la cuentan y la pantalla no la muestra. */
export const SIN_PROCEDIMIENTO = "NINGUNO";

export const CANTIDAD_MIN = 1;
export const CANTIDAD_MAX = 99;

const lineaSchema = z.object({
  procedimiento: z
    .string()
    .trim()
    .refine((p) => PROCEDIMIENTOS_EXTERNOS.includes(p), "Selecciona un procedimiento de la lista"),
  cantidad: z.coerce
    .number({ error: `La cantidad va de ${CANTIDAD_MIN} a ${CANTIDAD_MAX}` })
    .int(`La cantidad va de ${CANTIDAD_MIN} a ${CANTIDAD_MAX}`)
    .min(CANTIDAD_MIN, `La cantidad va de ${CANTIDAD_MIN} a ${CANTIDAD_MAX}`)
    .max(CANTIDAD_MAX, `La cantidad va de ${CANTIDAD_MIN} a ${CANTIDAD_MAX}`),
});

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .optional()
    .transform((v) => (v ? v : undefined));

const pacienteSchema = z.object({
  paciente_id: z.number().int().positive().optional(),
  tipo_identificacion: z.string().refine((v) => TIPOS_IDENTIFICACION.some((t) => t.codigo === v), "Selecciona el tipo de identificación"),
  numero_identificacion: z.string().trim().min(1, "El número de identificación es obligatorio").max(18, "Máximo 18 caracteres"),
  nombre_paciente: z.string().trim().min(2, "Los nombres y apellidos son obligatorios").max(150, "Máximo 150 caracteres"),
  sexo: textoOpcional(1).refine((v) => v === undefined || v === "F" || v === "M", "Selecciona el sexo"),
  fecha_nacimiento: textoOpcional(10).refine((v) => v === undefined || /^\d{4}-\d{2}-\d{2}$/.test(v), "Fecha de nacimiento inválida"),
});

/**
 * Obligatorios fijos: fecha, aeropuerto y al menos una línea (o una emergencia). No pasa por los campos obligatorios configurables de la
 * captación completa (migración 086). `lote` lo genera el formulario (llave de idempotencia ante un doble clic); si no
 * viene, el servidor lo crea.
 */
export const captacionProcedimientosSchema = z
  .object({
    lote: z.string().guid("Lote inválido").optional(),
    // "yyyy-MM-ddTHH:mm" en hora de Colombia (el servidor lo convierte con aTimestamptzColombia)
    fecha_atencion: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Fecha y hora inválidas"),
    aeropuerto_atencion: z.string().trim().min(1, "Selecciona el aeropuerto").max(150, "Máximo 150 caracteres"),
    emergencia_tipo: z
      .string()
      .trim()
      .refine((v) => v === "" || (EMERGENCIAS_TIPO as readonly string[]).includes(v), "Tipo de emergencia inválido")
      .optional()
      .transform((v) => (v ? v : undefined)),
    notas: z
      .string()
      .trim()
      .max(2000, "Máximo 2000 caracteres")
      .optional()
      .transform((v) => (v ? v : undefined)),
    /** Solo desde el formulario de captación. */
    paciente: pacienteSchema.optional(),
    lineas: z.array(lineaSchema).max(30, "Máximo 30 líneas"),
  })
  .superRefine((d, ctx) => {
    if (d.lineas.length === 0 && !d.emergencia_tipo) {
      ctx.addIssue({ code: "custom", path: ["lineas"], message: "Agrega al menos un procedimiento" });
    }
    const vistos = new Set<string>();
    d.lineas.forEach((l, i) => {
      if (vistos.has(l.procedimiento)) {
        ctx.addIssue({
          code: "custom",
          path: ["lineas", i, "procedimiento"],
          message: "Procedimiento repetido: suma las cantidades en una sola línea",
        });
      }
      vistos.add(l.procedimiento);
    });
  });

/** Errores de cantidad por posición de línea, para mostrarlos junto a su campo. */
export function erroresDeCantidad(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<number, string> {
  const errores: Record<number, string> = {};
  for (const { path, message } of issues) {
    if (path[0] === "lineas" && typeof path[1] === "number" && path[2] === "cantidad") errores[path[1]] ??= message;
  }
  return errores;
}

export type CaptacionProcedimientosInput = z.input<typeof captacionProcedimientosSchema>;
export type CaptacionProcedimientosDatos = z.output<typeof captacionProcedimientosSchema>;

/**
 * ¿El INSERT falló porque ese lote ya estaba guardado? Es la violación de unicidad (23505) del índice
 * (lote, procedimiento) de la migración 144; el esquema ya impide repetir un procedimiento dentro de un envío.
 */
export function esEnvioRepetido(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "23505";
}

/** Una fila de `captacion_procedimientos` tal como la lista la lee. */
export interface FilaProcedimientoGuardada {
  id: number;
  lote: string;
  fecha_atencion: string;
  aeropuerto_atencion: string;
  procedimiento: string;
  cantidad: number;
  emergencia_tipo: string | null;
  notas: string | null;
  paciente_id?: number | null;
  tipo_identificacion?: string | null;
  numero_identificacion?: string | null;
  nombre_paciente?: string | null;
  sexo?: string | null;
  fecha_nacimiento?: string | null;
  registrado_por_id?: string | null;
  nombre_registrado_por: string | null;
  created_at: string;
}

export interface LoteProcedimientos {
  lote: string;
  fecha_atencion: string;
  aeropuerto_atencion: string;
  emergencia_tipo: string | null;
  notas: string | null;
  paciente: { id: number | null; tipo: string; numero: string; nombre: string; sexo: string | null; fecha_nacimiento: string | null } | null;
  registrado_por_id: string | null;
  nombre_registrado_por: string | null;
  lineas: { id: number; procedimiento: string; cantidad: number }[];
  totalCantidad: number;
}

/** Une las líneas de un mismo lote en un registro; los lotes salen en el orden en que aparece su primera línea. */
export function agruparPorLote(filas: readonly FilaProcedimientoGuardada[]): LoteProcedimientos[] {
  const grupos = new Map<string, LoteProcedimientos>();
  for (const f of filas) {
    let g = grupos.get(f.lote);
    if (!g) {
      g = {
        lote: f.lote,
        fecha_atencion: f.fecha_atencion,
        aeropuerto_atencion: f.aeropuerto_atencion,
        emergencia_tipo: f.emergencia_tipo,
        notas: f.notas,
        paciente: f.numero_identificacion
          ? {
              id: f.paciente_id ?? null,
              tipo: f.tipo_identificacion ?? "",
              numero: f.numero_identificacion,
              nombre: f.nombre_paciente ?? "",
              sexo: f.sexo ?? null,
              fecha_nacimiento: f.fecha_nacimiento ?? null,
            }
          : null,
        registrado_por_id: f.registrado_por_id ?? null,
        nombre_registrado_por: f.nombre_registrado_por,
        lineas: [],
        totalCantidad: 0,
      };
      grupos.set(f.lote, g);
    }
    if (f.procedimiento === SIN_PROCEDIMIENTO) continue;
    g.lineas.push({ id: f.id, procedimiento: f.procedimiento, cantidad: f.cantidad });
    g.totalCantidad += f.cantidad;
  }
  return [...grupos.values()];
}
