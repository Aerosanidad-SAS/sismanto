import { NextResponse } from "next/server";

import { getMisAvisos } from "@/app/api/actions/avisos-tripulacion";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Lo consulta el service worker (public/sw.js) al recibir un push, con la cookie de sesión del navegador. */
export async function GET() {
  const { data } = await createClient().auth.getUser();
  if (!data.user) return NextResponse.json({ avisos: [] }, { status: 401 });
  return NextResponse.json({ avisos: await getMisAvisos() }, { headers: { "Cache-Control": "no-store" } });
}
