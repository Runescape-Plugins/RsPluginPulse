import { getPluginDependencyGraph } from "@rspluginpulse/db";
import { jsonWithCors, OPTIONS as corsOptions } from "@/lib/cors";

export const OPTIONS = corsOptions;

export async function GET() {
  const graph = await getPluginDependencyGraph();
  return jsonWithCors(graph, { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" } });
}
