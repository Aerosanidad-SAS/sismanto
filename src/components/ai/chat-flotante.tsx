"use client";

import { useEffect, useRef } from "react";
import { MessageSquareText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChatInterface } from "./ChatInterface";

/**
 * Chat IA fuera del menú: botón flotante de 56 px (a 24 px del borde en escritorio, 16 px en celular) que abre un panel.
 * En escritorio el panel mide 400 px y el shell le cede ese ancho al contenido (no lo tapa); en celular ocupa la
 * pantalla. Al cerrar, el panel solo se oculta: la conversación sigue ahí al volver a abrirlo.
 */
export function ChatFlotante({ abierto, onCambiar }: { abierto: boolean; onCambiar: (abierto: boolean) => void }) {
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const botonRef = useRef<HTMLButtonElement>(null);
  const yaAbrio = useRef(false);

  useEffect(() => {
    if (abierto) {
      yaAbrio.current = true;
      cerrarRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") onCambiar(false);
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }
    // El foco vuelve al botón al cerrar, no al principio de la página.
    if (yaAbrio.current) botonRef.current?.focus();
  }, [abierto, onCambiar]);

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        aria-label="Abrir Chat IA"
        aria-expanded={abierto}
        aria-controls="chat-ia-panel"
        title="Chat IA"
        onClick={() => onCambiar(true)}
        className={cn(
          "fixed bottom-4 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full lg:bottom-6 lg:right-6",
          "bg-primary text-primary-foreground shadow-lg transition-colors hover:bg-primary/90 touch-manipulation",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          "mb-[env(safe-area-inset-bottom)] mr-[env(safe-area-inset-right)]",
          abierto && "hidden"
        )}
      >
        <MessageSquareText className="h-6 w-6" aria-hidden />
      </button>

      <aside
        id="chat-ia-panel"
        aria-label="Chat IA"
        className={cn(
          "fixed inset-0 z-50 flex flex-col bg-card",
          "lg:left-auto lg:w-[400px] lg:border-l lg:border-border",
          "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
          !abierto && "hidden"
        )}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-[var(--font-bebas-neue)] text-xl uppercase leading-tight tracking-wide text-primary">
              Chat IA
            </h2>
            <p className="text-xs text-muted-foreground">
              Asistente de flota: hoy cubre novedades, vehículos, mantenimientos y combustible.
            </p>
          </div>
          <Button
            ref={cerrarRef}
            type="button"
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0 touch-manipulation lg:h-9 lg:w-9"
            aria-label="Cerrar Chat IA"
            onClick={() => onCambiar(false)}
          >
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>
        <div className="min-h-0 flex-1 p-4">
          <ChatInterface />
        </div>
        <p className="shrink-0 px-4 pb-3 text-[11px] text-muted-foreground">
          La IA puede cometer errores. Verifica la información crítica antes de actuar.
        </p>
      </aside>
    </>
  );
}
