"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import type { NavItem } from "@/lib/navegacion";

/**
 * Barra de pestañas de una entrada del menú. Cada pestaña es un enlace a su ruta de siempre (atrás y adelante
 * funcionan) y la activa sale de la URL. Mismo aspecto que ui/tabs; no usa Radix porque Radix cambia paneles, no páginas.
 * En el celular se desplaza en horizontal en vez de cortar los textos.
 */
export function TabsDeRuta({ titulo, tabs, activa }: { titulo: string; tabs: NavItem[]; activa: string }) {
  return (
    <nav aria-label={titulo} className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0 lg:mb-6">
      <ul className="inline-flex min-w-max items-center gap-1 rounded-md bg-muted p-1 text-muted-foreground">
        {tabs.map((t) => {
          const actual = t.href === activa;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                title={t.hint}
                aria-current={actual ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-touch items-center whitespace-nowrap rounded-sm px-3 text-sm font-medium transition-colors lg:min-h-9",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  actual ? "bg-background text-foreground shadow-sm" : "hover:text-foreground"
                )}
              >
                {t.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
