"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { redirigir } from "@/lib/redirigir";
import { esPrimerBloqueo, permitirLogin } from "@/lib/rate-limit-memoria";
import { auditar } from "@/lib/auditoria";
import { enmascararIdentificador } from "@/lib/auditoria-lista";
import { validarClaveNueva } from "@/lib/usuarios-carga";
import { generarClaveTemporal } from "@/lib/clave-temporal";
import { datosPersonalesSchema, filaExtra, nombreCompletoDe, tieneDatos, type DatosPersonalesUsuario } from "@/lib/usuarios-sisres";
import { revalidatePath } from "next/cache";
import { cache } from "react";
import { z } from "zod";
import { MUNICIPIOS_POR_DEPARTAMENTO, resolverDepartamento } from "@/lib/colombia-geo";
import { type UserRole, getDefaultRoute } from "@/lib/auth-utils";
import {
  createUserAsAdminSchema,
  signInSchema,
  toggleUserActiveSchema,
  updateUserAsAdminSchema,
} from "@/lib/validations";

export type { UserRole };

export interface UserProfile {
  id: number;
  user_id: string;
  role_id: number;
  role_codigo: UserRole;
  nombre_completo: string | null;
  email: string | null;
  ciudad: string | null;
  operational_center_id: number | null;
  centro_codigo: string | null;
  centro_nombre: string | null;
  activo: boolean;
  /** TRUE hasta que la persona cambie la clave inicial (carga masiva). */
  debe_cambiar_password: boolean;
}

export async function getSession() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

export async function getProfile(): Promise<UserProfile | null> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const columnas = (extra: string) => `
      id,
      user_id,
      role_id,
      nombre_completo,
      email,
      ciudad,
      operational_center_id,
      activo,${extra}
      roles!inner(codigo),
      operational_centers(codigo, nombre)
    `;
  const consultar = (extra: string) =>
    supabase.from("user_profiles").select(columnas(extra)).eq("user_id", user.id).eq("activo", true).single();

  let { data } = await consultar(" debe_cambiar_password,");
  // Entre el despliegue y la migración 095 la columna puede no existir todavía: sin este reintento nadie podría entrar.
  if (!data) ({ data } = await consultar(""));

  if (!data) return null;
  return {
    id: data.id,
    user_id: data.user_id,
    role_id: data.role_id,
    role_codigo: (data as any).roles?.codigo as UserRole,
    nombre_completo: data.nombre_completo,
    email: data.email || user.email || null,
    ciudad: (data as any).ciudad ?? null,
    operational_center_id: (data as any).operational_center_id ?? null,
    centro_codigo: (data as any).operational_centers?.codigo ?? null,
    centro_nombre: (data as any).operational_centers?.nombre ?? null,
    activo: data.activo,
    debe_cambiar_password: Boolean((data as any).debe_cambiar_password),
  };
}

/** ¿Falló la lectura del perfil (conexión, permisos de la base) en vez de no existir? */
export async function perfilIlegible(): Promise<boolean> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { error } = await supabase.from("user_profiles").select("id, roles(codigo)").eq("user_id", user.id).limit(1);
  return Boolean(error);
}

const CREDENCIALES_INVALIDAS = "Usuario o contraseña incorrectos";

// Destino de los intentos con cédula inexistente. Dominio .invalid (RFC 2606):
// nunca puede pertenecer a una cuenta real.
const EMAIL_INEXISTENTE = "login-no-encontrado@sisres.invalid";

/**
 * Resuelve lo que el usuario escribe en el login al email de Supabase Auth.
 * Los usuarios migrados de SISRES entran con su cédula, como en
 * login_users.php, y tienen un email sintético que nunca ven; los de
 * Aeromanto siguen entrando con su correo.
 */
async function resolverEmailLogin(identificador: string): Promise<string | null> {
  if (identificador.includes("@")) return identificador.toLowerCase();

  // Tolera cédulas escritas con puntos o espacios ("1.020.458.300").
  const cedula = identificador.replace(/[\s.]/g, "");
  if (!/^\d{5,15}$/.test(cedula)) return null;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return null;

  // Cliente admin: quien intenta entrar todavía no tiene sesión, y la RLS de
  // user_profiles no deja leer perfiles ajenos sin ella.
  const admin = createAdminClient();

  // Seis números: primero como código de acceso (la carga masiva garantiza que ningún código coincide con una cédula);
  // si no lo es, se intenta como cédula de seis dígitos.
  let perfil: { user_id: string } | null = null;
  if (/^\d{6}$/.test(cedula)) {
    const { data } = await admin
      .from("user_profiles")
      .select("user_id")
      .eq("codigo_acceso", cedula)
      .eq("activo", true)
      .maybeSingle<{ user_id: string }>();
    perfil = data;
  }
  if (!perfil) {
    const { data } = await admin
      .from("user_profiles")
      .select("user_id")
      .eq("cedula", cedula)
      .eq("activo", true)
      .maybeSingle<{ user_id: string }>();
    perfil = data;
  }
  if (!perfil) return null;

  const { data } = await admin.auth.admin.getUserById(perfil.user_id);
  return data.user?.email ?? null;
}

export async function signIn(identificador: string, password: string) {
  const parsed = signInSchema.safeParse({ identificador, password });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "sin-ip";
  if (!permitirLogin(ip, parsed.data.identificador)) {
    if (esPrimerBloqueo(ip, parsed.data.identificador)) {
      await auditar(
        "ERROR",
        "login",
        "",
        `Bloqueo por demasiados intentos: ${enmascararIdentificador(parsed.data.identificador)}`,
        { userId: null, label: "anónimo" }
      );
    }
    return { error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." };
  }

  // Una cédula inexistente también pasa por Supabase Auth: si respondiera
  // antes, la diferencia de tiempo delataría qué cédulas tienen cuenta y el
  // intento quedaría fuera del límite de intentos de Auth.
  const email = (await resolverEmailLogin(parsed.data.identificador)) ?? EMAIL_INEXISTENTE;

  const supabase = createClient();
  const { data: sesion, error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });
  if (error) {
    // Intento fallido (o bloqueo por intentos): se registra con el identificador ENMASCARADO, para ver patrones sin
    // guardar una cédula o un correo completos de alguien que ni siquiera entró.
    if (error.status === 401 || error.status === 400 || error.status === 422 || error.status === 429) {
      await auditar(
        "ERROR",
        "login",
        "",
        `${error.status === 429 ? "Bloqueo por demasiados intentos" : "Intento de login fallido"}: ${enmascararIdentificador(parsed.data.identificador)}`,
        { userId: null, label: "anónimo" }
      );
    }
    // Mismo mensaje para cédula inexistente y clave errada, para no revelar
    // qué cédulas tienen cuenta. Solo el bloqueo por intentos se distingue.
    if (error.status === 429) return { error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." };
    // Sin status (fallo de red) o 5xx: Auth no respondió. No es una clave
    // errada, y decirlo así haría pasar una caída por un problema del usuario.
    if (!error.status || error.status >= 500) {
      return { error: "No se pudo conectar con el servicio de autenticación. Inténtalo de nuevo en unos minutos." };
    }
    return { error: CREDENCIALES_INVALIDAS };
  }
  // La sesión recién creada aún no está en las cookies de esta petición: se pasa el usuario explícitamente.
  if (sesion.user) await auditar("LOGIN", "login", sesion.user.id, "Inicio de sesión", { userId: sesion.user.id });
  revalidatePath("/");
  return { success: true };
}

export async function signOut() {
  const supabase = createClient();
  // Antes de cerrar la sesión: después ya no se sabría quién era.
  await auditar("LOGOUT", "login", "", "Cierre de sesión");
  await supabase.auth.signOut();
  revalidatePath("/");
  redirect("/login");
}

export async function requireAuth(): Promise<{ user: { id: string }; profile: UserProfile }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return redirigir("/login");

  const profile = await getProfile();
  if (!profile || !profile.activo) return redirigir("/pending");

  return { user: { id: user.id }, profile };
}

/**
 * Permisos del rol de quien pregunta (migración 170: `mis_permisos()`), una sola vez por petición. Sin sesión, sin
 * perfil activo o sin la migración: lista vacía (todo cerrado).
 */
export const getMisPermisos = cache(async (): Promise<string[]> => {
  const { data, error } = await createClient().rpc("mis_permisos" as never);
  if (error || !Array.isArray(data)) return [];
  return data as string[];
});

/** Como requireRole, pero con un permiso del catálogo (`permisos.codigo`). Sin él, lleva al inicio del rol. */
export async function requirePermiso(codigo: string): Promise<UserProfile> {
  const { profile } = await requireAuth();
  if (!(await getMisPermisos()).includes(codigo)) {
    return redirigir(getDefaultRoute(profile.role_codigo));
  }
  return profile;
}

export async function requireRole(allowed: UserRole[]): Promise<UserProfile> {
  const { profile } = await requireAuth();
  if (!allowed.includes(profile.role_codigo)) {
    return redirigir(getDefaultRoute(profile.role_codigo));
  }
  return profile;
}

/**
 * Primer ingreso: la persona elige su propia clave. Rechaza la cédula y el código de acceso como clave (son lo que
 * cualquiera que la conozca probaría primero) y apaga la marca `debe_cambiar_password`.
 */
export async function cambiarClaveInicial(nueva: string, confirmacion: string) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Tu sesión expiró. Vuelve a iniciar sesión." };

  const admin = createAdminClient();
  const { data: perfil } = await admin
    .from("user_profiles")
    .select("cedula, codigo_acceso")
    .eq("user_id", user.id)
    .maybeSingle<{ cedula: string | null; codigo_acceso: string | null }>();
  if (!perfil) return { error: "No se encontró tu perfil." };

  const problema = validarClaveNueva(nueva, confirmacion, perfil.cedula, perfil.codigo_acceso);
  if (problema) return { error: problema };

  const { error } = await admin.auth.admin.updateUserById(user.id, { password: nueva });
  if (error) {
    console.error("[auth] no se pudo cambiar la clave inicial:", error.message);
    return { error: "No se pudo guardar la clave. Prueba con otra más larga o con letras y números; si sigue fallando, avisa a un administrador." };
  }
  await admin.from("user_profiles").update({ debe_cambiar_password: false, updated_at: new Date().toISOString() }).eq("user_id", user.id);
  await auditar("MODIFICAR", "usuarios", user.id, "El usuario cambió su clave inicial");
  revalidatePath("/");
  return { success: true };
}

export async function createUserAsAdmin(data: {
  email: string;
  password: string;
  nombreCompleto: string;
  cedula?: string;
  ciudad?: string;
  operationalCenterId?: number | null;
  /** Aeropuerto de la sede (cargos de captación). */
  aeropuertoSede?: string | null;
  roleCodigo: UserRole;
  /** Datos personales de SISRES (migración 133). Solo los guarda un ADMIN: son sensibles (RH, nacimiento, celular). */
  datosPersonales?: DatosPersonalesUsuario;
}) {
  const caller = await requirePermiso("usuarios.crear.usuarios");
  const { datosPersonales, ...resto } = data;
  const parsed = createUserAsAdminSchema.safeParse(resto);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  // Se validan ANTES de crear la cuenta de Auth: un dato malo no debe dejar un usuario a medias.
  let extras: DatosPersonalesUsuario | null = null;
  if (datosPersonales && caller.role_codigo === "ADMIN" && tieneDatos(datosPersonales)) {
    const d = datosPersonalesSchema.safeParse(datosPersonales);
    if (!d.success) return { error: d.error.issues[0]?.message ?? "Datos personales inválidos" };
    extras = d.data as DatosPersonalesUsuario;
  }
  // Con nombres y apellidos por separado, el nombre completo sale de ellos (como en SISRES).
  const nombreDePartes = extras && extras.primerNombre && extras.primerApellido ? nombreCompletoDe(extras) : "";
  if (nombreDePartes) parsed.data.nombreCompleto = nombreDePartes;

  // Igual que SISRES (includes/insertar_usuarios.php): solo un ADMIN puede
  // crear otro ADMIN — ANALISTA tiene paridad de creación de usuarios, pero
  // no puede otorgar el rol más alto.
  if (parsed.data.roleCodigo === "ADMIN" && caller.role_codigo !== "ADMIN") {
    return { error: "Solo un Administrador puede crear otro Administrador" };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { error: "SUPABASE_SERVICE_ROLE_KEY no configurado. Añada la clave en .env.local" };
  }
  const admin = createAdminClient();

  const { data: newUser, error: authError } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
  });

  if (authError) return { error: authError.message };
  if (!newUser.user) return { error: "No se pudo crear el usuario" };

  const { data: role } = await admin.from("roles").select("id").eq("codigo", parsed.data.roleCodigo).single();
  if (!role) return { error: "Rol no encontrado" };

  const { error: profileError } = await admin.from("user_profiles").insert({
    user_id: newUser.user.id,
    role_id: role.id,
    nombre_completo: parsed.data.nombreCompleto,
    email: parsed.data.email,
    cedula: parsed.data.cedula || null,
    ciudad: parsed.data.ciudad || null,
    operational_center_id: parsed.data.operationalCenterId ?? null,
    ...(parsed.data.aeropuertoSede ? { aeropuerto_sede: parsed.data.aeropuertoSede } : {}),
    activo: true,
  });

  if (profileError) return { error: profileError.message };

  if (extras) {
    const { error: extraError } = await (admin as any)
      .from("user_profile_extra")
      .upsert(filaExtra(newUser.user.id, extras), { onConflict: "user_id" });
    if (extraError) {
      console.error("[usuarios] no se guardaron los datos personales:", extraError.code, extraError.message);
      await auditar("INSERTAR", "usuarios", newUser.user.id, `Usuario creado con rol ${parsed.data.roleCodigo} (sin datos personales: error)`);
      revalidatePath("/admin/usuarios");
      return { error: "El usuario se creó, pero no se pudieron guardar sus datos personales. Complétalos con «Datos personales» en su fila." };
    }
  }
  await auditar("INSERTAR", "usuarios", newUser.user.id, `Usuario creado con rol ${parsed.data.roleCodigo}`);
  revalidatePath("/admin/usuarios");
  return { success: true };
}

/**
 * Edición de un usuario desde Administración → Usuarios: nombre, cédula,
 * ciudad, centro operativo y rol en una sola operación. El email no se
 * edita aquí: es la identidad de Supabase Auth.
 */
export async function updateUserAsAdmin(data: {
  userId: string;
  nombreCompleto: string;
  cedula?: string;
  ciudad?: string;
  /** Departamento elegido en el selector de la ciudad. Solo se guarda si la ciudad cambió. */
  departamento?: string;
  operationalCenterId: number | null;
  /** Aeropuerto de la sede (cargos de captación). Sin el campo no se toca. */
  aeropuertoSede?: string | null;
  roleCodigo: UserRole;
}) {
  const caller = await requirePermiso("usuarios.editar.restablecer_clave_usuario");
  const parsed = updateUserAsAdminSchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const { data: actual } = await supabase
    .from("user_profiles")
    .select("ciudad, roles!inner(codigo)")
    .eq("user_id", parsed.data.userId)
    .maybeSingle();
  if (!actual) return { error: "Usuario no encontrado" };
  // El departamento no se deduce del nombre de la ciudad: hay 69 municipios con el mismo nombre en distintos
  // departamentos (Armenia, Rionegro, Granada…). Solo se escribe si la ciudad cambió y la pareja existe en DIVIPOLA.
  const ciudadCambio = (parsed.data.ciudad || null) !== (((actual as any).ciudad as string | null) || null);
  let departamentoNuevo: string | null = null;
  if (ciudadCambio && parsed.data.ciudad) {
    departamentoNuevo = resolverDepartamento(data.departamento);
    if (!departamentoNuevo || !(MUNICIPIOS_POR_DEPARTAMENTO[departamentoNuevo] ?? []).includes(parsed.data.ciudad)) {
      return { error: "Elige el departamento de la ciudad" };
    }
  }

  // Misma regla que createUserAsAdmin: solo un ADMIN otorga el rol ADMIN, y
  // tampoco un no-ADMIN puede editar (ni degradar) a un ADMIN existente.
  const rolActual = (actual as any).roles?.codigo as UserRole | undefined;
  if (caller.role_codigo !== "ADMIN" && (parsed.data.roleCodigo === "ADMIN" || rolActual === "ADMIN")) {
    return { error: "Solo un Administrador puede editar o asignar el rol de Administrador" };
  }

  const { data: role } = await supabase.from("roles").select("id").eq("codigo", parsed.data.roleCodigo).single();
  if (!role) return { error: "Rol no encontrado" };

  const { error } = await supabase
    .from("user_profiles")
    .update({
      nombre_completo: parsed.data.nombreCompleto,
      cedula: parsed.data.cedula || null,
      ciudad: parsed.data.ciudad || null,
      operational_center_id: parsed.data.operationalCenterId,
      ...(parsed.data.aeropuertoSede !== undefined ? { aeropuerto_sede: parsed.data.aeropuertoSede } : {}),
      role_id: role.id,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", parsed.data.userId);

  if (error) {
    // Índice único parcial sobre cédula (migración 043).
    if (error.code === "23505") return { error: "Esa cédula ya está registrada en otro usuario" };
    if (error.code === "23503") return { error: "El aeropuerto de la sede no está en el catálogo" };
    return { error: error.message };
  }
  // El departamento de trabajo sigue a la ciudad: se escribe solo cuando la ciudad cambió y se eligió en el selector.
  if (departamentoNuevo) {
    const { error: extraError } = await (createAdminClient() as any)
      .from("user_profile_extra")
      .upsert({ user_id: parsed.data.userId, departamento: departamentoNuevo, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (extraError) console.error("[usuarios] no se actualizó el departamento de trabajo:", extraError.code, extraError.message);
  }
  await auditar("MODIFICAR", "usuarios", parsed.data.userId, `Usuario actualizado (rol ${parsed.data.roleCodigo})`);
  revalidatePath("/admin/usuarios");
  return { success: true };
}

export async function toggleUserActive(userId: string, activo: boolean) {
  await requirePermiso("usuarios.editar.restablecer_clave_usuario");
  const parsed = toggleUserActiveSchema.safeParse({ userId, activo });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const supabase = createClient();
  const { error } = await supabase
    .from("user_profiles")
    .update({ activo: parsed.data.activo, updated_at: new Date().toISOString() })
    .eq("user_id", parsed.data.userId);

  if (error) return { error: error.message };
  await auditar(parsed.data.activo ? "MODIFICAR" : "ELIMINAR", "usuarios", parsed.data.userId, parsed.data.activo ? "Usuario activado" : "Usuario desactivado");
  revalidatePath("/admin/usuarios");
  return { success: true };
}

const opcionesClaveSchema = z.object({ claveNueva: z.string().min(8).max(72).optional(), obligarCambio: z.boolean().optional() });

/**
 * Restablece la clave de otra persona: genera una clave temporal, la fija en Auth y marca que debe cambiarla al
 * entrar. Es la salida para quien olvidó la clave y no tiene un correo real al que llegue el código de «¿Olvidaste tu
 * contraseña?» (los conductores de la carga masiva sin correo). La clave se devuelve una sola vez, para que quien
 * restablece se la entregue por un canal privado; nunca se guarda en claro.
 */
export async function restablecerClaveUsuario(userId: string, opciones?: { claveNueva?: string; obligarCambio?: boolean }) {
  const caller = await requirePermiso("usuarios.editar.restablecer_clave_usuario");
  const parsed = toggleUserActiveSchema.shape.userId.safeParse(userId);
  if (!parsed.success) return { error: "ID de usuario inválido" };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { error: "SUPABASE_SERVICE_ROLE_KEY no configurado." };

  const admin = createAdminClient() as any;
  const { data: perfil } = await admin
    .from("user_profiles")
    .select("user_id, nombre_completo, cedula, codigo_acceso, roles!inner(codigo)")
    .eq("user_id", parsed.data)
    .maybeSingle();
  if (!perfil) return { error: "Usuario no encontrado" };
  // Misma regla que al crear o editar: un no-ADMIN no toca a un ADMIN (quedaría con su clave en la mano).
  if (caller.role_codigo !== "ADMIN" && perfil.roles?.codigo === "ADMIN") {
    return { error: "Solo un Administrador puede restablecer la clave de otro Administrador" };
  }

  // Clave elegida por el administrador (la teclea y la confirma en el diálogo) o clave temporal generada.
  // Los argumentos de una server action los controla el cliente: se validan aquí, no se confía en los tipos.
  const op = opcionesClaveSchema.safeParse(opciones ?? {});
  if (!op.success) return { error: "La clave debe tener entre 8 y 72 caracteres." };
  const elegida = op.data.claveNueva;
  if (elegida !== undefined) {
    const falla = validarClaveNueva(elegida, elegida, perfil.cedula ?? null, perfil.codigo_acceso ?? null);
    if (falla) return { error: falla };
  }
  const claveTemporal = elegida ?? generarClaveTemporal();
  // Una clave generada siempre se cambia al entrar (quien la restablece la conoce). Una elegida, solo si se pide, y solo un
  // ADMIN puede dispensar el cambio: un ANALISTA que fija una clave que sabe no puede dejarla permanente en la cuenta de otro.
  const debeCambiar = elegida === undefined || op.data.obligarCambio !== false || caller.role_codigo !== "ADMIN";
  const marcar = () =>
    admin.from("user_profiles").update({ debe_cambiar_password: debeCambiar, updated_at: new Date().toISOString() }).eq("user_id", parsed.data);
  // Obligando a cambiar: primero la marca y después la clave (si la segunda falla, lo peor es que deba cambiar la actual).
  // Sin obligar: primero la clave y después bajar la marca (si fallara al revés, quedaría la clave vieja sin la señal de cambio).
  if (debeCambiar) {
    const { error: errMarca } = await marcar();
    if (errMarca) return { error: errMarca.message };
  }
  const { error: errClave } = await admin.auth.admin.updateUserById(parsed.data, { password: claveTemporal });
  if (errClave) return { error: errClave.message };
  if (!debeCambiar) {
    const { error: errMarca } = await marcar();
    if (errMarca) return { error: "La clave cambió, pero no se pudo quitar la marca de «debe cambiarla»: la persona tendrá que cambiarla al entrar." };
  }

  await auditar(
    "MODIFICAR",
    "usuarios",
    parsed.data,
    elegida === undefined
      ? "Clave restablecida por administración (clave temporal; debe cambiarla al entrar)"
      : `Clave cambiada por administración (clave elegida; ${debeCambiar ? "debe cambiarla al entrar" : "sin obligar a cambiarla"})`
  );
  revalidatePath("/admin/usuarios");
  // La clave elegida no se devuelve: quien la escribió ya la conoce.
  return elegida === undefined ? { success: true as const, claveTemporal } : { success: true as const, claveTemporal: null };
}
