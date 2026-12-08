// Telegram command handlers, shared by the webhook route (production) and scripts/bot.ts (local polling).
import { esc, usd, pct, verdict, scoreChip, ago, lines, GAP } from "./tgfmt";
import { store, WatchesUnavailable } from "./store";
import { summarize, effectiveReturn } from "./stats";
import { rankScouts, rankScore, scoreBand, SCORE_NAME } from "./scoring";
import { SITE_URL, tokenUrl } from "./config";
import { checkThesis } from "./thesis";
import { liveToken, livePools } from "./live";
import { WATCH, watchStatus, STATUS_LABEL } from "./watch";
import { gateReason } from "./gate";
import { boardText, seasonText } from "./tgame";
import { GameTablesMissing } from "./gamestore";
import type { Pick, Scout, Watch } from "./types";

/** Command menu: shown by /help and registered with Telegram (setMyCommands), so the two never drift apart. */
export const COMMANDS: { command: string; args?: string; description: string; group: string }[] = [
  { command: "play", description: "Play today's Rug or Rocket: 5 tokens vs the Gecko", group: "Rug or Rocket" },
  { command: "board", description: "Today's leaderboard (this group's, in a group)", group: "Rug or Rocket" },
  { command: "season", description: "Season score: humans vs the Gecko", group: "Rug or Rocket" },
  { command: "top", description: "Best tokens from the latest scout run", group: "Scouts" },
  { command: "token", args: "SYMBOL", description: "One token's scout report", group: "Scouts" },
  { command: "check", args: "SYMBOL", description: "Is the call still holding up? Live check", group: "Scouts" },
  { command: "gate", description: "What the quality gate passed and screened out", group: "Scouts" },
  { command: "watch", args: "SYMBOL", description: "Get a message if a token weakens or moves 20%+", group: "Your watchlist" },
  { command: "unwatch", args: "SYMBOL", description: "Stop watching (or /unwatch all)", group: "Your watchlist" },
  { command: "watchlist", description: "Your watched tokens, live", group: "Your watchlist" },
  { command: "recent", description: "The latest picks and how they've done", group: "Track record" },
  { command: "track", description: "How past picks performed", group: "Track record" },
  { command: "status", description: "When the agent last ran", group: "Track record" },
  { command: "help", description: "What GeckoScout is", group: "" },
];

const STATUS_ICON = { holding: "✅", weakening: "⚠️", broken: "🚨" } as const;
const SCOUT_EVERY = Number(process.env.NEXT_PUBLIC_SCOUT_EVERY_HOURS || 3);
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
    if (e instanceof GameTablesMissing) return "Rug or Rocket is still being set up. Check back soon.";
    throw e;
  }
}

async function run(cmd: string, text: string, chatId: string): Promise<string | null> {
  const db = store();

  if (cmd === "/board") return boardText(chatId);
  if (cmd === "/season") return seasonText();

  if (cmd === "/top") {
    const run = await db.latestRun();
    const scouts = rankScouts(run.scouts).filter(s => !s.gate || s.gate.pass);
    if (!scouts.length) return "No token passed the quality gate in the latest run. /gate shows why.";
    return lines(
      `🦎 <b>Top scouts</b> · run ${ago(run.createdAt)}`,
      `<i>Ranked by ${SCORE_NAME}: opportunity − 0.6 × risk</i>`,
      GAP,
      ...scouts.slice(0, 5).map((s, i) =>
        `${i + 1}. ${link(s.pool.tokenAddress, s.pool.tokenSymbol)} ${scoreBand(rankScore(s)).emoji} <b>${rankScore(s)}</b>${s.report ? ` · ${verdict(s.report.verdict)}` : ""}`),
      GAP,
      `<a href="${SITE_URL}">All reports →</a> · <code>/token SYMBOL</code> for one`,
    );
  }

  if (cmd === "/track") {
    const s = summarize(await db.loadPicks()), o = s.overall;
    const bands = ["Strong", "Fair", "Weak"].filter(k => s.byScore?.[k]?.n)
      .map(k => `${{ Strong: "🟢", Fair: "🟡", Weak: "🔴" }[k]} ${k} ${pct(s.byScore[k].medianReturnPct)} <i>(${s.byScore[k].n})</i>`);
    return lines(
      `📊 <b>Track record</b>`,
      `${s.matured} of ${s.total} picks are old enough to count (${s.minAgeHours}h+).`,
      GAP,
      `Median return <b>${pct(o.medianReturnPct)}</b> · vs SOL <b>${pct(o.medianExcessVsSolPct)}</b>`,
      `Win rate ${o.winRate == null ? "–" : Math.round(o.winRate * 100) + "%"} · Dead ${o.deadRate == null ? "–" : Math.round(o.deadRate * 100) + "%"}`,
      bands.length > 0 && `By score: ${bands.join(" · ")}`,
      s.matured < 20 && "<i>Small sample: anecdotes, not evidence.</i>",
      GAP,
      `<a href="${SITE_URL}/performance">Full track record →</a>`,
    );
  }

  if (cmd === "/token") {
    const q = argOf(text);
    if (!q) return "Usage: <code>/token SYMBOL</code> or <code>/token MINT_ADDRESS</code>";
    const r = await resolve(q);
    if (!r) return notScouted(q);
    if (r.scout) {
      const s = r.scout, rep = s.report, p = s.pool;
      const fails = s.gate?.fails ?? [];
      return lines(
        `🦎 ${link(r.mint, r.symbol)}${rep ? ` · ${verdict(rep.verdict)}` : ""}`,
        `${scoreChip(rankScore(s))} · Opportunity ${s.opportunity} · Risk ${s.risk}`,
        s.gate && (s.gate.pass ? "✅ Passed the quality gate" : `⛔ Screened out: ${esc(gateReason(fails[0] ?? ""))}${fails.length > 1 ? ` +${fails.length - 1} more` : ""}`),
        `${usd(p.liquidityUsd)} liquidity · ${usd(p.volume.h24)} volume 24h · ${pct(p.priceChangePct.h24)} 24h`,
        GAP,
        rep ? `<i>${esc(rep.headline)}</i>` : s.flags.slice(0, 3).map(x => `⚠️ ${esc(x)}`).join("\n"),
        rep && esc(rep.summary),
        GAP,
        `<a href="${tokenUrl(r.mint)}">Full report &amp; swap →</a> · <code>/watch ${esc(r.symbol)}</code>`,
      );
    }
    const p = r.pick!;
    return lines(
      `🦎 ${link(r.mint, r.symbol)} isn't in the latest scout run.`,
      `Last picked ${ago(p.pickedAt)}${p.verdict ? ` as ${verdict(p.verdict)}` : ""}. Since then: <b>${pct(effectiveReturn(p))}</b>${p.perf?.status && p.perf.status !== "active" ? ` (${esc(p.perf.status === "missing" ? "delisted" : p.perf.status)})` : ""}.`,
    );
  }

  if (cmd === "/check") {
    const q = argOf(text);
    if (!q) return "Usage: <code>/check SYMBOL</code>\nCompares the token now with when GeckoScout scouted it.";
    const r = await resolve(q);
    if (!r) return notScouted(q);
    const found = r.scout ? { scout: r.scout } : await db.findScout(r.mint);
    if (!found) return `${link(r.mint, r.symbol)} was picked before scout snapshots were kept, so there's nothing to compare against. <code>/token ${esc(r.symbol)}</code> shows its pick record.`;
    const live = await liveToken(r.mint, r.pool);
    if (!live.pool) return `Couldn't reach live market data for ${link(r.mint, r.symbol)} just now. Try again in a minute.`;
    const t = checkThesis({ pool: found.scout.pool, info: found.scout.info }, { pool: live.pool, info: live.info });
    return lines(
      `${STATUS_ICON[t.status]} ${link(r.mint, r.symbol)}: <b>${STATUS_LABEL[t.status].toLowerCase()}</b>`,
      `Since the scout ${ago(found.scout.scoutedAt)}: price ${pct(t.priceChangePct)} · liquidity ${pct(t.liquidityChangePct)} (now ${usd(live.pool.liquidityUsd)})`,
      GAP,
      ...t.notes.slice(0, 4).map(n => `• ${esc(n.text)}`),
      GAP,
      `<a href="${tokenUrl(r.mint)}">Live page →</a> · <code>/watch ${esc(r.symbol)}</code>`,
    );
  }

  if (cmd === "/watch") {
    const q = argOf(text);
    if (!q) return `Usage: <code>/watch SYMBOL</code>\nYou'll get a message when the token weakens (liquidity draining, price down 30%+, heavy selling), breaks, recovers, or moves ${WATCH.upPct}% up or ${-WATCH.downPct}% down.`;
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
    return lines(
      `👀 <b>Watching</b> ${link(r.mint, r.symbol)}`,
      `Starting point: ${usd(liq)} liquidity.`,
      GAP,
      `You'll get a message if it weakens, breaks, recovers, or moves ${WATCH.upPct}% up or ${-WATCH.downPct}% down. Checked on every tracking run.`,
      GAP,
      `${mine.length + 1} of ${WATCH.perChat} slots used · /watchlist`,
    );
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
    return lines(
      `👀 <b>Your watchlist</b> · ${mine.length} of ${WATCH.perChat}`,
      GAP,
      ...mine.map(w => {
        const p = live.get(w.tokenAddress);
        if (!p) return `⚪ ${link(w.tokenAddress, w.symbol)} · no live data right now`;
        return `${STATUS_ICON[watchStatus(w, p).status]} ${link(w.tokenAddress, w.symbol)} <b>${pct(((p.priceUsd - w.basePriceUsd) / w.basePriceUsd) * 100)}</b> · ${usd(p.liquidityUsd)} liquidity · since ${ago(w.createdAt)}`;
      }),
      GAP,
      "<i>Change is since you started watching. ✅ holding up · ⚠️ weakening · 🚨 broken</i>",
    );
  }

  if (cmd === "/recent") {
    const picks = (await db.loadPicks()).slice(-6).reverse();
    if (!picks.length) return "No picks yet.";
    return lines(
      "🕑 <b>Latest picks</b>",
      GAP,
      ...picks.map(p => {
        const r = effectiveReturn(p), st = p.perf?.status;
        const ret = r == null ? "<i>too new</i>" : `<b>${pct(r)}</b>`;
        return `${link(p.tokenAddress, p.symbol)} ${ret} · ${verdict(p.verdict) || "unrated"} · ${ago(p.pickedAt)}${st === "dead" ? " · 💀 dead" : st === "missing" ? " · delisted" : ""}`;
      }),
      GAP,
      `<a href="${SITE_URL}/performance">Full track record →</a>`,
    );
  }

  if (cmd === "/gate") {
    const run = await db.latestRun();
    const gated = run.scouts.filter(s => s.gate);
    if (!gated.length) return "The latest run has no quality gate results yet.";
    const passed = gated.filter(s => s.gate!.pass);
    const reasons = new Map<string, number>();
    for (const s of gated) for (const r of new Set(s.gate!.fails.map(gateReason))) reasons.set(r, (reasons.get(r) ?? 0) + 1);
    const top = [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    return lines(
      `🛡 <b>Quality gate</b> · run ${ago(run.createdAt)}`,
      `<b>${passed.length} of ${gated.length}</b> passed${passed.length ? `: ${passed.slice(0, 5).map(s => link(s.pool.tokenAddress, s.pool.tokenSymbol)).join(", ")}` : ""}`,
      top.length > 0 && GAP,
      top.length > 0 && "<b>Most common reasons to screen out</b>",
      ...top.map(([k, n]) => `• ${esc(k)} <i>(${n})</i>`),
      GAP,
      "<i>Screened tokens are still tracked, so the track record shows whether the gate helps.</i>",
    );
  }

  if (cmd === "/status") {
    const run = await db.latestRun();
    const picks = await db.loadPicks();
    let watching: number | null = null;
    if (chatId) { try { watching = (await db.listWatches(chatId)).length; } catch { /* table missing */ } }
    return lines(
      "🦎 <b>GeckoScout status</b>",
      `Last scout run: ${ago(run.createdAt)} (${run.scouts.length} tokens)`,
      `Picks tracked: ${picks.length}${watching != null ? ` · You're watching: ${watching}` : ""}`,
      GAP,
      `<i>Scouts every ${SCOUT_EVERY}h. Picks and watches are re-checked on every tracking run.</i>`,
    );
  }

  if (cmd === "/start" || cmd === "/help") {
    const groups = [...new Set(COMMANDS.map(c => c.group).filter(Boolean))];
    return lines(
      "🦎 <b>GeckoScout</b>",
      "Rug or Rocket: five real Solana tokens a day, names hidden. Call Rug, Rocket or Chop, then see if you beat the Gecko, an AI agent playing blind on the same CoinGecko data. Send /play.",
      ...groups.flatMap(g => [GAP, `<b>${g}</b>`, ...COMMANDS.filter(c => c.group === g).map(c => `/${c.command}${c.args ? ` ${c.args}` : ""} · ${esc(c.description)}`)]),
      GAP,
      `<a href="${SITE_URL}">Open the app →</a>`,
      "<i>Automated analysis, not financial advice.</i>",
    );
  }
  return null;
}
