import { getSet } from "@/lib/play";
import { handle, json, validDay, webPlayer } from "@/lib/gameroute";
export const dynamic = "force-dynamic";

// GET /api/game/set?day=YYYY-MM-DD&player=ID  (day defaults to today, UTC)
// Today's outcomes are included only if this player has already locked in.
export async function GET(req: Request) {
  return handle(async () => {
    const q = new URL(req.url).searchParams;
    const set = await getSet(validDay(q.get("day")), webPlayer(q.get("player")));
    return set ? json(set) : json({ error: "No set for that day yet." }, 404);
  });
}
