"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toaster";
import { PERMISOS_SOLO_ADMIN } from "@/lib/permisos";
import {
  crearRol, eliminarRol, getUsuariosDeRol, guardarPermisosRol, moverUsuarios,
  type PermisoFila, type RolFila, type UsuarioDeRol,
} from "@/app/api/actions/roles";

// Nombres de los módulos del catálogo (scripts/permisos/modulos.mjs).
const NOMBRE_MODULO: Record<string, string> = {
  servicios: "Servicios", pacientes: "Pacientes y valoraciones", captacion: "Captación aeroportuaria",
  ovem: "Portal OVEM y turno", vehiculos: "Vehículos", mantenimiento: "Mantenimiento y proveedores",
  novedades: "Novedades", combustible: "Combustible", biomedica: "Equipos biomédicos", farmacia: "Farmacia e inventario",
  formatos_ti: "Formatos TI", comunicaciones: "Comunicaciones y avisos", capacitaciones: "Capacitaciones",
  soporte: "Soporte técnico", clientes: "Clientes", usuarios: "Usuarios, roles y permisos", configuracion: "Configuración",
  auditoria: "Bitácora", sistema: "Sistema", archivos: "Archivos (fotos y documentos)", acceso: "Acceso general", menu: "Menú",
};
const SECCIONES: { tipo: PermisoFila["tipo"]; titulo: string; ayuda: string }[] = [
  { tipo: "pantalla", titulo: "Pantallas", ayuda: "Qué entradas del menú y pantallas abre." },
  { tipo: "accion", titulo: "Acciones", ayuda: "Qué puede hacer en esas pantallas." },
  { tipo: "datos", titulo: "Datos (avanzado)", ayuda: "Qué registros lee o cambia en la base. Una acción sin sus datos falla al guardar." },
];

type Props = { roles: RolFila[]; permisos: PermisoFila[]; otorgados: Record<number, string[]>; miRolId: number };

export function RolesPermisos({ roles, permisos, otorgados, miRolId }: Props) {
  const router = useRouter();
  const { confirm, dialog: dialogoConfirmar } = useConfirm();
  const [pendiente, iniciar] = useTransition();
  const [rolId, setRolId] = useState<number>(roles.find((r) => r.id !== miRolId)?.id ?? roles[0]?.id);
  const rol = roles.find((r) => r.id === rolId);
  const [marcados, setMarcados] = useState<Set<string>>(new Set(otorgados[rolId] ?? []));
  const [buscar, setBuscar] = useState("");
  const [creando, setCreando] = useState(false);
  const [usuarios, setUsuarios] = useState<UsuarioDeRol[] | null>(null);
  const [pestana, setPestana] = useState("permisos");

  const guardados = useMemo(() => new Set(otorgados[rolId] ?? []), [otorgados, rolId]);
  const cambios = [...marcados].filter((c) => !guardados.has(c)).length + [...guardados].filter((c) => !marcados.has(c)).length;
  const soloLectura = rolId === miRolId;

  const porModulo = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    const m = new Map<string, PermisoFila[]>();
    for (const p of permisos) {
      if (rol?.codigo !== "ADMIN" && PERMISOS_SOLO_ADMIN.includes(p.codigo)) continue; // no se pueden otorgar a otro rol
      if (q && !`${p.descripcion} ${NOMBRE_MODULO[p.modulo] ?? p.modulo}`.toLowerCase().includes(q)) continue;
      const k = p.codigo.startsWith("menu.") ? "menu" : p.modulo;
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return [...m.entries()].sort(([a], [b]) => (a === "menu" ? -1 : b === "menu" ? 1 : (NOMBRE_MODULO[a] ?? a).localeCompare(NOMBRE_MODULO[b] ?? b)));
  }, [permisos, buscar, rol?.codigo]);

  async function elegirRol(id: number) {
    if (cambios && !(await confirm({ title: "Hay cambios sin guardar", description: "Si cambias de rol se pierden.", confirmLabel: "Descartar" }))) return;
    setRolId(id);
    setMarcados(new Set(otorgados[id] ?? []));
    setUsuarios(null);
    if (pestana === "usuarios") cargarUsuarios(id);
  }

  function cargarUsuarios(id = rolId) {
    iniciar(async () => {
      const r = await getUsuariosDeRol(id);
      if ("error" in r) toast.error(r.error);
      else setUsuarios(r);
    });
  }

  function alternar(codigos: string[], valor: boolean) {
    setMarcados((prev) => {
      const s = new Set(prev);
      for (const c of codigos) (valor ? s.add(c) : s.delete(c));
      return s;
    });
  }

  function guardar() {
    iniciar(async () => {
      const r = await guardarPermisosRol(rolId, [...marcados]);
      if ("error" in r) { toast.error(r.error); return; }
      toast.success(`Permisos de ${rol?.nombre} guardados: ${r.agregados} agregados, ${r.quitados} quitados.`);
      router.refresh();
    });
  }

  async function borrarRol() {
    if (!rol) return;
    const ok = await confirm({
      title: `¿Eliminar el rol ${rol.nombre}?`, description: "Se borran también sus permisos. No se puede deshacer.",
      confirmLabel: "Eliminar", destructive: true,
    });
    if (!ok) return;
    iniciar(async () => {
      const r = await eliminarRol(rol.id);
      if ("error" in r) { toast.error(r.error); return; }
      toast.success(`Rol ${rol.nombre} eliminado.`);
      const siguiente = roles.find((x) => x.id !== rol.id && x.id !== miRolId) ?? roles[0];
      setRolId(siguiente.id);
      setMarcados(new Set(otorgados[siguiente.id] ?? []));
      router.refresh();
    });
  }

  const motivoNoEliminar = !rol ? "" : rol.es_sistema ? "Los roles del sistema no se eliminan."
    : rol.id === miRolId ? "Es tu propio rol." : rol.usuarios > 0 ? `Tiene ${rol.usuarios} usuarios: pásalos a otro rol primero.` : "";

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Rol" className="sm:w-80">
          {(p) => (
            <Select value={String(rolId)} onValueChange={(v) => elegirRol(Number(v))}>
              <SelectTrigger {...p}><SelectValue /></SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={String(r.id)}>
                    {r.nombre} · {r.usuarios} {r.usuarios === 1 ? "usuario" : "usuarios"}{r.es_sistema ? "" : " · creado"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setCreando(true)}><Plus className="mr-2 h-4 w-4" />Nuevo rol</Button>
          <Button variant="outline" onClick={borrarRol} disabled={!!motivoNoEliminar || pendiente} title={motivoNoEliminar || undefined}>
            <Trash2 className="mr-2 h-4 w-4" />Eliminar rol
          </Button>
        </div>
      </div>
      {rol?.descripcion && <p className="text-sm text-muted-foreground">{rol.descripcion}</p>}

      <Tabs value={pestana} onValueChange={(v) => { setPestana(v); if (v === "usuarios" && !usuarios) cargarUsuarios(); }}>
        <TabsList>
          <TabsTrigger value="permisos">Permisos</TabsTrigger>
          <TabsTrigger value="usuarios">Usuarios ({rol?.usuarios ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="permisos" className="space-y-4">
          {soloLectura && (
            <Alert><AlertDescription>Es tu propio rol: lo ves, pero sus permisos los cambia otra persona con este permiso.</AlertDescription></Alert>
          )}
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar permiso o módulo" className="pl-9" aria-label="Buscar permiso" />
          </div>
          {porModulo.length === 0 && <EmptyState title="Ningún permiso coincide" description="Prueba con otra palabra." />}
          {porModulo.map(([modulo, lista]) => {
            const n = lista.filter((p) => marcados.has(p.codigo)).length;
            return (
              <details key={modulo} className="rounded-lg border bg-card" open={!!buscar}>
                <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                  <span className="font-medium">{NOMBRE_MODULO[modulo] ?? modulo}</span>
                  <span className="text-sm text-muted-foreground">{n} de {lista.length}</span>
                </summary>
                <div className="space-y-4 border-t px-4 py-3">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <Checkbox checked={n === lista.length} disabled={soloLectura}
                      onCheckedChange={(v) => alternar(lista.map((p) => p.codigo), v)} />
                    Todo el módulo
                  </label>
                  {SECCIONES.map((s) => {
                    const items = lista.filter((p) => p.tipo === s.tipo);
                    if (!items.length) return null;
                    return (
                      <fieldset key={s.tipo} className="space-y-2">
                        <legend className="text-sm font-medium">{s.titulo}</legend>
                        <p className="text-xs text-muted-foreground">{s.ayuda}</p>
                        <ul className="grid gap-2 md:grid-cols-2">
                          {items.map((p) => (
                            <li key={p.codigo}>
                              <label className="flex items-start gap-2 text-sm">
                                <Checkbox className="mt-0.5" checked={marcados.has(p.codigo)} disabled={soloLectura}
                                  onCheckedChange={(v) => alternar([p.codigo], v)} />
                                <span>
                                  {p.descripcion}
                                  {p.datos_pacientes && <Badge variant="warning" className="ml-2">Datos de pacientes</Badge>}
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      </fieldset>
                    );
                  })}
                </div>
              </details>
            );
          })}
          {cambios > 0 && !soloLectura && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur lg:pl-72">
              <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
                <span className="text-sm">{cambios} {cambios === 1 ? "cambio" : "cambios"} sin guardar en {rol?.nombre}</span>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setMarcados(new Set(guardados))} disabled={pendiente}>Descartar</Button>
                  <Button onClick={guardar} disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar permisos"}</Button>
                </div>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="usuarios">
          <UsuariosDelRol usuarios={usuarios} cargando={pendiente && !usuarios} roles={roles.filter((r) => r.id !== rolId)}
            onMovidos={() => { cargarUsuarios(); router.refresh(); }} />
        </TabsContent>
      </Tabs>

      <NuevoRol abierto={creando} onCerrar={() => setCreando(false)} roles={roles}
        onCreado={(id) => { setCreando(false); router.refresh(); setRolId(id); setMarcados(new Set()); }} />
      {dialogoConfirmar}
    </div>
  );
}

function UsuariosDelRol({ usuarios, cargando, roles, onMovidos }: {
  usuarios: UsuarioDeRol[] | null; cargando: boolean; roles: RolFila[]; onMovidos: () => void;
}) {
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [destino, setDestino] = useState<string>("");
  const [moviendo, iniciar] = useTransition();
  if (cargando || !usuarios) return <p className="py-6 text-sm text-muted-foreground">Cargando usuarios…</p>;
  if (!usuarios.length) return <EmptyState icon={Users} title="Este rol no tiene usuarios" description="Pasa usuarios a este rol desde el rol en el que están hoy." />;
  const movibles = usuarios.filter((u) => !u.turno_abierto);

  function mover() {
    iniciar(async () => {
      const r = await moverUsuarios([...elegidos], Number(destino));
      if (r.movidos) toast.success(`${r.movidos} ${r.movidos === 1 ? "usuario pasó" : "usuarios pasaron"} a ${roles.find((x) => String(x.id) === destino)?.nombre}.`);
      for (const f of r.fallidos) toast.error(`${usuarios!.find((u) => u.user_id === f.user_id)?.nombre ?? "Un usuario"}: ${f.motivo}`);
      setElegidos(new Set());
      onMovidos();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 sm:flex-row sm:items-end">
        <Field label="Pasar los seleccionados a" className="sm:w-72">
          {(p) => (
            <Select value={destino} onValueChange={setDestino}>
              <SelectTrigger {...p}><SelectValue placeholder="Elige el rol" /></SelectTrigger>
              <SelectContent>{roles.map((r) => <SelectItem key={r.id} value={String(r.id)}>{r.nombre}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </Field>
        <Button onClick={mover} disabled={!elegidos.size || !destino || moviendo}>
          {moviendo ? "Moviendo…" : `Mover ${elegidos.size || ""}`.trim()}
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={elegidos.size > 0 && elegidos.size === movibles.length}
          onCheckedChange={(v) => setElegidos(new Set(v ? movibles.map((u) => u.user_id) : []))} />
        Seleccionar todos los que se pueden mover ({movibles.length})
      </label>
      <ul className="divide-y rounded-lg border">
        {usuarios.map((u) => (
          <li key={u.user_id} className="flex items-center gap-3 px-4 py-3">
            <Checkbox checked={elegidos.has(u.user_id)} disabled={u.turno_abierto} aria-label={`Seleccionar a ${u.nombre}`}
              onCheckedChange={(v) => setElegidos((prev) => { const s = new Set(prev); v ? s.add(u.user_id) : s.delete(u.user_id); return s; })} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{u.nombre}</p>
              {u.email && <p className="truncate text-xs text-muted-foreground">{u.email}</p>}
            </div>
            {u.turno_abierto && <Badge variant="warning">Turno abierto</Badge>}
            {!u.activo && <Badge variant="secondary">Inactivo</Badge>}
          </li>
        ))}
      </ul>
      {usuarios.length > movibles.length && (
        <p className="text-xs text-muted-foreground">Quien tiene un turno abierto no cambia de rol hasta que lo cierre.</p>
      )}
    </div>
  );
}

function NuevoRol({ abierto, onCerrar, onCreado, roles }: {
  abierto: boolean; onCerrar: () => void; onCreado: (id: number) => void; roles: RolFila[];
}) {
  const [nombre, setNombre] = useState("");
  const [codigo, setCodigo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [copiarDe, setCopiarDe] = useState("ninguno");
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  function sugerirCodigo(n: string) {
    setNombre(n);
    setCodigo(n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50));
  }

  function crear() {
    setError(null);
    iniciar(async () => {
      const r = await crearRol({ nombre, codigo, descripcion, copiarDe: copiarDe === "ninguno" ? undefined : Number(copiarDe) });
      if ("error" in r) { setError(r.error); return; }
      toast.success(`Rol ${nombre} creado.`);
      setNombre(""); setCodigo(""); setDescripcion(""); setCopiarDe("ninguno");
      onCreado(r.id);
    });
  }

  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nuevo rol</DialogTitle>
          <DialogDescription>Empieza sin permisos o copia los de un rol parecido y ajústalos después.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Nombre" required><Input value={nombre} onChange={(e) => sugerirCodigo(e.target.value)} maxLength={100} /></Field>
          <Field label="Código" required hint="Lo usa el sistema; no se puede cambiar después."><Input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} maxLength={50} /></Field>
          <Field label="Descripción"><Textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={500} rows={2} /></Field>
          <Field label="Copiar permisos de">
            {(p) => (
              <Select value={copiarDe} onValueChange={setCopiarDe}>
                <SelectTrigger {...p}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ninguno">Ninguno: empezar vacío</SelectItem>
                  {roles.map((r) => <SelectItem key={r.id} value={String(r.id)}>{r.nombre}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </Field>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button onClick={crear} disabled={guardando || !nombre.trim() || !codigo}>{guardando ? "Creando…" : "Crear rol"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
