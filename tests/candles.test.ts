import { test } from "node:test";
import assert from "node:assert/strict";
import { candlesAfter, candlesBefore, type Candle } from "../lib/game";
import { candlesAround } from "../lib/gameagent";

const T = 1796648400 + 1800;                       // T sits half-way through an hour
const hourly = (from: number, n: number): Candle[] => Array.from({ length: n }, (_, i) => [from + i * 3600, 1, 1, 1, 1, 1] as Candle);

test("hourly candles: the one still open at T stays out of the puzzle", () => {
  const c = hourly(T - 1800 - 30 * 3600, 60);
  const before = candlesBefore(c, T, 24, 3600);
  assert.ok(before.length >= 23);
  assert.ok(before.every(k => k[0] + 3600 <= T));
  const after = candlesAfter(c, T, 24, 3600);
  assert.equal(after[0][0], T - 1800, "after starts with the hour containing T");
});

test("candlesAround falls back to hourly when 15-minute data doesn't reach T", async () => {
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    const u = String(url); calls.push(u);
    // 15m: only recent candles (as if before_timestamp were ignored); hourly: covers T.
    const list = u.includes("/ohlcv/minute") ? Array.from({ length: 10 }, (_, i) => [T + 5 * 86400 + i * 900, 1, 1, 1, 1, 1]) : hourly(T - 48 * 3600, 100);
    return new Response(JSON.stringify({ data: { attributes: { ohlcv_list: list } } }), { status: 200 });
  }) as typeof fetch;
  try {
    const r = await candlesAround("POOL", T, T + 86400, 200);
    assert.equal(r.sec, 3600);
    assert.equal(calls.length, 2);
    assert.match(calls[0], /ohlcv\/minute\?aggregate=15.*before_timestamp=/);
    assert.match(calls[1], /ohlcv\/hour/);
  } finally { globalThis.fetch = real; }
});

test("candlesAround keeps 15-minute candles when they reach back to T", async () => {
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = (async () => { n++; return new Response(JSON.stringify({ data: { attributes: { ohlcv_list: Array.from({ length: 200 }, (_, i) => [T - 86400 + i * 900, 1, 1, 1, 1, 1]) } } }), { status: 200 }); }) as typeof fetch;
  try { assert.equal((await candlesAround("POOL", T, T + 86400, 200)).sec, 900); assert.equal(n, 1); } finally { globalThis.fetch = real; }
});
