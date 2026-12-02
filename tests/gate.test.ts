// Quality gate + deeper token data (trades, holders, range).
import { test } from "node:test";
import assert from "node:assert/strict";
import { qualityGate } from "../lib/gate";
import { applyDeep, flowStats, holderGrowth, insiderTop10, parseTrades, priceRange } from "../lib/deep";
import { recordPicks } from "../lib/picks";
import { summarize } from "../lib/stats";
import { scout, pick, T0, HOUR, iso } from "./fixtures";
import type { Scout, Trade } from "../lib/types";

function good(): Scout {
  const s = scout({ liq: 300_000, mintRenounced: true });
  s.pool.ageHours = 24 * 5;
  s.pool.volume = { h1: 50_000, h6: 300_000, h24: 900_000 };
  s.pool.txns24h = { buys: 3000, sells: 2800, buyers: 900, sellers: 800 };
  s.pool.priceChangePct = { h1: 2, h6: 8, h24: 20 };
  s.info = { ...s.info!, freezeAuthorityRenounced: true, top10Pct: 22 };
  return s;
}

test("a healthy token passes the gate", () => {
  const g = qualityGate(good());
  assert.equal(g.pass, true, g.fails.join("; "));
});

test("each core check can fail the gate", () => {
  const cases: [string, (s: Scout) => void][] = [
    ["Liquidity", s => { s.pool.liquidityUsd = 60_000; s.pool.volume.h24 = 200_000; }],
    ["old", s => { s.pool.ageHours = 5; }],
    ["Mint authority", s => { s.info!.mintAuthorityRenounced = false; }],
    ["Freeze authority", s => { s.info!.freezeAuthorityRenounced = null; }],
    ["Top 10", s => { s.info!.top10Pct = 48; }],
    ["buyers", s => { s.pool.txns24h.buyers = 120; }],
    ["wash", s => { s.pool.volume.h24 = 20 * s.pool.liquidityUsd; }],
    ["Mid-pump", s => { s.pool.priceChangePct.h24 = 220; }],
  ];
  for (const [word, mutate] of cases) {
    const s = good(); mutate(s);
    const g = qualityGate(s);
    assert.equal(g.pass, false, word);
    assert.ok(g.fails.some(f => f.includes(word)), `${word}: ${g.fails.join("; ")}`);
  }
});

test("unknown safety data fails rather than passes", () => {
  const s = good(); s.info = null;
  const g = qualityGate(s);
  assert.equal(g.pass, false);
  assert.ok(g.fails.includes("Mint authority unknown"));
});

const now = T0 + 10 * HOUR;
const tr = (minsAgo: number, side: "buy" | "sell", usd: number, wallet: string): Trade => ({ at: now - minsAgo * 60_000, side, usd, wallet, priceUsd: 1, tx: "t" });

test("order flow: big sells, wallet concentration and round trips", () => {
  const trades = [tr(5, "sell", 6000, "A"), tr(10, "sell", 7000, "B"), tr(20, "sell", 9000, "C"), tr(30, "buy", 500, "D"), tr(90, "buy", 400, "E")];
  const f = flowStats(trades, 200_000, now)!;
  assert.equal(f.bigSells1h, 3);
  assert.equal(f.bigSellUsd1h, 22_000);
  assert.equal(f.wallets, 5);
  assert.equal(f.windowMin, 85);
  const rt = flowStats([tr(1, "buy", 10, "W"), tr(2, "sell", 10, "W"), tr(3, "buy", 10, "W"), tr(4, "sell", 10, "W")], 200_000, now)!;
  assert.equal(rt.roundTripWallets, 1);
  const s = good(); s.deep = { flow: f, holderGrowth7dPct: null, insiderTop10Pct: null, range: null, totalLiquidityUsd: null, pools: null };
  assert.ok(qualityGate(s).fails.includes("Heavy selling in the last hour"));
});

test("parsers tolerate the API's shapes and junk", () => {
  const t = parseTrades({ data: [
    { attributes: { kind: "buy", volume_in_usd: "120.5", block_timestamp: "2026-12-01T00:00:00Z", tx_from_address: "W1", price_to_in_usd: "0.01", tx_hash: "h" } },
    { attributes: { kind: "weird", volume_in_usd: "1" } }, null,
  ] });
  assert.equal(t.length, 1);
  assert.equal(t[0].priceUsd, 0.01);
  assert.equal(Math.round(holderGrowth({ data: { attributes: { token_holders_list: [["2026-11-24T00:00:00Z", 1000], ["2026-12-01T00:00:00Z", 1200]] } } })!), 20);
  assert.equal(holderGrowth({ data: { attributes: {} } }), null);
  assert.equal(insiderTop10({ data: { attributes: { holders: [{ percentage: "30", label: "Raydium pool" }, { percentage: "5" }, { percentage: "4", label: "" }] } } }), 9);
  const candles = Array.from({ length: 24 }, (_, i) => [i, 1, 2 + i * 0.1, 0.5, 1, 0]);
  const r = priceRange(candles, 2)!;
  assert.equal(Math.round(r.run7dPct), 300);
  assert.ok(r.fromHighPct < 0);
});

test("deep data adds flags, highlights and nudges the scores", () => {
  const s = good();
  const d = applyDeep(s, { flow: null, holderGrowth7dPct: 25, insiderTop10Pct: 55, range: null, totalLiquidityUsd: 400_000, pools: 3 });
  assert.ok(d.highlights.some(h => h.includes("Holders up 25%")));
  assert.ok(d.flags.some(f => f.includes("non-pool wallets hold 55%")));
  assert.equal(d.opportunity, s.opportunity + 5);
  assert.equal(d.risk, s.risk + 3);
});

test("picks remember whether they passed the gate, and the record splits by it", () => {
  const a = good(); a.gate = { pass: true, fails: [], checkedAt: iso(T0) };
  const b = scout({ mint: "M2" }); b.gate = { pass: false, fails: ["x"], checkedAt: iso(T0) };
  const { added } = recordPicks([a, b], [], new Date(T0));
  assert.deepEqual(added.map(p => p.gated), [true, false]);
  const s = summarize([pick({ id: "1", gated: true, perf: { returnPct: 10 } }), pick({ id: "2", gated: false, perf: { returnPct: -10 } }), pick({ id: "3", perf: { returnPct: 5 } })], new Date(T0 + 48 * HOUR));
  assert.equal(s.byGate.passed.n, 1);
  assert.equal(s.byGate.screened.n, 1);
  assert.equal(s.byGate.before.n, 1);
});
