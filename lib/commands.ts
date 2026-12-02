// Telegram command handlers, shared by the webhook route (production) and scripts/bot.ts (local polling).
import { esc } from "./telegram";
import { store } from "./store";
import { summarize } from "./stats";
import { rankScouts, rankScore, RANK_EXPLAINER } from "./scoring";

export const APP_URL = (process.env.APP_URL ?? "https://geckoscout.vercel.app").replace(/\/$/, "");

const f = (x: number | null, d = 0) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);

export async function handleCommand(text: string): Promise<string | null> {
  const cmd = text.trim().split(/[\s@]/)[0].toLowerCase();
  if (cmd === "/top") {
    const scouts = rankScouts(await store().latestScouts());
    if (!scouts.length) return "No scouts yet.";
    return `<b>Top scouts</b>\n<i>${esc(RANK_EXPLAINER)}</i>\n\n` + scouts.slice(0, 5).map((s, i) =>
      `${i + 1}. <b>${esc(s.pool.tokenSymbol)}</b> — score <b>${rankScore(s)}</b> (opp ${s.opportunity} / risk ${s.risk})${s.report ? ` · ${esc(s.report.verdict.replace("_", " "))}` : ""}`).join("\n") +
      `\n\n<a href="${APP_URL}">Full reports →</a>`;
  }
  if (cmd === "/track") {
    const s = summarize(await store().loadPicks()), o = s.overall;
    return `<b>Track record</b> (${s.matured} picks ≥${s.minAgeHours}h old of ${s.total})\nMedian ${f(o.medianReturnPct)} · vs SOL ${f(o.medianExcessVsSolPct)} · win ${o.winRate == null ? "n/a" : (o.winRate * 100).toFixed(0) + "%"} · dead ${o.deadRate == null ? "n/a" : (o.deadRate * 100).toFixed(0) + "%"}` +
      (s.matured < 20 ? "\n<i>Small sample — anecdotes, not evidence.</i>" : "");
  }
  if (cmd === "/start" || cmd === "/help") return "<b>GeckoScout</b>\n/top — best current scouts\n/track — pick performance";
  return null;
}
