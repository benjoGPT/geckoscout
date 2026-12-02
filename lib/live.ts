// Live market data for one scouted token, for the token page. Cached per server instance so page views
// (and the page's own refresh) cost at most ~1 pool call a minute and 1 token-info call every 10 minutes.
import { poolsMulti, tokenInfo, tokensMulti } from "./coingecko";
import { parseInfo, parseLinks, parsePool, type TokenLinks } from "./discovery";
import type { PoolSnapshot, TokenInfo } from "./types";
import { store } from "./store";
import { tradeCapUsd } from "./limits";

export interface LiveToken { at: string; pool: PoolSnapshot | null; info: TokenInfo | null; links: TokenLinks | null }

const POOL_TTL = 20_000, INFO_TTL = 10 * 60_000;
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

/** Live snapshot of one pool, cached briefly. Null unless the pool trades `mint` as its base token. */
export const livePool = (mint: string, pool: string) =>
  cached(poolCache, pool, POOL_TTL, async () => {
    const res: any = await poolsMulti([pool]);
    const snap = parsePool(res.data?.[0] ?? {}, "trending");
    return snap && snap.tokenAddress === mint ? snap : null;
  });

/** The pool GeckoScout scouted for this token (latest scout, else latest pick), or null if never scouted. */
export async function scoutedPool(mint: string): Promise<{ pool: string; storedLiquidityUsd: number | null } | null> {
  const db = store();
  const [found, picks] = await Promise.all([db.findScout(mint), db.picksForToken(mint)]);
  if (found) return { pool: found.scout.pool.poolAddress, storedLiquidityUsd: found.scout.pool.liquidityUsd };
  const p = picks.at(-1);
  return p ? { pool: p.poolAddress, storedLiquidityUsd: p.perf?.liquidityUsd ?? p.entryLiquidityUsd } : null;
}

/** Server-side trade cap for a token: from live liquidity, else the stored figure, else the $25 floor. */
export async function capForMint(mint: string): Promise<{ capUsd: number; liquidityUsd: number | null }> {
  const sp = await scoutedPool(mint).catch(() => null);
  if (!sp) return { capUsd: tradeCapUsd(null), liquidityUsd: null };
  const live = await livePool(mint, sp.pool);
  const liq = live?.liquidityUsd ?? sp.storedLiquidityUsd;
  return { capUsd: tradeCapUsd(liq), liquidityUsd: liq };
}

export async function liveToken(mint: string, pool: string): Promise<LiveToken> {
  const [p, i] = await Promise.all([
    livePool(mint, pool),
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

/** Live snapshots for many tokens at once (30 pools per API call), keyed by mint. Shares the 20s pool cache. */
export async function livePools(items: { mint: string; pool: string }[]): Promise<Map<string, PoolSnapshot | null>> {
  const out = new Map<string, PoolSnapshot | null>(), now = Date.now();
  const need = items.filter(it => {
    const h = poolCache.get(it.pool);
    if (h && now - h.at < POOL_TTL) { out.set(it.mint, h.v); return false; }
    return true;
  });
  for (let i = 0; i < need.length; i += 30) {
    const batch = need.slice(i, i + 30);
    try {
      const res: any = await poolsMulti(batch.map(b => b.pool));
      const snaps = ((res.data ?? []) as any[]).map(d => parsePool(d, "trending")).filter((x): x is PoolSnapshot => !!x);
      for (const b of batch) {
        const s = snaps.find(x => x.poolAddress === b.pool && x.tokenAddress === b.mint) ?? null;
        if (poolCache.size > 500) poolCache.clear();
        poolCache.set(b.pool, { at: now, v: s });
        out.set(b.mint, s);
      }
    } catch { for (const b of batch) out.set(b.mint, poolCache.get(b.pool)?.v ?? null); }
  }
  return out;
}
