// Small helpers shared by the /api/game/* routes.
import { GameTablesMissing } from "./gamestore";
import { GameError } from "./play";
import { validWebId } from "./game";

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Turns known failures into friendly JSON; anything else is a 500 without internals. */
export async function handle(f: () => Promise<Response>): Promise<Response> {
  try { return await f(); } catch (e) {
    if (e instanceof GameError) return json({ error: e.message }, e.status);
    if (e instanceof GameTablesMissing) return json({ error: "The game is being set up. Check back soon." }, 503);
    console.error("game api error:", (e as Error).message);
    return json({ error: "Something went wrong. Try again in a minute." }, 500);
  }
}

/** Web player id from a query/body value: "web:<id>", or null when missing or malformed. */
export const webPlayer = (raw: unknown) => (validWebId(raw) ? `web:${raw}` : null);
export const validDay = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

// Per-IP limit on submitting plays. In-memory, so per serverless instance: it stops a script flooding the
// leaderboard with made-up players, not a determined attacker. Telegram players are verified separately.
const PLAY_WINDOW_MS = 10 * 60_000, PLAYS_PER_WINDOW = 10;
const playHits = new Map<string, number[]>();
export function playLimited(req: Request, now = Date.now()): boolean {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  const recent = (playHits.get(ip) ?? []).filter(t => now - t < PLAY_WINDOW_MS);
  if (recent.length >= PLAYS_PER_WINDOW) { playHits.set(ip, recent); return true; }
  recent.push(now); playHits.set(ip, recent);
  if (playHits.size > 10_000) playHits.clear();
  return false;
}
