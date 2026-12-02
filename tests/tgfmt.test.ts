// Telegram formatting: one way to write money, percentages and verdicts across every message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { usd, pct, verdict, lines, GAP, when } from "../lib/tgfmt";

test("money and percentages are written one way everywhere", () => {
  assert.deepEqual([950, 588_000, 11_300_000, 1_240_000_000, null].map(usd), ["$950", "$588K", "$11.3M", "$1.2B", "–"]);
  assert.deepEqual([12.04, -5.23, 0.04, -0.02, 150, null].map(pct), ["+12%", "-5.2%", "0%", "0%", "+150%", "–"]);
  assert.equal(pct(0.4), "+0.4%");
});

test("verdicts read as words, unknown ones are escaped", () => {
  assert.equal(verdict("small_allocation"), "Small allocation");
  assert.equal(verdict("<b>x</b>"), "&lt;b&gt;x&lt;/b&gt;");
  assert.equal(verdict(null), "");
});

test("lines() keeps single section breaks and drops empty or doubled ones", () => {
  assert.equal(lines(GAP, "a", null, false, "", GAP, GAP, "b", GAP), "a\n\nb");
  assert.equal(when("2026-11-24T06:55:00.000Z"), "24 Nov, 06:55 UTC");
});
