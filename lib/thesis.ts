// "Is the call still holding up?" Compares a token's live numbers with what GeckoScout saw when it scouted it,
// and says in plain words what changed. Pure function: no I/O, so it is easy to test and reason about.
import type { Pick, PoolSnapshot, TokenInfo } from "./types";

export type ThesisStatus = "holding" | "weakening" | "broken";
export interface ThesisNote { tone: "good" | "warn" | "bad"; text: string }
export interface ThesisCheck {
  status: ThesisStatus;
  notes: ThesisNote[];
  priceChangePct: number | null;      // since the scout
  liquidityChangePct: number | null;  // since the scout
}

// Thresholds. Liquidity is weighted heaviest: it is what lets you exit.
export const LIMITS = {
  liqWeak: -25, liqBroken: -50,
  priceWeak: -30, priceBroken: -60,
  top10Rise: 10,          // percentage points
  holdersDrop: -10,       // %
  sellPressure: 2,        // sellers per buyer in the last hour
  minHourTrades: 20,      // ignore the hourly ratio when there's barely any trading
};

const change = (now: number | null | undefined, then: number | null | undefined) =>
  now != null && then != null && then > 0 ? ((now - then) / then) * 100 : null;
const abs = (x: number) => `${Math.abs(Math.round(x))}%`;

/**
 * For the hourly tracker: has a pick's call broken since entry (liquidity halved or price down 60%+)?
 * Uses only the tracked perf, so it costs no extra API calls. Returns the reason, or null.
 */
export function pickBroken(p: Pick): string | null {
  const perf = p.perf;
  if (!perf || perf.status !== "active") return null;
  const liq = change(perf.liquidityUsd, p.entryLiquidityUsd);
  if (liq != null && liq <= LIMITS.liqBroken) return `Liquidity is down ${Math.abs(Math.round(liq))}% since the pick`;
  if (perf.returnPct != null && perf.returnPct <= LIMITS.priceBroken) return `Price is down ${Math.abs(Math.round(perf.returnPct))}% since the pick`;
  return null;
}

export function checkThesis(
  then: { pool: PoolSnapshot; info: TokenInfo | null },
  now: { pool: PoolSnapshot | null; info: TokenInfo | null },
): ThesisCheck {
  const notes: ThesisNote[] = [];
  let level = 0; // 0 holding, 1 weakening, 2 broken
  const bump = (l: number) => { level = Math.max(level, l); };

  const liq = change(now.pool?.liquidityUsd, then.pool.liquidityUsd);
  const px = change(now.pool?.priceUsd, then.pool.priceUsd);

  if (!now.pool) {
    notes.push({ tone: "warn", text: "Live market data is unavailable, so this check is incomplete." });
    bump(1);
  }

  if (liq != null) {
    if (liq <= LIMITS.liqBroken) { notes.push({ tone: "bad", text: `Liquidity is down ${abs(liq)} since the scout. Exiting a position now costs much more.` }); bump(2); }
    else if (liq <= LIMITS.liqWeak) { notes.push({ tone: "warn", text: `Liquidity is down ${abs(liq)} since the scout.` }); bump(1); }
    else if (liq >= 25) notes.push({ tone: "good", text: `Liquidity is up ${abs(liq)} since the scout.` });
  }

  if (px != null) {
    if (px <= LIMITS.priceBroken) { notes.push({ tone: "bad", text: `Price is down ${abs(px)} since the scout.` }); bump(2); }
    else if (px <= LIMITS.priceWeak) { notes.push({ tone: "warn", text: `Price is down ${abs(px)} since the scout.` }); bump(1); }
  }

  const h1 = now.pool?.txns1h;
  if (h1 && h1.buys + h1.sells >= LIMITS.minHourTrades && h1.sellers >= LIMITS.sellPressure * Math.max(1, h1.buyers)) {
    notes.push({ tone: "warn", text: `Sellers outnumber buyers ${(h1.sellers / Math.max(1, h1.buyers)).toFixed(1)} to 1 in the last hour.` });
    bump(1);
  }

  const a = then.info, b = now.info;
  if (a && b) {
    if (a.top10Pct != null && b.top10Pct != null && b.top10Pct - a.top10Pct >= LIMITS.top10Rise) {
      notes.push({ tone: "warn", text: `Top 10 wallets now hold ${Math.round(b.top10Pct)}% of supply, up from ${Math.round(a.top10Pct)}%.` });
      bump(1);
    }
    const hd = change(b.holderCount, a.holderCount);
    if (hd != null && hd <= LIMITS.holdersDrop) { notes.push({ tone: "warn", text: `Holder count fell ${abs(hd)} since the scout.` }); bump(1); }
    else if (hd != null && hd >= 10) notes.push({ tone: "good", text: `Holder count grew ${abs(hd)} since the scout.` });

    if (a.mintAuthorityRenounced === false && b.mintAuthorityRenounced === true) notes.push({ tone: "good", text: "Mint authority has been renounced since the scout." });
    if (a.mintAuthorityRenounced === true && b.mintAuthorityRenounced === false) { notes.push({ tone: "bad", text: "Mint authority is now active. New tokens can be printed." }); bump(2); }
    if (a.freezeAuthorityRenounced === false && b.freezeAuthorityRenounced === true) notes.push({ tone: "good", text: "Freeze authority has been renounced since the scout." });
    if (a.freezeAuthorityRenounced === true && b.freezeAuthorityRenounced === false) { notes.push({ tone: "bad", text: "Freeze authority is now active. Wallets can be frozen." }); bump(2); }
  }

  if (level === 0 && !notes.some(n => n.tone !== "good"))
    notes.unshift({ tone: "good", text: "Nothing material has changed for the worse since the scout." });

  return { status: (["holding", "weakening", "broken"] as const)[level], notes, priceChangePct: px, liquidityChangePct: liq };
}
