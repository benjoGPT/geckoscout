import { test } from "node:test";
import assert from "node:assert/strict";
import {
  candlesAfter, candlesBefore, classify, pickDailySet, puzzleView, resolveOutcome, revealView, scorePlay, setNumber, shareText,
  sig2, CANDLE_SEC, type Candle, type GameRound, type Outcome,
} from "../lib/game";
import { scout } from "./fixtures";

const T = Date.parse("2026-12-05T10:07:00Z");
const tSec = T / 1000;
const MINT = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", POOL = "PoolAddr1111111111111111111111111111111111";

/** 15m candles from `fromSec` for `n` steps, price `p(i)`. */
const series = (fromSec: number, n: number, p: (i: number) => number): Candle[] =>
  Array.from({ length: n }, (_, i) => { const t = Math.floor(fromSec / CANDLE_SEC) * CANDLE_SEC + i * CANDLE_SEC, c = p(i); return [t, c, c * 1.01, c * 0.99, c, 1000 + i] as Candle; });

function round(o: Omit<Partial<GameRound>, "outcome"> & { outcome?: Outcome | "void"; mint?: string; i?: number } = {}): GameRound {
  const mint = o.mint ?? MINT, s = scout({ mint, price: 0.000412, liq: 250_000 });
  s.pool.poolAddress = POOL; s.pool.tokenSymbol = "ZORBLAX"; s.pool.poolName = "ZORBLAX / SOL";
  s.pool.marketCapUsd = 1_234_567; s.pool.ageHours = 30.4;
  const at = new Date(T + (o.i ?? 0) * 60_000).toISOString();
  const r: GameRound = {
    id: `${mint}:${at}`, tokenAddress: mint, poolAddress: POOL, symbol: "ZORBLAX", name: "ZORBLAX / SOL", snapshotAt: at, source: "live",
    pool: s.pool, info: s.info, deep: null, before: series(tSec - 24 * 3600, 96, i => 0.0003 + i * 0.000001).filter(k => k[0] + CANDLE_SEC <= tSec),
    outcome: o.outcome ? { result: o.outcome, returnPct: 0, peakPct: 0, troughPct: 0, reason: "price", after: [], liquidityAfterUsd: null, resolvedAt: at } : null,
    usedOn: o.usedOn ?? null,
  };
  return r;
}

test("the puzzle chart never includes a candle that was still open at T", () => {
  const all = series(tSec - 24 * 3600, 200, () => 1);
  const before = candlesBefore(all, tSec);
  assert.ok(before.length > 90);
  assert.ok(before.every(k => k[0] + CANDLE_SEC <= tSec));
  const after = candlesAfter(all, tSec);
  assert.ok(after[0][0] <= tSec && after[0][0] + CANDLE_SEC > tSec, "after starts with the candle containing T");
  assert.ok(after.every(k => k[0] + CANDLE_SEC <= tSec + 24 * 3600), "nothing past T+24h");
});

test("outcome thresholds: +50% is a rocket, -50% a rug, anything between is chop", () => {
  assert.equal(classify(50), "rocket");
  assert.equal(classify(49.9), "chop");
  assert.equal(classify(-49.9), "chop");
  assert.equal(classify(-50), "rug");
  assert.equal(classify(null), null);
});

test("resolveOutcome: price path, vanished pool, pulled liquidity, no trades", () => {
  const r = round(), entry = r.pool.priceUsd;
  const up = series(tSec, 96, i => entry * (1 + i / 50));      // ends ~+90%
  assert.equal(resolveOutcome(r, up).result, "rocket");
  assert.equal(resolveOutcome(r, [], { poolGone: true }).result, "rug");
  const pulled = resolveOutcome(r, up, { liquidityAfterUsd: 10_000 });
  assert.equal(pulled.result, "rug"); assert.equal(pulled.reason, "liquidity_pulled");
  assert.equal(resolveOutcome(r, []).result, "void");
});

test("the anonymised view leaks no name, address, date, timestamp or absolute price", () => {
  const v = JSON.stringify(puzzleView(round({ outcome: "rug" }), 0));
  for (const secret of [MINT, POOL, "ZORBLAX", "2026", String(tSec), String(Math.floor(tSec / 100)), "0.000412", "1234567", "rug"])
    assert.ok(!v.includes(secret), `puzzle view leaks ${secret}`);
  const p = puzzleView(round(), 2);
  assert.equal(p.label, "Token C");
  assert.ok(p.chart.every(c => c.m <= 0), "chart minutes are relative and end at T");
  assert.equal(p.stats.mcapUsd, 1_200_000);
});

test("sig2 rounds to two significant figures", () => {
  assert.equal(sig2(1_234_567), 1_200_000);
  assert.equal(sig2(987), 990);
  assert.equal(sig2(null), null);
});

test("reveal view exists only for resolved, non-void rounds", () => {
  assert.equal(revealView(round(), 0), null);
  assert.equal(revealView(round({ outcome: "void" }), 0), null);
  assert.equal(revealView(round({ outcome: "rocket" }), 0)?.symbol, "ZORBLAX");
});

test("daily set: 5 unique tokens, mixed outcomes, at most 3 of one, reproducible per day", () => {
  const pool: GameRound[] = [];
  const outs: Outcome[] = ["rug", "rocket", "chop"];
  for (let i = 0; i < 30; i++) pool.push(round({ mint: `M${i}`, i, outcome: outs[i % 3] }));
  pool.push(round({ mint: "M0", i: 99, outcome: "rug" }));          // same token twice: only one may be used
  pool.push(round({ mint: "USED", outcome: "rug", usedOn: "2026-12-01" }));
  pool.push(round({ mint: "VOID", outcome: "void" }));
  for (const day of ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]) {
    const set = pickDailySet(pool, day, new Set(["M1"]));
    assert.equal(set.length, 5);
    const mints = set.map(r => r.tokenAddress);
    assert.equal(new Set(mints).size, 5);
    assert.ok(!mints.includes("USED") && !mints.includes("VOID") && !mints.includes("M1"));
    const counts = outs.map(o => set.filter(r => r.outcome!.result === o).length);
    assert.ok(Math.max(...counts) <= 3 && counts.filter(Boolean).length >= 2, `bad mix ${counts}`);
    assert.deepEqual(pickDailySet(pool, day, new Set(["M1"])).map(r => r.id), set.map(r => r.id));
  }
});

test("daily set with thin supply still mixes what it has", () => {
  const pool = [0, 1, 2, 3, 4, 5].map(i => round({ mint: `C${i}`, i, outcome: "chop" })).concat([round({ mint: "R", outcome: "rug" })]);
  const set = pickDailySet(pool, "2026-12-09");
  assert.equal(set.length, 4);                                       // 3 chop max + 1 rug
  assert.ok(set.some(r => r.outcome!.result === "rug"));
});

test("scoring and the share text (right/wrong only: never the answers)", () => {
  const { correct, score } = scorePlay(["rug", "rocket", "chop", "rug", "chop"], ["rug", "chop", "chop", "rug", "rocket"]);
  assert.equal(score, 3);
  const s = shareText({ number: 3 }, correct, 2, "https://geckoscout.xyz/play");
  assert.match(s, /Rug or Rocket #3 · 3\/5/);
  assert.match(s, /🟩🟥🟩🟩🟥/);
  assert.match(s, /beat the Gecko/);
  assert.ok(!/[💀🚀🦀]/u.test(s));
});

test("set numbers count from launch day", () => {
  assert.equal(setNumber("2026-12-08"), 1);
  assert.equal(setNumber("2026-12-15"), 8);
});

import { cleanName, geckoScore, parseAnswers, rankPlays, validWebId, type Play } from "../lib/game";

const play = (id: string, score: number, at: string): Play =>
  ({ day: "2026-12-09", playerId: id, name: id, answers: [], correct: [], score, geckoScore: null, at });

test("leaderboard: most correct first, earlier lock-in wins ties", () => {
  const rows = rankPlays([play("web:a", 3, "2026-12-09T10:00:00Z"), play("tg:1", 4, "2026-12-09T12:00:00Z"), play("web:b", 3, "2026-12-09T09:00:00Z")], "web:a");
  assert.deepEqual(rows.map(r => [r.name, r.rank]), [["tg:1", 1], ["web:b", 2], ["web:a", 3]]);
  assert.equal(rows[0].telegram, true);
  assert.equal(rows[2].you, true);
});

test("the Gecko's score counts only the calls it made", () => {
  const c = (call: Outcome) => ({ call, confidence: "low" as const, reason: "", model: "", at: "" });
  assert.equal(geckoScore([c("rug"), null, c("chop")], ["rug", "rocket", "rocket"]), 1);
  assert.equal(geckoScore([null, null], ["rug", "chop"]), null);
});

test("input checks: names, player ids and answers", () => {
  assert.equal(cleanName("  <b>Ben</b>  ", "x"), "bBenb");
  assert.equal(cleanName("", "Gecko fan"), "Gecko fan");
  assert.equal(cleanName("a".repeat(40), "x").length, 20);
  assert.ok(validWebId("3f2b9c1e-1111-4abc-9def-123456789abc"));
  assert.ok(!validWebId("short") && !validWebId("tg:123456789") && !validWebId(42));
  assert.deepEqual(parseAnswers(["rug", "chop"], 2), ["rug", "chop"]);
  assert.equal(parseAnswers(["rug", "moon"], 2), null);
  assert.equal(parseAnswers(["rug"], 2), null);
});

import { notebookOf, type DailySet } from "../lib/game";

test("the Gecko's notebook: newest lessons first, days without misses skipped", () => {
  const d = (day: string, text: string | null | undefined): DailySet => ({ day, number: 1, roundIds: [], gecko: {}, breakdowns: {}, createdAt: "",
    ...(text === undefined ? {} : { lesson: { text, misses: text ? 2 : 0, model: "", at: "" } }) });
  const sets = [d("2026-12-08", "Trust holder trend over 1h flow"), d("2026-12-10", "Mint authority active means rug"), d("2026-12-09", null), d("2026-12-11", undefined)];
  assert.deepEqual(notebookOf(sets), ["Mint authority active means rug", "Trust holder trend over 1h flow"]);
  assert.equal(notebookOf(sets, 1).length, 1);
});

import { streakOf } from "../lib/game";

test("streaks: days in a row, alive until the end of today", () => {
  assert.deepEqual(streakOf(["2026-12-08", "2026-12-09", "2026-12-10"], "2026-12-10"), { current: 3, best: 3 });
  assert.deepEqual(streakOf(["2026-12-08", "2026-12-09"], "2026-12-10"), { current: 2, best: 2 }, "not played yet today");
  assert.deepEqual(streakOf(["2026-12-08", "2026-12-09"], "2026-12-11"), { current: 0, best: 2 }, "missed a day");
  assert.deepEqual(streakOf(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-09", "2026-12-09"], "2026-12-09"), { current: 1, best: 3 });
  assert.deepEqual(streakOf([], "2026-12-09"), { current: 0, best: 0 });
  assert.match(shareText({ number: 2 }, [true], null, "u", 4), /#2 · 1\/1 · 🔥4/);
});

import { summarizeRounds } from "../lib/game";
import { playLimited } from "../lib/gameroute";

test("status summary: counts, supply and the spread of 24h returns", () => {
  const row = (outcome: string | null, ret: number | null, usedOn: string | null = null, at = "2026-12-08T10:00:00.000Z") => ({ outcome, usedOn, snapshotAt: at, returnPct: ret });
  const s = summarizeRounds([row("rug", -80), row("rug", -60, "2026-12-08"), row("chop", 5), row("rocket", 120), row("void", null), row(null, null, null, "2026-12-09T09:00:00.000Z")],
    new Date("2026-12-09T12:00:00Z"));
  assert.equal(s.frozen, 6); assert.equal(s.waiting, 1); assert.equal(s.frozenLast24h, 1);
  assert.deepEqual(s.judged, { rug: 2, rocket: 1, chop: 1, void: 1 });
  assert.deepEqual(s.playable, { rug: 1, rocket: 1, chop: 1 });
  assert.equal(s.returns.n, 4); assert.equal(s.returns.atMostMinus30, 2); assert.equal(s.returns.atLeastPlus30, 1);
  assert.equal(s.lastSnapshotAt, "2026-12-09T09:00:00.000Z");
});

test("play submissions are rate-limited per IP", () => {
  const req = (ip: string) => new Request("http://x/api/game/play", { method: "POST", headers: { "x-forwarded-for": `${ip}, 10.0.0.1` } });
  for (let i = 0; i < 10; i++) assert.equal(playLimited(req("1.2.3.4"), 1000 + i), false);
  assert.equal(playLimited(req("1.2.3.4"), 2000), true);
  assert.equal(playLimited(req("5.6.7.8"), 2000), false, "other IPs unaffected");
  assert.equal(playLimited(req("1.2.3.4"), 1000 + 11 * 60_000), false, "window expires");
});
