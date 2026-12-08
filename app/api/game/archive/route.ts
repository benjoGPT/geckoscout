import { archive } from "@/lib/play";
import { handle, json } from "@/lib/gameroute";
export const dynamic = "force-dynamic";

// GET /api/game/archive -> past sets for practice, newest first.
export async function GET() { return handle(async () => json(await archive())); }
