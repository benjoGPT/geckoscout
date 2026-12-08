import { submit, GameError } from "@/lib/play";
import { cleanName } from "@/lib/game";
import { handle, json, playLimited, validDay, webPlayer } from "@/lib/gameroute";
export const dynamic = "force-dynamic";

// POST /api/game/play  { day, player, name, answers: ["rug" | "rocket" | "chop", ...] }
export async function POST(req: Request) {
  return handle(async () => {
    if (playLimited(req)) throw new GameError("Too many plays from this network. Try again in a few minutes.", 429);
    const b: any = await req.json().catch(() => null);
    const playerId = webPlayer(b?.player), day = validDay(b?.day ?? null);
    if (!playerId || !day) throw new GameError("Bad request.");
    const name = cleanName(b?.name, `Gecko fan ${String(b.player).slice(0, 4).toUpperCase()}`);
    return json(await submit({ day, playerId, name, answers: b?.answers }));
  });
}
