import { store, WatchesUnavailable } from "../lib/store";
import { livePools } from "../lib/live";
import { evaluateWatch } from "../lib/watch";
import { COMMANDS } from "../lib/commands";
import { syncCommands } from "../lib/telegram";
import { updateAll } from "../lib/tracker";
import { summarize, effectiveReturn } from "../lib/stats";
import { send, formatDeadAlert, formatBrokenAlert, formatRunFailure, sleep } from "../lib/telegram";
import { pickBroken } from "../lib/thesis";
import { runGameTrack } from "../lib/gameagent";

async function main() {
  if (!process.env.COINGECKO_API_KEY) throw new Error("Set COINGECKO_API_KEY (see .env.example)");
  const db = store();
  const picks = await db.loadPicks();
  if (!picks.length) return console.log("No picks yet. Run `npm run scout` first.");
  console.log(`Re-pricing ${picks.length} picks…`);
  const before = new Map(picks.map(p => [p.id, JSON.stringify(p)]));
  const { updated, failed } = await updateAll(picks);
  // Hourly runs stay quiet, except when nothing could be re-priced at all (API down, key expired...).
  if (updated === 0 && failed > 0) await send(formatRunFailure("track", new Error(`All ${failed} re-prices failed; CoinGecko unreachable or the key was rejected?`)));
  // Warn once when a pick we previously alerted on goes dead (liquidity collapse / -90%).
  for (const p of picks) {
    if (p.alertedAt && !p.deadAlertedAt && p.perf?.status === "dead") {
      if (await send(formatDeadAlert(p))) p.deadAlertedAt = new Date().toISOString();
      await sleep(1100);
    }
  }
  // Earlier warning for alerted picks: the call broke (liquidity halved / price -60%) but it isn't dead yet. Once per pick.
  for (const p of picks) {
    if (!p.alertedAt || p.brokenAlertedAt || p.deadAlertedAt) continue;
    const reason = pickBroken(p);
    if (!reason) continue;
    if (await send(formatBrokenAlert(p, reason))) p.brokenAlertedAt = new Date().toISOString();
    await sleep(1100);
  }
  // Write back only picks that actually changed (perf refreshed or alert flag set).
  const changed = picks.filter(p => before.get(p.id) !== JSON.stringify(p));
  await db.upsertPicks(changed);
  console.log(`[${db.kind}] Updated ${updated}, failed ${failed}, wrote ${changed.length}.`);

  // Telegram /watch. Its own try: a watchlist problem must never fail the pick tracking above.
  try { await checkWatches(); } catch (e) {
    if (e instanceof WatchesUnavailable) console.log("Watchlist off: the watches table doesn't exist yet (run supabase/schema.sql).");
    else console.error("watch check failed:", (e as Error).message);
  }
  await syncCommands(COMMANDS).catch(() => {});
  // Rug or Rocket: backfill (first run only), resolve 24h outcomes, curate the daily sets. Never throws.
  await runGameTrack();

  const s = summarize(picks);
  const f = (x: number | null, d = 0) => (x == null ? "n/a" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);
  console.log(`\n${s.matured}/${s.total} picks are ≥${s.minAgeHours}h old.`);
  console.log(`Win rate ${s.overall.winRate == null ? "n/a" : (s.overall.winRate * 100).toFixed(0) + "%"} · median ${f(s.overall.medianReturnPct)} · excess vs SOL ${f(s.overall.medianExcessVsSolPct)} · dead ${s.overall.deadRate == null ? "n/a" : (s.overall.deadRate * 100).toFixed(0) + "%"}`);
  console.table(picks.slice(-15).map(p => ({
    token: p.symbol, picked: p.pickedAt.slice(0, 16), verdict: p.verdict ?? "-", ret: f(effectiveReturn(p)),
    peak: f(p.perf?.peakReturnPct ?? null), dd: f(p.perf?.maxDrawdownPct ?? null), status: p.perf?.status ?? "-",
  })));
}
/** One batched pool call per 30 watched tokens, then at most one message per watch. */
async function checkWatches() {
  const db = store();
  const watches = await db.listWatches();
  if (!watches.length) return;
  const uniq = new Map(watches.map(w => [w.tokenAddress, { mint: w.tokenAddress, pool: w.poolAddress }]));
  const live = await livePools([...uniq.values()]);
  const changed = [];
  let sent = 0;
  for (const w of watches) {
    const { next, message } = evaluateWatch(w, live.get(w.tokenAddress) ?? null);
    if (message) {
      if (!(await send(message, w.chatId))) continue;   // not delivered: keep the old state so it retries next run
      sent++;
      await sleep(400);
    }
    changed.push(next);
  }
  await db.saveWatches(changed);
  console.log(`Watches: ${watches.length} across ${uniq.size} tokens, ${sent} message${sent === 1 ? "" : "s"} sent.`);
}

main().catch(async e => {
  console.error(e);
  await send(formatRunFailure("track", e)).catch(() => {});
  process.exit(1);
});
