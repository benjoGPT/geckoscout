import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeCb, encodeCb, groupFromStart, sparkline, tokenMessage } from "../lib/tgame";
import { seasonStats, type DailySet, type Outcome, type Play, type PuzzleToken } from "../lib/game";

test("button data round-trips and fits Telegram's 64-byte limit", () => {
  const cb = { day: "2026-12-09", answers: ["rug", "chop", "rocket", "rocket", "rug"] as Outcome[], group: "-1001234567890" };
  const s = encodeCb(cb);
  assert.ok(Buffer.byteLength(s) <= 64, s);
  assert.deepEqual(decodeCb(s), cb);
  assert.deepEqual(decodeCb(encodeCb({ day: "2026-12-09", answers: [], group: null })), { day: "2026-12-09", answers: [], group: null });
  for (const bad of ["rr:2026129:r:-", "rr:20261209:x:-", "rr:20261209:rrrrrr:-", "xx:20261209:r:-", "rr:20261209:r:abc"]) assert.equal(decodeCb(bad), null, bad);
});

test("group deep links: only numeric chat ids", () => {
  assert.equal(groupFromStart("g-100123"), "-100123");
  assert.equal(groupFromStart("g123"), "123");
  assert.equal(groupFromStart("gabc"), null);
  assert.equal(groupFromStart("hello"), null);
});

test("sparkline follows the closes", () => {
  assert.equal(sparkline([1, 2, 3, 4, 5, 6, 7, 8], 8), "▁▂▃▄▅▆▇█");
  assert.equal(sparkline([5]), "");
  assert.equal(sparkline(Array.from({ length: 96 }, (_, i) => i)).length, 16);
});

test("the Telegram token card shows the puzzle view and nothing else", () => {
  const t: PuzzleToken = {
    slot: 2, label: "Token B", chart: [{ m: -1440, o: 80, h: 81, l: 79, c: 80, v: 1 }, { m: -15, o: 99, h: 101, l: 98, c: 100, v: 1 }],
    stats: { ageHours: 30, liquidityUsd: 180_000, mcapUsd: 2_800_000, volume24hUsd: 810_000, change: { h1: 7, h6: 1, h24: 7 }, buyers24h: 1700, sellers24h: 900,
      buys1h: 210, sells1h: 260, holders: 3800, top10Pct: 26, insiderTop10Pct: null, holderGrowth7dPct: -1, mintRenounced: true, freezeRenounced: false,
      hasWebsite: false, hasTwitter: true, flow1h: null },
  };
  const m = tokenMessage({ number: 4, tokens: [t, t, t, t, t] }, t);
  assert.match(m, /Rug or Rocket #4<\/b> · Token B \(2\/5\)/);
  assert.match(m, /last 24h to T: <b>\+25%<\/b>/);
  assert.match(m, /Freeze ⚠️ active/);
});

test("season: finished days only, Gecko vs humans accuracy, top players", () => {
  const set = (day: string, calls: Outcome[]): DailySet => ({
    day, number: 1, roundIds: calls.map((_, i) => `m${i}:${day}`), breakdowns: {}, createdAt: "",
    gecko: Object.fromEntries(calls.map((c, i) => [`m${i}:${day}`, { call: c, confidence: "low", reason: "", model: "", at: "" }])),
  });
  const truth: Outcome[] = ["rug", "chop", "rocket", "chop", "rug"];
  const p = (id: string, day: string, score: number): Play => ({ day, playerId: id, name: id, answers: [], correct: Array(5).fill(false).map((_, i) => i < score), score, geckoScore: null, at: "" });
  const s = seasonStats(
    [{ set: set("2026-12-08", ["rug", "chop", "chop", "chop", "chop"]), truth }, { set: set("2026-12-09", ["rug", "rug", "rug", "rug", "rug"]), truth }],
    [p("web:a", "2026-12-08", 4), p("web:a", "2026-12-09", 1), p("tg:1", "2026-12-09", 3), p("web:z", "2026-12-10", 5)],
  );
  assert.deepEqual(s.gecko, { correct: 5, total: 10 });                 // 3 + 2
  assert.deepEqual(s.humans, { plays: 3, correct: 8, total: 15, players: 2 });   // today's play (12-10) not counted
  assert.equal(s.days[0].day, "2026-12-09");                            // newest first
  assert.equal(s.days[0].beat, 1);
  assert.deepEqual(s.top.map(x => [x.name, x.correct]), [["web:a", 5], ["tg:1", 3]]);
});
