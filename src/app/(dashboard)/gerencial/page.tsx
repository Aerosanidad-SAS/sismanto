import { redirect } from "next/navigation";

// El Tablero ejecutivo se unificó con el Dashboard (Daniel, 2026-12-09): mostraba lo mismo. Se conserva la dirección
// para que los enlaces guardados no se rompan.
export default function GerencialPage() {
  redirect("/");
}
