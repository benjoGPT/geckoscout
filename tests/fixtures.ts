// Small builders for test data. Override only the fields a test cares about.
import type { Pick, PickPerf, Scout, ScoutReport } from "../lib/types";

export const T0 = Date.parse("2026-12-01T00:00:00Z");
export const iso = (ms: number) => new Date(ms).toISOString();
export const HOUR = 3.6e6;

export function scout(o: { mint?: string; opp?: number; risk?: number; price?: number; liq?: number; verdict?: ScoutReport["verdict"]; mintRenounced?: boolean | null } = {}): Scout {
  const mint = o.mint ?? "MINT1";
  return {
    pool: {
      poolAddress: `POOL_${mint}`, poolName: `${mint} / SOL`, dex: "raydium", tokenAddress: mint, tokenSymbol: mint,
      priceUsd: o.price ?? 0.01, fdvUsd: 1e6, marketCapUsd: null, liquidityUsd: o.liq ?? 200_000,
      volume: { h1: 1, h6: 1, h24: 1 }, priceChangePct: { h1: 0, h6: 0, h24: 0 },
      txns24h: { buys: 1, sells: 1, buyers: 1, sellers: 1 }, txns1h: { buys: 1, sells: 1, buyers: 1, sellers: 1 },
      createdAt: null, ageHours: null, sources: ["trending"],
    },
    info: o.mintRenounced === undefined ? null : {
      gtScore: null, holderCount: null, top10Pct: null, hasWebsite: false, hasTwitter: false,
      mintAuthorityRenounced: o.mintRenounced, freezeAuthorityRenounced: null, description: null,
    },
    breakdown: { liquidity: 0, activity: 0, momentum: 0, distribution: 0, legitimacy: 0, age: 0 },
    opportunity: o.opp ?? 50, risk: o.risk ?? 50, flags: [], highlights: [], scoutedAt: iso(T0),
    report: o.verdict ? { headline: "h", summary: "s", why_interesting: [], key_risks: [], verdict: o.verdict, verdict_reason: "r", confidence: "low", model: "test" } : null,
  };
}

const BLANK_PERF: PickPerf = {
  updatedAt: iso(T0), priceUsd: null, liquidityUsd: null, returnPct: null, peakReturnPct: null, maxDrawdownPct: null,
  checkpoints: { h1: null, h6: null, h24: null, h72: null, d7: null }, solReturnPct: null, status: "active",
};

export function pick(o: Omit<Partial<Pick>, "perf"> & { perf?: Partial<PickPerf> } = {}): Pick {
  const { perf, ...rest } = o;
  return {
    id: "x", tokenAddress: "MINT1", poolAddress: "POOL1", symbol: "MINT1", pickedAt: iso(T0),
    entryPriceUsd: 1, entryLiquidityUsd: 100_000, entryFdvUsd: null, opportunity: 50, risk: 50,
    verdict: null, headline: null,
    ...rest,
    ...(perf ? { perf: { ...BLANK_PERF, ...perf } } : {}),
  };
}
