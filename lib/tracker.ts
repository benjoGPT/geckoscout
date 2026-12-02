import { poolOhlcv, poolsMulti, solMarketChart } from "./coingecko";
import type { Pick, PickPerf } from "./types";

const H = 3600;
// Re-price picks for this many days, then freeze their last perf. Every live pick costs one OHLCV call per
// track run, so this window (with TRACK_EVERY_HOURS) sets the CoinGecko bill. 14 days covers every
// checkpoint (the last is +7d) with a week to spare. Override with TRACK_DAYS (7-60).
export const MAX_TRACK_DAYS = Math.min(60, Math.max(7, Number(process.env.TRACK_DAYS) || 14));
const CHECKPOINTS = { h1: 1, h6: 6, h24: 24, h72: 72, d7: 168 } as const;

/** [ts_seconds, open, high, low, close, volume] */
export type Candle = [number, number, number, number, number, number];
export interface PoolNow { priceUsd: number; liquidityUsd: number }

const pct = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : null);

/**
 * Pure: derive performance from candles + current state. Hourly resolution, so checkpoint returns are
 * approximate (±1h). Uses the CLOSE of the last fully-completed candle at or before the checkpoint time.
 */
export function computePerf(
  pick: Pick, candles: Candle[], now: PoolNow | null, solPrices: [number, number][], at = new Date(),
): PickPerf {
  const entryMs = Date.parse(pick.pickedAt), atMs = at.getTime();
  const sorted = [...candles].sort((a, b) => a[0] - b[0]);

  const priceAt = (tMs: number): number | null => {
    const limit = tMs / 1000 - H;                       // candle must have fully closed by tMs
    let c: Candle | undefined;
    for (const k of sorted) { if (k[0] <= limit) c = k; else break; }
    return c ? c[4] : null;
  };
  const checkpoints = Object.fromEntries(Object.entries(CHECKPOINTS).map(([k, hrs]) => {
    const t = entryMs + hrs * H * 1000;
    const p = t <= atMs ? priceAt(t) : null;
    return [k, p != null ? pct(p, pick.entryPriceUsd) : null];
  })) as PickPerf["checkpoints"];

  const after = sorted.filter(k => k[0] * 1000 >= entryMs);   // first full candle starts after the pick
  const cur = now?.priceUsd ?? null;
  const highs = after.map(k => k[2]).concat(cur != null ? [cur] : []);
  const lows = after.map(k => k[3]).concat(cur != null ? [cur] : []);
  const peak = highs.length ? pct(Math.max(...highs), pick.entryPriceUsd) : null;
  const dd = lows.length ? pct(Math.min(...lows), pick.entryPriceUsd) : null;

  const ret = cur != null ? pct(cur, pick.entryPriceUsd) : null;
  const solAt = (tMs: number) => { let v: number | null = null; for (const [t, p] of solPrices) { if (t <= tMs) v = p; else break; } return v; };
  const s0 = solAt(entryMs), s1 = solPrices.length ? solPrices[solPrices.length - 1][1] : null;
  const solRet = s0 && s1 ? pct(s1, s0) : null;

  let status: PickPerf["status"] = now ? "active" : "missing";
  if (now && ((ret != null && ret <= -90) || now.liquidityUsd < 0.3 * pick.entryLiquidityUsd)) status = "dead";

  return {
    updatedAt: at.toISOString(), priceUsd: cur, liquidityUsd: now?.liquidityUsd ?? null,
    returnPct: ret, peakReturnPct: peak != null ? Math.max(peak, ret ?? peak) : null,
    maxDrawdownPct: dd != null ? Math.min(0, dd) : null, checkpoints, solReturnPct: solRet, status,
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Refresh perf for every pick younger than MAX_TRACK_DAYS. Network failures keep the previous perf. */
export async function updateAll(picks: Pick[], at = new Date()): Promise<{ updated: number; failed: number }> {
  const live = picks.filter(p => at.getTime() - Date.parse(p.pickedAt) < MAX_TRACK_DAYS * 864e5);
  if (!live.length) return { updated: 0, failed: 0 };

  // 1) current price + liquidity for all pools, 30 per call
  const nowByPool = new Map<string, PoolNow>();
  const addrs = [...new Set(live.map(p => p.poolAddress))];
  for (let i = 0; i < addrs.length; i += 30) {
    const res = await poolsMulti(addrs.slice(i, i + 30));
    for (const d of res.data ?? []) {
      const a = d.attributes ?? {};
      nowByPool.set(a.address, { priceUsd: Number(a.base_token_price_usd), liquidityUsd: Number(a.reserve_in_usd) });
    }
  }
  // 2) SOL benchmark covering the oldest pick
  const oldestDays = Math.ceil((at.getTime() - Math.min(...live.map(p => Date.parse(p.pickedAt)))) / 864e5) + 1;
  let sol: [number, number][] = [];
  try { sol = (await solMarketChart(oldestDays)).prices ?? []; } catch (e) { console.warn("SOL benchmark unavailable:", (e as Error).message); }

  // 3) per-pick hourly candles for path stats (sequential: gentle on rate limits)
  let updated = 0, failed = 0;
  for (const p of live) {
    try {
      const hours = Math.ceil((at.getTime() - Date.parse(p.pickedAt)) / 3.6e6) + 2;
      const res = await poolOhlcv(p.poolAddress, "hour", 1, Math.min(1000, hours));
      const candles: Candle[] = (res.data?.attributes?.ohlcv_list ?? []).map((c: number[]) => c.slice(0, 6) as Candle);
      p.perf = computePerf(p, candles, nowByPool.get(p.poolAddress) ?? null, sol, at);
      updated++;
    } catch (e) { failed++; console.warn(`track ${p.symbol} failed:`, (e as Error).message); }
    await sleep(250);
  }
  return { updated, failed };
}
