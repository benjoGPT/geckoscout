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
export const tokenPools = (mint: string) => cg(`${n}/tokens/${mint}/pools`, INC);
export const poolOhlcv = (pool: string, tf: "minute" | "hour" | "day" = "hour", aggregate = 1, limit = 168) =>
  cg(`${n}/pools/${pool}/ohlcv/${tf}`, { aggregate, limit, currency: "usd", token: "base" });
// Batch pool lookup (max 30 addresses per call): current price + liquidity for many pools at once.
export const poolsMulti = (addrs: string[]) => cg(`${n}/pools/multi/${addrs.join(",")}`);
// SOL price history for benchmarking. Hourly granularity for 2-90 days.
export const solMarketChart = (days: number) =>
  cg(`/coins/solana/market_chart`, { vs_currency: "usd", days: Math.min(Math.max(days, 2), 90) });
export const poolTrades = (pool: string) => cg(`${n}/pools/${pool}/trades`);
// Analyst+ : top holders / holders chart — verify availability on your key.
export const topHolders = (mint: string) => cg(`${n}/tokens/${mint}/top_holders`, { holders: 20 });
