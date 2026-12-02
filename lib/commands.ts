// Telegram command handlers, shared by the webhook route (production) and scripts/bot.ts (local polling).
import { esc } from "./telegram";
import { store } from "./store";
import { summarize } from "./stats";
import { rankScouts, rankScore, RANK_EXPLAINER } from "./scoring";
import { SITE_URL, tokenUrl } from "./config";

const f = (x: number | null, d = 0) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);

export async function handleCommand(text: string): Promise<string | null> {
  const cmd = text.trim().split(/[\s@]/)[0].toLowerCase();
  if (cmd === "/top") {
    const scouts = rankScouts(await store().latestScouts());
    if (!scouts.length) return "No scouts yet.";
    return `<b>Top scouts</b>\n<i>${esc(RANK_EXPLAINER)}</i>\n\n` + scouts.slice(0, 5).map((s, i) =>
      `${i + 1}. <a href="${tokenUrl(s.pool.tokenAddress)}"><b>${esc(s.pool.tokenSymbol)}</b></a> — score <b>${rankScore(s)}</b> (opp ${s.opportunity} / risk ${s.risk})${s.report ? ` · ${esc(s.report.verdict.replace("_", " "))}` : ""}`).join("\n") +
      `\n\n<a href="${SITE_URL}">Full reports →</a>`;
  }
  if (cmd === "/track") {
    const s = summarize(await store().loadPicks()), o = s.overall;
    return `<b>Track record</b> (${s.matured} picks ≥${s.minAgeHours}h old of ${s.total})\nMedian ${f(o.medianReturnPct)} · vs SOL ${f(o.medianExcessVsSolPct)} · win ${o.winRate == null ? "n/a" : (o.winRate * 100).toFixed(0) + "%"} · dead ${o.deadRate == null ? "n/a" : (o.deadRate * 100).toFixed(0) + "%"}` +
      (s.matured < 20 ? "\n<i>Small sample — anecdotes, not evidence.</i>" : "");
  }
  if (cmd === "/token") {
    const q = text.trim().split(/\s+/)[1]?.slice(0, 64) ?? "";
    if (!q) return "Usage: <code>/token SYMBOL</code> or <code>/token MINT_ADDRESS</code>";
    const ql = q.toLowerCase().replace(/^\$/, "");
    const db = store();
    const run = await db.latestRun();
    const s = run.scouts.find(x => x.pool.tokenAddress === q || x.pool.tokenSymbol.toLowerCase() === ql);
    if (s) {
      const r = s.report;
      return [
        `<a href="${tokenUrl(s.pool.tokenAddress)}"><b>${esc(s.pool.tokenSymbol)}</b></a>${r ? ` — ${esc(r.verdict.replace("_", " ").toUpperCase())}` : ""}`,
        `Score <b>${rankScore(s)}</b> (opp ${s.opportunity} / risk ${s.risk})`,
        r ? `<i>${esc(r.headline)}</i>\n${esc(r.summary)}` : s.flags.slice(0, 3).map(x => `⚠️ ${esc(x)}`).join("\n"),
        `<a href="${tokenUrl(s.pool.tokenAddress)}">Full report &amp; swap preview →</a>`,
      ].filter(Boolean).join("\n");
    }
    // Not in the latest run: fall back to the pick history (e.g. a token scouted days ago).
    const picks = (await db.loadPicks()).filter(p => p.tokenAddress === q || p.symbol.toLowerCase() === ql);
    const p = picks.at(-1);
    if (p) {
      const ret = p.perf?.status === "missing" ? -100 : p.perf?.returnPct ?? null;
      return `<a href="${tokenUrl(p.tokenAddress)}"><b>${esc(p.symbol)}</b></a> isn't in the latest scout run.\nLast picked ${esc(p.pickedAt.slice(0, 10))}${p.verdict ? ` as ${esc(p.verdict.replace("_", " "))}` : ""} · since then ${f(ret)} · ${esc(p.perf?.status ?? "untracked")}`;
    }
    return `GeckoScout hasn't scouted <code>${esc(q)}</code>.`;
  }
  if (cmd === "/start" || cmd === "/help") return [
    "🦎 <b>GeckoScout</b> — an AI agent that scouts long-tail Solana tokens with CoinGecko data and keeps a public track record.",
    "",
    "/top — best tokens from the latest scout run",
    "/token SYMBOL — one token's scout report",
    "/track — how past picks performed",
    "",
    `<a href="${SITE_URL}">Open the app →</a>`,
    "<i>Automated analysis, not financial advice.</i>",
  ].join("\n");
  return null;
}
