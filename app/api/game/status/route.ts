import { status } from "@/lib/play";
import { GameTablesMissing } from "@/lib/gamestore";
import { handle, json } from "@/lib/gameroute";
export const dynamic = "force-dynamic";

// GET /api/game/status -> is the agent feeding the game? Rounds frozen and judged, outcome mix, supply, sets ready.
// Counts only: nothing here reveals which token did what.
export async function GET() {
  return handle(async () => {
    try { return json(await status()); }
    catch (e) { if (e instanceof GameTablesMissing) return json({ tables: "missing", fix: "Run the Rug or Rocket SQL at the end of supabase/schema.sql in Supabase." }, 503); throw e; }
  });
}
