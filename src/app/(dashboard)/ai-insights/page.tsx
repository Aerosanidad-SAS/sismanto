import { redirigir } from "@/lib/redirigir";
import { getMisPermisos, getProfile } from "@/app/api/actions/auth";
import { InsightsPanel } from "@/components/ai/InsightsPanel";

export const metadata = { title: "Análisis con IA" };

export default async function AIInsightsPage() {
  const profile = await getProfile();
  if (!profile || !(await getMisPermisos()).includes("servicios.ver.ai_insights")) {
    return redirigir("/");
  }

  return (
    <div className="p-4 md:p-6 space-y-2">
      <div>
        <h1 className="text-xl font-semibold">AI Insights</h1>
        <p className="text-sm text-muted-foreground">
          Análisis inteligente de la flota: patrones, anomalías y oportunidades de mejora.
        </p>
      </div>
      <InsightsPanel />
    </div>
  );
}
