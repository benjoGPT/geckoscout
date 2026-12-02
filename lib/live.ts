// Live market data for one scouted token, for the token page. Cached per server instance so page views
// (and the page's own refresh) cost at most ~1 pool call a minute and 1 token-info call every 10 minutes.
import { poolsMulti, tokenInfo, tokensMulti } from "./coingecko";
import { parseInfo, parseLinks, parsePool, type TokenLinks } from "./discovery";
import type { PoolSnapshot, TokenInfo } from "./types";

export interface LiveToken { at: string; pool: PoolSnapshot | null; info: TokenInfo | null; links: TokenLinks | null }

const POOL_TTL = 60_000, INFO_TTL = 10 * 60_000;
const poolCache = new Map<string, { at: number; v: PoolSnapshot | null }>();
const infoCache = new Map<string, { at: number; v: { info: TokenInfo; links: TokenLinks } | null }>();

async function cached<T>(m: Map<string, { at: number; v: T }>, key: string, ttl: number, get: () => Promise<T>): Promise<T> {
  const hit = m.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  try {
    const v = await get();
    if (m.size > 500) m.clear();
    m.set(key, { at: Date.now(), v });
    return v;
  } catch {
    return hit?.v ?? (null as T); // serve stale on error rather than nothing
  }
}

export async function liveToken(mint: string, pool: string): Promise<LiveToken> {
  const [p, i] = await Promise.all([
    cached(poolCache, pool, POOL_TTL, async () => {
      const res: any = await poolsMulti([pool]);
      const snap = parsePool(res.data?.[0] ?? {}, "trending");
      return snap && snap.tokenAddress === mint ? snap : null; // pool must trade this mint as its base token
    }),
    cached(infoCache, mint, INFO_TTL, async () => {
      const a = (await tokenInfo(mint)).data?.attributes;
      return a ? { info: parseInfo(a), links: parseLinks(a) } : null;
    }),
  ]);
  return { at: new Date().toISOString(), pool: p, info: i?.info ?? null, links: i?.links ?? null };
}

// Token logos for lists. One CoinGecko call per 30 uncached tokens; each logo is kept for 6 hours.
const ICON_TTL = 6 * 3.6e6;
const iconCache = new Map<string, { at: number; url: string | null }>();
export async function tokenImages(mints: string[]): Promise<Record<string, string | null>> {
  const now = Date.now(), uniq = [...new Set(mints)];
  const missing = uniq.filter(m => { const h = iconCache.get(m); return !h || now - h.at > ICON_TTL; });
  for (let i = 0; i < missing.length; i += 30) {
    const batch = missing.slice(i, i + 30);
    try {
      const res: any = await tokensMulti(batch);
      const got = new Map<string, string | null>();
      for (const t of res.data ?? []) { const a = t.attributes ?? {}; if (a.address) got.set(a.address, parseLinks({ image_url: a.image_url }).image); }
      for (const m of batch) iconCache.set(m, { at: now, url: got.get(m) ?? null });
    } catch { /* leave uncached; the UI falls back to a letter */ }
  }
  if (iconCache.size > 2000) iconCache.clear();
  return Object.fromEntries(uniq.map(m => [m, iconCache.get(m)?.url ?? null]));
}
