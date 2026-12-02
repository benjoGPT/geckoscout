// The public track record is the project's credibility: these pin down how returns are computed and counted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computePerf, type Candle } from "../lib/tracker";
import { summarize, median, effectiveReturn } from "../lib/stats";
import { pick, T0, HOUR, iso } from "./fixtures";

const candle = (hoursAfterPick: number, close: number, high = close, low = close): Candle =>
  [(T0 + hoursAfterPick * HOUR) / 1000, close, high, low, close, 0];

test("checkpoint uses the close of the last fully-closed candle, not a later one", () => {
  const p = pick({ entryPriceUsd: 1 });
  // Candle opening at +0h closes at +1h. The +1h candle (open +1h) has NOT closed at the +1h checkpoint.
  const perf = computePerf(p, [candle(0, 1.5), candle(1, 3)], { priceUsd: 3, liquidityUsd: 100_000 }, [], new Date(T0 + 5 * HOUR));
  assert.equal(perf.checkpoints.h1, 50);          // from the +0h candle's close (1.5), not 3
  assert.equal(perf.checkpoints.h6, null);        // not reached yet
  assert.equal(perf.returnPct, 200);
});

test("peak and drawdown come from hourly highs/lows after the pick", () => {
  const perf = computePerf(pick({ entryPriceUsd: 1 }), [candle(0, 1, 2.5, 0.4), candle(1, 1.2)], { priceUsd: 1.2, liquidityUsd: 100_000 }, [], new Date(T0 + 3 * HOUR));
  assert.equal(perf.peakReturnPct, 150);
  assert.equal(Math.round(perf.maxDrawdownPct!), -60);
});

test("status: pool gone = missing; -90% or liquidity < 30% of entry = dead", () => {
  const at = new Date(T0 + 2 * HOUR);
  assert.equal(computePerf(pick(), [], null, [], at).status, "missing");
  assert.equal(computePerf(pick(), [], { priceUsd: 0.05, liquidityUsd: 100_000 }, [], at).status, "dead");
  assert.equal(computePerf(pick(), [], { priceUsd: 1, liquidityUsd: 20_000 }, [], at).status, "dead");
  assert.equal(computePerf(pick(), [], { priceUsd: 1, liquidityUsd: 90_000 }, [], at).status, "active");
});

test("SOL benchmark return is measured over the same window as the pick", () => {
  const sol: [number, number][] = [[T0 - HOUR, 100], [T0, 100], [T0 + HOUR, 110]];
  const perf = computePerf(pick(), [], { priceUsd: 1, liquidityUsd: 100_000 }, sol, new Date(T0 + 2 * HOUR));
  assert.ok(Math.abs(perf.solReturnPct! - 10) < 1e-9);
});

test("a vanished pool counts as -100% (no survivorship bias)", () => {
  assert.equal(effectiveReturn(pick({ perf: { status: "missing", returnPct: null } })), -100);
  assert.equal(effectiveReturn(pick({ perf: { status: "active", returnPct: 12 } })), 12);
});

test("summarize: only picks >= 24h old count; missing pools drag the median down", () => {
  const now = new Date(T0 + 48 * HOUR);
  const old = (r: number | null, status: "active" | "missing" = "active", verdict: "watchlist" | null = null) =>
    pick({ pickedAt: iso(T0), verdict, perf: { returnPct: r, status } });
  const fresh = pick({ pickedAt: iso(now.getTime() - HOUR), perf: { returnPct: 500 } });
  const s = summarize([old(10, "active", "watchlist"), old(30), old(null, "missing"), fresh], now);
  assert.equal(s.total, 4);
  assert.equal(s.matured, 3);                   // the 1-hour-old +500% pick is excluded
  assert.equal(s.overall.medianReturnPct, 10);  // median of [10, 30, -100]
  assert.equal(s.overall.winRate, 2 / 3);
  assert.equal(s.byVerdict.watchlist.n, 1);
  assert.equal(s.byVerdict.unrated.n, 2);
});

test("median handles odd, even and empty inputs", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
});

test("picks are grouped by their GeckoScout Score band at pick time", () => {
  const at = new Date(T0 + 48 * HOUR);
  const s = summarize([
    pick({ id: "a", opportunity: 90, risk: 20, perf: { returnPct: 40 } }),   // 78 -> Strong
    pick({ id: "b", opportunity: 70, risk: 30, perf: { returnPct: -10 } }),  // 52 -> Fair
    pick({ id: "c", opportunity: 50, risk: 60, perf: { returnPct: -50 } }),  // 14 -> Weak
    pick({ id: "d", opportunity: 85, risk: 30, perf: { returnPct: 10 } }),   // 67 -> Strong
  ], at);
  assert.deepEqual(Object.keys(s.byScore), ["Strong", "Fair", "Weak"]);
  assert.equal(s.byScore.Strong.n, 2);
  assert.equal(s.byScore.Strong.medianReturnPct, 25);
  assert.equal(s.byScore.Weak.medianReturnPct, -50);
});
