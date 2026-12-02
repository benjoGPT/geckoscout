import { PublicKey } from "@solana/web3.js";
import { store } from "@/lib/store";
import { summarize } from "@/lib/stats";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  try { new PublicKey(mint); } catch { return Response.json({ error: "Invalid token address" }, { status: 400 }); }
  const db = store();
  const [found, picks, all] = await Promise.all([db.findScout(mint), db.picksForToken(mint), db.loadPicks()]);
  if (!found && !picks.length) return Response.json({ error: "GeckoScout hasn't scouted this token" }, { status: 404 });
  // How GeckoScout's calls have done overall, by verdict: the receipt behind this token's verdict.
  const record = summarize(all);
  return Response.json({ scout: found?.scout ?? null, scoutedAt: found?.createdAt ?? null, picks, record: { byVerdict: record.byVerdict, matured: record.matured, minAgeHours: record.minAgeHours } });
}
