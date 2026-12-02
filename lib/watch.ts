// Telegram /watch: decide, per watched token, whether the chat should hear about it this hour.
// Pure (no I/O) so it's tested directly. Uses pool data only, which comes 30 tokens per API call.
import type { PoolSnapshot, Watch } from "./types";
import { checkThesis, type ThesisStatus } from "./thesis";
import { esc } from "./telegram";
import { tokenUrl } from "./config";

export const WATCH = {
  perChat: 10,          // tokens one chat can watch
  maxTokens: 90,        // distinct tokens across all chats (3 API calls an hour)
  upPct: 25,            // tell the chat when price moves this much since the last message...
  downPct: -20,         // ...or falls this much
  cooldownH: 6,         // status flip-flops inside this window stay quiet, unless the call breaks
};

const RANK: Record<ThesisStatus, number> = { holding: 0, weakening: 1, broken: 2 };
export const STATUS_LABEL: Record<ThesisStatus, string> = { holding: "Holding up", weakening: "Weakening", broken: "Broken" };
const pct = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(x).toFixed(Math.abs(x) < 10 ? 1 : 0)}%`;
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}K`);
const change = (now: number, then: number) => (then > 0 ? ((now - then) / then) * 100 : 0);

/** Thesis status of a watched token right now, measured against the market when the chat started watching. */
export function watchStatus(w: Watch, pool: PoolSnapshot) {
  return checkThesis(
    { pool: { ...pool, priceUsd: w.basePriceUsd, liquidityUsd: w.baseLiquidityUsd }, info: null },
    { pool, info: null },
  );
}

export function evaluateWatch(w: Watch, pool: PoolSnapshot | null, at = new Date()): { next: Watch; message: string | null } {
  const next: Watch = { ...w, lastCheckedAt: at.toISOString() };
  if (!pool) return { next, message: null };          // a missing data point is not news; the pick tracker handles dead pools

  const t = watchStatus(w, pool);
  const since = w.lastAlertAt ? (at.getTime() - Date.parse(w.lastAlertAt)) / 3.6e6 : Infinity;
  const cooled = since >= WATCH.cooldownH;
  const worse = RANK[t.status] > RANK[w.lastStatus] && (cooled || t.status === "broken");
  const recovered = t.status === "holding" && w.lastStatus !== "holding" && cooled;
  const move = change(pool.priceUsd, w.lastPriceUsd);
  const bigMove = move >= WATCH.upPct || move <= WATCH.downPct;

  // A quiet improvement (broken -> weakening) still updates the status, so a later relapse is news again.
  if (!worse && !recovered && RANK[t.status] < RANK[w.lastStatus] && t.status !== "holding") next.lastStatus = t.status;
  if (!worse && !recovered && !bigMove) return { next, message: null };

  if (worse || recovered) next.lastStatus = t.status;
  next.lastPriceUsd = pool.priceUsd;
  next.lastAlertAt = at.toISOString();

  const head = worse ? (t.status === "broken" ? "🚨" : "⚠️") : recovered ? "✅" : move > 0 ? "📈" : "📉";
  const title = worse || recovered
    ? `${STATUS_LABEL[t.status]} (was ${STATUS_LABEL[w.lastStatus].toLowerCase()})`
    : `${move > 0 ? "up" : "down"} ${pct(move).slice(1)} since your last update`;
  const notes = worse ? t.notes.filter(n => n.tone !== "good").slice(0, 3).map(n => `• ${esc(n.text.replace("since the scout", "since you started watching"))}`) : [];
  return {
    next,
    message: [
      `${head} <b>${esc(w.symbol)}</b> · ${title}`,
      ...notes,
      `Price ${pct(change(pool.priceUsd, w.basePriceUsd))} since you started watching · Liquidity ${usd(w.baseLiquidityUsd)} → ${usd(pool.liquidityUsd)}`,
      `<a href="${tokenUrl(w.tokenAddress)}">Live check →</a> · <code>/unwatch ${esc(w.symbol)}</code>`,
      "<i>Not financial advice.</i>",
    ].join("\n"),
  };
}
