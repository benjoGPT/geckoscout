import { PublicKey } from "@solana/web3.js";
import { store } from "@/lib/store";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  try { new PublicKey(mint); } catch { return Response.json({ error: "Invalid token address" }, { status: 400 }); }
  const db = store();
  const [found, picks] = await Promise.all([db.findScout(mint), db.picksForToken(mint)]);
  if (!found && !picks.length) return Response.json({ error: "GeckoScout hasn't scouted this token" }, { status: 404 });
  return Response.json({ scout: found?.scout ?? null, scoutedAt: found?.createdAt ?? null, picks });
}
