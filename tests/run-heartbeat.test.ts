// Every scout run reports in (silently); crashes report loudly. These pin down what the messages say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatRunSummary, formatRunFailure, runKind } from "../lib/telegram";
import { scout, T0 } from "./fixtures";

const AT = new Date(T0 + 15 * 3.6e6 + 17 * 6e4); // 15:17 UTC
const GH = { GITHUB_EVENT_NAME: "schedule", GITHUB_RUN_ID: "42", GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://github.com" };

test("summary says the run happened, how it was triggered, and what it found", () => {
  const msg = formatRunSummary({ candidates: 23, reports: 8, added: 2, alerted: 1, picksTotal: 12, top: scout({ mint: "CLAUDIA", opp: 89, risk: 25 }) }, AT, GH);
  assert.match(msg, /Scout run done<\/b> · scheduled · 15:17 UTC/);
  assert.match(msg, /23 candidates → 8 reports → 2 new picks · 1 alert\b/);
  assert.match(msg, /CLAUDIA<\/b><\/a> · score 74 \(opp 89 \/ risk 25\)/);
  assert.match(msg, /href="https:\/\/github.com\/o\/r\/actions\/runs\/42">Run log/);
  assert.doesNotMatch(msg, /No new picks/);
});

test("a run with nothing new still reports, and explains why it's quiet", () => {
  const msg = formatRunSummary({ candidates: 20, reports: 8, added: 0, alerted: 0, picksTotal: 12, top: null }, AT, { GITHUB_EVENT_NAME: "workflow_dispatch" });
  assert.match(msg, /· manual ·/);
  assert.match(msg, /No new picks: the top tokens were already picked/);
  assert.doesNotMatch(msg, /Run log/); // no run id => no broken link
});

test("failure message escapes the error text and links the run", () => {
  const msg = formatRunFailure("track", new Error(`CoinGecko 401 <script>&`), AT, GH);
  assert.match(msg, /GeckoScout track run failed<\/b> · scheduled/);
  assert.match(msg, /<code>CoinGecko 401 &lt;script&gt;&amp;<\/code>/);
  assert.match(msg, /actions\/runs\/42">Open the run log/);
});

test("runKind distinguishes GitHub's timer from manual and local runs", () => {
  assert.equal(runKind({ GITHUB_EVENT_NAME: "schedule" }), "scheduled");
  assert.equal(runKind({ GITHUB_EVENT_NAME: "workflow_dispatch" }), "manual");
  assert.equal(runKind({}), "local");
});
