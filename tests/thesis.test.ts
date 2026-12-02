// The "is the call still holding up?" check on the token page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkThesis } from "../lib/thesis";
import { parseLinks } from "../lib/discovery";
import { scout } from "./fixtures";

const base = scout({ price: 1, liq: 100_000, mintRenounced: true });
const then = { pool: base.pool, info: base.info };
const live = (o: { price?: number; liq?: number; buyers?: number; sellers?: number; trades?: number } = {}) => ({
  ...base.pool, priceUsd: o.price ?? 1, liquidityUsd: o.liq ?? 100_000,
  txns1h: { buys: (o.trades ?? 0) / 2, sells: (o.trades ?? 0) / 2, buyers: o.buyers ?? 10, sellers: o.sellers ?? 10 },
});

test("unchanged token is holding", () => {
  const r = checkThesis(then, { pool: live(), info: base.info });
  assert.equal(r.status, "holding");
  assert.equal(r.priceChangePct, 0);
});

test("liquidity halving breaks the call; a quarter off weakens it", () => {
  assert.equal(checkThesis(then, { pool: live({ liq: 45_000 }), info: base.info }).status, "broken");
  assert.equal(checkThesis(then, { pool: live({ liq: 70_000 }), info: base.info }).status, "weakening");
});

test("price drops are graded", () => {
  assert.equal(checkThesis(then, { pool: live({ price: 0.65 }), info: base.info }).status, "weakening");
  assert.equal(checkThesis(then, { pool: live({ price: 0.3 }), info: base.info }).status, "broken");
});

test("hourly sell pressure only counts with real volume", () => {
  assert.equal(checkThesis(then, { pool: live({ buyers: 5, sellers: 20, trades: 40 }), info: base.info }).status, "weakening");
  assert.equal(checkThesis(then, { pool: live({ buyers: 1, sellers: 4, trades: 6 }), info: base.info }).status, "holding");
});

test("mint authority turning on breaks the call", () => {
  const r = checkThesis(then, { pool: live(), info: { ...base.info!, mintAuthorityRenounced: false } });
  assert.equal(r.status, "broken");
});

test("missing live data never reads as healthy", () => {
  assert.equal(checkThesis(then, { pool: null, info: null }).status, "weakening");
});

test("project links: only well-formed URLs and handles get through", () => {
  const l = parseLinks({
    websites: ["https://claudia.fun", "javascript:alert(1)", "not a url"], twitter_handle: "@claudia_sol",
    telegram_handle: "bad handle!", discord_url: "https://evil.example/discord", image_url: "https://assets.cg/x.png",
  });
  assert.deepEqual(l.websites, ["https://claudia.fun/"]);
  assert.equal(l.twitter, "claudia_sol");
  assert.equal(l.telegram, null);
  assert.equal(l.discord, null);
  assert.equal(l.image, "https://assets.cg/x.png");
});

import { pickBroken } from "../lib/thesis";
import { formatBrokenAlert } from "../lib/telegram";
import { pick } from "./fixtures";

test("tracker: a pick breaks on halved liquidity or -60% price, never when already dead", () => {
  assert.equal(pickBroken(pick({ entryLiquidityUsd: 100_000, perf: { liquidityUsd: 80_000, returnPct: -20 } })), null);
  assert.match(pickBroken(pick({ entryLiquidityUsd: 100_000, perf: { liquidityUsd: 45_000, returnPct: -10 } }))!, /Liquidity is down 55%/);
  assert.match(pickBroken(pick({ entryLiquidityUsd: 100_000, perf: { liquidityUsd: 90_000, returnPct: -65 } }))!, /Price is down 65%/);
  assert.equal(pickBroken(pick({ entryLiquidityUsd: 100_000, perf: { liquidityUsd: 10_000, returnPct: -95, status: "dead" } })), null);
  const msg = formatBrokenAlert(pick({ symbol: "<b>X</b>", entryLiquidityUsd: 100_000, perf: { liquidityUsd: 45_000, returnPct: -10 } }), "Liquidity is down 55% since the pick");
  assert.ok(msg.includes("&lt;b&gt;X&lt;/b&gt;"), "symbol is escaped");
});
