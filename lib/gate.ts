// The quality gate. A token must clear every check to be shown and alerted as a GeckoScout pick.
// Tokens that fail are still logged ("screened out") so the gate itself can be judged on the track record.
import type { GateResult, Scout } from "./types";

export const GATE = {
  minLiquidityUsd: 100_000,
  minAgeHours: 24,
  maxTop10Pct: 35,
  minBuyers24h: 300,
  minTurnover: 0.5, maxTurnover: 15,
  maxH24Pct: 150, maxH1Pct: 60,
};

export function qualityGate(s: Scout, now = new Date()): GateResult {
  const p = s.pool, i = s.info, d = s.deep, fails: string[] = [];
  const k = (n: number) => `$${Math.round(n / 1000)}K`;
  if (p.liquidityUsd < GATE.minLiquidityUsd) fails.push(`Liquidity ${k(p.liquidityUsd)} is under ${k(GATE.minLiquidityUsd)}`);
  if (p.ageHours == null || p.ageHours < GATE.minAgeHours) fails.push(p.ageHours == null ? "Pool age unknown" : `Under ${GATE.minAgeHours}h old`);
  if (i?.mintAuthorityRenounced !== true) fails.push(i?.mintAuthorityRenounced === false ? "Mint authority is active" : "Mint authority unknown");
  if (i?.freezeAuthorityRenounced !== true) fails.push(i?.freezeAuthorityRenounced === false ? "Freeze authority is active" : "Freeze authority unknown");
  const top10 = d?.insiderTop10Pct ?? i?.top10Pct ?? null;
  if (top10 == null) fails.push("Holder concentration unknown");
  else if (top10 >= GATE.maxTop10Pct) fails.push(`Top 10 wallets hold ${Math.round(top10)}% (limit ${GATE.maxTop10Pct}%)`);
  if (p.txns24h.buyers < GATE.minBuyers24h) fails.push(`${p.txns24h.buyers} buyers in 24h (need ${GATE.minBuyers24h})`);
  const turnover = p.liquidityUsd > 0 ? p.volume.h24 / p.liquidityUsd : 0;
  if (turnover < GATE.minTurnover) fails.push(`Volume is only ${turnover.toFixed(1)}× liquidity`);
  else if (turnover > GATE.maxTurnover) fails.push(`Volume is ${Math.round(turnover)}× liquidity (wash-trading risk)`);
  if (p.priceChangePct.h24 > GATE.maxH24Pct || p.priceChangePct.h1 > GATE.maxH1Pct) fails.push("Mid-pump: price is moving parabolically");
  if (d?.range && d.range.run7dPct > 300 && d.range.fromHighPct > -10) fails.push("Up 300%+ this week and near the high");
  if (d?.flow) {
    const tot = d.flow.buyUsd1h + d.flow.sellUsd1h;
    if (d.flow.bigSells1h >= 3 || (tot > 0 && d.flow.sellUsd1h / tot > 0.65)) fails.push("Heavy selling in the last hour");
    if (d.flow.topWalletsVolPct >= 50 && d.flow.wallets >= 5) fails.push("A few wallets make most of the volume");
  }
  if (d?.holderGrowth7dPct != null && d.holderGrowth7dPct <= -5) fails.push("Holder count is shrinking");
  return { pass: fails.length === 0, fails, checkedAt: now.toISOString() };
}

/** Groups a gate failure into a short category, for counting reasons across a run (e.g. the bot's /gate). */
const REASONS: [RegExp, string][] = [
  [/^Liquidity/, "Liquidity under $100K"], [/^Under \d+h old|^Pool age/, "Too new"], [/^Mint/, "Mint authority not renounced"],
  [/^Freeze/, "Freeze authority not renounced"], [/Top 10|concentration/, "Holders too concentrated"],
  [/buyers/, "Too few buyers"], [/^Volume/, "Volume out of range"], [/parabolic|300%/, "Parabolic move"],
  [/selling/, "Heavy selling"], [/wallets make/, "Volume from a few wallets"], [/shrinking/, "Holder count shrinking"],
];
export const gateReason = (fail: string) => REASONS.find(([re]) => re.test(fail))?.[1] ?? fail;
