import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

// Se excluyen las rutas que no usan la sesión del navegador: cron (CRON_SECRET), webhooks (firma/token) y el
// seguimiento público del paciente (token + cliente admin). El resto, incluidos /api/ y /firmar/, sigue pasando por aquí.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/cron/|api/webhooks/|seguimiento/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
