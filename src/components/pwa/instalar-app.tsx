"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Evento de Chrome/Edge (Android y escritorio); no está en los tipos del DOM. */
type EventoInstalar = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const CLAVE_DESCARTADO = "sismanto_instalar_descartado";

// El navegador lanza `beforeinstallprompt` una sola vez y puede hacerlo antes de que el componente se monte:
// se guarda a nivel de módulo.
let evento: EventoInstalar | null = null;
const oyentes = new Set<() => void>();
const guardar = (e: EventoInstalar | null) => {
  evento = e;
  oyentes.forEach((f) => f());
};

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // sin el aviso propio de Chrome: se muestra el nuestro
    guardar(e as EventoInstalar);
  });
  window.addEventListener("appinstalled", () => guardar(null));
}

const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};

/**
 * Ofrece instalar SISMANTO en el celular. No guarda datos para usar sin conexión.
 * - `tarjeta`: en el inicio de sesión, solo en pantallas táctiles y se puede descartar.
 * - `menu`: entrada fija en el menú lateral mientras la app no esté instalada.
 */
export function InstalarApp({ variante }: { variante: "tarjeta" | "menu" }) {
  const instalable = useSyncExternalStore(suscribir, () => evento, () => null);
  const [equipo, setEquipo] = useState<{ ios: boolean; tactil: boolean } | null>(null);
  const [descartado, setDescartado] = useState(false);
  const [verPasos, setVerPasos] = useState(false);

  useEffect(() => {
    const instalada =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (instalada) return;
    // iPadOS se presenta como Mac: se distingue por la pantalla táctil.
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
    setEquipo({ ios, tactil: window.matchMedia("(pointer: coarse)").matches });
    try {
      setDescartado(localStorage.getItem(CLAVE_DESCARTADO) === "1");
    } catch {
      // sin almacenamiento
    }
  }, []);

  // En iPhone no hay aviso automático: solo se pueden explicar los pasos.
  if (!equipo || (!instalable && !equipo.ios)) return null;

  const instalar = async () => {
    if (!instalable) return;
    await instalable.prompt();
    await instalable.userChoice;
    guardar(null); // el evento solo sirve una vez
  };

  const pasosIos = (
    <p className="text-sm text-muted-foreground">
      Toca <Share className="inline h-4 w-4 align-text-bottom" aria-hidden /> <strong>Compartir</strong> y elige{" "}
      <strong>Agregar a inicio</strong>.
    </p>
  );

  if (variante === "menu") {
    return (
      <div>
        <button
          type="button"
          aria-expanded={instalable ? undefined : verPasos}
          className="flex min-h-[44px] w-full items-center rounded-lg px-4 text-sm font-medium text-foreground hover:bg-muted touch-manipulation"
          onClick={() => (instalable ? void instalar() : setVerPasos((v) => !v))}
        >
          <Download className="mr-3 h-5 w-5 shrink-0" aria-hidden />
          Instalar app
        </button>
        {!instalable && verPasos && <div className="px-4 pb-2">{pasosIos}</div>}
      </div>
    );
  }

  if (!equipo.tactil || descartado) return null;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-sm">
      <p className="text-sm font-medium">Instala la app en tu celular</p>
      {instalable ? (
        <p className="text-sm text-muted-foreground">Ábrela desde la pantalla de inicio, como cualquier otra app.</p>
      ) : (
        pasosIos
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          onClick={() => {
            setDescartado(true);
            try {
              localStorage.setItem(CLAVE_DESCARTADO, "1");
            } catch {
              // sin almacenamiento
            }
          }}
        >
          Ahora no
        </Button>
        {instalable && (
          <Button type="button" className="min-h-11" onClick={() => void instalar()}>
            Instalar
          </Button>
        )}
      </div>
    </div>
  );
}
