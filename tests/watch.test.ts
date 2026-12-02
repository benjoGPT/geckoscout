// Telegram /watch: when a watched token produces a message, and that it doesn't repeat itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateWatch, WATCH } from "../lib/watch";
import { gateReason } from "../lib/gate";
import type { Watch } from "../lib/types";
import { scout, T0, HOUR, iso } from "./fixtures";

const base = scout({ mint: "AAA", price: 1, liq: 100_000 }).pool;
const pool = (price: number, liq = 100_000) => ({ ...base, priceUsd: price, liquidityUsd: liq });
const w0: Watch = {
  chatId: "42", tokenAddress: "AAA", poolAddress: base.poolAddress, symbol: "A<b>", createdAt: iso(T0),
  basePriceUsd: 1, baseLiquidityUsd: 100_000, lastPriceUsd: 1, lastStatus: "holding",
};
const at = (h: number) => new Date(T0 + h * HOUR);

test("quiet when nothing material changed, and when live data is missing", () => {
  assert.equal(evaluateWatch(w0, pool(1.1), at(1)).message, null);
  const r = evaluateWatch(w0, null, at(1));
  assert.equal(r.message, null);
  assert.equal(r.next.lastCheckedAt, at(1).toISOString());
});

test("liquidity draining is reported once, with the status moving to weakening", () => {
  const r = evaluateWatch(w0, pool(1, 70_000), at(1));
  assert.match(r.message!, /is weakening <i>\(was holding up\)/);
  assert.match(r.message!, /A&lt;b&gt;/, "symbol is HTML-escaped");
  assert.equal(r.next.lastStatus, "weakening");
  assert.equal(evaluateWatch(r.next, pool(1, 70_000), at(2)).message, null, "same state next hour stays quiet");
});

test("breaking skips the cooldown; recovering waits for it", () => {
  const weak = evaluateWatch(w0, pool(1, 70_000), at(1)).next;
  const broke = evaluateWatch(weak, pool(1, 40_000), at(2));
  assert.match(broke.message!, /has broken/);
  assert.equal(evaluateWatch(broke.next, pool(1, 100_000), at(3)).message, null, "inside cooldown");
  const back = evaluateWatch(broke.next, pool(1, 100_000), at(2 + WATCH.cooldownH));
  assert.match(back.message!, /is holding up again <i>\(was broken\)/);
});

test("price moves are measured from the last message, so they don't repeat", () => {
  const up = evaluateWatch(w0, pool(1.3), at(1));
  assert.match(up.message!, /up 30% since your last update/);
  assert.equal(up.next.lastPriceUsd, 1.3);
  assert.equal(evaluateWatch(up.next, pool(1.35), at(2)).message, null);
  assert.match(evaluateWatch(up.next, pool(1.0), at(3)).message!, /down 23%/);
});

test("gate failures group into short reasons", () => {
  assert.equal(gateReason("Liquidity $80K is under $100K"), "Liquidity under $100K");
  assert.equal(gateReason("Top 10 wallets hold 50% (limit 35%)"), "Holders too concentrated");
  assert.equal(gateReason("something new"), "something new");
});

test("watch commands round-trip through the file store", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-"));
  process.env.WATCHES_FILE = join(dir, "w.json");
  process.env.PICKS_FILE = join(dir, "p.json");
  const { store } = await import("../lib/store");
  const db = store();
  await db.saveWatches([w0, { ...w0, tokenAddress: "BBB", symbol: "B" }, { ...w0, chatId: "7" }]);
  assert.equal((await db.listWatches("42")).length, 2);
  assert.equal(await db.deleteWatches("42", ["AAA"]), 1);
  assert.deepEqual((await db.listWatches("42")).map(w => w.symbol), ["B"]);
  assert.equal(await db.deleteWatches("42"), 1);
  assert.equal((await db.listWatches()).length, 1, "other chats untouched");
});
