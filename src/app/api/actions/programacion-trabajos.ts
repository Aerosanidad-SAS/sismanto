"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getMisPermisos, requirePermiso } from "@/app/api/actions/auth";
import { auditar } from "@/lib/auditoria";
import { diasEntre, diaEnBogota, hoyBogota, limitesInstante } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";
import { ordenarTrabajos, type Trabajo } from "@/lib/trabajos-programar";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

type Fila = Record<string, any>;

export interface TrabajosPorProgramar {
  trabajos: Trabajo[];
  proveedores: string[];
  /** Servicios de hoy por vehículo; null si quien mira no decide la programación. */
  serviciosHoy: Record<string, number> | null;
  puedeDecidir: boolean;
  error?: string;
}

export async function listarTrabajosPorProgramar(): Promise<TrabajosPorProgramar> {
  await requirePermiso("mantenimiento.pantalla.mantenimientos");
  const puedeDecidir = (await getMisPermisos()).includes("mantenimiento.gestionar.programacion");
  const db = createClient() as any;
  const hoy = hoyBogota();
  const vacio = { trabajos: [], proveedores: [], serviciosHoy: null, puedeDecidir };

  const { data: vehiculos, error: errVehiculos } = await soloEnCirculacion(db.from("vehicles").select("id, placa"));
  const placas = new Map<string, string>(((vehiculos ?? []) as Fila[]).map((v) => [v.id, v.placa]));
  const ids = [...placas.keys()];
  const lim = limitesInstante(hoy, hoy);

  const [novedades, alertas, decisiones, proveedores, servicios] = await Promise.all([
    db.from("incidents").select("id, vehicle_id, descripcion, severidad, afecta_operatividad, fecha_reporte").in("estado", ["ABIERTO", "EN_PROCESO"]).in("vehicle_id", ids),
    db.from("vehicle_maintenance_alerts").select("vehicle_id, plan_item_id, descripcion, km_restantes, dias_restantes, nivel_alerta").in("nivel_alerta", ["ROJA", "NARANJA"]).in("vehicle_id", ids),
    db.from("maintenance_job_decisions").select("vehicle_id, incident_id, plan_item_id, decision, fecha, proveedor, motivo").in("vehicle_id", ids).order("created_at", { ascending: false }).limit(1000),
    db.from("suppliers").select("nombre").order("nombre"),
    puedeDecidir
      ? db.from("medical_services").select("vehicle_id").in("etapa", ["PROGRAMADO", "CURSO"]).gte("fecha_hora_programacion", lim.desde).lt("fecha_hora_programacion", lim.hastaExclusivo)
      : null,
  ]);

  const fallo = errVehiculos ?? novedades.error ?? alertas.error ?? decisiones.error;
  if (fallo) {
    console.error("[programar] listar:", fallo.message);
    return { ...vacio, error: "No se pudo cargar la lista. Intenta de nuevo." };
  }

  // Vienen de la más nueva a la más vieja: la primera de cada trabajo es la vigente.
  const vigente = new Map<string, Fila>();
  for (const d of (decisiones.data ?? []) as Fila[]) {
    const clave = `${d.vehicle_id}|${d.incident_id ?? ""}|${d.plan_item_id ?? ""}`;
    if (!vigente.has(clave)) vigente.set(clave, d);
  }
  const decisionDe = (clave: string) => vigente.get(clave) as Trabajo["decision"];

  const trabajos: Trabajo[] = [
    ...((novedades.data ?? []) as Fila[]).map((n): Trabajo => ({
      origen: "NOVEDAD",
      id: n.id,
      vehicleId: n.vehicle_id,
      placa: placas.get(n.vehicle_id) ?? "",
      titulo: n.descripcion,
      detalle: `Novedad ${String(n.severidad ?? "").toLowerCase()}${n.afecta_operatividad ? " · afecta la operación" : ""}`,
      riesgo: Boolean(n.afecta_operatividad) || n.severidad === "ALTA",
      afecta: Boolean(n.afecta_operatividad),
      antiguedad: diasEntre(diaEnBogota(n.fecha_reporte), hoy),
      decision: decisionDe(`${n.vehicle_id}|${n.id}|`),
    })),
    ...((alertas.data ?? []) as Fila[]).map((a): Trabajo => ({
      origen: "PLAN",
      id: a.plan_item_id,
      vehicleId: a.vehicle_id,
      placa: placas.get(a.vehicle_id) ?? "",
      titulo: a.descripcion,
      detalle: [
        "Plan preventivo",
        a.km_restantes != null ? `${a.km_restantes < 0 ? "vencido por" : "faltan"} ${Math.abs(a.km_restantes).toLocaleString("es-CO")} km` : null,
        a.dias_restantes != null ? `${a.dias_restantes < 0 ? "vencido hace" : "faltan"} ${Math.abs(a.dias_restantes)} días` : null,
      ].filter(Boolean).join(" · "),
      riesgo: a.nivel_alerta === "ROJA",
      antiguedad: -(a.dias_restantes ?? 0),
      decision: decisionDe(`${a.vehicle_id}||${a.plan_item_id}`),
    })),
  ];

  let serviciosHoy: Record<string, number> | null = null;
  if (servicios && !servicios.error) {
    serviciosHoy = {};
    for (const s of (servicios.data ?? []) as Fila[]) if (s.vehicle_id) serviciosHoy[s.vehicle_id] = (serviciosHoy[s.vehicle_id] ?? 0) + 1;
  }

  return {
    trabajos: ordenarTrabajos(trabajos, hoy),
    proveedores: ((proveedores.data ?? []) as Fila[]).map((p) => p.nombre),
    serviciosHoy,
    puedeDecidir,
  };
}

const decisionSchema = z
  .object({
    vehicleId: z.string().guid(),
    origen: z.enum(["NOVEDAD", "PLAN"]),
    id: z.number().int().positive(),
    decision: z.enum(["HOY", "APLAZADO"]),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Elige la fecha"),
    proveedor: z.string().trim().max(120),
    motivo: z.string().trim().max(300),
  })
  .refine((d) => d.decision !== "APLAZADO" || d.motivo.length >= 5, "Escribe por qué se aplaza (mínimo 5 letras)");

export async function decidirTrabajo(input: z.infer<typeof decisionSchema>): Promise<{ error?: string }> {
  await requirePermiso("mantenimiento.gestionar.programacion");
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const d = parsed.data;
  const hoy = hoyBogota();
  if (d.decision === "APLAZADO" && d.fecha <= hoy) return { error: "Aplaza a una fecha posterior a hoy." };

  const db = createClient() as any;
  // El origen debe ser de ese vehículo: una novedad suya, o un trabajo del plan con aviso en él.
  const { data: origen } = await (d.origen === "NOVEDAD"
    ? db.from("incidents").select("vehicle_id").eq("id", d.id).eq("vehicle_id", d.vehicleId)
    : db.from("vehicle_maintenance_alerts").select("vehicle_id").eq("plan_item_id", d.id).eq("vehicle_id", d.vehicleId));
  if (!origen?.length) return { error: "Ese trabajo ya no está en la lista. Recarga la página." };

  const { error } = await db.from("maintenance_job_decisions").insert({
    vehicle_id: d.vehicleId,
    incident_id: d.origen === "NOVEDAD" ? d.id : null,
    plan_item_id: d.origen === "PLAN" ? d.id : null,
    decision: d.decision,
    fecha: d.decision === "HOY" ? hoy : d.fecha,
    proveedor: d.proveedor || null,
    motivo: d.motivo || null,
  });
  if (error) {
    console.error("[programar] decidir:", error.message);
    return { error: "No se pudo guardar. Intenta de nuevo." };
  }
  await auditar("INSERTAR", "mantenimientos", d.vehicleId, `Trabajo ${d.decision === "HOY" ? "programado para hoy" : `aplazado al ${d.fecha}: ${d.motivo}`}`);
  revalidatePath("/mantenimientos/programar");
  return {};
}
