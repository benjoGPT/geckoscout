import type { PoolSnapshot, TokenInfo, Scout, ScoreBreakdown } from "./types";

const clamp = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
// Linear map: value at `lo` -> 0, value at `hi` -> 100
const scale = (v: number, lo: number, hi: number) => clamp(((v - lo) / (hi - lo)) * 100);
// log-scale version for $ amounts spanning orders of magnitude
const logScale = (v: number, lo: number, hi: number) => scale(Math.log10(Math.max(v, 1)), Math.log10(lo), Math.log10(hi));

export function score(pool: PoolSnapshot, info: TokenInfo | null): Scout {
  const flags: string[] = [];
  const highlights: string[] = [];

  // --- Liquidity: can you actually exit? ($15k = bare minimum, $500k = comfortable)
  const liquidity = logScale(pool.liquidityUsd, 15_000, 500_000);
  if (pool.liquidityUsd < 50_000) flags.push(`Thin liquidity ($${Math.round(pool.liquidityUsd / 1000)}k) — expect heavy slippage`);

  // --- Activity: turnover (vol/liq) + breadth of buyers + buy/sell balance
  const turnover = pool.volume.h24 / Math.max(pool.liquidityUsd, 1);
  const turnoverScore = turnover > 30 ? 40 : scale(turnover, 0.2, 5); // >30x looks like wash trading
  if (turnover > 30) flags.push(`Volume/liquidity ${turnover.toFixed(0)}x — possible wash trading`);
  const breadth = logScale(pool.txns24h.buyers, 30, 2000);
  const buyShare = pool.txns24h.buys / Math.max(pool.txns24h.buys + pool.txns24h.sells, 1);
  const balance = 100 - Math.abs(buyShare - 0.52) * 400; // healthy flow ~50-55% buys
  const activity = 0.4 * turnoverScore + 0.4 * breadth + 0.2 * clamp(balance);
  if (pool.txns24h.buyers > 0 && pool.txns24h.sellers / pool.txns24h.buyers > 2.5) flags.push("Sellers heavily outnumber buyers");
  if (turnover >= 1 && pool.txns24h.buyers >= 300) highlights.push(`${pool.txns24h.buyers} unique buyers, ${turnover.toFixed(1)}x liquidity turned over in 24h`);

  // --- Momentum: reward steady strength, penalise parabolic / dumping
  const { h1, h6, h24 } = pool.priceChangePct;
  let momentum = 50 + clamp(h24, -50, 60) * 0.6;
  if (h24 > 150 || h1 > 60) { momentum -= 35; flags.push(`Parabolic move (+${h24.toFixed(0)}% 24h) — chasing risk`); }
  if (h24 < -40) { momentum -= 15; flags.push(`Down ${h24.toFixed(0)}% in 24h`); }
  if (h1 > 0 && h6 > 0 && h24 > 0 && h24 < 120) highlights.push(`Steady uptrend across 1h/6h/24h (+${h24.toFixed(0)}% 24h)`);
  momentum = clamp(momentum);

  // --- Distribution: holder count + concentration (unknown = neutral, but flagged)
  let distribution = 50;
  if (info?.top10Pct != null) {
    distribution = scale(80 - info.top10Pct, 0, 60); // top10 <=20% -> 100, >=80% -> 0
    if (info.top10Pct > 50) flags.push(`Top 10 holders own ${info.top10Pct.toFixed(0)}% of supply`);
  } else flags.push("Holder distribution unknown");
  if (info?.holderCount != null) {
    distribution = 0.6 * distribution + 0.4 * logScale(info.holderCount, 100, 20_000);
    if (info.holderCount < 300) flags.push(`Only ${info.holderCount} holders`);
  }

  // --- Legitimacy: GeckoTerminal GT score, socials, authorities renounced
  let legitimacy = info?.gtScore ?? 40;
  if (info) {
    if (info.hasWebsite) legitimacy += 5; else flags.push("No website listed");
    if (info.hasTwitter) legitimacy += 5; else flags.push("No Twitter/X listed");
    if (info.mintAuthorityRenounced === false) { legitimacy -= 25; flags.push("Mint authority NOT renounced — supply can be inflated"); }
    if (info.freezeAuthorityRenounced === false) { legitimacy -= 20; flags.push("Freeze authority active — wallets can be frozen"); }
    if (info.mintAuthorityRenounced && info.freezeAuthorityRenounced) highlights.push("Mint & freeze authority renounced");
    if (info.gtScore != null && info.gtScore >= 70) highlights.push(`GeckoTerminal score ${info.gtScore.toFixed(0)}/100`);
  }
  legitimacy = clamp(legitimacy);

  // --- Age: sweet spot is 1-14 days (past launch snipe chaos, still early)
  const ageH = pool.ageHours ?? 24 * 30;
  let age: number;
  if (ageH < 6) { age = 20; flags.push("Less than 6h old — launch volatility / sniper risk"); }
  else if (ageH < 24) age = 50;
  else if (ageH < 24 * 14) age = 100;
  else if (ageH < 24 * 60) age = 70;
  else age = 40;
  if (ageH >= 24 && ageH < 24 * 14) highlights.push(`Early but past launch chaos (${(ageH / 24).toFixed(1)} days old)`);

  // Appearing in multiple feeds = independent confirmation of attention
  if (pool.sources.length >= 2) highlights.push(`Surfaced by ${pool.sources.join(" + ")} feeds`);

  const breakdown: ScoreBreakdown = { liquidity, activity, momentum, distribution, legitimacy, age };

  // Opportunity and risk are kept separate on purpose so the agent/UI can reason about
  // risk-adjusted picks instead of one opaque number.
  const opportunity = clamp(0.30 * activity + 0.25 * momentum + 0.20 * age + 0.15 * liquidity + 0.10 * distribution);
  const risk = clamp(100 - (0.30 * legitimacy + 0.25 * distribution + 0.25 * liquidity + 0.20 * age) + flags.length * 3);

  return { pool, info, breakdown, opportunity: Math.round(opportunity), risk: Math.round(risk), flags, highlights, scoutedAt: new Date().toISOString() };
}

/** Risk-adjusted rank: high opportunity, penalise risk. */
export const rankValue = (s: Scout) => s.opportunity - 0.6 * s.risk;
/** Rounded rank score for display. Shown next to every scout so the ordering is explainable. */
export const rankScore = (s: Scout) => Math.round(rankValue(s));
export const SCORE_NAME = "GeckoScout Score";
export const RANK_EXPLAINER = `${SCORE_NAME} = opportunity − 0.6 × risk`;
/**
 * Colour band for the GeckoScout Score. Anchored to the alert bar (opp ≥70, risk ≤45 gives at least 43):
 * 60+ is strong, 45–59 fair, under 45 weak.
 */
export type ScoreTone = "good" | "warn" | "bad";
export function scoreBand(v: number): { tone: ScoreTone; label: "Strong" | "Fair" | "Weak"; emoji: string } {
  return v >= 60 ? { tone: "good", label: "Strong", emoji: "🟢" } : v >= 45 ? { tone: "warn", label: "Fair", emoji: "🟡" } : { tone: "bad", label: "Weak", emoji: "🔴" };
}
/** The ONE ordering used everywhere (web app, Telegram, pick logging): risk-adjusted score, ties broken by opportunity. */
export const rankScouts = (scouts: Scout[]) =>
  [...scouts].sort((a, b) => rankValue(b) - rankValue(a) || b.opportunity - a.opportunity);
/** Obvious rug profile: live mint authority on a shallow pool. */
export const isHardReject = (s: Scout) =>
  s.info?.mintAuthorityRenounced === false && s.pool.liquidityUsd < 100_000;
