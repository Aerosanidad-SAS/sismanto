/**
 * Quién puede hacer qué con una captación (includes/captacionAcceso.php de SISRES). Funciones puras: la pantalla muestra
 * los botones y el servidor da el mensaje con estas reglas; quien las hace cumplir es la base (migración 184).
 */

export interface UsuarioCaptacion {
  user_id: string;
  permisos: readonly string[];
  /** Aeropuerto de su sede (`user_profiles.aeropuerto_sede`); null si no tiene. */
  sede: string | null;
}

export interface CaptacionConAutor {
  aeropuerto_atencion: string;
  registrado_por_id: string | null;
}

export interface AccionesCaptacion {
  /** Partes 1 y 2 (paciente y atención). */
  editar: boolean;
  /** Parte 3: cierre SISPRO. */
  cierre: boolean;
  /** Agregar procedimientos o emergencia. */
  procedimientos: boolean;
}

export function accionesCaptacion(c: CaptacionConAutor, u: UsuarioCaptacion): AccionesCaptacion {
  const puede = (p: string) => u.permisos.includes(p);
  if (!puede("captacion.acceso")) return { editar: false, cierre: false, procedimientos: false };
  if (puede("captacion.editar")) return { editar: true, cierre: true, procedimientos: true };
  const mia = c.registrado_por_id === u.user_id;
  const deMiSede = u.sede !== null && c.aeropuerto_atencion === u.sede;
  return {
    editar: mia && deMiSede && puede("captacion.editar.propias"),
    cierre: deMiSede && puede("captacion.editar.cierre"),
    procedimientos: (mia || deMiSede) && puede("captacion.editar.procedimientos"),
  };
}

/** Un registro «solo procedimiento o emergencia» lo edita quien lo hizo, en su sede. */
export function puedeEditarProcedimientos(c: CaptacionConAutor, u: UsuarioCaptacion): boolean {
  return (
    u.permisos.includes("captacion.acceso") &&
    u.permisos.includes("captacion.editar.propias") &&
    c.registrado_por_id === u.user_id &&
    u.sede !== null &&
    c.aeropuerto_atencion === u.sede
  );
}
