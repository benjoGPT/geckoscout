import { newPools, trendingPools, topPools, tokenInfo } from "./coingecko";
import type { PoolSnapshot, TokenInfo } from "./types";

const num = (x: unknown, d = 0) => { const v = Number(x); return Number.isFinite(v) ? v : d; };
const numOrNull = (x: unknown) => { const v = Number(x); return x != null && Number.isFinite(v) ? v : null; };

// Majors / stables we never want to "discover".
const IGNORE_SYMBOLS = new Set(["SOL","WSOL","USDC","USDT","JUP","JTO","BONK","WIF","PYTH","RAY","ORCA","MSOL","JITOSOL","BSOL"]);

export function parsePool(p: any, source: PoolSnapshot["sources"][number]): PoolSnapshot | null {
  const a = p.attributes ?? {};
  const baseId: string | undefined = p.relationships?.base_token?.data?.id; // "solana_<mint>"
  if (!baseId) return null;
  const tokenAddress = baseId.replace(/^solana_/, "");
  const created = a.pool_created_at ?? null;
  const tx = (h: string) => ({
    buys: num(a.transactions?.[h]?.buys), sells: num(a.transactions?.[h]?.sells),
    buyers: num(a.transactions?.[h]?.buyers), sellers: num(a.transactions?.[h]?.sellers),
  });
  return {
    poolAddress: a.address,
    poolName: a.name ?? "",
    dex: p.relationships?.dex?.data?.id ?? null,
    tokenAddress,
    tokenSymbol: (a.name ?? "").split(" / ")[0] || "?",
    priceUsd: num(a.base_token_price_usd),
    fdvUsd: numOrNull(a.fdv_usd),
    marketCapUsd: numOrNull(a.market_cap_usd),
    liquidityUsd: num(a.reserve_in_usd),
    volume: { h1: num(a.volume_usd?.h1), h6: num(a.volume_usd?.h6), h24: num(a.volume_usd?.h24) },
    priceChangePct: { h1: num(a.price_change_percentage?.h1), h6: num(a.price_change_percentage?.h6), h24: num(a.price_change_percentage?.h24) },
    txns24h: tx("h24"), txns1h: tx("h1"),
    createdAt: created,
    ageHours: created ? (Date.now() - Date.parse(created)) / 3.6e6 : null,
    sources: [source],
  };
}

export interface DiscoveryFilter {
  minLiquidityUsd: number; minVolume24hUsd: number; maxFdvUsd: number; minAgeHours: number; minBuyers24h: number;
}
export const DEFAULT_FILTER: DiscoveryFilter = {
  minLiquidityUsd: 15_000, minVolume24hUsd: 25_000, maxFdvUsd: 50_000_000, minAgeHours: 1, minBuyers24h: 30,
};

export function passes(p: PoolSnapshot, f: DiscoveryFilter): boolean {
  if (IGNORE_SYMBOLS.has(p.tokenSymbol.toUpperCase())) return false;
  if (p.liquidityUsd < f.minLiquidityUsd || p.volume.h24 < f.minVolume24hUsd) return false;
  if (p.fdvUsd != null && p.fdvUsd > f.maxFdvUsd) return false;
  if (p.ageHours != null && p.ageHours < f.minAgeHours) return false;
  if (p.txns24h.buyers < f.minBuyers24h) return false;
  return true;
}

/** Pull candidate pools from several endpoints, dedupe by token (keep deepest-liquidity pool). */
export async function discover(filter: DiscoveryFilter = DEFAULT_FILTER): Promise<PoolSnapshot[]> {
  const [trend1h, trend24h, fresh1, fresh2, topVol] = await Promise.all([
    trendingPools("1h"), trendingPools("24h"), newPools(1), newPools(2), topPools(1),
  ]);
  const raw: PoolSnapshot[] = [];
  const add = (res: any, src: PoolSnapshot["sources"][number]) =>
    (res.data ?? []).forEach((p: any) => { const s = parsePool(p, src); if (s) raw.push(s); });
  add(trend1h, "trending"); add(trend24h, "trending"); add(fresh1, "new"); add(fresh2, "new"); add(topVol, "megafilter");

  const byToken = new Map<string, PoolSnapshot>();
  for (const p of raw) {
    const prev = byToken.get(p.tokenAddress);
    if (!prev) byToken.set(p.tokenAddress, p);
    else {
      const merged = new Set([...prev.sources, ...p.sources]);
      const best = p.liquidityUsd > prev.liquidityUsd ? p : prev;
      byToken.set(p.tokenAddress, { ...best, sources: [...merged] });
    }
  }
  return [...byToken.values()].filter(p => passes(p, filter));
}

/** Token-info attributes -> TokenInfo. Shared by the scout run and the live token page. */
export function parseInfo(a: any): TokenInfo {
  const dist = a.holders?.distribution_percentage ?? {};
  return {
    gtScore: numOrNull(a.gt_score),
    holderCount: numOrNull(a.holders?.count),
    top10Pct: numOrNull(dist.top_10),
    hasWebsite: Array.isArray(a.websites) && a.websites.length > 0,
    hasTwitter: !!a.twitter_handle,
    mintAuthorityRenounced: a.mint_authority === undefined ? null : a.mint_authority === null || a.mint_authority === "no_mint",
    freezeAuthorityRenounced: a.freeze_authority === undefined ? null : a.freeze_authority === null || a.freeze_authority === "no_freeze",
    description: a.description ?? null,
  };
}

export interface TokenLinks { websites: string[]; twitter: string | null; telegram: string | null; discord: string | null; image: string | null }

const httpsUrl = (u: unknown): string | null => {
  if (typeof u !== "string") return null;
  try { const x = new URL(u.trim()); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null; } catch { return null; }
};

/** Project links from token info. Everything here is project-supplied, so only well-formed URLs/handles pass. */
export function parseLinks(a: any): TokenLinks {
  const handle = (h: unknown, re: RegExp) => (typeof h === "string" && re.test(h.replace(/^@/, "")) ? h.replace(/^@/, "") : null);
  const discord = httpsUrl(a.discord_url);
  const image = httpsUrl(a.image_url);
  return {
    websites: (Array.isArray(a.websites) ? a.websites : []).map(httpsUrl).filter((u: string | null): u is string => !!u).slice(0, 2),
    twitter: handle(a.twitter_handle, /^[A-Za-z0-9_]{1,15}$/),
    telegram: handle(a.telegram_handle, /^[A-Za-z0-9_]{3,64}$/),
    discord: discord && /^https:\/\/(www\.)?(discord\.gg|discord\.com)\//.test(discord) ? discord : null,
    image: image && image.startsWith("https://") && !image.includes("missing") ? image : null,
  };
}

/** Per-token enrichment. Defensive parsing: field names verified against live response before demo. */
export async function enrich(mint: string): Promise<TokenInfo | null> {
  try { return parseInfo((await tokenInfo(mint)).data?.attributes ?? {}); }
  catch { return null; }
}
