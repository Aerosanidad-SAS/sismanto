"use client";

import type { MouseEvent } from "react";
import { Stethoscope } from "lucide-react";
import { obtenerEnlaceHcGoujana } from "@/app/api/actions/goujana";
import { buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { GOUJANA_BASE_URL, goujanaUrlPaciente, type MotivoGoujana } from "@/lib/goujana";
import { cn } from "@/lib/utils";

const TEXTO = "Gestionar HC en Goujana";
const TEXTO_NO_VALIDA = "HC en Goujana (cédula no válida)";
const ESPERA_MAXIMA_MS = 8000;

// A nivel de módulo: el aviso de cierre debe llegar aunque el botón ya no esté montado (menú móvil, fila refrescada).
let temporizadorCierre: number | undefined;

function vigilarCierre(ventana: Window) {
  window.clearInterval(temporizadorCierre);
  temporizadorCierre = window.setInterval(() => {
    if (!ventana.closed) return;
    window.clearInterval(temporizadorCierre);
    toast.info("Cerraste la ventana de Goujana", {
      description: "Si ya finalizaste la HC, continúa con la gestión del servicio aquí.",
      duration: 9000,
    });
  }, 1500);
}

function esDeGoujana(url: string) {
  try {
    return new URL(url).origin === new URL(GOUJANA_BASE_URL).origin;
  } catch {
    return false;
  }
}

function avisarBusqueda(description: string) {
  toast.warning("Se abrió la búsqueda en Goujana", { description, duration: 12000 });
}

function textoMotivo(motivo: MotivoGoujana, detalle?: string) {
  switch (motivo) {
    case "sin_token":
      return "Falta configurar el token de la API de Goujana en el servidor.";
    case "no_existe":
      return "Este paciente no aparece en Goujana con ese documento.";
    case "api_error":
      return `No se pudo consultar a Goujana ahora${detalle ? ` (${detalle})` : ""}.`;
    default:
      return "No se pudo ubicar al paciente automáticamente.";
  }
}

/** Abre la ventana en el clic (si no, el navegador la bloquea) y la lleva al mejor enlace que responda el servidor. */
function abrirHc(evento: MouseEvent<HTMLAnchorElement>, servicioId: number) {
  const busqueda = evento.currentTarget.href;
  const ancho = Math.min(1280, window.screen.availWidth - 60);
  const alto = Math.min(860, window.screen.availHeight - 60);
  const izq = Math.max(0, Math.round((window.screen.availWidth - ancho) / 2));
  const arriba = Math.max(0, Math.round((window.screen.availHeight - alto) / 2));
  const ventana = window.open("about:blank", "hcGoujana", `popup=yes,width=${ancho},height=${alto},left=${izq},top=${arriba}`);
  if (!ventana) {
    // Ventana bloqueada: el propio enlace abre la búsqueda; la acción se llama igual para que quede en la bitácora.
    void obtenerEnlaceHcGoujana(servicioId).catch(() => {});
    return;
  }
  evento.preventDefault();
  try {
    ventana.opener = null; // antes de cargar el sitio externo
    ventana.document.write('<title>Goujana</title><p style="font:16px sans-serif;padding:2rem;color:#555">Abriendo la historia clínica en Goujana…</p>');
  } catch {
    // La ventana reutilizada aún está en goujana.co: ya se le había cortado el opener en la apertura anterior.
  }
  ventana.focus();
  vigilarCierre(ventana);

  const ir = (url: string) => {
    if (!ventana.closed) ventana.location.href = url;
  };
  let limite: number | undefined;
  Promise.race([
    obtenerEnlaceHcGoujana(servicioId),
    new Promise<never>((_, rechazar) => {
      limite = window.setTimeout(() => rechazar(new Error("tiempo agotado")), ESPERA_MAXIMA_MS);
    }),
  ])
    .then((res) => {
      if (!res.ok) {
        ir(busqueda);
        avisarBusqueda(res.error);
        return;
      }
      const valido = esDeGoujana(res.url);
      ir(valido ? res.url : busqueda);
      if (!valido || res.modo !== "directo") avisarBusqueda(textoMotivo(res.motivo, res.detalle));
    })
    .catch(() => {
      ir(busqueda);
      avisarBusqueda("No se pudo contactar al servidor de SISMANTO a tiempo.");
    })
    .finally(() => window.clearTimeout(limite));
}

/** `icono`: acciones de la fila; `menu`: menú móvil; `boton`: formulario de edición. */
export function BotonHcGoujana({
  servicioId,
  cedula,
  variante,
  className,
  onAbrir,
}: {
  servicioId: number;
  cedula: string | null | undefined;
  variante: "icono" | "menu" | "boton";
  className?: string;
  onAbrir?: () => void;
}) {
  const url = goujanaUrlPaciente(cedula);
  const etiqueta = url ? TEXTO : TEXTO_NO_VALIDA;
  const clases = cn(
    variante === "icono" && buttonVariants({ variant: "outline", size: "icon", className: "h-9 w-9" }),
    variante === "boton" && buttonVariants({ variant: "outline", size: "sm" }),
    !url && "cursor-not-allowed opacity-50",
    className
  );
  const contenido =
    variante === "icono" ? (
      <>
        <Stethoscope className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only">
          {etiqueta} (servicio {servicioId})
        </span>
      </>
    ) : (
      <>
        <span aria-hidden="true">🩺</span> {etiqueta}
      </>
    );

  if (!url) {
    return (
      <span role="link" aria-disabled="true" title={etiqueta} className={clases}>
        {contenido}
      </span>
    );
  }
  // Es un enlace y no un botón: si el navegador bloquea la ventana, el clic abre la búsqueda igual.
  return (
    <a
      href={url}
      target="hcGoujana"
      rel="noopener noreferrer"
      title={etiqueta}
      className={clases}
      onClick={(evento) => {
        abrirHc(evento, servicioId);
        // Diferido: desmontar el enlace (cerrar el menú) antes de que el navegador actúe cancelaría la apertura.
        if (onAbrir) window.setTimeout(onAbrir, 0);
      }}
    >
      {contenido}
    </a>
  );
}
