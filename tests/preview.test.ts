// /api/preview: the "price above pool price" check must use the LIVE CoinGecko price, never the stored scout
// price or a number sent by the browser. Network is fully mocked. The mock is installed BEFORE anything imports
// @solana/web3.js, because web3.js keeps the fetch it finds at load time.
import { test } from "node:test";
import assert from "node:assert/strict";

const MINT = "So11111111111111111111111111111111111111112";
let cgCalls = 0, livePrice = "0.0010", baseId = `solana_${MINT}`, cgStatus = 200;
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("/pools/multi/")) {
    cgCalls++;
    if (cgStatus !== 200) return new Response("nope", { status: cgStatus });
    return Response.json({ data: [{ attributes: { base_token_price_usd: livePrice, quote_token_price_usd: "150" },
      relationships: { base_token: { data: { id: baseId } }, quote_token: { data: { id: "solana_USDC" } } } }] });
  }
  if (url.includes("/quote")) // $10 buys 9,000 tokens => effective price $0.001111
    return Response.json({ inAmount: "10000000", outAmount: "9000000000", otherAmountThreshold: "8865000000", priceImpactPct: "0.004", routePlan: [{ swapInfo: { label: "Raydium" } }] });
  if (init?.method === "POST" && String(init.body).includes("getAccountInfo"))
    return Response.json({ jsonrpc: "2.0", id: JSON.parse(init.body).id, result: { context: { slot: 1 }, value: {
      data: { program: "spl-token", parsed: { type: "mint", info: { decimals: 6 } }, space: 82 }, executable: false, lamports: 1, owner: "11111111111111111111111111111111", rentEpoch: 0 } } });
  throw new Error(`unexpected fetch in test: ${url}`);
}) as typeof fetch;
process.env.SOLANA_RPC_URL = "http://rpc.test";

const preview = async (q: string) => {
  const { GET } = await import("../app/api/preview/route");
  return (await GET(new Request(`http://x/api/preview?mint=${MINT}&usd=10&${q}`))).json();
};
const pools = ["58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2", "7XawhbbxtsRcQA8KTkHT9f9nc6d69UwqCDh6U5EEbEmX",
  "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj", "9wFFyRfZBsuAha4YcuxcXLKwMxJR43S7fPfQLusDBzvT"];

test("preview warns when the fill is >5% above the LIVE pool price, and caches the lookup", async () => {
  livePrice = "0.0010";
  const a = await preview(`pool=${pools[0]}`);
  assert.equal(a.refPriceUsd, 0.001);
  assert.match(a.warnings.join(), /11\.1% above the live CoinGecko pool price/);
  await preview(`pool=${pools[0]}`);
  assert.equal(cgCalls, 1, "second preview within 60s must use the cache");
});

test("preview: no warning when the fill matches the live price; browser-sent prices are ignored", async () => {
  livePrice = "0.00110";
  assert.deepEqual((await preview(`pool=${pools[1]}`)).warnings, []);
  const r = await preview(`ref=0.0000001`);
  assert.equal(r.refPriceUsd, null);
  assert.deepEqual(r.warnings, []);
});

test("preview still works, and says the check was skipped, when the price can't be trusted or fetched", async () => {
  baseId = "solana_SOMETHING_ELSE";
  assert.match((await preview(`pool=${pools[2]}`)).warnings.join(), /unavailable for this pool/);
  cgStatus = 401;
  assert.match((await preview(`pool=${pools[3]}`)).warnings.join(), /Couldn't reach CoinGecko/);
  assert.match((await preview(`pool=not-a-key`)).warnings.join(), /Invalid pool address/);
});
