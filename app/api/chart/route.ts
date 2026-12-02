import { PublicKey } from "@solana/web3.js";
import { store } from "@/lib/store";
import { poolOhlcv } from "@/lib/coingecko";
export const dynamic = "force-dynamic";

// Timeframe -> CoinGecko onchain OHLCV request. Limits keep each chart to one API call.
const TIMEFRAMES = {
  "15m": { tf: "minute", aggregate: 15, limit: 192 },  // 2 days
  "1h": { tf: "hour", aggregate: 1, limit: 168 },      // 7 days
  "4h": { tf: "hour", aggregate: 4, limit: 180 },      // 30 days
  "1d": { tf: "day", aggregate: 1, limit: 180 },       // 6 months
} as const;
type Timeframe = keyof typeof TIMEFRAMES;

// Short in-memory cache per instance, plus CDN caching via Cache-Control, so page views don't burn API credits.
const cache = new Map<string, { at: number; body: unknown }>();
const TTL_MS = 120_000;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mint = url.searchParams.get("mint") ?? "";
  const tf = (url.searchParams.get("tf") ?? "1h") as Timeframe;
  if (!(tf in TIMEFRAMES)) return Response.json({ error: "Unknown timeframe" }, { status: 400 });
  try { new PublicKey(mint); } catch { return Response.json({ error: "Invalid token address" }, { status: 400 }); }

  // Only chart tokens GeckoScout has scouted (keeps the CoinGecko key from being used as an open proxy).
  const db = store();
  const [found, picks] = await Promise.all([db.findScout(mint), db.picksForToken(mint)]);
  const pool = found?.scout.pool.poolAddress ?? picks.at(-1)?.poolAddress;
  if (!pool) return Response.json({ error: "GeckoScout hasn't scouted this token" }, { status: 404 });

  const key = `${pool}:${tf}`, hit = cache.get(key);
  const headers = { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=600" };
  if (hit && Date.now() - hit.at < TTL_MS) return Response.json(hit.body, { headers });

  try {
    const { tf: unit, aggregate, limit } = TIMEFRAMES[tf];
    const res = await poolOhlcv(pool, unit, aggregate, limit);
    // [ts_seconds, open, high, low, close, volume_usd], newest first from the API -> oldest first for the chart.
    const candles = ((res.data?.attributes?.ohlcv_list ?? []) as number[][])
      .map(c => ({ time: c[0], open: +c[1], high: +c[2], low: +c[3], close: +c[4], volume: +c[5] }))
      .filter(c => Number.isFinite(c.close))
      .sort((a, b) => a.time - b.time);
    const body = { pool, tf, candles };
    cache.set(key, { at: Date.now(), body });
    return Response.json(body, { headers });
  } catch (e) {
    return Response.json({ error: `Chart data unavailable: ${(e as Error).message}` }, { status: 502 });
  }
}
