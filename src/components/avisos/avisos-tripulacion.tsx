"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { beep } from "@/components/servicios/avisos-servicios";
import {
  getMisAvisos,
  guardarSuscripcionPush,
  marcarAvisosLeidos,
  type AvisoUsuario,
} from "@/app/api/actions/avisos-tripulacion";

/**
 * Avisos a la tripulación (migración 165) para OVEM, médico y auxiliar:
 * - en la app: consulta cada 30 s (y al volver a la pestaña); un aviso nuevo suena, vibra y queda en un cartel arriba
 *   hasta que la persona lo marca como visto;
 * - en el celular con la app cerrada: push web, si la persona lo activa (en iPhone solo con la app en la pantalla de inicio).
 */
const REFRESCO_MS = 30_000;
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const CLAVE_PUSH_DESCARTADO = "sismanto_push_descartado";

function alarma() {
  for (const t of [0, 0.5, 1]) {
    beep(880, t, 0.18, 0.5, "square");
    beep(660, t + 0.22, 0.18, 0.5, "square");
  }
  try {
    navigator.vibrate?.([300, 100, 300, 100, 300]);
  } catch {
    // sin vibración
  }
}

const pushSoportado = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!VAPID;

const base64urlABytes = (b64: string) =>
  Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function suscribir(): Promise<boolean> {
  const reg = await navigator.serviceWorker.register("/sw.js");
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64urlABytes(VAPID) }));
  const res = await guardarSuscripcionPush(sub.toJSON(), navigator.userAgent);
  return !("error" in res && res.error);
}

export function AvisosTripulacion() {
  const router = useRouter();
  const [avisos, setAvisos] = useState<AvisoUsuario[]>([]);
  const vistos = useRef<Set<number> | null>(null);
  const [permiso, setPermiso] = useState<NotificationPermission | "no-soportado">("no-soportado");
  const [descartado, setDescartado] = useState(true);

  const consultar = useCallback(async () => {
    const lista = await getMisAvisos();
    // La primera consulta solo registra lo pendiente (sin sonar): lo que llegue después es nuevo.
    if (vistos.current && lista.some((a) => !vistos.current!.has(a.id))) {
      alarma();
      router.refresh();
    }
    vistos.current = new Set(lista.map((a) => a.id));
    setAvisos(lista);
  }, [router]);

  useEffect(() => {
    void consultar();
    const id = setInterval(() => document.visibilityState === "visible" && void consultar(), REFRESCO_MS);
    const alVolver = () => document.visibilityState === "visible" && void consultar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [consultar]);

  useEffect(() => {
    if (!pushSoportado()) return;
    setPermiso(Notification.permission);
    try {
      setDescartado(localStorage.getItem(CLAVE_PUSH_DESCARTADO) === "1");
    } catch {
      setDescartado(false);
    }
    // Ya autorizado: renueva la suscripción en cada ingreso (el servicio de push puede rotarla).
    if (Notification.permission === "granted") void suscribir().catch(() => undefined);
  }, []);

  const activarPush = async () => {
    const r = await Notification.requestPermission();
    setPermiso(r);
    if (r === "granted") await suscribir().catch(() => undefined);
  };

  const entendido = async () => {
    const ids = avisos.map((a) => a.id);
    setAvisos([]);
    if (ids.length > 0) await marcarAvisosLeidos(ids);
  };

  return (
    <>
      {avisos.length > 0 && (
        <div
          role="alert"
          className="fixed inset-x-0 top-0 z-50 border-b border-warning bg-warning-soft px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-warning-foreground shadow-md"
        >
          <div className="mx-auto flex max-w-3xl items-start gap-3">
            <BellRing className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <ul className="min-w-0 flex-1 space-y-1 text-sm">
              {avisos.slice(0, 3).map((a) => (
                <li key={a.id} className={a.urgente ? "font-semibold" : undefined}>
                  {a.texto}
                </li>
              ))}
              {avisos.length > 3 && <li className="text-xs">y {avisos.length - 3} más</li>}
            </ul>
            <Button size="sm" className="h-11 shrink-0 sm:h-9" onClick={() => void entendido()}>
              Entendido
            </Button>
          </div>
        </div>
      )}
      {permiso === "default" && !descartado && (
        <div className="fixed bottom-4 right-4 [[data-chat-ia]_&]:bottom-20 lg:[[data-chat-ia]_&]:bottom-[5.5rem] lg:[[data-chat-ia=abierto]_&]:right-[calc(400px+1rem)] z-40 flex w-[calc(100%-2rem)] max-w-sm items-center gap-2 rounded-lg border bg-background p-3 shadow-lg">
          <p className="flex-1 text-sm">Activa los avisos para saber de un servicio nuevo aunque tengas la app cerrada.</p>
          <Button size="sm" className="h-11 sm:h-9" onClick={() => void activarPush()}>
            Activar
          </Button>
          <button
            type="button"
            aria-label="Ahora no"
            className="-m-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-black/5"
            onClick={() => {
              setDescartado(true);
              try {
                localStorage.setItem(CLAVE_PUSH_DESCARTADO, "1");
              } catch {
                // sin almacenamiento
              }
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}
