// Telegram command handlers, shared by the webhook route (production) and scripts/bot.ts (local polling).
import { esc } from "./telegram";
import { store, WatchesUnavailable } from "./store";
import { summarize, effectiveReturn } from "./stats";
import { rankScouts, rankScore, scoreBand, RANK_EXPLAINER, SCORE_NAME } from "./scoring";
import { SITE_URL, tokenUrl } from "./config";
import { checkThesis } from "./thesis";
import { liveToken, livePools } from "./live";
import { WATCH, watchStatus, STATUS_LABEL } from "./watch";
import { gateReason } from "./gate";
import type { Pick, Scout, Watch } from "./types";

/** Command menu: shown by /help and registered with Telegram (setMyCommands), so the two never drift apart. */
export const COMMANDS: { command: string; args?: string; description: string }[] = [
  { command: "top", description: "Best tokens from the latest scout run" },
  { command: "token", args: "SYMBOL", description: "One token's scout report" },
  { command: "check", args: "SYMBOL", description: "Is the call still holding up? Live check" },
  { command: "watch", args: "SYMBOL", description: "Get a message if a token weakens or moves 20%+" },
  { command: "unwatch", args: "SYMBOL", description: "Stop watching (or /unwatch all)" },
  { command: "watchlist", description: "Your watched tokens, live" },
  { command: "recent", description: "The latest picks and how they've done" },
  { command: "gate", description: "What the quality gate passed and screened out" },
  { command: "track", description: "How past picks performed" },
  { command: "status", description: "When the agent last ran" },
  { command: "help", description: "What GeckoScout is" },
];

const f = (x: number | null, d = 0) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);
const usd = (n: number | null | undefined) => (n == null ? "?" : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}K`);
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = (Date.now() - Date.parse(iso)) / 60000;
  return m < 60 ? `${Math.max(1, Math.round(m))}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const link = (mint: string, sym: string) => `<a href="${tokenUrl(mint)}"><b>${esc(sym)}</b></a>`;
const argOf = (text: string) => text.trim().split(/\s+/)[1]?.slice(0, 64) ?? "";

interface Resolved { mint: string; pool: string; symbol: string; scout: Scout | null; pick: Pick | null }

/** Find a token GeckoScout has scouted, by symbol or mint: latest run first, then the pick history. */
async function resolve(q: string): Promise<Resolved | null> {
  const ql = q.toLowerCase().replace(/^\$/, "");
  const db = store();
  const run = await db.latestRun();
  const s = run.scouts.find(x => x.pool.tokenAddress === q || x.pool.tokenSymbol.toLowerCase() === ql);
  if (s) return { mint: s.pool.tokenAddress, pool: s.pool.poolAddress, symbol: s.pool.tokenSymbol, scout: s, pick: null };
  const p = (await db.loadPicks()).filter(x => x.tokenAddress === q || x.symbol.toLowerCase() === ql).at(-1);
  return p ? { mint: p.tokenAddress, pool: p.poolAddress, symbol: p.symbol, scout: null, pick: p } : null;
}
const notScouted = (q: string) => `GeckoScout hasn't scouted <code>${esc(q)}</code>. Try /top for tokens it has.`;
const watchOff = "The watchlist isn't switched on yet. Ask the bot owner to run the latest <code>supabase/schema.sql</code>.";

export async function handleCommand(text: string, chatId = ""): Promise<string | null> {
  const cmd = text.trim().split(/[\s@]/)[0].toLowerCase();
  try {
    return await run(cmd, text, chatId);
  } catch (e) {
    if (e instanceof WatchesUnavailable) return watchOff;
    throw e;
  }
}

async function run(cmd: string, text: string, chatId: string): Promise<string | null> {
  const db = store();

  if (cmd === "/top") {
    const scouts = rankScouts(await db.latestScouts()).filter(s => !s.gate || s.gate.pass);
    if (!scouts.length) return "No token passed the quality gate in the latest run. See /gate for why.";
    return `<b>Top scouts</b>\n<i>${esc(RANK_EXPLAINER)}</i>\n\n` + scouts.slice(0, 5).map((s, i) =>
      `${i + 1}. ${scoreBand(rankScore(s)).emoji} ${link(s.pool.tokenAddress, s.pool.tokenSymbol)} — <b>${rankScore(s)}</b> (opp ${s.opportunity} / risk ${s.risk})${s.report ? ` · ${esc(s.report.verdict.replace("_", " "))}` : ""}`).join("\n") +
      `\n\n<a href="${SITE_URL}">Full reports →</a>`;
  }

  if (cmd === "/track") {
    const s = summarize(await db.loadPicks()), o = s.overall;
    return `<b>Track record</b> (${s.matured} picks ≥${s.minAgeHours}h old of ${s.total})\nMedian ${f(o.medianReturnPct)} · vs SOL ${f(o.medianExcessVsSolPct)} · win ${o.winRate == null ? "n/a" : (o.winRate * 100).toFixed(0) + "%"} · dead ${o.deadRate == null ? "n/a" : (o.deadRate * 100).toFixed(0) + "%"}` +
      (s.matured < 20 ? "\n<i>Small sample — anecdotes, not evidence.</i>" : "") + `\n<a href="${SITE_URL}/performance">Full track record →</a>`;
  }

  if (cmd === "/token") {
    const q = argOf(text);
    if (!q) return "Usage: <code>/token SYMBOL</code> or <code>/token MINT_ADDRESS</code>";
    const r = await resolve(q);
    if (!r) return notScouted(q);
    if (r.scout) {
      const s = r.scout, rep = s.report;
      return [
        `${link(r.mint, r.symbol)}${rep ? ` — ${esc(rep.verdict.replace("_", " ").toUpperCase())}` : ""}`,
        `${scoreBand(rankScore(s)).emoji} ${SCORE_NAME} <b>${rankScore(s)}</b> · ${scoreBand(rankScore(s)).label} (opp ${s.opportunity} / risk ${s.risk})${s.gate ? ` · gate ${s.gate.pass ? "passed" : "screened out"}` : ""}`,
        rep ? `<i>${esc(rep.headline)}</i>\n${esc(rep.summary)}` : s.flags.slice(0, 3).map(x => `⚠️ ${esc(x)}`).join("\n"),
        `<a href="${tokenUrl(r.mint)}">Full report &amp; swap preview →</a> · <code>/watch ${esc(r.symbol)}</code>`,
      ].filter(Boolean).join("\n");
    }
    const p = r.pick!;
    return `${link(r.mint, r.symbol)} isn't in the latest scout run.\nLast picked ${esc(p.pickedAt.slice(0, 10))}${p.verdict ? ` as ${esc(p.verdict.replace("_", " "))}` : ""} · since then ${f(effectiveReturn(p))} · ${esc(p.perf?.status ?? "untracked")}`;
  }

  if (cmd === "/check") {
    const q = argOf(text);
    if (!q) return "Usage: <code>/check SYMBOL</code> — compares the token now with when GeckoScout scouted it.";
    const r = await resolve(q);
    if (!r) return notScouted(q);
    const found = r.scout ? { scout: r.scout } : await db.findScout(r.mint);
    if (!found) return `${link(r.mint, r.symbol)} was picked before scout snapshots were kept, so there's nothing to compare against. /token ${esc(r.symbol)} shows its pick record.`;
    const live = await liveToken(r.mint, r.pool);
    if (!live.pool) return `Couldn't reach live market data for ${link(r.mint, r.symbol)} just now. Try again in a minute.`;
    const t = checkThesis({ pool: found.scout.pool, info: found.scout.info }, { pool: live.pool, info: live.info });
    const icon = { holding: "✅", weakening: "⚠️", broken: "🚨" }[t.status];
    return [
      `${icon} ${link(r.mint, r.symbol)} · <b>${STATUS_LABEL[t.status]}</b> since the scout ${ago(found.scout.scoutedAt)}`,
      `Price ${f(t.priceChangePct, 1)} · Liquidity ${f(t.liquidityChangePct, 1)}${live.pool ? ` (${usd(live.pool.liquidityUsd)})` : ""}`,
      ...t.notes.slice(0, 4).map(n => `• ${esc(n.text)}`),
      `<a href="${tokenUrl(r.mint)}">Live page →</a> · <code>/watch ${esc(r.symbol)}</code>`,
    ].join("\n");
  }

  if (cmd === "/watch") {
    const q = argOf(text);
    if (!q) return `Usage: <code>/watch SYMBOL</code>\nYou'll get a message when the token weakens (liquidity draining, price down 30%+, heavy selling), breaks, recovers, or moves ${WATCH.upPct}% up / ${-WATCH.downPct}% down. Checked each time GeckoScout re-prices its picks.`;
    if (!chatId) return null;
    const r = await resolve(q);
    if (!r) return notScouted(q);
    const mine = await db.listWatches(chatId);
    if (mine.some(w => w.tokenAddress === r.mint)) return `You're already watching ${link(r.mint, r.symbol)}. /watchlist shows how it's doing.`;
    if (mine.length >= WATCH.perChat) return `You can watch up to ${WATCH.perChat} tokens. Remove one with <code>/unwatch SYMBOL</code> first.`;
    const all = await db.listWatches();
    if (!all.some(w => w.tokenAddress === r.mint) && new Set(all.map(w => w.tokenAddress)).size >= WATCH.maxTokens)
      return "The watchlist is full across all users right now. Try again later.";
    const live = (await livePools([{ mint: r.mint, pool: r.pool }])).get(r.mint) ?? null;
    const price = live?.priceUsd ?? r.scout?.pool.priceUsd ?? r.pick?.perf?.priceUsd ?? null;
    const liq = live?.liquidityUsd ?? r.scout?.pool.liquidityUsd ?? r.pick?.perf?.liquidityUsd ?? null;
    if (price == null || liq == null) return `Couldn't get a live price for ${link(r.mint, r.symbol)} right now, so there's no baseline to watch from. Try again in a minute.`;
    const w: Watch = {
      chatId, tokenAddress: r.mint, poolAddress: r.pool, symbol: r.symbol, createdAt: new Date().toISOString(),
      basePriceUsd: price, baseLiquidityUsd: liq, lastPriceUsd: price, lastStatus: "holding",
    };
    await db.saveWatches([w]);
    return `👀 Watching ${link(r.mint, r.symbol)} from ${usd(liq)} liquidity.\nYou'll hear about it if it weakens, breaks, recovers, or moves ${WATCH.upPct}%+ up or ${-WATCH.downPct}%+ down. Checked each time GeckoScout re-prices its picks. ${mine.length + 1}/${WATCH.perChat} slots used.`;
  }

  if (cmd === "/unwatch") {
    const q = argOf(text);
    if (!q) return "Usage: <code>/unwatch SYMBOL</code> or <code>/unwatch all</code>";
    if (!chatId) return null;
    if (q.toLowerCase() === "all") {
      const n = await db.deleteWatches(chatId);
      return n ? `Stopped watching ${n} token${n === 1 ? "" : "s"}.` : "You weren't watching anything.";
    }
    const ql = q.toLowerCase().replace(/^\$/, "");
    const hit = (await db.listWatches(chatId)).filter(w => w.tokenAddress === q || w.symbol.toLowerCase() === ql);
    if (!hit.length) return `You're not watching <code>${esc(q)}</code>. /watchlist shows what you are.`;
    await db.deleteWatches(chatId, hit.map(w => w.tokenAddress));
    return `Stopped watching ${hit.map(w => `<b>${esc(w.symbol)}</b>`).join(", ")}.`;
  }

  if (cmd === "/watchlist") {
    if (!chatId) return null;
    const mine = await db.listWatches(chatId);
    if (!mine.length) return "You're not watching anything yet. Try <code>/watch SYMBOL</code> with a token from /top.";
    const live = await livePools(mine.map(w => ({ mint: w.tokenAddress, pool: w.poolAddress })));
    return `<b>Your watchlist</b> (${mine.length}/${WATCH.perChat})\n\n` + mine.map(w => {
      const p = live.get(w.tokenAddress);
      if (!p) return `${link(w.tokenAddress, w.symbol)} · live data unavailable`;
      const st = watchStatus(w, p).status;
      return `${{ holding: "✅", weakening: "⚠️", broken: "🚨" }[st]} ${link(w.tokenAddress, w.symbol)} · ${f(((p.priceUsd - w.basePriceUsd) / w.basePriceUsd) * 100, 1)} since ${ago(w.createdAt)} · liq ${usd(p.liquidityUsd)}`;
    }).join("\n") + "\n\n<i>Change is since you started watching.</i>";
  }

  if (cmd === "/recent") {
    const picks = (await db.loadPicks()).slice(-6).reverse();
    if (!picks.length) return "No picks yet.";
    return "<b>Latest picks</b>\n\n" + picks.map(p => {
      const r = effectiveReturn(p);
      return `${r == null ? "•" : r >= 0 ? "🟢" : "🔴"} ${link(p.tokenAddress, p.symbol)} · ${f(r, 1)} · picked ${ago(p.pickedAt)}${p.verdict ? ` as ${esc(p.verdict.replace("_", " "))}` : ""}${p.perf?.status === "dead" ? " · dead" : ""}`;
    }).join("\n") + `\n\n<a href="${SITE_URL}/performance">Full track record →</a>`;
  }

  if (cmd === "/gate") {
    const run = await db.latestRun();
    const gated = run.scouts.filter(s => s.gate);
    if (!gated.length) return "The latest run has no quality gate results yet.";
    const passed = gated.filter(s => s.gate!.pass);
    const reasons = new Map<string, number>();
    for (const s of gated) for (const r of new Set(s.gate!.fails.map(gateReason))) reasons.set(r, (reasons.get(r) ?? 0) + 1);
    const top = [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    return [
      `<b>Quality gate</b> · run ${ago(run.createdAt)}`,
      `${passed.length} of ${gated.length} passed${passed.length ? `: ${passed.slice(0, 5).map(s => link(s.pool.tokenAddress, s.pool.tokenSymbol)).join(", ")}` : ""}`,
      top.length ? "\n<b>Most common reasons to screen out</b>\n" + top.map(([k, n]) => `• ${esc(k)} (${n})`).join("\n") : "",
      "\n<i>Screened tokens are still tracked, so the track record shows whether the gate helps.</i>",
    ].filter(Boolean).join("\n");
  }

  if (cmd === "/status") {
    const run = await db.latestRun();
    const picks = await db.loadPicks();
    let watching = "";
    if (chatId) { try { watching = ` · you watch ${(await db.listWatches(chatId)).length}`; } catch { /* table missing */ } }
    return `🦎 <b>GeckoScout status</b>\nLast scout run ${ago(run.createdAt)} · ${run.scouts.length} tokens scouted\n${picks.length} picks tracked${watching}\nScouts every 3 hours; picks and watches are re-checked on the tracking schedule.`;
  }

  if (cmd === "/start" || cmd === "/help") return [
    "🦎 <b>GeckoScout</b> — an AI agent that scouts long-tail Solana tokens with CoinGecko data and keeps a public track record.",
    "",
    ...COMMANDS.filter(c => c.command !== "help").map(c => `/${c.command}${c.args ? ` ${c.args}` : ""} — ${esc(c.description)}`),
    "",
    `<a href="${SITE_URL}">Open the app →</a>`,
    "<i>Automated analysis, not financial advice.</i>",
  ].join("\n");
  return null;
}
