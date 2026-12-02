import { store } from "@/lib/store";
import { summarize } from "@/lib/stats";
export const dynamic = "force-dynamic";

export async function GET() {
  const picks = await store().loadPicks();
  return Response.json({ summary: summarize(picks), picks: [...picks].reverse() });
}
