// Reglas de pacientes que vienen de SISRES y se comparten entre el servidor y las pantallas. Puro, para probarlo.

/** Largo mínimo del documento al registrar un paciente (insertarPacientes.php: «mínimo 5 caracteres»). */
export const CEDULA_PACIENTE_MIN = 5;

export function cedulaPacienteValida(cedula: string): boolean {
  return cedula.trim().length >= CEDULA_PACIENTE_MIN;
}

