import { test } from "node:test";
import assert from "node:assert/strict";
import { recordPicks, DEDUPE_DAYS } from "../lib/picks";
import { rankScouts, rankScore, isHardReject } from "../lib/scoring";
import { esc, shouldAlert } from "../lib/telegram";
import { scout, pick, T0, HOUR, iso } from "./fixtures";

test("recordPicks logs every scout once, including 'avoid' verdicts", () => {
  const { added, picks } = recordPicks([scout({ mint: "A", verdict: "avoid" }), scout({ mint: "B" })], [], new Date(T0));
  assert.deepEqual(added.map(p => p.tokenAddress), ["A", "B"]);
  assert.equal(added[0].verdict, "avoid");
  assert.equal(picks.length, 2);
});

test(`recordPicks skips a token picked within ${DEDUPE_DAYS} days, allows it again after`, () => {
  const existing = [pick({ tokenAddress: "A", pickedAt: iso(T0) })];
  assert.equal(recordPicks([scout({ mint: "A" })], existing, new Date(T0 + 6 * 24 * HOUR)).added.length, 0);
  assert.equal(recordPicks([scout({ mint: "A" })], existing, new Date(T0 + 8 * 24 * HOUR)).added.length, 1);
});

test("recordPicks ignores duplicates in one run and zero-price pools", () => {
  const { added } = recordPicks([scout({ mint: "A" }), scout({ mint: "A" }), scout({ mint: "Z", price: 0 })], [], new Date(T0));
  assert.deepEqual(added.map(p => p.tokenAddress), ["A"]);
});

test("rankScouts: opportunity minus 0.6 x risk, ties broken by opportunity", () => {
  const ranked = rankScouts([
    scout({ mint: "lowRisk", opp: 60, risk: 10 }),   // 54
    scout({ mint: "hype", opp: 90, risk: 70 }),      // 48
    scout({ mint: "tieHiOpp", opp: 66, risk: 20 }),  // 54, higher opp wins the tie
  ]);
  assert.deepEqual(ranked.map(s => s.pool.tokenSymbol), ["tieHiOpp", "lowRisk", "hype"]);
  assert.equal(rankScore(ranked[0]), 54);
});

test("isHardReject: live mint authority on a shallow pool only", () => {
  assert.equal(isHardReject(scout({ mintRenounced: false, liq: 50_000 })), true);
  assert.equal(isHardReject(scout({ mintRenounced: false, liq: 500_000 })), false);
  assert.equal(isHardReject(scout({ mintRenounced: null, liq: 50_000 })), false); // unknown is not proof
});

test("Telegram: alerts never fire for 'avoid', and token text is HTML-escaped", () => {
  assert.equal(shouldAlert(scout({ opp: 99, risk: 0, verdict: "avoid" })), false);
  assert.equal(shouldAlert(scout({ opp: 99, risk: 0 })), true);
  assert.equal(esc(`<a href="x">&</a>`), `&lt;a href="x"&gt;&amp;&lt;/a&gt;`);
});
