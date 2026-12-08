// Thin CoinGecko / GeckoTerminal (onchain) client. Rate-limit aware, retries 429/5xx.
const BASE = process.env.COINGECKO_BASE_URL ?? "https://pro-api.coingecko.com/api/v3";
const KEY = process.env.COINGECKO_API_KEY ?? "";
const NETWORK = "solana";

// Pro/Analyst keys use x-cg-pro-api-key. Demo keys would use x-cg-demo-api-key + api.coingecko.com.
const headerName = BASE.includes("pro-api") ? "x-cg-pro-api-key" : "x-cg-demo-api-key";

export async function cg<T = any>(path: string, params: Record<string, string | number> = {}, attempt = 0): Promise<T> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: { accept: "application/json", [headerName]: KEY } });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise(r => setTimeout(r, 1000 * 2 ** attempt));
    return cg<T>(path, params, attempt + 1);
  }
  if (!res.ok) throw new Error(`CoinGecko ${res.status} ${path}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}

const n = `/onchain/networks/${NETWORK}`;
const INC = { include: "base_token,quote_token,dex" };

export const trendingPools = (duration: "5m" | "1h" | "6h" | "24h" = "1h", page = 1) =>
  cg(`${n}/trending_pools`, { ...INC, duration, page });
export const newPools = (page = 1) => cg(`${n}/new_pools`, { ...INC, page });
export const topPools = (page = 1, sort = "h24_volume_usd_desc") => cg(`${n}/pools`, { ...INC, page, sort });
export const tokenInfo = (mint: string) => cg(`${n}/tokens/${mint}/info`);
// Up to 30 tokens per call: name, symbol, image_url, etc.
export const tokensMulti = (mints: string[]) => cg(`${n}/tokens/multi/${mints.join(",")}`);
export const tokenPools = (mint: string) => cg(`${n}/tokens/${mint}/pools`, INC);
// `before` (unix seconds) returns only candles before that moment: how the game cuts a chart off at T.
export const poolOhlcv = (pool: string, tf: "minute" | "hour" | "day" = "hour", aggregate = 1, limit = 168, before?: number) =>
  cg(`${n}/pools/${pool}/ohlcv/${tf}`, { aggregate, limit, currency: "usd", token: "base", ...(before ? { before_timestamp: Math.floor(before) } : {}) });
// Batch pool lookup (max 30 addresses per call): current price + liquidity for many pools at once.
export const poolsMulti = (addrs: string[]) => cg(`${n}/pools/multi/${addrs.join(",")}`);
// SOL price history for benchmarking. Hourly granularity for 2-90 days.
export const solMarketChart = (days: number) =>
  cg(`/coins/solana/market_chart`, { vs_currency: "usd", days: Math.min(Math.max(days, 2), 90) });
export const poolTrades = (pool: string) => cg(`${n}/pools/${pool}/trades`);
// Analyst+ : top holders / holders chart — verify availability on your key.
export const topHolders = (mint: string) => cg(`${n}/tokens/${mint}/top_holders`, { holders: 20 });

// Live USD price of `mint` in `pool`, for the swap preview's sanity check. Cached 60s per pool so the public
// preview button can't burn API credits; at most one retry so a slow API doesn't stall the preview.
const livePriceCache = new Map<string, { at: number; price: number | null }>();
export async function livePoolPrice(pool: string, mint: string): Promise<number | null> {
  const hit = livePriceCache.get(pool);
  if (hit && Date.now() - hit.at < 60_000) return hit.price;
  const res: any = await cg(`${n}/pools/multi/${pool}`, {}, 3);
  const d = res.data?.[0], a = d?.attributes ?? {}, rel = d?.relationships ?? {};
  // Make sure the pool actually trades this mint, and pick the matching side's price.
  const id = `${NETWORK}_${mint}`;
  const raw = rel.base_token?.data?.id === id ? a.base_token_price_usd : rel.quote_token?.data?.id === id ? a.quote_token_price_usd : null;
  const price = raw != null && Number(raw) > 0 ? Number(raw) : null;
  if (livePriceCache.size > 500) livePriceCache.clear();
  livePriceCache.set(pool, { at: Date.now(), price });
  return price;
}
