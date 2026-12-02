// Deeper checks for the top candidates of a scout run: recent trades (order flow), holder growth,
// top holders, 7-day price range and liquidity across all pools. Each part is optional: if an
// endpoint isn't available on the API plan, or fails, that part is null and the rest still works.
import { cg, poolOhlcv, poolTrades, tokenPools, topHolders } from "./coingecko";
import type { DeepData, FlowStats, PriceRange, Scout, Trade } from "./types";

const num = (x: unknown) => { const v = Number(x); return x != null && Number.isFinite(v) ? v : null; };

/** CoinGecko pool trades -> our Trade list (newest first). `kind` is from the base token's side. */
export function parseTrades(res: any): Trade[] {
  const out: Trade[] = [];
  for (const t of res?.data ?? []) {
    const a = t?.attributes ?? {};
    const side = a.kind === "buy" || a.kind === "sell" ? a.kind : null;
    const usd = num(a.volume_in_usd), at = Date.parse(a.block_timestamp);
    if (!side || usd == null || !Number.isFinite(at)) continue;
    out.push({
      at, side, usd, wallet: typeof a.tx_from_address === "string" ? a.tx_from_address : "",
      priceUsd: num(side === "buy" ? a.price_to_in_usd : a.price_from_in_usd), tx: typeof a.tx_hash === "string" ? a.tx_hash : "",
    });
  }
  return out.sort((x, y) => y.at - x.at);
}

/** Pure: order-flow stats from recent trades. */
export function flowStats(trades: Trade[], liquidityUsd: number, now = Date.now()): FlowStats | null {
  if (!trades.length) return null;
  const hourAgo = now - 3.6e6, big = Math.max(2000, 0.01 * liquidityUsd);
  let buyUsd = 0, sellUsd = 0, buyUsd1h = 0, sellUsd1h = 0, bigSells1h = 0, bigSellUsd1h = 0;
  const byWallet = new Map<string, { usd: number; buys: number; sells: number }>();
  for (const t of trades) {
    if (t.side === "buy") buyUsd += t.usd; else sellUsd += t.usd;
    if (t.at >= hourAgo) {
      if (t.side === "buy") buyUsd1h += t.usd; else sellUsd1h += t.usd;
      if (t.side === "sell" && t.usd >= big) { bigSells1h++; bigSellUsd1h += t.usd; }
    }
    if (t.wallet) {
      const w = byWallet.get(t.wallet) ?? { usd: 0, buys: 0, sells: 0 };
      w.usd += t.usd; if (t.side === "buy") w.buys++; else w.sells++;
      byWallet.set(t.wallet, w);
    }
  }
  const total = buyUsd + sellUsd;
  const top5 = [...byWallet.values()].sort((a, b) => b.usd - a.usd).slice(0, 5).reduce((a, w) => a + w.usd, 0);
  const times = trades.map(t => t.at);
  return {
    trades: trades.length, windowMin: Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / 60000)),
    buyUsd, sellUsd, buyUsd1h, sellUsd1h, bigSells1h, bigSellUsd1h,
    topWalletsVolPct: total > 0 ? (top5 / total) * 100 : 0,
    roundTripWallets: [...byWallet.values()].filter(w => w.buys >= 2 && w.sells >= 2).length,
    wallets: byWallet.size,
  };
}

/** Holder count series -> % change first to last. Accepts the API's [[time, count], ...] list. */
export function holderGrowth(res: any): number | null {
  const a = res?.data?.attributes ?? {};
  const list: unknown = a.token_holders_list ?? a.holders_list ?? Object.values(a).find(Array.isArray);
  if (!Array.isArray(list) || list.length < 2) return null;
  const pts = list.map(p => (Array.isArray(p) ? [Date.parse(String(p[0])) || Number(p[0]), Number(p[1])] : [NaN, NaN]))
    .filter(([t, c]) => Number.isFinite(t) && c > 0).sort((x, y) => x[0] - y[0]);
  if (pts.length < 2) return null;
  return (pts[pts.length - 1][1] / pts[0][1] - 1) * 100;
}

/** Top 10 holders' share, skipping wallets the API labels (pools, programs, exchanges). */
export function insiderTop10(res: any): number | null {
  const list = res?.data?.attributes?.holders;
  if (!Array.isArray(list) || !list.length) return null;
  const rows = list.map((h: any) => ({ pct: num(h?.percentage), label: typeof h?.label === "string" && h.label.trim() ? h.label : null }))
    .filter((h: { pct: number | null }) => h.pct != null) as { pct: number; label: string | null }[];
  if (!rows.length) return null;
  return rows.filter(h => !h.label).slice(0, 10).reduce((a, h) => a + h.pct, 0);
}

/** Pure: position in the 7-day range from hourly candles [ts, o, h, l, c, v]. */
export function priceRange(candles: number[][], price: number): PriceRange | null {
  const ok = candles.filter(k => Array.isArray(k) && k.length >= 5 && k[2] > 0 && k[3] > 0);
  if (ok.length < 12 || !(price > 0)) return null;
  const high7d = Math.max(...ok.map(k => k[2]), price), low7d = Math.min(...ok.map(k => k[3]), price);
  return { high7d, low7d, fromHighPct: (price / high7d - 1) * 100, run7dPct: (price / low7d - 1) * 100 };
}

const settle = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

export async function deepDive(s: Scout): Promise<DeepData> {
  const { tokenAddress: mint, poolAddress: pool, liquidityUsd, priceUsd } = s.pool;
  const [trades, holders, top, ohlcv, pools] = await Promise.all([
    settle(poolTrades(pool)),
    settle(cg(`/onchain/networks/solana/tokens/${mint}/holders_chart`, { days: 7 })),
    settle(topHolders(mint)),
    settle(poolOhlcv(pool, "hour", 1, 168)),
    settle(tokenPools(mint)),
  ]);
  const poolList: any[] = (pools as any)?.data ?? [];
  const totalLiq = poolList.reduce((a, p) => a + (num(p?.attributes?.reserve_in_usd) ?? 0), 0);
  return {
    flow: trades ? flowStats(parseTrades(trades), liquidityUsd) : null,
    holderGrowth7dPct: holders ? holderGrowth(holders) : null,
    insiderTop10Pct: top ? insiderTop10(top) : null,
    range: ohlcv ? priceRange((ohlcv as any).data?.attributes?.ohlcv_list ?? [], priceUsd) : null,
    totalLiquidityUsd: poolList.length ? totalLiq : null,
    pools: poolList.length || null,
  };
}

/** Pure: fold deep data into a scout's flags, highlights and scores. */
export function applyDeep(s: Scout, d: DeepData): Scout {
  const flags = [...s.flags], highlights = [...s.highlights];
  let opp = s.opportunity, risk = s.risk;
  const f = d.flow;
  if (f) {
    if (f.bigSells1h >= 3) { flags.push(`${f.bigSells1h} large sells in the last hour ($${Math.round(f.bigSellUsd1h / 1000)}k)`); risk += 3; }
    if (f.topWalletsVolPct >= 50 && f.wallets >= 5) { flags.push(`5 wallets made ${Math.round(f.topWalletsVolPct)}% of recent volume`); risk += 3; }
    if (f.roundTripWallets >= 5) { flags.push(`${f.roundTripWallets} wallets both bought and sold repeatedly (possible wash trading)`); risk += 3; }
    const tot1h = f.buyUsd1h + f.sellUsd1h;
    if (tot1h > 0 && f.buyUsd1h / tot1h >= 0.6 && f.bigSells1h === 0) highlights.push(`Buyers took ${Math.round((f.buyUsd1h / tot1h) * 100)}% of last-hour volume`);
  }
  if (d.holderGrowth7dPct != null) {
    if (d.holderGrowth7dPct <= -5) { flags.push(`Holder count down ${Math.abs(Math.round(d.holderGrowth7dPct))}% in 7 days`); risk += 3; }
    else if (d.holderGrowth7dPct >= 10) { highlights.push(`Holders up ${Math.round(d.holderGrowth7dPct)}% in 7 days`); opp += 5; }
  }
  if (d.insiderTop10Pct != null && d.insiderTop10Pct > 40) { flags.push(`Top 10 non-pool wallets hold ${Math.round(d.insiderTop10Pct)}%`); risk += 3; }
  if (d.range) {
    if (d.range.run7dPct > 300 && d.range.fromHighPct > -10) { flags.push(`Up ${Math.round(d.range.run7dPct)}% in 7 days and near the high: late entry`); risk += 3; }
    else if (d.range.fromHighPct <= -30 && d.range.fromHighPct >= -60) highlights.push(`${Math.abs(Math.round(d.range.fromHighPct))}% below its 7-day high`);
  }
  const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));
  return { ...s, deep: d, flags, highlights, opportunity: clamp(opp), risk: clamp(risk) };
}
