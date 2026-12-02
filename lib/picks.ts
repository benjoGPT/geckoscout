import type { Pick, Scout } from "./types";

export const DEDUPE_DAYS = 7;    // don't re-log the same token within a week (would double-count one idea)

/**
 * Pure: decide which scouts become new picks. Records EVERY scout passed in, including "avoid" verdicts:
 * you can only tell whether the scoring has signal if the rejects are tracked too.
 */
export function recordPicks(scouts: Scout[], existing: Pick[], now = new Date()): { picks: Pick[]; added: Pick[] } {
  const cutoff = now.getTime() - DEDUPE_DAYS * 864e5;
  const recent = new Set(existing.filter(p => Date.parse(p.pickedAt) >= cutoff).map(p => p.tokenAddress));
  const added: Pick[] = [];
  for (const s of scouts) {
    if (recent.has(s.pool.tokenAddress) || !(s.pool.priceUsd > 0)) continue;
    recent.add(s.pool.tokenAddress);
    const pickedAt = now.toISOString();
    added.push({
      id: `${s.pool.tokenAddress}:${pickedAt}`,
      tokenAddress: s.pool.tokenAddress, poolAddress: s.pool.poolAddress, symbol: s.pool.tokenSymbol,
      pickedAt, entryPriceUsd: s.pool.priceUsd, entryLiquidityUsd: s.pool.liquidityUsd, entryFdvUsd: s.pool.fdvUsd,
      opportunity: s.opportunity, risk: s.risk,
      verdict: s.report?.verdict ?? null, headline: s.report?.headline ?? null,
      gated: s.gate ? s.gate.pass : null,
    });
  }
  return { picks: [...existing, ...added], added };
}
