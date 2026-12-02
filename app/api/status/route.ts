import { store } from "@/lib/store";
import { summarize } from "@/lib/stats";
export const dynamic = "force-dynamic";

// Agent heartbeat for the home page: when the scheduled scout last ran and how much history exists.
export async function GET() {
  const db = store();
  const [run, picks] = await Promise.all([db.latestRun(), db.loadPicks()]);
  const s = summarize(picks);
  return Response.json({ lastScoutAt: run.createdAt, scoutsInRun: run.scouts.length, picksTotal: s.total, picksMatured: s.matured });
}
