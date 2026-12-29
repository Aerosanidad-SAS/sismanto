"use server";

import { createClient } from "@/lib/supabase/server";
import { resolverCategoria, type CategoriaProveedor } from "@/lib/categorias-proveedor";
import { auditar } from "@/lib/auditoria";
import { revalidatePath } from "next/cache";
import { requirePermiso } from "@/app/api/actions/auth";
import {
  filaCombustibleImportSchema,
  filaMantenimientoImportSchema,
  filaVehiculoImportSchema,
  filaProveedorImportSchema,
} from "@/lib/validations";
import { enCirculacion, mensajeCargaSobreFdc } from "@/lib/vehiculos-circulacion";

export interface FilaMantenimiento {
  placa: string;
  fecha: string;
  kilometraje: number | string;
  tipo: string;
  categoria: string;
  descripcion: string;
  proveedor: string;
  valor: number | string;
  numero_factura?: string;
  tiempo_fuera_servicio?: number | string;
}

export interface FilaCombustible {
  placa: string;
  fecha: string;
  kilometraje: number | string;
  galones: number | string;
  costo?: number | string;
  notas?: string;
}

/** Fila cruda desde Excel (keys = encabezados). */
export type FilaVehiculo = Record<string, unknown>;

export type FilaProveedor = Record<string, unknown>;

export interface ResultadoCarga {
  exitosos: number;
  errores: Array<{ fila: number; error: string; datos: any }>;
  omitidos: Array<{ fila: number; motivo: string }>;
}

function normNombreKey(n: string) {
  return n.replace(/\s+/g, " ").trim().toUpperCase();
}

function normNitKey(n: string | undefined) {
  if (!n) return null;
  const d = n.replace(/\D/g, "");
  return d === "" ? null : d;
}

function buildMantenimientoDedupeKey(input: {
  vehicleId: string;
  fecha: string;
  numeroFactura?: string | null;
  kilometraje: number;
  valor: number;
  tipo: string;
  descripcion?: string | null;
}) {
  const fecha = String(input.fecha).slice(0, 10);
  const factura = String(input.numeroFactura || "").trim().toUpperCase();
  if (factura) return `${input.vehicleId}|${fecha}|FAC|${factura}`;

  const km = Math.round(Number(input.kilometraje || 0));
  const valor = Math.round(Number(input.valor || 0));
  const tipo = String(input.tipo || "").trim().toUpperCase();
  const descripcion = String(input.descripcion || "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase()
    .slice(0, 120);

  return `${input.vehicleId}|${fecha}|NOFAC|${km}|${valor}|${tipo}|${descripcion}`;
}

export async function importarMantenimientos(
  filas: FilaMantenimiento[]
): Promise<ResultadoCarga> {
  await requirePermiso("configuracion.crear.mantenimientos");
  const supabase = createClient();
  const resultado: ResultadoCarga = { exitosos: 0, errores: [], omitidos: [] };

  // FDC (159): la carga masiva no escribe sobre vendidos; el ADMIN los carga uno a uno con el override del formulario.
  const { data: vehiclesData } = await supabase.from("vehicles").select("id, placa, fuera_circulacion_desde");
  const vehiclesTodos = (vehiclesData || []) as { id: string; placa: string; fuera_circulacion_desde: string | null }[];
  const vehicles = vehiclesTodos.filter((v) => enCirculacion(v));
  const placasFdc = new Set(vehiclesTodos.filter((v) => !enCirculacion(v)).map((v) => v.placa.trim().toUpperCase().replace(/\s+/g, "")));
  const { data: categorias } = await supabase
    .from("maintenance_categories")
    .select("id, nombre");

  const vehicleMap = new Map(
    (vehicles || []).map((v) => [v.placa.trim().toUpperCase().replace(/\s+/g, ""), v.id])
  );
  const categoriaMap = new Map((categorias || []).map((c) => [c.nombre.toUpperCase(), c.id]));
  const seenKeysInFile = new Set<string>();

  // Claves ya existentes en DB para detectar duplicados antes de insertar.
  const { data: existingMantenimientos } = await supabase
    .from("maintenance_records")
    .select(
      "vehicle_id, fecha, numero_factura, kilometraje_actual, valor, tipo, descripcion_trabajo"
    );
  const existingKeys = new Set<string>();
  for (const e of existingMantenimientos || []) {
    const key = buildMantenimientoDedupeKey({
      vehicleId: String(e.vehicle_id),
      fecha: String(e.fecha),
      numeroFactura: e.numero_factura,
      kilometraje: Number(e.kilometraje_actual || 0),
      valor: Number(e.valor || 0),
      tipo: String(e.tipo || ""),
      descripcion: e.descripcion_trabajo,
    });
    existingKeys.add(key);
  }

  const loteSize = 50;
  for (let i = 0; i < filas.length; i += loteSize) {
    const lote = filas.slice(i, i + loteSize);
    const registros: any[] = [];
    const erroresLote: ResultadoCarga["errores"] = [];

    for (let j = 0; j < lote.length; j++) {
      const fila = lote[j];
      const filaNum = i + j + 2;

      try {
        const rowParsed = filaMantenimientoImportSchema.safeParse({
          placa: fila.placa,
          fecha: fila.fecha,
          kilometraje: fila.kilometraje,
          tipo: fila.tipo,
          categoria: fila.categoria,
          descripcion: fila.descripcion,
          proveedor: fila.proveedor,
          valor: fila.valor,
          numero_factura: fila.numero_factura,
          tiempo_fuera_servicio: fila.tiempo_fuera_servicio,
        });
        if (!rowParsed.success) {
          erroresLote.push({
            fila: filaNum,
            error: rowParsed.error.issues[0]?.message ?? "Fila inválida",
            datos: fila,
          });
          continue;
        }

        const r = rowParsed.data;
        const placa = String(r.placa ?? "").trim().toUpperCase();
        const vehicleId = vehicleMap.get(placa);
        if (!vehicleId) {
          erroresLote.push({
            fila: filaNum,
            error: placasFdc.has(placa) ? mensajeCargaSobreFdc(placa) : `Vehículo con placa "${placa}" no encontrado`,
            datos: fila,
          });
          continue;
        }

        const fechaStr = String(r.fecha ?? "").trim();
        const categoriaNombre = String(r.categoria ?? "").trim().toUpperCase();
        const categoriaId = categoriaMap.get(categoriaNombre) || null;
        const tfds = r.tiempo_fuera_servicio ?? 0;
        const numeroFactura = r.numero_factura ? String(r.numero_factura).trim() : null;
        const descripcionTrabajo = String(r.descripcion ?? "").trim() || null;

        const dedupeKey = buildMantenimientoDedupeKey({
          vehicleId,
          fecha: fechaStr,
          numeroFactura,
          kilometraje: r.kilometraje,
          valor: r.valor,
          tipo: r.tipo,
          descripcion: descripcionTrabajo,
        });
        if (seenKeysInFile.has(dedupeKey)) {
          resultado.omitidos.push({
            fila: filaNum,
            motivo: "Posible duplicado dentro del archivo de importación",
          });
          continue;
        }
        if (existingKeys.has(dedupeKey)) {
          resultado.omitidos.push({
            fila: filaNum,
            motivo: "Posible duplicado: ya existe en la base de datos",
          });
          continue;
        }
        seenKeysInFile.add(dedupeKey);

        registros.push({
          vehicle_id: vehicleId,
          fecha: fechaStr,
          kilometraje_actual: r.kilometraje,
          tipo: r.tipo,
          categoria_id: categoriaId,
          descripcion_trabajo: descripcionTrabajo,
          proveedor: String(r.proveedor ?? "").trim() || null,
          valor: r.valor,
          numero_factura: numeroFactura,
          tiempo_fuera_servicio_horas: tfds,
        });
      } catch {
        erroresLote.push({
          fila: filaNum,
          error: "Error procesando fila",
          datos: fila,
        });
      }
    }

    if (registros.length > 0) {
      const { error } = await supabase.from("maintenance_records").insert(registros);
      if (error) {
        erroresLote.push({
          fila: -1,
          error: `Error en base de datos: ${error.message}`,
          datos: {},
        });
      } else {
        resultado.exitosos += registros.length;
      }
    }

    resultado.errores.push(...erroresLote);
  }

  await auditar("INSERTAR", "carga_masiva", "", `Carga masiva de mantenimientos (${resultado.exitosos} registros, ${resultado.errores.length} con error)`);
  revalidatePath("/mantenimientos");
  return resultado;
}

export async function importarCombustible(filas: FilaCombustible[]): Promise<ResultadoCarga> {
  await requirePermiso("configuracion.crear.mantenimientos");
  const supabase = createClient();
  const resultado: ResultadoCarga = { exitosos: 0, errores: [], omitidos: [] };

  // FDC (159): la carga masiva no escribe sobre vendidos; el ADMIN los carga uno a uno con el override del formulario.
  const { data: vehiclesData } = await supabase.from("vehicles").select("id, placa, fuera_circulacion_desde");
  const vehiclesTodos = (vehiclesData || []) as { id: string; placa: string; fuera_circulacion_desde: string | null }[];
  const vehicles = vehiclesTodos.filter((v) => enCirculacion(v));
  const placasFdc = new Set(vehiclesTodos.filter((v) => !enCirculacion(v)).map((v) => v.placa.trim().toUpperCase().replace(/\s+/g, "")));
  const vehicleMap = new Map(
    (vehicles || []).map((v) => [v.placa.trim().toUpperCase().replace(/\s+/g, ""), v.id])
  );

  const loteSize = 50;
  for (let i = 0; i < filas.length; i += loteSize) {
    const lote = filas.slice(i, i + loteSize);
    const registros: any[] = [];
    const erroresLote: ResultadoCarga["errores"] = [];

    for (let j = 0; j < lote.length; j++) {
      const fila = lote[j];
      const filaNum = i + j + 2;

      try {
        const rowParsed = filaCombustibleImportSchema.safeParse(fila);
        if (!rowParsed.success) {
          erroresLote.push({
            fila: filaNum,
            error: rowParsed.error.issues[0]?.message ?? "Fila inválida",
            datos: fila,
          });
          continue;
        }

        const r = rowParsed.data;
        const placa = String(r.placa ?? "").trim().toUpperCase();
        const vehicleId = vehicleMap.get(placa);
        if (!vehicleId) {
          erroresLote.push({
            fila: filaNum,
            error: placasFdc.has(placa) ? mensajeCargaSobreFdc(placa) : `Vehículo con placa "${placa}" no encontrado`,
            datos: fila,
          });
          continue;
        }

        const fechaStr = String(r.fecha ?? "").trim();
        registros.push({
          vehicle_id: vehicleId,
          fecha: fechaStr,
          kilometraje: r.kilometraje,
          galones: r.galones,
          costo:
            r.costo !== undefined && !Number.isNaN(r.costo)
              ? r.costo
              : null,
          notas: r.notas ? String(r.notas).trim() : null,
        });
      } catch {
        erroresLote.push({ fila: filaNum, error: "Error procesando fila", datos: fila });
      }
    }

    if (registros.length > 0) {
      const { error } = await supabase.from("fuel_logs").insert(registros);
      if (error) {
        erroresLote.push({ fila: -1, error: `Error BD: ${error.message}`, datos: {} });
      } else {
        resultado.exitosos += registros.length;
      }
    }

    resultado.errores.push(...erroresLote);
  }

  await auditar("INSERTAR", "carga_masiva", "", `Carga masiva de combustible (${resultado.exitosos} registros, ${resultado.errores.length} con error)`);
  revalidatePath("/combustible");
  return resultado;
}

export async function importarVehiculos(filas: FilaVehiculo[]): Promise<ResultadoCarga> {
  await requirePermiso("configuracion.crear.mantenimientos");
  const supabase = createClient();
  const resultado: ResultadoCarga = { exitosos: 0, errores: [], omitidos: [] };

  const { data: centros } = await supabase.from("operational_centers").select("id, codigo, nombre");
  const codigoMap = new Map(
    (centros || []).map((c) => [String(c.codigo).trim().toUpperCase(), c])
  );
  const nombreMap = new Map(
    (centros || []).map((c) => [normNombreKey(c.nombre), c])
  );

  const { data: existingVehicles } = await supabase.from("vehicles").select("placa");
  const placasDb = new Set((existingVehicles || []).map((v) => v.placa.toUpperCase()));

  const seenPlacaInFile = new Set<string>();
  const loteSize = 50;

  for (let i = 0; i < filas.length; i += loteSize) {
    const lote = filas.slice(i, i + loteSize);
    const registros: any[] = [];
    const erroresLote: ResultadoCarga["errores"] = [];

    for (let j = 0; j < lote.length; j++) {
      const raw = lote[j];
      const filaNum = i + j + 2;

      try {
        const rowParsed = filaVehiculoImportSchema.safeParse({
          placa: raw.placa,
          marca: raw.marca,
          modelo: raw.modelo,
          linea: raw.linea,
          centro_codigo: raw.centro_codigo ?? raw.centro_código,
          tipo_combustible: raw.tipo_combustible,
          tipo_llantas: raw.tipo_llantas,
          tipo_bombillos: raw.tipo_bombillos,
          bombilleria_farolas: raw.bombilleria_farolas,
          bombilleria_stops: raw.bombilleria_stops,
          bombilleria_direccionales: raw.bombilleria_direccionales,
          tipo_refrigerante: raw.tipo_refrigerante,
          aceite_usado: raw.aceite_usado,
          ref_filtro_aire_motor: raw.ref_filtro_aire_motor,
          ref_filtro_aceite: raw.ref_filtro_aceite,
          ref_filtro_combustible: raw.ref_filtro_combustible,
          bateria_principal: raw.bateria_principal,
          bateria_auxiliar: raw.bateria_auxiliar,
          notas: raw.notas,
          vencimiento_soat: raw.vencimiento_soat,
          vencimiento_tecnicomecanica: raw.vencimiento_tecnicomecanica,
        });

        if (!rowParsed.success) {
          erroresLote.push({
            fila: filaNum,
            error: rowParsed.error.issues[0]?.message ?? "Fila inválida",
            datos: raw,
          });
          continue;
        }

        const r = rowParsed.data;
        if (placasDb.has(r.placa)) {
          resultado.omitidos.push({ fila: filaNum, motivo: "Placa ya existe en la base de datos" });
          continue;
        }
        if (seenPlacaInFile.has(r.placa)) {
          resultado.omitidos.push({ fila: filaNum, motivo: "Placa duplicada en el archivo" });
          continue;
        }
        seenPlacaInFile.add(r.placa);

        let centro = codigoMap.get(r.centro_codigo);
        if (!centro) centro = nombreMap.get(normNombreKey(r.centro_codigo)) ?? undefined;
        if (!centro) {
          erroresLote.push({
            fila: filaNum,
            error: `Centro "${r.centro_codigo}" no encontrado (use codigo o nombre exacto)`,
            datos: raw,
          });
          continue;
        }

        const tipoComb = r.tipo_combustible ?? null;
        registros.push({
          placa: r.placa,
          marca: r.marca ?? null,
          modelo: r.modelo ?? null,
          linea: r.linea ?? null,
          tipo_combustible: tipoComb,
          combustible: tipoComb,
          // Estas 10 columnas son NOT NULL desde la migración 022 — el archivo de
          // importación no siempre las trae, así que se usa el mismo valor de
          // respaldo que ya usó el backfill de esa migración en vez de null
          // (que rompía el INSERT con "violates not-null constraint").
          tipo_llantas: r.tipo_llantas ?? "Pendiente definir",
          tipo_bombillos: r.tipo_bombillos ?? null,
          bombilleria_farolas: r.bombilleria_farolas ?? "Pendiente definir",
          bombilleria_stops: r.bombilleria_stops ?? "Pendiente definir",
          bombilleria_direccionales: r.bombilleria_direccionales ?? "Pendiente definir",
          tipo_refrigerante: r.tipo_refrigerante ?? "Pendiente definir",
          aceite_usado: r.aceite_usado ?? "Pendiente definir",
          ref_filtro_aire_motor: r.ref_filtro_aire_motor ?? "Pendiente definir",
          ref_filtro_aceite: r.ref_filtro_aceite ?? "Pendiente definir",
          ref_filtro_combustible: r.ref_filtro_combustible ?? null,
          bateria_principal: r.bateria_principal ?? "Pendiente definir",
          bateria_auxiliar: r.bateria_auxiliar ?? "Pendiente definir",
          notas: r.notas ?? null,
          vencimiento_soat: r.vencimiento_soat ?? null,
          vencimiento_tecnicomecanica: r.vencimiento_tecnicomecanica ?? null,
          centro_operativo: centro.codigo,
          centro_operativo_id: centro.id,
          estado_actual: "OPERATIVO",
        });
      } catch {
        erroresLote.push({ fila: filaNum, error: "Error procesando fila", datos: raw });
      }
    }

    if (registros.length > 0) {
      const { error } = await supabase.from("vehicles").insert(registros);
      if (error) {
        erroresLote.push({
          fila: -1,
          error: `Error en base de datos: ${error.message}`,
          datos: {},
        });
      } else {
        resultado.exitosos += registros.length;
        for (const row of registros) {
          placasDb.add(String(row.placa).toUpperCase());
        }
      }
    }

    resultado.errores.push(...erroresLote);
  }

  await auditar("INSERTAR", "carga_masiva", "", `Carga masiva de vehículos (${resultado.exitosos} registros, ${resultado.errores.length} con error)`);
  revalidatePath("/configuracion");
  revalidatePath("/vehiculos");
  return resultado;
}

export async function importarProveedores(filas: FilaProveedor[]): Promise<ResultadoCarga> {
  await requirePermiso("configuracion.crear.mantenimientos");
  const supabase = createClient();
  const resultado: ResultadoCarga = { exitosos: 0, errores: [], omitidos: [] };

  const { data: suppliers } = await supabase.from("suppliers").select("id, nombre, nit");
  // Categoría obligatoria (migración 174): por nombre o código, sin importar mayúsculas ni tildes.
  const { data: categorias } = await (supabase as any).from("supplier_categories").select("id, codigo, nombre, activo, orden");

  const byNit = new Map<string, boolean>();
  const byNombre = new Map<string, boolean>();
  for (const s of suppliers || []) {
    const nk = normNitKey(s.nit ?? undefined);
    if (nk) byNit.set(nk, true);
    byNombre.set(normNombreKey(s.nombre), true);
  }

  const nitSeenFile = new Set<string>();
  const nombreSeenFile = new Set<string>();
  const loteSize = 50;

  for (let i = 0; i < filas.length; i += loteSize) {
    const lote = filas.slice(i, i + loteSize);
    const registros: any[] = [];
    const erroresLote: ResultadoCarga["errores"] = [];

    for (let j = 0; j < lote.length; j++) {
      const raw = lote[j];
      const filaNum = i + j + 2;

      try {
        const rowParsed = filaProveedorImportSchema.safeParse({
          nombre:    raw.nombre,
          nit:       raw.nit,
          telefono:  raw.telefono,
          ciudad:    raw.ciudad,
          servicio:  raw.servicio,
          direccion: raw.direccion,
          contacto:  raw.contacto,
          categoria: raw.categoria,
        });

        if (!rowParsed.success) {
          erroresLote.push({
            fila: filaNum,
            error: rowParsed.error.issues[0]?.message ?? "Fila inválida",
            datos: raw,
          });
          continue;
        }

        const r = rowParsed.data;
        const categoria = resolverCategoria(r.categoria, (categorias ?? []) as CategoriaProveedor[]);
        if (!categoria) {
          erroresLote.push({ fila: filaNum, error: `Categoría «${r.categoria}» no existe o está inactiva`, datos: raw });
          continue;
        }
        const nk = normNitKey(r.nit);
        const nkNombre = normNombreKey(r.nombre);

        if (nk) {
          if (byNit.has(nk)) {
            resultado.omitidos.push({ fila: filaNum, motivo: "Proveedor con mismo NIT ya existe" });
            continue;
          }
          if (nitSeenFile.has(nk)) {
            resultado.omitidos.push({ fila: filaNum, motivo: "NIT duplicado en el archivo" });
            continue;
          }
          nitSeenFile.add(nk);
        } else {
          if (byNombre.has(nkNombre)) {
            resultado.omitidos.push({
              fila: filaNum,
              motivo: "Proveedor con mismo nombre ya existe",
            });
            continue;
          }
          if (nombreSeenFile.has(nkNombre)) {
            resultado.omitidos.push({
              fila: filaNum,
              motivo: "Nombre duplicado en el archivo",
            });
            continue;
          }
          nombreSeenFile.add(nkNombre);
        }

        registros.push({
          nombre:    r.nombre,
          nit:       r.nit       ?? null,
          telefono:  r.telefono,
          ciudad:    r.ciudad,
          servicio:  r.servicio,
          direccion: r.direccion,
          contacto:  r.contacto  ?? null,
          categoria_id: categoria.id,
          activo: true,
        });
      } catch {
        erroresLote.push({ fila: filaNum, error: "Error procesando fila", datos: raw });
      }
    }

    if (registros.length > 0) {
      const { error } = await supabase.from("suppliers").insert(registros);
      if (error) {
        erroresLote.push({
          fila: -1,
          error: `Error en base de datos: ${error.message}`,
          datos: {},
        });
      } else {
        resultado.exitosos += registros.length;
        for (const row of registros) {
          const nk = normNitKey(row.nit ?? undefined);
          if (nk) byNit.set(nk, true);
          byNombre.set(normNombreKey(row.nombre), true);
        }
      }
    }

    resultado.errores.push(...erroresLote);
  }

  await auditar("INSERTAR", "carga_masiva", "", `Carga masiva de proveedores (${resultado.exitosos} registros, ${resultado.errores.length} con error)`);
  revalidatePath("/configuracion");
  return resultado;
}
