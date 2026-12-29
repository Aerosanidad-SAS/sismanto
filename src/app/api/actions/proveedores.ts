"use server";

import { createClient } from "@/lib/supabase/server";
import { auditar } from "@/lib/auditoria";
import { revalidatePath } from "next/cache";
import type { SupplierFormData } from "@/lib/validations";
import { supplierSchema } from "@/lib/validations";
import { z } from "zod";
import { requirePermiso } from "@/app/api/actions/auth";
import type { CategoriaProveedor, CodigoCategoria } from "@/lib/categorias-proveedor";

/** Id de la categoría: la elegida o, si no viene, la del código (p. ej. el alta rápida desde un mantenimiento). */
async function categoriaDe(categoriaId: number | undefined, codigo?: CodigoCategoria): Promise<number | null> {
  if (categoriaId) return categoriaId;
  if (!codigo) return null;
  const { data } = await (createClient() as any).from("supplier_categories").select("id").eq("codigo", codigo).maybeSingle();
  return data?.id ?? null;
}

export async function getProveedores() {
  const supabase = createClient();
  const { data } = await supabase
    .from("suppliers")
    .select("*")
    .eq("activo", true)
    .order("nombre");
  return data || [];
}

export async function getProveedoresAll() {
  const supabase = createClient();
  const { data } = await supabase
    .from("suppliers")
    .select("*")
    .order("nombre");
  return data || [];
}

export async function crearProveedor(formData: SupplierFormData, opciones: { categoriaCodigo?: CodigoCategoria } = {}) {
  const parsed = supplierSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  const categoriaId = await categoriaDe(parsed.data.categoriaId, opciones.categoriaCodigo);
  if (!categoriaId) return { error: "Elige la categoría del proveedor" };

  const supabase = createClient();
  const { data, error } = await supabase
    .from("suppliers")
    .insert({
      nombre:    parsed.data.nombre,
      nit:       parsed.data.nit       || null,
      telefono:  parsed.data.telefono,
      ciudad:    parsed.data.ciudad,
      servicio:  parsed.data.servicio,
      direccion: parsed.data.direccion,
      contacto:  parsed.data.contacto  || null,
      categoria_id: categoriaId,
      activo: true,
    } as any)
    .select()
    .single();
  if (error) return { error: error.message };
  await auditar("INSERTAR", "proveedores", "", "Proveedor creado");
  revalidatePath("/configuracion");
  return { success: true, data };
}

export async function actualizarProveedor(id: number, formData: SupplierFormData) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: idParsed.error.issues[0]?.message ?? "Datos inválidos" };

  const parsed = supplierSchema.safeParse(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  if (!parsed.data.categoriaId) return { error: "Elige la categoría del proveedor" };

  const supabase = createClient();
  const { error } = await supabase
    .from("suppliers")
    .update({
      categoria_id: parsed.data.categoriaId,
      nombre:    parsed.data.nombre,
      nit:       parsed.data.nit       || null,
      telefono:  parsed.data.telefono,
      ciudad:    parsed.data.ciudad,
      servicio:  parsed.data.servicio,
      direccion: parsed.data.direccion,
      contacto:  parsed.data.contacto  || null,
    } as any)
    .eq("id", idParsed.data);
  if (error) return { error: error.message };
  await auditar("MODIFICAR", "proveedores", idParsed.data, "Proveedor actualizado");
  revalidatePath("/configuracion");
  return { success: true };
}

export async function eliminarProveedor(id: number) {
  const idParsed = z.number().int().positive().safeParse(id);
  if (!idParsed.success) return { error: idParsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  // Soft delete
  const { error } = await supabase
    .from("suppliers")
    .update({ activo: false })
    .eq("id", idParsed.data);
  if (error) return { error: error.message };
  await auditar("ELIMINAR", "proveedores", idParsed.data, "Proveedor desactivado");
  revalidatePath("/configuracion");
  return { success: true };
}

// ── Categorías (migración 174): ADMIN las crea, renombra y desactiva; no se borran ─────────────────────────────

export async function getCategoriasProveedor(): Promise<CategoriaProveedor[]> {
  const { data } = await (createClient() as any)
    .from("supplier_categories")
    .select("id, codigo, nombre, activo, orden")
    .order("orden")
    .order("nombre");
  return (data ?? []) as CategoriaProveedor[];
}

const categoriaSchema = z.object({
  nombre: z.string().trim().min(3, "Mínimo 3 caracteres").max(80, "Máximo 80 caracteres"),
  activo: z.boolean().default(true),
});

function mensajeCategoria(error: { code?: string; message: string }) {
  return error.code === "23505" ? "Ya existe una categoría con ese nombre." : error.message;
}

export async function guardarCategoriaProveedor(id: number | null, input: { nombre: string; activo?: boolean }) {
  await requirePermiso("mantenimiento.gestionar.categorias_proveedor");
  const p = categoriaSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos inválidos" };
  if (id !== null && !z.number().int().positive().safeParse(id).success) return { error: "ID inválido" };
  const supabase = createClient() as any;
  const { error } =
    id === null
      ? await supabase.from("supplier_categories").insert({ nombre: p.data.nombre, activo: p.data.activo })
      : await supabase.from("supplier_categories").update({ nombre: p.data.nombre, activo: p.data.activo }).eq("id", id);
  if (error) return { error: mensajeCategoria(error) };
  await auditar(id === null ? "INSERTAR" : "MODIFICAR", "proveedores", id ?? "", `Categoría de proveedor: ${p.data.nombre}${p.data.activo ? "" : " (inactiva)"}`);
  revalidatePath("/configuracion");
  return { error: null };
}

/** Proveedores activos de esas categorías (por código), para elegir de la lista en vez de escribir el nombre. */
export async function getProveedoresPorCategoria(
  codigos: CodigoCategoria[]
): Promise<{ id: number; nombre: string; categoria: CodigoCategoria }[]> {
  const { data, error } = await (createClient() as any)
    .from("suppliers")
    .select("id, nombre, supplier_categories!inner(codigo)")
    .eq("activo", true)
    .in("supplier_categories.codigo", codigos)
    .order("nombre");
  if (error) return [];
  return ((data ?? []) as { id: number; nombre: string; supplier_categories: { codigo: CodigoCategoria } }[]).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    categoria: p.supplier_categories.codigo,
  }));
}
