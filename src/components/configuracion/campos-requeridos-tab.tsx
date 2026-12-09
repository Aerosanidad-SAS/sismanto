"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCamposRequeridosServicios, guardarCamposRequeridosServicio } from "@/app/api/actions/campos-obligatorios";
import { CAMPOS_SERVICIO, TIPOS_SERVICIO, camposDeTipo } from "@/lib/servicio-campos-requeridos";
import { CAMPOS_CLINICOS_MEDICO_AUX } from "@/lib/servicios-actualizacion";

// Lo que el médico y la auxiliar pueden llenar ellos mismos; el resto lo completa Regulación.
const LLENA_TRIPULACION = new Set<string>(CAMPOS_CLINICOS_MEDICO_AUX);

type Config = Record<string, string[]>;
const igual = (a: string[] = [], b: string[] = []) => [...a].sort().join() === [...b].sort().join();

/** Matriz campo × tipo de servicio: qué debe estar lleno para poder finalizar un servicio. Solo ADMIN. */
export function CamposRequeridosTab() {
  const [guardado, setGuardado] = useState<Config | null>(null);
  const [marcados, setMarcados] = useState<Config>({});
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    void getCamposRequeridosServicios().then((c) => {
      setGuardado(c);
      setMarcados(c);
    });
  }, []);

  const aplica = useMemo(() => Object.fromEntries(TIPOS_SERVICIO.map((t) => [t, new Set(camposDeTipo(t).map((c) => c.campo))])), []);
  const cambiados = guardado ? TIPOS_SERVICIO.filter((t) => !igual(marcados[t], guardado[t])) : [];
  const grupos = [...new Set(CAMPOS_SERVICIO.map((c) => c.grupo))];

  function alternar(tipo: string, campo: string, valor: boolean) {
    const actual = marcados[tipo] ?? [];
    setMarcados({ ...marcados, [tipo]: valor ? [...actual, campo] : actual.filter((c) => c !== campo) });
  }

  async function guardar() {
    setGuardando(true);
    setMensaje(null);
    for (const tipo of cambiados) {
      const r = await guardarCamposRequeridosServicio(tipo, marcados[tipo] ?? []);
      if ("error" in r && r.error) {
        setGuardando(false);
        return setMensaje({ ok: false, texto: `${tipo}: ${r.error}` });
      }
    }
    setGuardado(marcados);
    setGuardando(false);
    setMensaje({ ok: true, texto: "Guardado. Desde ahora un servicio no se puede finalizar si le falta un campo requerido." });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Campos requeridos para finalizar un servicio</CardTitle>
        <CardDescription>
          Marca qué debe estar lleno para dar un servicio por terminado. Mientras falte algo, el servicio sigue abierto y en
          «Mis servicios asignados» del médico y la auxiliar. «—» = ese tipo de servicio no tiene el campo. Las horas de
          llegada y salida de cada tramo se exigen siempre. Los campos sin «(médico o auxiliar)» los completa Regulación: si
          los marcas, el servicio queda esperando a Regulación aunque la tripulación ya haya hecho su parte.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!guardado ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-48">Campo</TableHead>
                  {TIPOS_SERVICIO.map((t) => (
                    <TableHead key={t} className="text-center text-xs">
                      {t}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {grupos.flatMap((g) => [
                  <TableRow key={`g-${g}`}>
                    <TableCell colSpan={TIPOS_SERVICIO.length + 1} className="bg-muted/50 py-1.5 text-xs font-semibold uppercase text-muted-foreground">
                      {g}
                    </TableCell>
                  </TableRow>,
                  ...CAMPOS_SERVICIO.filter((c) => c.grupo === g).map((c) => (
                    <TableRow key={c.campo}>
                      <TableCell className="text-sm">
                        {c.etiqueta}
                        {LLENA_TRIPULACION.has(c.campo) && <span className="ml-2 text-xs text-muted-foreground">(médico o auxiliar)</span>}
                      </TableCell>
                      {TIPOS_SERVICIO.map((t) => (
                        <TableCell key={t} className="text-center">
                          {aplica[t].has(c.campo) ? (
                            <Checkbox
                              aria-label={`${c.etiqueta} requerido en ${t}`}
                              checked={(marcados[t] ?? []).includes(c.campo)}
                              onCheckedChange={(v) => alternar(t, c.campo, v)}
                            />
                          ) : (
                            <span className="text-muted-foreground" aria-label="No aplica">—</span>
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  )),
                ])}
              </TableBody>
            </Table>
          </div>
        )}
        {mensaje && (
          <Alert variant={mensaje.ok ? "default" : "destructive"}>
            <AlertDescription>{mensaje.texto}</AlertDescription>
          </Alert>
        )}
        <div className="flex items-center gap-3">
          <Button disabled={guardando || cambiados.length === 0} onClick={() => void guardar()}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
          {cambiados.length > 0 && <span className="text-sm text-muted-foreground">Cambios sin guardar en {cambiados.length} tipo(s)</span>}
        </div>
      </CardContent>
    </Card>
  );
}
