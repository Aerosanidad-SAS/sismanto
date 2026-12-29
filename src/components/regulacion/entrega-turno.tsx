"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { crearEntregaTurno, marcarEntregasLeidas, type EntregaTurno } from "@/app/api/actions/entrega-turno";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const cuando = (iso: string) =>
  new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", hour12: false, timeZone: "America/Bogota" }).format(new Date(iso));

export interface VehiculoEntregado {
  placa: string;
  personas: string[];
}

function Nota({ e }: { e: EntregaTurno }) {
  return (
    <div>
      <p className="whitespace-pre-wrap break-words text-sm">{e.notas}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Entregó {e.entregadoPor} · {cuando(e.entregadoAt)} ·{" "}
        {e.leidoAt ? `Leído por ${e.leidoPor} · ${cuando(e.leidoAt)}` : "Sin leer"}
      </p>
    </div>
  );
}

/**
 * Entrega de turno: quien sale escribe las notas; a los demás reguladores del centro les aparece una ventana que solo se cierra
 * con «Leído». «Registrar un servicio» queda a mano para que una urgencia no espere a la lectura.
 */
export function EntregaTurnoCard({
  entregas,
  userId,
  esRegulador,
  flota,
}: {
  entregas: EntregaTurno[];
  userId: string;
  esRegulador: boolean;
  flota: VehiculoEntregado[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [escribiendo, setEscribiendo] = useState(false);
  const [notas, setNotas] = useState("");
  const [revisado, setRevisado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const porLeer = esRegulador ? entregas.filter((e) => !e.leidoAt && e.entregadoPorId !== userId) : [];

  const ejecutar = (accion: () => Promise<{ error?: string }>, alTerminar: () => void) =>
    startTransition(async () => {
      setError(null);
      const r = await accion();
      if (r.error) {
        setError(r.error);
        return;
      }
      alTerminar();
      router.refresh();
    });

  const aviso = error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle>Entrega de turno</CardTitle>
        <Button
          variant="outline"
          onClick={() => {
            setError(null);
            setEscribiendo(true);
          }}
        >
          Entregar turno
        </Button>
      </CardHeader>
      <CardContent>
        {entregas[0] ? <Nota e={entregas[0]} /> : <p className="text-sm text-muted-foreground">Todavía no hay entregas.</p>}
      </CardContent>

      <Dialog open={escribiendo && porLeer.length === 0} onOpenChange={setEscribiendo}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Entregar turno</DialogTitle>
            <DialogDescription>Quien reciba tendrá que leerlo antes de seguir en la sala de control.</DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="notas-turno">Notas para el siguiente turno</Label>
            <Textarea id="notas-turno" className="mt-1" rows={8} maxLength={4000} value={notas} onChange={(e) => setNotas(e.target.value)} />
          </div>
          {aviso}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={() => setEscribiendo(false)}>
              Cancelar
            </Button>
            <Button
              disabled={pending || !notas.trim()}
              onClick={() =>
                ejecutar(
                  () => crearEntregaTurno(notas),
                  () => {
                    setNotas("");
                    setEscribiendo(false);
                  }
                )
              }
            >
              Guardar entrega
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={porLeer.length > 0}>
        {/* Sin X, Escape ni clic afuera: el último botón del contenido es la X del componente base. */}
        <DialogContent
          className="[&>button:last-child]:hidden"
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Recibes el turno</DialogTitle>
            <DialogDescription>Lee las notas y revisa cómo queda la flota.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {porLeer.map((e) => (
              <Nota key={e.id} e={e} />
            ))}
          </div>
          <div>
            <h3 className="text-sm font-medium">Vehículos y tripulaciones de hoy</h3>
            {flota.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">No hay vehículos programados ni tripulaciones asignadas.</p>
            ) : (
              <ul className="mt-1 divide-y text-sm">
                {flota.map((v) => (
                  <li key={v.placa} className="py-1">
                    <span className="font-medium">{v.placa}</span> · {v.personas.join(", ") || "sin tripulación"}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={revisado} onCheckedChange={setRevisado} />
            Revisé vehículos y tripulaciones
          </label>
          {aviso}
          <div className="flex flex-wrap justify-between gap-2">
            <Button asChild variant="outline">
              <Link href="/servicios?nuevo=1">Registrar un servicio</Link>
            </Button>
            <Button
              disabled={pending || !revisado}
              onClick={() =>
                ejecutar(
                  () => marcarEntregasLeidas(porLeer.map((e) => e.id)),
                  () => setRevisado(false)
                )
              }
            >
              Leído
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
