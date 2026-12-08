// The Rug or Rocket agent loop. Runs inside the existing scout and track jobs, so no new schedule is needed:
//   scout run  -> snapshotLive: freeze every enriched candidate at T (chart up to T, market, holders, authorities)
//   track run  -> backfillOnce: on the very first run, rebuild rounds from the saved scout_runs history
//              -> resolvePending: 24h later, re-price each round and label it rug / rocket / chop
//              -> ensureDailySets: curate today's and tomorrow's 5, have the Gecko make its blind calls, write breakdowns
// Every step fails soft: a game problem must never break scouting or pick tracking.
import { poolOhlcv, poolsMulti } from "./coingecko";
import { supabase } from "./store";
import { gameStore } from "./gamestore";
import {
  addDays, candlesAfter, candlesBefore, dayKey, parseCandles, pickDailySet, puzzleView, resolveOutcome, roundId,
  setNumber, notebookOf, CANDLE_SEC, RULES, SET_SIZE, type Candle, type DailySet, type GameRound, type Outcome,
} from "./game";
import { breakdown, geckoCall, lesson, type Miss } from "./gecko";
import type { DeepData, PoolSnapshot, Scout, TokenInfo } from "./types";

const H = 3.6e6;
const SNAPSHOT_DEDUPE_H = 20;          // one round per token per ~day
const RESOLVE_PER_RUN = 80;            // CoinGecko calls per track run for resolution, at most
const AVOID_REPEAT_DAYS = 14;          // a token can't appear in two sets within two weeks
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const is404 = (e: unknown) => e instanceof Error && /^CoinGecko 404/.test(e.message);

export interface SnapshotInput { pool: PoolSnapshot; info: TokenInfo | null; deep?: DeepData | null }

function makeRound(x: SnapshotInput, at: Date, candles: Candle[], source: GameRound["source"], sec = CANDLE_SEC): GameRound {
  const snapshotAt = at.toISOString();
  return {
    id: roundId(x.pool.tokenAddress, snapshotAt), tokenAddress: x.pool.tokenAddress, poolAddress: x.pool.poolAddress,
    symbol: x.pool.tokenSymbol, name: x.pool.poolName, snapshotAt, source,
    pool: x.pool, info: x.info, deep: x.deep ?? null, before: candlesBefore(candles, at.getTime() / 1000, 24, sec), candleSec: sec,
    outcome: null, usedOn: null,
  };
}

/**
 * Candles around a past moment T, up to `uptoSec`. 15-minute candles first; if they don't reach back to T (old pool,
 * or the API ignored before_timestamp), fall back to hourly candles, which go back ~6 weeks in one call.
 * The caller still cuts them with candlesBefore/candlesAfter using the returned candle length, so nothing past T leaks.
 */
export async function candlesAround(pool: string, tSec: number, uptoSec: number, limit: number): Promise<{ candles: Candle[]; sec: number }> {
  const c15 = parseCandles(((await poolOhlcv(pool, "minute", 15, limit, uptoSec + 1)) as any)?.data?.attributes?.ohlcv_list);
  if (c15.some(k => k[0] <= tSec - CANDLE_SEC)) return { candles: c15, sec: CANDLE_SEC };
  const c60 = parseCandles(((await poolOhlcv(pool, "hour", 1, 1000, uptoSec + 1)) as any)?.data?.attributes?.ohlcv_list);
  return c60.length ? { candles: c60, sec: 3600 } : { candles: c15, sec: CANDLE_SEC };
}

/** Freeze candidates at T = now. One OHLCV call per new token (15-min candles, last 24h, cut at T). */
export async function snapshotLive(entries: SnapshotInput[], now = new Date()): Promise<number> {
  const db = gameStore();
  const recent = await db.mintsSince(new Date(now.getTime() - SNAPSHOT_DEDUPE_H * H).toISOString());
  const fresh = entries.filter(e => e.pool.priceUsd > 0 && !recent.has(e.pool.tokenAddress));
  const rounds: GameRound[] = [];
  for (const e of fresh) {
    try {
      const res: any = await poolOhlcv(e.pool.poolAddress, "minute", 15, 100, now.getTime() / 1000);
      rounds.push(makeRound(e, now, parseCandles(res?.data?.attributes?.ohlcv_list), "live"));
    } catch (err) { console.warn(`game snapshot ${e.pool.tokenSymbol} failed:`, (err as Error).message); }
    await sleep(150);
  }
  await db.upsertRounds(rounds);
  return rounds.length;
}

/** Re-price rounds whose 24h is up. Liquidity is only trusted when read within 6h of T+24h. */
export async function resolvePending(now = new Date()): Promise<{ resolved: number; counts: Record<string, number> }> {
  const db = gameStore();
  const due = await db.unresolved(new Date(now.getTime() - RULES.horizonHours * H).toISOString(), RESOLVE_PER_RUN);
  const counts: Record<string, number> = {};
  if (!due.length) return { resolved: 0, counts };
  const endOf = (r: GameRound) => Date.parse(r.snapshotAt) + RULES.horizonHours * H;
  const timely = due.filter(r => now.getTime() - endOf(r) < 6 * H);
  const liq = new Map<string, number>();
  const addrs = [...new Set(timely.map(r => r.poolAddress))];
  for (let i = 0; i < addrs.length; i += 30) {
    try {
      const res: any = await poolsMulti(addrs.slice(i, i + 30));
      for (const d of res?.data ?? []) liq.set(d?.attributes?.address, Number(d?.attributes?.reserve_in_usd));
    } catch (e) { console.warn("game liquidity check failed:", (e as Error).message); }
  }
  const done: GameRound[] = [];
  for (const r of due) {
    const endSec = endOf(r) / 1000, tSec = Date.parse(r.snapshotAt) / 1000;
    try {
      const { candles, sec } = await candlesAround(r.poolAddress, tSec, endSec, 100);
      const after = candlesAfter(candles, tSec, RULES.horizonHours, sec);
      const l = timely.includes(r) ? liq.get(r.poolAddress) : undefined;
      r.outcome = resolveOutcome(r, after, { liquidityAfterUsd: Number.isFinite(l) ? l! : null }, now);
    } catch (e) {
      if (is404(e)) r.outcome = resolveOutcome(r, [], { poolGone: true }, now);
      else if (now.getTime() - endOf(r) > 4 * 24 * H) r.outcome = resolveOutcome(r, [], {}, now); // give up: void
      else { console.warn(`game resolve ${r.symbol} failed:`, (e as Error).message); continue; }
    }
    counts[r.outcome!.result] = (counts[r.outcome!.result] ?? 0) + 1;
    done.push(r);
    await sleep(150);
  }
  await db.upsertRounds(done);
  return { resolved: done.length, counts };
}

/**
 * First run only: rebuild rounds from every saved scout run (Supabase). One OHLCV call per round fetches the 24h
 * before AND after T, and the round is resolved straight away when its 24h is already over.
 */
export async function backfillOnce(now = new Date()): Promise<number> {
  const db = gameStore(), sb = supabase();
  if (!sb || (await db.countRounds()) > 0) return 0;
  const runs: { created_at: string; scouts: Scout[] }[] = [];
  for (let from = 0; ; from += 100) {
    const r = await sb.from("scout_runs").select("created_at, scouts").order("created_at", { ascending: true }).range(from, from + 99);
    if (r.error) throw new Error(`scout_runs: ${r.error.message}`);
    runs.push(...(r.data ?? []));
    if ((r.data ?? []).length < 100) break;
  }
  const lastAt = new Map<string, number>();
  const todo: { s: Scout; at: Date }[] = [];
  for (const run of runs) for (const s of run.scouts ?? []) {
    const at = new Date(s.scoutedAt || run.created_at), prev = lastAt.get(s.pool.tokenAddress);
    if (!(s.pool?.priceUsd > 0) || (prev != null && at.getTime() - prev < SNAPSHOT_DEDUPE_H * H)) continue;
    lastAt.set(s.pool.tokenAddress, at.getTime());
    todo.push({ s, at });
  }
  console.log(`Game backfill: ${todo.length} rounds from ${runs.length} saved scout runs…`);
  const rounds: GameRound[] = [];
  for (const { s, at } of todo) {
    const tSec = at.getTime() / 1000, endSec = tSec + RULES.horizonHours * 3600;
    const over = endSec * 1000 <= now.getTime();
    try {
      const { candles, sec } = await candlesAround(s.pool.poolAddress, tSec, over ? endSec : tSec, 200);
      const r = makeRound(s, at, candles, "backfill", sec);
      if (over) r.outcome = resolveOutcome(r, candlesAfter(candles, tSec, RULES.horizonHours, sec), {}, now);
      rounds.push(r);
    } catch (e) {
      if (is404(e) && over) { const r = makeRound(s, at, [], "backfill"); r.outcome = resolveOutcome(r, [], { poolGone: true }, now); rounds.push(r); }
      else console.warn(`game backfill ${s.pool.tokenSymbol} failed:`, (e as Error).message);
    }
    await sleep(150);
  }
  await db.upsertRounds(rounds);
  return rounds.length;
}

/** Make sure today's and tomorrow's sets exist, and retry any Gecko call or breakdown that failed earlier. */
export async function ensureDailySets(now = new Date()): Promise<string[]> {
  const db = gameStore(), log: string[] = [];
  const today = dayKey(now);
  // 1) The Gecko's notebook: a lesson from its misses on each finished day (last 3 days), before it makes new calls.
  const past = process.env.ANTHROPIC_API_KEY ? await db.days(addDays(today, -3), addDays(today, -1)) : [];
  for (const set of past.filter(d => d.lesson == null && Object.values(d.gecko).some(Boolean))) {
    const rounds = await db.roundsByIds(set.roundIds);
    const misses: Miss[] = [];
    rounds.forEach((r, i) => {
      const g = set.gecko[r.id], o = r.outcome;
      if (g && o && o.result !== "void" && g.call !== o.result) misses.push({ token: puzzleView(r, i), call: g.call, reason: g.reason, outcome: o.result, returnPct: o.returnPct });
    });
    set.lesson = await lesson(misses, now);
    if (set.lesson) { await db.saveDay(set); log.push(`${set.day}: notebook ${set.lesson.text ? `"${set.lesson.text}"` : "(no misses)"}`); }
  }
  const notebook = notebookOf(await db.days(addDays(today, -30), addDays(today, -1)));
  // 2) Today's and tomorrow's sets.
  for (const day of [today, addDays(today, 1)]) {
    let set = await db.getDay(day);
    if (!set) {
      const recent = await db.days(addDays(day, -AVOID_REPEAT_DAYS), addDays(day, 1));
      const avoid = new Set(recent.flatMap(d => d.roundIds.map(id => id.split(":")[0])));
      const picked = pickDailySet(await db.playable(), day, avoid);
      if (picked.length < SET_SIZE) { log.push(`${day}: only ${picked.length} playable rounds, waiting for more`); continue; }
      picked.forEach(r => { r.usedOn = day; });
      await db.upsertRounds(picked);                      // claim the rounds first, so a crash can't reuse them
      set = <DailySet>{ day, number: setNumber(day), roundIds: picked.map(r => r.id), gecko: {}, breakdowns: {}, truth: picked.map(r => r.outcome!.result as Outcome), createdAt: now.toISOString() };
      await db.saveDay(set);
      log.push(`${day}: set #${set.number} curated (${picked.map(r => r.outcome!.result).join(", ")})`);
    }
    if (!process.env.ANTHROPIC_API_KEY) continue;
    const missing = set.roundIds.filter(id => !set!.gecko[id] || !set!.breakdowns[id]);
    if (!missing.length) continue;
    const rounds = await db.roundsByIds(set.roundIds);
    for (const id of missing) {
      const i = set.roundIds.indexOf(id), r = rounds.find(x => x.id === id);
      if (!r?.outcome) continue;
      const view = puzzleView(r, i);
      if (!set.gecko[id]) set.gecko[id] = await geckoCall(view, now, notebook);   // blind: puzzle view + its own notebook
      if (!set.breakdowns[id]) set.breakdowns[id] = await breakdown(view, r.outcome);
    }
    await db.saveDay(set);
    log.push(`${day}: Gecko calls ${Object.values(set.gecko).filter(Boolean).length}/${SET_SIZE}, breakdowns ${Object.values(set.breakdowns).filter(Boolean).length}/${SET_SIZE}`);
  }
  return log;
}

/** The whole track-side loop, for scripts/track.ts and scripts/game.ts. Never throws. */
export async function runGameTrack(now = new Date()): Promise<void> {
  const step = async (name: string, f: () => Promise<unknown>) => {
    try { const out = await f(); console.log(`Game ${name}:`, typeof out === "object" ? JSON.stringify(out) : out); }
    catch (e) { console.error(`Game ${name} failed:`, (e as Error).message); }
  };
  await step("backfill", () => backfillOnce(now));
  await step("resolve", () => resolvePending(now));
  await step("sets", () => ensureDailySets(now));
}

