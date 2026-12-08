import { season } from "@/lib/play";
import { handle, json } from "@/lib/gameroute";
export const dynamic = "force-dynamic";

// GET /api/game/season -> humans vs the Gecko over every finished day.
export async function GET() { return handle(async () => json(await season())); }
