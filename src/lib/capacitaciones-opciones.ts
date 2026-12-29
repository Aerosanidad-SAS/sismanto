/**
 * Columnas de `training_question_options` que puede leer quien RINDE una evaluación: nunca `es_correcta` (migración 121:
 * la base tampoco se la entrega al rol `authenticated`).
 */
export const COLUMNAS_OPCION_PUBLICAS = "id, question_id, orden, texto";

/** `select` anidado de las opciones de cada pregunta: todo solo para quien ve las capacitaciones (`capacitaciones.ver`). */
export function seleccionOpciones(veClave: boolean): string {
  return veClave ? "*" : COLUMNAS_OPCION_PUBLICAS;
}
