import { PublicKey } from "@solana/web3.js";
import { poolTrades } from "@/lib/coingecko";
import { flowStats, parseTrades } from "@/lib/deep";
import { livePool, scoutedPool } from "@/lib/live";
import type { FlowStats, Trade } from "@/lib/types";
export const dynamic = "force-dynamic";

// Recent trades for a scouted token's pool (the token page's trade feed) plus order-flow stats.
const TTL = 20_000;
const cache = new Map<string, { at: number; body: { trades: Trade[]; flow: FlowStats | null } }>();

export async function GET(req: Request) {
  const mint = new URL(req.url).searchParams.get("mint") ?? "";
  try { new PublicKey(mint); } catch { return Response.json({ error: "Invalid token address" }, { status: 400 }); }
  const sp = await scoutedPool(mint);
  if (!sp) return Response.json({ error: "GeckoScout hasn't scouted this token" }, { status: 404 });
  const headers = { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60" };
  const hit = cache.get(sp.pool);
  if (hit && Date.now() - hit.at < TTL) return Response.json(hit.body, { headers });
  try {
    const [res, live] = await Promise.all([poolTrades(sp.pool), livePool(mint, sp.pool).catch(() => null)]);
    const trades = parseTrades(res);
    const body = { trades: trades.slice(0, 60), flow: flowStats(trades, live?.liquidityUsd ?? sp.storedLiquidityUsd ?? 0) };
    if (cache.size > 300) cache.clear();
    cache.set(sp.pool, { at: Date.now(), body });
    return Response.json(body, { headers });
  } catch {
    if (hit) return Response.json(hit.body, { headers });
    return Response.json({ error: "Trades are unavailable right now" }, { status: 502 });
  }
}
