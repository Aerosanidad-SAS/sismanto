import {
  LayoutDashboard,
  Truck,
  Wrench,
  AlertTriangle,
  BarChart3,
  Settings,
  Plug,
  ServerCog,
  SlidersHorizontal,
  Settings2,
  ShieldCheck,
  Fuel,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  Radio,
  Route,
  Users,
  MessageSquareText,
  Sparkles,
  Ambulance,
  HeartPulse,
  Stethoscope,
  Activity,
  MessageCircle,
  PackageCheck,
  Handshake,
  Building2,
  History,
  Plane,
  PlaneTakeoff,
  FileSignature,
  HandCoins,
  Trash2,
  Headset,
  LifeBuoy,
  CalendarClock,
} from "lucide-react";
import type { UserRole } from "@/lib/auth-utils";

// Menú lateral (antes dentro de (dashboard)/layout.tsx). Aquí para que lo compartan el layout, los permisos por
// módulo (src/lib/permisos.ts) y la matriz de Administración → Permisos.

/** Una ruta del menú o una pestaña: cada una conserva sus roles y su guarda en la página. */
export type NavItem = {
  name: string;
  href: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
  hint: string;
};

/**
 * Entrada que agrupa varias pantallas en pestañas. No tiene ruta ni roles propios: se ve si el rol abre al menos una
 * pestaña y lleva a la primera que abre. Las pestañas son enlaces a las rutas de siempre (no se movió ninguna página).
 */
export type EntradaConPestanas = {
  name: string;
  icon: typeof LayoutDashboard;
  hint: string;
  tabs: NavItem[];
};

export type EntradaMenu = NavItem | EntradaConPestanas;

export const tienePestanas = (e: EntradaMenu): e is EntradaConPestanas => "tabs" in e;

/**
 * Clave estable de una ruta del menú o de una pestaña: el permiso que la abre es `menu.<clave>`
 * ("/" -> "dashboard", "/admin/usuarios" -> "admin_usuarios"). No cambiarla al renombrar: es el código guardado en la base.
 */
export function claveDeRuta(href: string): string {
  return href === "/" ? "dashboard" : href.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "_").toLowerCase();
}

/**
 * Roles que el menú le da a una ruta (entrada o pestaña). Las páginas lo usan en `requireRole(...)` para que lo que el
 * menú oculta tampoco se abra escribiendo la URL (una sola lista, no dos que se descuadran). Una ruta que no está
 * registrada devuelve [], que bloquea a todos: mejor un error visible en pruebas que un hueco silencioso.
 */
export function rolesDeRuta(href: string): UserRole[] {
  for (const g of NAV_GROUPS) {
    const item = g.items.find((i) => i.href === href);
    if (item) return item.roles;
  }
  return [];
}

/**
 * Chat IA: ya no es una entrada del menú, es el botón flotante (src/components/ai/chat-flotante.tsx). Sigue registrado
 * como módulo para que /ai-chat tenga roles, que Administración → Permisos lo pueda ocultar y que tenga `menu.ai_chat`.
 */
export const CHAT_IA: NavItem = {
  name: "Chat IA",
  href: "/ai-chat",
  icon: MessageSquareText,
  roles: ["ADMIN", "GERENCIAL", "ANALISTA"],
  hint: "Consulta y registra operaciones de flota en lenguaje natural con IA.",
};

// Navegación unificada Aeromanto + SISRES, en el orden que fijó Daniel (2026-12-28, ver NAVEGACION_UNIFICADA.md).
// Un grupo sin label es una entrada suelta. Cada grupo solo se muestra si el rol ve al menos una entrada dentro.
export const MENU: { label: string | null; entries: EntradaMenu[] }[] = [
  {
    label: null,
    entries: [
      {
        name: "Dashboard",
        href: "/",
        icon: LayoutDashboard,
        // Regulación entra a Servicios, como en SISRES; el resumen ejecutivo no es su trabajo diario.
        // COORDINACION entra aquí desde que se retiró /coordinacion: solo ve la pestaña "Vehículos y
        // Operación" (sin barra de tabs, filtrado en page.tsx vía DASHBOARD_TAB_ROLES).
        roles: ["ADMIN", "GERENCIAL", "MANTENIMIENTO", "ANALISTA", "COORDINACION"],
        hint: "Resumen ejecutivo por pestañas: vehículos y operación, servicios, equipos biomédicos y financiero.",
      },
      {
        // Suelto y arriba: es el único ítem de trabajo del OVEM y debe verse primero.
        name: "Portal OVEM",
        href: "/ovem",
        icon: ClipboardCheck,
        roles: ["ADMIN", "OVEM"],
        hint: "Preoperacional, checklist y kilometraje del conductor asignado.",
      },
    ],
  },
  {
    label: "Operación médica",
    entries: [
      {
        name: "Sala de control",
        href: "/regulacion",
        icon: Radio,
        roles: ["ADMIN", "REGULACION", "ANALISTA"],
        hint: "Servicios del día, flota disponible, tripulación y vencimientos del centro.",
      },
      {
        name: "Servicios",
        href: "/servicios",
        icon: Ambulance,
        roles: ["ADMIN", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "ANALISTA", "VISTA", "COORDINACION"],
        hint: "Servicios registrados: filtros, registro, etapas, exportación y avisos sonoros.",
      },
      {
        name: "Cotizador de rutas",
        href: "/cotizaciones",
        icon: Route,
        roles: ["ADMIN", "REGULACION", "ANALISTA"],
        hint: "Cotiza un traslado con la ruta de Google Maps, en PDF o por correo.",
      },
      {
        name: "Prestadores de salud",
        href: "/proveedores",
        icon: Building2,
        roles: ["ADMIN", "REGULACION", "ANALISTA"],
        hint: "Directorio de prestadores y proveedores de servicios de salud (consulta).",
      },
    ],
  },
  {
    label: null,
    entries: [
      {
        name: "Captación aeroportuaria",
        icon: Plane,
        hint: "Atenciones en aeropuertos, procedimientos y ambulancias externas, y catálogos de vuelo.",
        tabs: [
          {
            name: "Captaciones",
            href: "/captacion",
            icon: Plane,
            roles: ["ADMIN", "ANALISTA", "COORDINACION", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "OVEM", "MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"],
            hint: "Registra las atenciones en aeropuertos y genera el reporte SISPRO del mes.",
          },
          {
            name: "Procedimientos y ambulancias externas",
            href: "/captacion/procedimientos",
            icon: Ambulance,
            roles: ["ADMIN", "ANALISTA", "COORDINACION", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "OVEM", "MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"],
            hint: "Registra solo el procedimiento o la ambulancia externa, sin diligenciar la captación completa.",
          },
          {
            name: "Aerolíneas",
            href: "/aerolineas",
            icon: PlaneTakeoff,
            roles: ["ADMIN", "MEDICO", "ANALISTA", "VISTA"],
            hint: "Catálogo de aerolíneas para las valoraciones (origen SISRES).",
          },
          {
            name: "Aeropuertos",
            href: "/aeropuertos",
            icon: Plane,
            roles: ["ADMIN", "MEDICO", "ANALISTA", "VISTA"],
            hint: "Catálogo de aeropuertos para origen y destino de vuelo (origen SISRES).",
          },
        ],
      },
    ],
  },
  {
    label: "Pacientes",
    entries: [
      {
        name: "Pacientes",
        href: "/pacientes",
        icon: HeartPulse,
        roles: ["ADMIN", "REGULACION", "MEDICO", "AUXILIAR_ENFERMERIA", "ANALISTA", "COORDINACION", "VISTA"],
        hint: "Registro maestro de pacientes para servicios y valoraciones (origen SISRES).",
      },
      {
        name: "Valoraciones",
        href: "/valoraciones",
        icon: Stethoscope,
        roles: ["ADMIN", "MEDICO", "ANALISTA", "VISTA"],
        hint: "Conceptos de aptitud médica para vuelo (origen SISRES).",
      },
    ],
  },
  {
    label: "Flota y equipos",
    entries: [
      {
        name: "Vehículos",
        href: "/vehiculos",
        icon: Truck,
        roles: ["ADMIN", "REGULACION", "MANTENIMIENTO", "ANALISTA"],
        hint: "Inventario y fichas de ambulancias; kilometraje y datos técnicos.",
      },
      {
        name: "Novedades",
        href: "/novedades",
        icon: AlertTriangle,
        roles: ["ADMIN", "REGULACION", "MANTENIMIENTO", "ANALISTA"],
        hint: "Incidencias y seguimiento hasta cierre; impacto en operatividad.",
      },
      {
        name: "Plan preventivo",
        href: "/proximos-mantenimientos",
        icon: CalendarClock,
        roles: ["ADMIN", "MANTENIMIENTO", "REGULACION", "COORDINACION"],
        hint: "Qué mantenimiento sigue en cada vehículo y cuánto falta.",
      },
      {
        name: "Mantenimientos",
        href: "/mantenimientos",
        icon: Wrench,
        roles: ["ADMIN", "MANTENIMIENTO", "ANALISTA"],
        hint: "Registro e importación de órdenes de mantenimiento preventivo y correctivo.",
      },
      {
        name: "Combustible",
        href: "/combustible",
        icon: Fuel,
        roles: ["ADMIN", "GERENCIAL", "ANALISTA"],
        hint: "Consumo, rendimiento km/gal y cargas por vehículo y centro.",
      },
      {
        name: "Equipos biomédicos",
        href: "/equipos",
        icon: Activity,
        roles: ["ADMIN", "MANTENIMIENTO", "ANALISTA", "VISTA"],
        hint: "Inventario, mantenimientos y hoja de vida de equipos médicos (origen SISRES).",
      },
    ],
  },
  {
    label: "Farmacia",
    entries: [
      {
        name: "Inventario",
        href: "/inventario",
        icon: PackageCheck,
        roles: ["ADMIN", "AUXILIAR_ENFERMERIA", "MEDICO", "FARMACIA"],
        hint: "Conteo de insumos y medicamentos de la ambulancia, el maletín o el servicio que tienes a cargo.",
      },
      {
        name: "Tablero de la regente",
        href: "/farmacia",
        icon: ClipboardList,
        roles: ["ADMIN", "FARMACIA", "GERENCIAL", "ANALISTA"],
        hint: "Quién contó, faltantes, diferencias contra lo esperado y medicamentos de control.",
      },
    ],
  },
  {
    label: "Clientes y comunicaciones",
    entries: [
      {
        name: "Clientes",
        href: "/clientes",
        icon: Handshake,
        roles: ["ADMIN", "REGULACION", "ANALISTA"],
        hint: "Clientes y aseguradoras: consulta, registro y edición.",
      },
      {
        name: "Campañas WhatsApp",
        href: "/comunicaciones",
        icon: MessageCircle,
        roles: ["ADMIN", "ANALISTA"],
        hint: "Campañas masivas con plantillas aprobadas de Meta (origen SISRES).",
      },
    ],
  },
  {
    label: "Indicadores",
    entries: [
      {
        name: "KPIs de flota",
        icon: BarChart3,
        hint: "Indicadores de flota y análisis inteligente.",
        tabs: [
          {
            name: "KPIs",
            href: "/kpis",
            icon: BarChart3,
            roles: ["ADMIN", "GERENCIAL", "ANALISTA"],
            hint: "Indicadores agregados: disponibilidad, CTO, ratio P/C y tiempos de resolución.",
          },
          {
            name: "AI Insights",
            href: "/ai-insights",
            icon: Sparkles,
            roles: ["ADMIN", "GERENCIAL", "COORDINACION", "ANALISTA"],
            hint: "Análisis inteligente: patrones de combustible, novedades y disponibilidad.",
          },
        ],
      },
      {
        name: "Estadísticas de servicios",
        href: "/estadisticas",
        icon: BarChart3,
        roles: ["ADMIN", "GERENCIAL", "ANALISTA", "COORDINACION"],
        hint: "Volumen, etapas, tipos y tiempos de los servicios médicos (origen SISRES).",
      },
    ],
  },
  {
    label: null,
    entries: [
      {
        name: "Capacitaciones",
        href: "/capacitaciones",
        icon: GraduationCap,
        roles: ["ADMIN", "OVEM", "COORDINACION"],
        hint: "Cursos, evaluaciones, resultados y evidencias de entrenamiento.",
      },
    ],
  },
  {
    label: "Soporte TI",
    entries: [
      {
        name: "Soporte técnico",
        href: "/soporte",
        icon: LifeBuoy,
        roles: ["ADMIN", "OVEM", "REGULACION", "GERENCIAL", "MANTENIMIENTO", "COORDINACION", "ANALISTA", "MEDICO", "AUXILIAR_ENFERMERIA", "VISTA", "TECNICO", "AEROPUERTO", "FARMACIA", "MEDICO_AEROPUERTO", "AUXILIAR_AEROPUERTO", "OVEM_AEROPUERTO"],
        hint: "Reporta un problema de tecnología y sigue tu ticket hasta que se resuelva.",
      },
      {
        name: "Gestión de tickets",
        href: "/soporte/gestion",
        icon: Headset,
        roles: ["ADMIN", "COORDINACION", "ANALISTA", "TECNICO"],
        hint: "Toma, atiende y cierra los tickets de soporte técnico.",
      },
      {
        name: "Indicadores de soporte",
        href: "/soporte/indicadores",
        icon: BarChart3,
        roles: ["ADMIN", "COORDINACION", "ANALISTA", "TECNICO"],
        hint: "Tiempos de respuesta, SLA, resolución y disponibilidad del soporte.",
      },
      {
        name: "Formatos TI",
        icon: FileSignature,
        hint: "Actas, diagnósticos, bajas y préstamos de equipos con firma digital (origen SISRES).",
        tabs: [
          {
            name: "Acta de entrega",
            href: "/formatos-ti/acta-entrega",
            icon: FileSignature,
            roles: ["ADMIN", "ANALISTA"],
            hint: "Acta de entrega de equipos y celulares con firma digital (G-TECN-F 028 / 031, origen SISRES).",
          },
          {
            name: "Diagnóstico",
            href: "/formatos-ti/diagnostico",
            icon: ClipboardCheck,
            roles: ["ADMIN", "ANALISTA"],
            hint: "Diagnóstico y mantenimiento de equipos informáticos con listado de chequeo y firma (G-TECN-F 047, origen SISRES).",
          },
          {
            name: "Baja",
            href: "/formatos-ti/baja",
            icon: Trash2,
            roles: ["ADMIN", "ANALISTA"],
            hint: "Baja de dispositivos informáticos y biomédicos con firma del responsable (G-TECN-F 020, origen SISRES).",
          },
          {
            name: "Entrega y préstamo",
            href: "/formatos-ti/prestamo",
            icon: HandCoins,
            roles: ["ADMIN", "ANALISTA"],
            hint: "Entrega y préstamo de equipos informáticos con entrega y devolución firmadas (G-TECN-F 018, origen SISRES).",
          },
        ],
      },
    ],
  },
  {
    label: "Administración",
    entries: [
      {
        name: "Usuarios y permisos",
        icon: Users,
        hint: "Cuentas del personal y qué módulos ve cada rol.",
        tabs: [
          {
            name: "Usuarios",
            href: "/admin/usuarios",
            icon: Users,
            roles: ["ADMIN", "ANALISTA"],
            hint: "Alta, roles y estado de cuentas del personal.",
          },
          {
            name: "Permisos",
            href: "/admin/permisos",
            icon: ShieldCheck,
            roles: ["ADMIN"],
            hint: "Qué módulos del menú ve cada rol. Solo restringe la interfaz; los datos los sigue protegiendo la base.",
          },
        ],
      },
      {
        name: "Configuración",
        href: "/configuracion",
        icon: Settings,
        roles: ["ADMIN", "ANALISTA"],
        hint: "Parámetros generales y catálogos: proveedores, clientes, centros y carga masiva.",
      },
      {
        name: "Sistema",
        icon: ServerCog,
        hint: "Integraciones, correo saliente, variables del entorno y configuración del soporte.",
        tabs: [
          {
            name: "Integraciones",
            href: "/admin/integraciones",
            icon: Plug,
            roles: ["ADMIN"],
            hint: "Credenciales de GPS (ProTrack365), plantilla de WhatsApp de ubicación y llave de Google Maps.",
          },
          {
            name: "Configuración general",
            href: "/admin/configuracion-general",
            icon: SlidersHorizontal,
            roles: ["ADMIN"],
            hint: "Correo saliente del sistema: servidor, usuario, clave y nombre del remitente, con envío de prueba.",
          },
          {
            name: "Estado del entorno",
            href: "/admin/entorno",
            icon: ServerCog,
            roles: ["ADMIN"],
            hint: "Qué variables de entorno tiene este despliegue (solo nombres y si tienen valor; nunca los valores).",
          },
          {
            // La URL sigue bajo /soporte; moduloDeRuta la reconoce como su propio módulo, así que no marca Soporte técnico.
            name: "Configuración de soporte",
            href: "/soporte/configuracion",
            icon: Settings2,
            roles: ["ADMIN"],
            hint: "Catálogos, SLA, horario laboral, correos y disponibilidad.",
          },
        ],
      },
      {
        name: "Bitácora",
        href: "/auditoria",
        icon: History,
        roles: ["ADMIN"],
        hint: "Quién hizo qué y cuándo (registro inmutable de auditoría).",
      },
    ],
  },
];

/**
 * Todas las rutas registradas (entradas, pestañas y el Chat IA), agrupadas. Sale de MENU: no es una segunda lista.
 * La usan rolesDeRuta, los módulos ocultables (permisos.ts) y Administración → Permisos. Un grupo suelto de una sola
 * entrada toma su nombre: la matriz de permisos dice de dónde es cada pestaña y solo queda un grupo sin label (Inicio).
 */
export const NAV_GROUPS: { label: string | null; items: NavItem[] }[] = [
  ...MENU.map((g) => ({
    label: g.label ?? (g.entries.length === 1 ? g.entries[0].name : null),
    items: g.entries.flatMap((e) => (tienePestanas(e) ? e.tabs : [e])),
  })),
  { label: "Asistente", items: [CHAT_IA] },
];
