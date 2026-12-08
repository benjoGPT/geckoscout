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
