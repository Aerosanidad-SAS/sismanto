// Funciones de la base que traían nombres de rol escritos (migración 170). Cada cambio dice qué texto reemplaza,
// el permiso nuevo y los roles que lo reciben para que hoy nadie gane ni pierda acceso. `guarda` es la condición
// bajo la cual se llega a esa línea (otra condición de la misma función ya cortó a los demás roles): la prueba de
// equivalencia compara antes y después solo dentro de esa guarda.
// Lo que queda con un rol escrito a propósito: registrar_evento_conductor exige que el conductor sea OVEM y
// farmacia_puede_contar mira el rol de la tripulación en el turno (vehicle_assignments.rol_en_turno); los dos hablan del
// oficio de otra persona, no del permiso de quien llama.

const TODOS = ["ADMIN", "AEROPUERTO", "ANALISTA", "AUXILIAR_ENFERMERIA", "COORDINACION", "FARMACIA", "GERENCIAL",
  "MANTENIMIENTO", "MEDICO", "OVEM", "REGULACION", "TECNICO", "VISTA"];

export const PERMISOS_ESPECIALES = [
  ["acceso.modulos_operativos", "acceso", "especial", "Entrar a los módulos de operación (sin él, el rol solo ve soporte técnico)",
    TODOS.filter((r) => r !== "TECNICO" && r !== "AEROPUERTO")],
  ["vehiculos.corregir_kilometraje", "vehiculos", "especial", "Corregir una lectura de kilometraje ya registrada", ["ADMIN"]],
  ["vehiculos.registrar_costo_anual", "vehiculos", "especial", "Registrar costos anuales del vehículo (SOAT, seguros, impuestos)", ["ADMIN", "ANALISTA", "MANTENIMIENTO"]],
  ["vehiculos.km_cierre_con_preoperacional", "vehiculos", "especial", "Registrar el kilometraje de cierre de turno, solo del vehículo con preoperacional propio de hoy", ["OVEM"]],
  ["vehiculos.km_cierre_cualquier_vehiculo", "vehiculos", "especial", "Registrar el kilometraje de cierre de turno de cualquier vehículo", ["ADMIN"]],
  ["soporte.gestionar_tickets", "soporte", "especial", "Gestionar tickets de soporte (asignar, responder, cerrar)", ["ADMIN", "ANALISTA", "COORDINACION", "TECNICO"]],
  ["soporte.configurar_catalogos", "soporte", "especial", "Configurar las áreas, categorías y sedes de soporte", ["ADMIN"]],
  ["farmacia.contar_cualquier_ubicacion", "farmacia", "especial", "Contar el inventario de cualquier ubicación, no solo las propias", ["ADMIN", "FARMACIA"]],
  ["servicios.confirmar", "servicios", "especial", "Confirmar servicios (el sello de confirmado)", ["ADMIN", "ANALISTA", "REGULACION"]],
  ["captacion.acceso", "captacion", "especial", "Usar la captación aeroportuaria", ["ADMIN", "ANALISTA", "AUXILIAR_ENFERMERIA", "COORDINACION", "MEDICO", "REGULACION"]],
  ["ovem.gestionar_casos_conductor", "ovem", "especial", "Gestionar casos de conductores (descargos y veredicto)", ["ADMIN", "COORDINACION"]],
  ["ovem.casos_conductor_todos_centros", "ovem", "especial", "Gestionar y adjuntar en casos de conductores de cualquier centro", ["ADMIN"]],
  ["ovem.registrar_casos_conductor", "ovem", "especial", "Registrar casos de conductores", ["ADMIN", "COORDINACION", "MANTENIMIENTO", "REGULACION"]],
  ["ovem.registrar_casos_todos_centros", "ovem", "especial", "Registrar casos de conductores de cualquier centro", ["ADMIN", "MANTENIMIENTO"]],
  ["ovem.resolver_no_apto", "ovem", "especial", "Resolver solicitudes de vehículo no apto", ["ADMIN", "COORDINACION", "MANTENIMIENTO"]],
  ["ovem.resolver_no_apto_todos_centros", "ovem", "especial", "Resolver solicitudes de vehículo no apto de cualquier centro", ["ADMIN", "MANTENIMIENTO"]],
  ["usuarios.gestionar_permisos", "usuarios", "especial", "Crear y eliminar roles, cambiar sus permisos y pasar usuarios de un rol a otro", ["ADMIN"]],
];

const R = "(SELECT get_user_role())";
// Cada cambio: función, texto exacto de antes (aparece una sola vez), texto de después, y para la prueba la expresión de
// antes y de después evaluables por sí solas (si el texto es un pedazo de condición) y la guarda.
const c = (fn, de, a, extra = {}) => ({ fn, de, a, antes: extra.antes ?? de, despues: extra.despues ?? a, guarda: extra.guarda ?? null });
export const CAMBIOS_FUNCIONES = [
  c("corregir_lectura_km", "get_user_role() IS DISTINCT FROM 'ADMIN'", "NOT COALESCE(tiene_permiso('vehiculos.corregir_kilometraje'), false)"),
  c("es_gestor_tickets", "COALESCE(get_user_role() IN ('ADMIN','ANALISTA','COORDINACION','TECNICO'), false)", "COALESCE(tiene_permiso('soporte.gestionar_tickets'), false)"),
  c("es_rol_restringido", "COALESCE(get_user_role() IN ('TECNICO','AEROPUERTO'), false)", "NOT COALESCE(tiene_permiso('acceso.modulos_operativos'), true)"),
  c("farmacia_puede_contar", "get_user_role() IN ('ADMIN', 'FARMACIA')", "tiene_permiso('farmacia.contar_cualquier_ubicacion')"),
  c("fn_medical_services_limpiar_confirmacion", "COALESCE(public.get_user_role() IN ('ADMIN','ANALISTA','REGULACION'), FALSE)", "COALESCE(public.tiene_permiso('servicios.confirmar'), FALSE)"),
  c("gestionar_caso_conductor", "v_rol NOT IN ('ADMIN', 'COORDINACION')", "NOT tiene_permiso('ovem.gestionar_casos_conductor')",
    { antes: `${R} NOT IN ('ADMIN', 'COORDINACION')`, guarda: `${R} IS NOT NULL` }),
  c("gestionar_caso_conductor", "(v_rol = 'COORDINACION' AND", "(NOT tiene_permiso('ovem.casos_conductor_todos_centros') AND",
    { antes: `${R} = 'COORDINACION'`, despues: "NOT tiene_permiso('ovem.casos_conductor_todos_centros')", guarda: `${R} IN ('ADMIN', 'COORDINACION')` }),
  c("guardar_catalogo_ticket", "get_user_role() IS DISTINCT FROM 'ADMIN'", "NOT COALESCE(tiene_permiso('soporte.configurar_catalogos'), false)"),
  c("puede_adjuntar_caso_conductor", "OR (SELECT get_user_role()) = 'ADMIN'", "OR (SELECT tiene_permiso('ovem.casos_conductor_todos_centros'))",
    { antes: `${R} = 'ADMIN'`, despues: "(SELECT tiene_permiso('ovem.casos_conductor_todos_centros'))" }),
  c("puede_adjuntar_caso_conductor", "OR ((SELECT get_user_role()) = 'COORDINACION' AND", "OR ((SELECT tiene_permiso('ovem.gestionar_casos_conductor')) AND",
    { antes: `${R} = 'COORDINACION'`, despues: "(SELECT tiene_permiso('ovem.gestionar_casos_conductor'))", guarda: `${R} IS DISTINCT FROM 'ADMIN'` }),
  c("puede_captacion", "get_user_role() IN ('ADMIN','ANALISTA','COORDINACION','REGULACION','MEDICO','AUXILIAR_ENFERMERIA')", "tiene_permiso('captacion.acceso')"),
  c("registrar_costo_anual", "get_user_role() IS NULL OR get_user_role() NOT IN ('ADMIN', 'ANALISTA', 'MANTENIMIENTO')", "NOT COALESCE(tiene_permiso('vehiculos.registrar_costo_anual'), false)"),
  c("registrar_evento_conductor", "v_rol NOT IN ('ADMIN', 'COORDINACION', 'REGULACION', 'MANTENIMIENTO')", "NOT tiene_permiso('ovem.registrar_casos_conductor')",
    { antes: `${R} NOT IN ('ADMIN', 'COORDINACION', 'REGULACION', 'MANTENIMIENTO')`, guarda: `${R} IS NOT NULL` }),
  c("registrar_evento_conductor", "IF v_rol IN ('COORDINACION', 'REGULACION') AND", "IF NOT tiene_permiso('ovem.registrar_casos_todos_centros') AND",
    { antes: `${R} IN ('COORDINACION', 'REGULACION')`, despues: "NOT tiene_permiso('ovem.registrar_casos_todos_centros')",
      guarda: `${R} IN ('ADMIN', 'COORDINACION', 'REGULACION', 'MANTENIMIENTO')` }),
  c("registrar_km_cierre_turno", "IF get_user_role() = 'OVEM' THEN", "IF tiene_permiso('vehiculos.km_cierre_con_preoperacional') THEN",
    { antes: "COALESCE(get_user_role() = 'OVEM', false)", despues: "COALESCE(tiene_permiso('vehiculos.km_cierre_con_preoperacional'), false)" }),
  c("registrar_km_cierre_turno", "ELSIF get_user_role() IS DISTINCT FROM 'ADMIN' THEN", "ELSIF NOT COALESCE(tiene_permiso('vehiculos.km_cierre_cualquier_vehiculo'), false) THEN",
    { antes: "get_user_role() IS DISTINCT FROM 'ADMIN'", despues: "NOT COALESCE(tiene_permiso('vehiculos.km_cierre_cualquier_vehiculo'), false)",
      guarda: `${R} IS DISTINCT FROM 'OVEM'` }),
  c("resolver_solicitud_no_apto", "v_rol NOT IN ('ADMIN', 'COORDINACION', 'MANTENIMIENTO')", "NOT tiene_permiso('ovem.resolver_no_apto')",
    { antes: `${R} NOT IN ('ADMIN', 'COORDINACION', 'MANTENIMIENTO')`, guarda: `${R} IS NOT NULL` }),
  c("resolver_solicitud_no_apto", "IF v_rol = 'COORDINACION' AND", "IF NOT tiene_permiso('ovem.resolver_no_apto_todos_centros') AND",
    { antes: `${R} = 'COORDINACION'`, despues: "NOT tiene_permiso('ovem.resolver_no_apto_todos_centros')", guarda: `${R} IN ('ADMIN', 'COORDINACION', 'MANTENIMIENTO')` }),
];
