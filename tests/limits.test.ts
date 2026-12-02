import { test } from "node:test";
import assert from "node:assert/strict";
import { tradeCapUsd } from "../lib/limits";

test("trade cap scales with liquidity between $25 and $250", () => {
  assert.equal(tradeCapUsd(null), 25);
  assert.equal(tradeCapUsd(0), 25);
  assert.equal(tradeCapUsd(5_000), 25);
  assert.equal(tradeCapUsd(76_000), 190);
  assert.equal(tradeCapUsd(588_000), 250);
});
