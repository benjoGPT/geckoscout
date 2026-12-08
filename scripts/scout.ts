import { discover, enrich } from "../lib/discovery";
import { score, rankScouts, isHardReject } from "../lib/scoring";
import { deepDive, applyDeep } from "../lib/deep";
import { qualityGate } from "../lib/gate";
import { generateReport, usageSummary } from "../lib/report";
import { recordPicks } from "../lib/picks";
import { store } from "../lib/store";
import { snapshotLive } from "../lib/gameagent";
import { send, shouldAlert, formatPickAlert, formatRunSummary, formatRunFailure, MAX_ALERTS_PER_RUN, sleep } from "../lib/telegram";
import type { Scout } from "../lib/types";

// Run `fn` over items in small concurrent batches to stay inside rate limits.
async function batched<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  return out;
}

// Two schedulers can start the same slot (GitHub's own cron and the cron-job.org fallback). On GitHub Actions,
// skip if a scout run finished within the last 40 minutes, so a slot never costs two rounds of Claude reports.
// Set SCOUT_FORCE=1 to run anyway.
const DUPLICATE_WINDOW_MIN = 40;

async function main() {
  if (!process.env.COINGECKO_API_KEY) throw new Error("Set COINGECKO_API_KEY (see .env.example)");
  if (process.env.GITHUB_ACTIONS === "true" && process.env.SCOUT_FORCE !== "1") {
    const last = (await store().latestRun()).createdAt;
    const mins = last ? (Date.now() - Date.parse(last)) / 60000 : Infinity;
    if (mins < DUPLICATE_WINDOW_MIN) { console.log(`Last scout run was ${Math.round(mins)} min ago; skipping this one as a duplicate.`); return; }
  }
  console.log("Discovering…");
  const candidates = await discover();
  // Rug or Rocket freezes MORE tokens than the scout ranks (rugs are the best rounds, and hard rejects are mostly
  // rugs), so enrich the top GAME_SNAPSHOT_N by volume (default 40) and score the top 25 of those as before.
  const SNAP_N = Math.max(25, Math.min(60, Number(process.env.GAME_SNAPSHOT_N || 40)));
  console.log(`${candidates.length} candidates passed filters; enriching top ${SNAP_N} by 24h volume…`);
  const enrichedAll = await batched(candidates.sort((a, b) => b.volume.h24 - a.volume.h24).slice(0, SNAP_N), 5,
    async p => ({ pool: p, info: await enrich(p.tokenAddress) }));
  const scouts: Scout[] = rankScouts(enrichedAll.slice(0, 25).map(e => score(e.pool, e.info))
    .filter(s => !isHardReject(s)));

  // Deeper checks (trades, holder growth, top holders, 7d range, all pools) for the top candidates only,
  // to keep CoinGecko usage bounded. Each check fails soft. Then the quality gate, then re-rank.
  const DEEP_TOP_N = Math.max(0, Math.min(15, Number(process.env.DEEP_TOP_N || 10)));
  const deep = await batched(scouts.slice(0, DEEP_TOP_N), 2, async s => applyDeep(s, await deepDive(s)));
  deep.forEach((d, i) => { scouts[i] = d; });
  scouts.forEach(s => { s.gate = qualityGate(s); });
  const ranked = rankScouts(scouts);
  scouts.splice(0, scouts.length, ...ranked);
  console.log(`Quality gate: ${scouts.filter(s => s.gate?.pass).length}/${scouts.length} passed.`);

  scouts.forEach(s => { s.entryPriceUsd = s.pool.priceUsd; });
  let reportCount = 0;
  if (process.env.ANTHROPIC_API_KEY) {
    // Reports cost real money; only write them for the best picks. REPORT_TOP_N=0 skips Claude entirely.
    const REPORT_TOP_N = Math.max(0, Math.min(25, Number(process.env.REPORT_TOP_N || 8)));
    console.log(`Writing Claude reports for top ${REPORT_TOP_N}…`);
    const reports = await batched(scouts.slice(0, REPORT_TOP_N), 3, generateReport);
    console.log(`Claude usage: ${usageSummary()}`);
    reports.forEach((r, i) => { scouts[i].report = r; });
    reportCount = reports.filter(Boolean).length;
  } else console.warn("ANTHROPIC_API_KEY not set — skipping reports");

  const db = store();
  await db.saveScouts(scouts);
  // Rug or Rocket: freeze every enriched candidate at this moment (deep data where the scout fetched it). Fails soft.
  try {
    const deepByMint = new Map(scouts.map(s => [s.pool.tokenAddress, s.deep ?? null]));
    const n = await snapshotLive(enrichedAll.map(e => ({ ...e, deep: deepByMint.get(e.pool.tokenAddress) ?? null })));
    console.log(`Game: froze ${n} new rounds.`);
  } catch (e) { console.error("Game snapshot failed:", (e as Error).message); }
  // Log the top 10 as tracked picks (incl. any "avoid" verdicts — rejects must be tracked too, or we can't tell if scoring has signal).
  const { picks, added } = recordPicks(scouts.slice(0, 10), await db.loadPicks());
  await db.upsertPicks(added);            // persist BEFORE alerting, so a crash can't leave an alerted-but-unlogged pick

  // Telegram: alert only on NEWLY logged picks that clear the bar, capped per run. A token is only logged
  // once per DEDUPE_DAYS, so a re-run can't alert twice for the same idea.
  const alerted = [];
  for (const pk of added) {
    const sc = scouts.find(x => x.pool.tokenAddress === pk.tokenAddress);
    if (!sc || !shouldAlert(sc) || alerted.length >= MAX_ALERTS_PER_RUN) continue;
    if (await send(formatPickAlert(sc))) { pk.alertedAt = new Date().toISOString(); alerted.push(pk); }
    await sleep(1100);                    // Telegram: ~1 msg/sec per chat
  }
  if (alerted.length) await db.upsertPicks(alerted);
  console.log(`[${db.kind}] Logged ${added.length} new picks (${picks.length} total), sent ${alerted.length} alerts.`);
  // Heartbeat: always say the run happened (silently), so a quiet chat never hides a dead schedule.
  await send(formatRunSummary({ candidates: candidates.length, reports: reportCount, added: added.length, alerted: alerted.length, picksTotal: picks.length, top: scouts[0] ?? null }), undefined, { silent: true });
  console.table(scouts.slice(0, 10).map(s => ({
    token: s.pool.tokenSymbol, opp: s.opportunity, risk: s.risk,
    liq: `$${Math.round(s.pool.liquidityUsd / 1000)}k`, vol24: `$${Math.round(s.pool.volume.h24 / 1000)}k`,
    age: s.pool.ageHours ? `${(s.pool.ageHours / 24).toFixed(1)}d` : "?", flags: s.flags.length,
  })));
}
main().catch(async e => {
  console.error(e);
  await send(formatRunFailure("scout", e)).catch(() => {});
  process.exit(1);
});
