"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { aTextoLocalColombia } from "@/lib/hora-colombia";
import { EMERGENCIAS_TIPO, TIPOS_IDENTIFICACION } from "@/lib/captacion";
import {
  CANTIDAD_MAX,
  CANTIDAD_MIN,
  PROCEDIMIENTOS_EXTERNOS,
  captacionProcedimientosSchema,
  erroresDeCantidad,
  type LoteProcedimientos,
} from "@/lib/captacion-procedimientos";
import { buscarPacienteCaptacion } from "@/app/api/actions/captacion";
import { crearProcedimientosExternos, editarProcedimientosExternos } from "@/app/api/actions/captacion-procedimientos";

interface Props {
  /** Aeropuertos de atención del catálogo SISPRO. */
  aeropuertos: string[];
  /** Aeropuerto de la sede de quien registra. */
  sede?: string | null;
  /** «procedimiento» y «emergencia» piden el paciente (formulario de captación); «externo» no. */
  modo?: "externo" | "procedimiento" | "emergencia";
  /** Registro que se edita. */
  inicial?: LoteProcedimientos;
}

const PACIENTE_VACIO = { paciente_id: undefined as number | undefined, tipo_identificacion: "CC", numero_identificacion: "", nombre_paciente: "", sexo: "", fecha_nacimiento: "" };

interface Linea {
  clave: number;
  procedimiento: string;
  cantidad: string;
}

const CLASE_SELECT =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Llave de idempotencia: si el envío se repite (doble clic, reintento) el servidor no lo guarda dos veces. */
function nuevoLote(): string | undefined {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : undefined;
}

export function FormularioProcedimientos({ aeropuertos, sede = null, modo = "externo", inicial }: Props) {
  const router = useRouter();
  const conPaciente = modo !== "externo";
  // La ambulancia externa se registra en su propia pantalla, sin paciente.
  const opciones = conPaciente ? PROCEDIMIENTOS_EXTERNOS.filter((p) => p !== "AMBULANCIAS EXTERNAS") : PROCEDIMIENTOS_EXTERNOS;
  const [paciente, setPaciente] = useState(() =>
    inicial?.paciente
      ? {
          paciente_id: inicial.paciente.id ?? undefined,
          tipo_identificacion: inicial.paciente.tipo || "CC",
          numero_identificacion: inicial.paciente.numero,
          nombre_paciente: inicial.paciente.nombre,
          sexo: inicial.paciente.sexo ?? "",
          fecha_nacimiento: inicial.paciente.fecha_nacimiento ?? "",
        }
      : PACIENTE_VACIO,
  );
  const [avisoPaciente, setAvisoPaciente] = useState<string | null>(null);
  const [lote] = useState(nuevoLote);
  const [fecha, setFecha] = useState(() => aTextoLocalColombia(inicial?.fecha_atencion ?? new Date().toISOString()));
  const [aeropuerto, setAeropuerto] = useState(() => inicial?.aeropuerto_atencion ?? sede ?? "");
  const [emergencia, setEmergencia] = useState(inicial?.emergencia_tipo ?? "");
  const [notas, setNotas] = useState(inicial?.notas ?? "");
  const [lineas, setLineas] = useState<Linea[]>(() =>
    inicial
      ? inicial.lineas.map((l, i) => ({ clave: i + 1, procedimiento: l.procedimiento, cantidad: String(l.cantidad) }))
      : modo === "emergencia"
        ? []
        : [{ clave: 1, procedimiento: modo === "externo" ? "AMBULANCIAS EXTERNAS" : "", cantidad: "1" }],
  );
  const [siguiente, setSiguiente] = useState((inicial?.lineas.length ?? 1) + 1);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Error de cantidad por `clave` de línea. */
  const [erroresCantidad, setErroresCantidad] = useState<Record<number, string>>({});

  const cambiarLinea = (clave: number, cambios: Partial<Linea>) =>
    setLineas((prev) => prev.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)));

  function agregarLinea() {
    const usados = lineas.map((l) => l.procedimiento);
    const libre = opciones.find((p) => !usados.includes(p));
    if (!libre) return;
    setLineas((prev) => [...prev, { clave: siguiente, procedimiento: libre, cantidad: "1" }]);
    setSiguiente((n) => n + 1);
  }

  async function buscarPaciente() {
    const p = await buscarPacienteCaptacion(paciente.numero_identificacion);
    if (!p) {
      setAvisoPaciente("No hay un paciente con ese número: escribe los datos a mano.");
      return;
    }
    const tipo = p.tipo_documento.toUpperCase();
    setPaciente((prev) => ({
      ...prev,
      paciente_id: p.id,
      tipo_identificacion: TIPOS_IDENTIFICACION.some((t) => t.codigo === tipo) ? tipo : prev.tipo_identificacion,
      nombre_paciente: [p.nombre1, p.nombre2, p.apellido1, p.apellido2].filter(Boolean).join(" "),
      sexo: /^[FM]/i.test(p.sexo ?? "") ? (p.sexo as string)[0].toUpperCase() : prev.sexo,
      fecha_nacimiento: p.fecha_nacimiento ?? prev.fecha_nacimiento,
    }));
    setAvisoPaciente("Datos del paciente cargados. Revísalos.");
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setErroresCantidad({});
    const datos = {
      lote,
      fecha_atencion: fecha,
      aeropuerto_atencion: aeropuerto,
      emergencia_tipo: emergencia,
      notas,
      paciente: conPaciente ? paciente : undefined,
      lineas: lineas.map((l) => ({ procedimiento: l.procedimiento, cantidad: Number(l.cantidad) })),
    };
    if (modo === "emergencia" && !emergencia) {
      setError("Selecciona el tipo de emergencia");
      return;
    }
    // El servidor vuelve a validar todo con el mismo esquema: aquí solo se avisa antes de enviar.
    const validacion = captacionProcedimientosSchema.safeParse(datos);
    if (!validacion.success) {
      const porPosicion = erroresDeCantidad(validacion.error.issues);
      setErroresCantidad(Object.fromEntries(Object.entries(porPosicion).map(([i, m]) => [lineas[Number(i)].clave, m])));
      // Abajo van solo los errores que no quedan junto a un campo.
      const otro = validacion.error.issues.find((issue) => issue.path[2] !== "cantidad");
      setError(otro?.message ?? null);
      return;
    }
    setGuardando(true);
    const r = inicial ? await editarProcedimientosExternos(inicial.lote, datos) : await crearProcedimientosExternos(datos);
    setGuardando(false);
    if ("error" in r && r.error) {
      setError(r.error);
      return;
    }
    router.push("/captacion/procedimientos");
    router.refresh();
  }

  return (
    <form noValidate onSubmit={enviar} className="space-y-6">
      {conPaciente && (
        <Card>
          <CardHeader>
            <CardTitle>Paciente</CardTitle>
            <CardDescription>Escribe el número y pulsa Buscar para traer sus datos.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="p-tipo-id">Tipo de identificación *</Label>
              <select id="p-tipo-id" className={CLASE_SELECT} value={paciente.tipo_identificacion} onChange={(e) => setPaciente({ ...paciente, tipo_identificacion: e.target.value })}>
                {TIPOS_IDENTIFICACION.map((t) => (
                  <option key={t.codigo} value={t.codigo}>
                    {t.codigo} — {t.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1 lg:col-span-2">
              <Label htmlFor="p-numero">Número de identificación *</Label>
              <div className="flex gap-2">
                <Input id="p-numero" maxLength={18} value={paciente.numero_identificacion} onChange={(e) => setPaciente({ ...paciente, numero_identificacion: e.target.value, paciente_id: undefined })} />
                <Button type="button" variant="outline" disabled={paciente.numero_identificacion.trim().length < 4} onClick={() => void buscarPaciente()}>
                  Buscar
                </Button>
              </div>
            </div>
            <div className="space-y-1 sm:col-span-2 lg:col-span-3">
              <Label htmlFor="p-nombre">Nombres y apellidos *</Label>
              <Input id="p-nombre" maxLength={150} value={paciente.nombre_paciente} onChange={(e) => setPaciente({ ...paciente, nombre_paciente: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="p-sexo">Sexo</Label>
              <select id="p-sexo" className={CLASE_SELECT} value={paciente.sexo} onChange={(e) => setPaciente({ ...paciente, sexo: e.target.value })}>
                <option value="">Selecciona…</option>
                <option value="F">F</option>
                <option value="M">M</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="p-nacimiento">Fecha de nacimiento</Label>
              <Input id="p-nacimiento" type="date" value={paciente.fecha_nacimiento} onChange={(e) => setPaciente({ ...paciente, fecha_nacimiento: e.target.value })} />
            </div>
            {avisoPaciente && (
              <p role="status" className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-3">
                {avisoPaciente}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Atención</CardTitle>
          <CardDescription>Fecha y hora en hora de Colombia.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="p-fecha">Fecha y hora *</Label>
            <Input id="p-fecha" type="datetime-local" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="space-y-1 lg:col-span-2">
            <Label htmlFor="p-aeropuerto">Aeropuerto *</Label>
            <select id="p-aeropuerto" className={CLASE_SELECT} value={aeropuerto} disabled={!!inicial} onChange={(e) => setAeropuerto(e.target.value)}>
              <option value="">Selecciona…</option>
              {aeropuertos.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Procedimientos</CardTitle>
          <CardDescription>
            Una línea por procedimiento, con la cantidad realizada ({CANTIDAD_MIN} a {CANTIDAD_MAX}). Usa «Agregar otro» para registrar más de uno.
            {conPaciente ? "" : "No se piden datos del paciente."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {lineas.map((l, i) => {
            const usadosPorOtras = lineas.filter((o) => o.clave !== l.clave).map((o) => o.procedimiento);
            return (
              <div key={l.clave} className="grid items-end gap-3 sm:grid-cols-[1fr_7rem_auto]">
                <div className="space-y-1">
                  <Label htmlFor={`p-proc-${l.clave}`}>Procedimiento {i + 1} *</Label>
                  <select
                    id={`p-proc-${l.clave}`}
                    className={CLASE_SELECT}
                    value={l.procedimiento}
                    onChange={(e) => cambiarLinea(l.clave, { procedimiento: e.target.value })}
                  >
                    {l.procedimiento === "" && <option value="">Selecciona…</option>}
                    {opciones.filter((p) => p === l.procedimiento || !usadosPorOtras.includes(p)).map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`p-cant-${l.clave}`}>Cantidad *</Label>
                  <Input
                    id={`p-cant-${l.clave}`}
                    type="number"
                    inputMode="numeric"
                    min={CANTIDAD_MIN}
                    max={CANTIDAD_MAX}
                    step={1}
                    value={l.cantidad}
                    aria-invalid={Boolean(erroresCantidad[l.clave])}
                    aria-describedby={erroresCantidad[l.clave] ? `p-cant-error-${l.clave}` : undefined}
                    onChange={(e) => {
                      cambiarLinea(l.clave, { cantidad: e.target.value });
                      setErroresCantidad(({ [l.clave]: _corregida, ...resto }) => resto);
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={lineas.length === 1 && !emergencia}
                  onClick={() => setLineas((prev) => prev.filter((o) => o.clave !== l.clave))}
                >
                  Quitar
                </Button>
                {erroresCantidad[l.clave] && (
                  <p id={`p-cant-error-${l.clave}`} role="alert" className="text-sm text-destructive sm:col-span-3">
                    {erroresCantidad[l.clave]}
                  </p>
                )}
              </div>
            );
          })}
          <Button type="button" variant="outline" disabled={lineas.length >= opciones.length} onClick={agregarLinea}>
            {lineas.length === 0 ? "Agregar procedimiento" : "Agregar otro"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{modo === "emergencia" ? "Emergencia" : "Emergencia y notas (opcional)"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="p-emergencia">{modo === "emergencia" ? "Tipo de emergencia *" : "Tipo de emergencia"}</Label>
            <select id="p-emergencia" className={CLASE_SELECT} value={emergencia} onChange={(e) => setEmergencia(e.target.value)}>
              <option value="">{modo === "emergencia" ? "Selecciona…" : "Ninguna"}</option>
              {EMERGENCIAS_TIPO.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="p-notas">Notas</Label>
            <Textarea id="p-notas" rows={3} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" disabled={guardando}>
          {guardando ? "Guardando…" : inicial ? "Guardar cambios" : modo === "emergencia" ? "Registrar emergencia" : "Registrar procedimientos"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.push("/captacion/procedimientos")}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
