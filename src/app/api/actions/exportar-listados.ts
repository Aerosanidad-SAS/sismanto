"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { centroVisible } from "@/lib/auth-utils";
import { exportarListado } from "@/lib/exportar-listado-servidor";
import { leerPorLotes, type ColumnaExport, type Lectura, type ResultadoExportacion } from "@/lib/exportar-listado";
import { filtrarClientes, filtrarDirectorio } from "@/lib/directorio-filtro";
import { COLUMNAS_DIRECTORIO_PRESTADORES } from "@/lib/prestadores";
import {
  COLUMNAS_BUSQUEDA_AEROPUERTOS,
  codigoAeropuerto,
  leerBusquedaAeropuertos,
  palabrasBusquedaAeropuertos,
  tipoAeropuertoLegible,
} from "@/lib/aeropuertos";
import { coincideVehiculo, type VehiculoBuscable } from "@/lib/vehiculos-busqueda";
import { soloEnCirculacion } from "@/lib/vehiculos-circulacion";

// Exportar a Excel los listados de catálogos. Cada acción comprueba el permiso (PERMISO_EXPORTAR), lee con la sesión de quien
// pide (RLS), elige las columnas a mano (nunca `select *`) y deja la fila EXPORTAR en la bitácora.

type Fila = Record<string, string | number | boolean | null>;

/** Columna que copia un campo tal cual. */
const campo = (titulo: string, nombre: string): ColumnaExport<Fila> => ({ titulo, valor: (f) => f[nombre] });
const nombresDe = (columnas: string) => columnas.split(", ");

/** Las listas que se filtran en memoria se leen enteras (con margen) y el tope se aplica después de filtrar. */
const MAX_FILAS_A_FILTRAR = 50_000;

// Un filtro inválido hace fallar la exportación (se valida dentro de la lectura): ignorarlo exportaría más de lo que se ve.
const texto = z.string().max(200).default("");

// ── Clientes ────────────────────────────────────────────────────────────────

const CAMPOS_CLIENTE = "tipo_documento, numero, digito_verificacion, nombre, sector, direccion, departamento, ciudad, telefono1, telefono2, telefono3, correo";
const TITULOS_CONTACTO = [
  "TIPO DOCUMENTO", "NÚMERO", "DV", "NOMBRE", "SECTOR", "DIRECCIÓN", "DEPARTAMENTO", "CIUDAD", "TELÉFONO 1", "TELÉFONO 2", "TELÉFONO 3", "CORREO",
];
const COLUMNAS_CLIENTE = nombresDe(CAMPOS_CLIENTE).map((nombre, i) => campo(TITULOS_CONTACTO[i] as string, nombre));
const filtrosCliente = z.object({ q: texto, ciudad: texto });

export async function exportarClientes(filtros: { q: string; ciudad: string }): Promise<ResultadoExportacion> {
  return exportarListado("clientes", COLUMNAS_CLIENTE, async () => {
    const { q, ciudad } = filtrosCliente.parse(filtros);
    const supabase = createClient();
    const { filas, truncado } = await leerPorLotes<Fila & { nombre: string; numero: string; ciudad: string | null }>(
      (desde, hasta) => supabase.from("clients").select(CAMPOS_CLIENTE).eq("activo", true).order("nombre").order("id").range(desde, hasta),
      MAX_FILAS_A_FILTRAR
    );
    return { filas: filtrarClientes(filas, q, ciudad) as Fila[], truncado };
  });
}

// ── Proveedores ─────────────────────────────────────────────────────────────

const CAMPOS_PROVEEDOR = `${CAMPOS_CLIENTE}, area, activo`;
const COLUMNAS_PROVEEDOR = [...COLUMNAS_CLIENTE, campo("ÁREA", "area"), campo("ESTADO", "estado")];
const filtrosProveedor = z
  .object({ q: texto, seleccion: z.object({ ciudad: texto, area: texto, estado: texto }).partial() });

export async function exportarProveedores(filtros: { q: string; seleccion: Record<string, string> }): Promise<ResultadoExportacion> {
  return exportarListado("proveedores", COLUMNAS_PROVEEDOR, async () => {
    const { q, seleccion } = filtrosProveedor.parse(filtros);
    const supabase = createClient();
    const { filas, truncado } = await leerPorLotes<Fila>(
      (desde, hasta) => supabase.from("medical_providers").select(CAMPOS_PROVEEDOR).order("nombre").order("id").range(desde, hasta),
      MAX_FILAS_A_FILTRAR
    );
    const conEstado = filas.map((f): Fila => ({ ...f, estado: f.activo ? "ACTIVO" : "INACTIVO" }));
    const campos = COLUMNAS_DIRECTORIO_PRESTADORES.map((c) => c.campo);
    return { filas: filtrarDirectorio(conEstado, campos, q, seleccion as Record<string, string>), truncado };
  });
}

// ── Aerolíneas ──────────────────────────────────────────────────────────────

const COLUMNAS_AEROLINEA: ColumnaExport<Fila>[] = [
  campo("NOMBRE", "nombre"),
  { titulo: "ESTADO", valor: (f) => (f.activo ? "ACTIVO" : "INACTIVO") },
];

export async function exportarAerolineas(): Promise<ResultadoExportacion> {
  return exportarListado("aerolineas", COLUMNAS_AEROLINEA, () => {
    const supabase = createClient();
    return leerPorLotes<Fila>((desde, hasta) => supabase.from("airlines").select("nombre, activo").order("nombre").range(desde, hasta));
  });
}

// ── Aeropuertos ─────────────────────────────────────────────────────────────

type FilaAeropuerto = Fila & { ident: string | null; iata_code: string | null; icao_code: string | null; tipo: string | null };

const COLUMNAS_AEROPUERTO: ColumnaExport<FilaAeropuerto>[] = [
  { titulo: "CÓDIGO", valor: (a) => codigoAeropuerto(a) },
  { titulo: "IATA", valor: (a) => a.iata_code },
  { titulo: "ICAO", valor: (a) => a.icao_code },
  { titulo: "NOMBRE", valor: (a) => a.nombre },
  { titulo: "MUNICIPIO", valor: (a) => a.municipio },
  { titulo: "PAÍS", valor: (a) => a.pais },
  { titulo: "REGIÓN", valor: (a) => a.region },
  { titulo: "TIPO", valor: (a) => tipoAeropuertoLegible(a.tipo) },
  { titulo: "SERVICIO REGULAR", valor: (a) => (a.servicio_regular ? "SÍ" : "NO") },
];

export async function exportarAeropuertos(filtros: { q: string; pais: string }): Promise<ResultadoExportacion> {
  return exportarListado("aeropuertos", COLUMNAS_AEROPUERTO, () => {
    // La misma limpieza que la página aplica a los parámetros de la URL.
    const { q, pais } = leerBusquedaAeropuertos({ q: texto.parse(filtros?.q), pais: texto.parse(filtros?.pais) });
    const supabase = createClient();
    return leerPorLotes<FilaAeropuerto>((desde, hasta) => {
      let query = supabase
        .from("airports")
        .select("ident, tipo, nombre, municipio, pais, region, iata_code, icao_code, servicio_regular")
        .order("nombre")
        .order("id")
        .range(desde, hasta);
      if (pais) query = query.eq("pais", pais);
      for (const palabra of palabrasBusquedaAeropuertos(q)) {
        query = query.or(COLUMNAS_BUSQUEDA_AEROPUERTOS.map((c) => `${c}.ilike.%${palabra}%`).join(","));
      }
      return query;
    });
  });
}

// ── Vehículos ───────────────────────────────────────────────────────────────

const COLUMNAS_VEHICULO: ColumnaExport<Fila>[] = [
  campo("PLACA", "placa"),
  campo("TIPO", "tipo_vehiculo"),
  campo("MARCA", "marca"),
  campo("MODELO", "modelo"),
  campo("LÍNEA", "linea"),
  campo("COLOR", "color"),
  campo("PROPIETARIO", "propietario"),
  campo("CENTRO OPERATIVO", "centro_operativo"),
  campo("ESTADO", "estado_actual"),
  campo("KM ACTUAL", "km_actual"),
  campo("FECHA KM", "fecha_km_actual"),
  campo("FECHA MATRÍCULA", "fecha_matricula"),
  campo("VENCIMIENTO SOAT", "vencimiento_soat"),
  campo("VENCIMIENTO TECNOMECÁNICA", "vencimiento_tecnicomecanica"),
  campo("VENCIMIENTO RTM", "vencimiento_rtm"),
];

export async function exportarVehiculos(filtros: { q: string }): Promise<ResultadoExportacion> {
  return exportarListado("vehiculos", COLUMNAS_VEHICULO, async (perfil): Promise<Lectura<Fila>> => {
    const q = texto.parse(filtros?.q);
    const centro = centroVisible(perfil);
    const supabase = createClient();
    const { filas, truncado } = await leerPorLotes<Fila & VehiculoBuscable>((desde, hasta) => {
      // Igual que la lista de /vehiculos: la flota en circulación (159).
      let query = soloEnCirculacion(
        supabase
          .from("vehicles")
          .select(
            "placa, tipo_vehiculo, marca, modelo, linea, color, propietario, centro_operativo, estado_actual, km_actual, fecha_km_actual, fecha_matricula, vencimiento_soat, vencimiento_tecnicomecanica, vencimiento_rtm"
          )
      )
        .order("placa")
        .range(desde, hasta);
      if (centro) query = query.eq("centro_operativo", centro.codigo);
      return query;
    }, MAX_FILAS_A_FILTRAR);
    return { filas: filas.filter((v) => coincideVehiculo(v, q)), truncado };
  });
}
