import { board } from "@/lib/play";
import { dayKey } from "@/lib/game";
import { handle, json, validDay, webPlayer } from "@/lib/gameroute";
export const dynamic = "force-dynamic";

// GET /api/game/board?day=YYYY-MM-DD&player=ID
export async function GET(req: Request) {
  return handle(async () => {
    const q = new URL(req.url).searchParams;
    const b = await board(validDay(q.get("day")) ?? dayKey(new Date()), webPlayer(q.get("player")));
    return b ? json(b) : json({ error: "No set for that day yet." }, 404);
  });
}
