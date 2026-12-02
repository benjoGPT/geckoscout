import { PublicKey } from "@solana/web3.js";
import { store } from "@/lib/store";
import { liveToken } from "@/lib/live";
import { checkThesis } from "@/lib/thesis";
export const dynamic = "force-dynamic";

// Live price, liquidity, links and the "is the call still holding up?" check for a scouted token.
export async function GET(req: Request) {
  const mint = new URL(req.url).searchParams.get("mint") ?? "";
  try { new PublicKey(mint); } catch { return Response.json({ error: "Invalid token address" }, { status: 400 }); }

  // Only tokens GeckoScout has scouted (keeps the CoinGecko key from being an open proxy).
  const db = store();
  const [found, picks] = await Promise.all([db.findScout(mint), db.picksForToken(mint)]);
  const pool = found?.scout.pool.poolAddress ?? picks.at(-1)?.poolAddress;
  if (!pool) return Response.json({ error: "GeckoScout hasn't scouted this token" }, { status: 404 });

  const live = await liveToken(mint, pool);
  const thesis = found ? checkThesis({ pool: found.scout.pool, info: found.scout.info }, { pool: live.pool, info: live.info }) : null;
  return Response.json({ ...live, thesis }, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" } });
}
