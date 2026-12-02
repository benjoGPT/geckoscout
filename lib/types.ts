export interface PoolSnapshot {
  poolAddress: string;
  poolName: string;
  dex: string | null;
  tokenAddress: string;          // base token mint
  tokenSymbol: string;
  priceUsd: number;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number;
  volume: { h1: number; h6: number; h24: number };
  priceChangePct: { h1: number; h6: number; h24: number };
  txns24h: { buys: number; sells: number; buyers: number; sellers: number };
  txns1h: { buys: number; sells: number; buyers: number; sellers: number };
  createdAt: string | null;      // ISO
  ageHours: number | null;
  sources: Array<"trending" | "new" | "megafilter">;
}

export interface TokenInfo {
  gtScore: number | null;        // GeckoTerminal's own 0-100 score
  holderCount: number | null;
  top10Pct: number | null;       // % supply held by top 10 holders
  hasWebsite: boolean;
  hasTwitter: boolean;
  mintAuthorityRenounced: boolean | null; // null = unknown
  freezeAuthorityRenounced: boolean | null;
  description: string | null;
}

export interface ScoreBreakdown {
  liquidity: number; activity: number; momentum: number;
  distribution: number; legitimacy: number; age: number;
}

export interface ScoutReport {
  headline: string; summary: string;
  why_interesting: string[]; key_risks: string[];
  verdict: "avoid" | "watchlist" | "small_allocation"; verdict_reason: string;
  confidence: "low" | "medium" | "high"; model: string;
}

// ---------- Deeper per-token data (fetched for the top candidates only) ----------
export interface Trade { at: number; side: "buy" | "sell"; usd: number; wallet: string; priceUsd: number | null; tx: string }
export interface FlowStats {
  trades: number; windowMin: number;            // how many recent trades, and how many minutes they span
  buyUsd: number; sellUsd: number;              // over that window
  buyUsd1h: number; sellUsd1h: number;
  bigSells1h: number; bigSellUsd1h: number;     // sells >= max($2k, 1% of liquidity) in the last hour
  topWalletsVolPct: number;                     // share of volume from the 5 most active wallets
  roundTripWallets: number;                     // wallets that bought AND sold 2+ times (wash-trading tell)
  wallets: number;
}
export interface PriceRange { high7d: number; low7d: number; fromHighPct: number; run7dPct: number }
export interface DeepData {
  flow: FlowStats | null;
  holderGrowth7dPct: number | null;             // holder count change over ~7 days
  insiderTop10Pct: number | null;               // top 10 wallets excluding labelled pools/programs
  range: PriceRange | null;                     // where price sits in its 7-day range
  totalLiquidityUsd: number | null;             // across all of the token's pools
  pools: number | null;
}
export interface GateResult { pass: boolean; fails: string[]; checkedAt: string }

export interface Scout {
  pool: PoolSnapshot;
  info: TokenInfo | null;
  breakdown: ScoreBreakdown;
  opportunity: number;           // 0-100, higher = more interesting
  risk: number;                  // 0-100, higher = riskier
  flags: string[];               // human-readable risk flags
  highlights: string[];          // human-readable "why interesting"
  scoutedAt: string;
  report?: ScoutReport | null;
  entryPriceUsd?: number;        // price at scout time, for performance tracking
  deep?: DeepData | null;        // extra checks for the top candidates (absent on older scouts)
  gate?: GateResult | null;      // quality gate; only passing tokens are shown and alerted by default
}

// ---------- Pick tracking ----------
export interface PickPerf {
  updatedAt: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  returnPct: number | null;            // current return vs entry
  peakReturnPct: number | null;        // best mark-to-market since entry (hourly highs)
  maxDrawdownPct: number | null;       // worst mark-to-market since entry (hourly lows), <= 0
  checkpoints: { h1: number | null; h6: number | null; h24: number | null; h72: number | null; d7: number | null }; // % return at +1h/+6h/...
  solReturnPct: number | null;         // SOL return over the same window (benchmark)
  status: "active" | "dead" | "missing"; // dead = liquidity collapsed or -90%; missing = pool no longer returned
}

export interface Pick {
  id: string;                          // `${tokenAddress}:${pickedAt}`
  tokenAddress: string;
  poolAddress: string;
  symbol: string;
  pickedAt: string;                    // ISO
  entryPriceUsd: number;
  entryLiquidityUsd: number;
  entryFdvUsd: number | null;
  opportunity: number;
  risk: number;
  verdict: ScoutReport["verdict"] | null;
  headline: string | null;
  perf?: PickPerf;
  alertedAt?: string;                  // Telegram new-pick alert sent
  deadAlertedAt?: string;              // Telegram "looks dead" alert sent
  brokenAlertedAt?: string;            // Telegram "call is broken" alert sent
  gated?: boolean | null;              // passed the quality gate at pick time (undefined = picked before the gate existed)
}

export interface GroupStats { n: number; winRate: number | null; medianReturnPct: number | null; medianExcessVsSolPct: number | null; deadRate: number | null }
export interface PerfSummary {
  asOf: string;
  total: number; matured: number;       // matured = picks aged >= minAgeHours
  minAgeHours: number;
  overall: GroupStats & { meanReturnPct: number | null; bestPct: number | null; worstPct: number | null; avgPeakPct: number | null; avgDrawdownPct: number | null };
  byVerdict: Record<string, GroupStats>;
  byGate: Record<string, GroupStats>;
  byScore: Record<string, GroupStats>;  // "Strong" / "Fair" / "Weak" GeckoScout Score band at pick time   // "passed" / "screened" / "before" (picked before the gate existed)
  checkpointMedians: { h1: number | null; h6: number | null; h24: number | null; h72: number | null; d7: number | null };
}

// ---------- Telegram watchlist ----------
/** One chat watching one token. Baseline is the market at watch time; `last*` move on each alert so alerts don't repeat. */
export interface Watch {
  chatId: string;
  tokenAddress: string;
  poolAddress: string;
  symbol: string;
  createdAt: string;
  basePriceUsd: number;
  baseLiquidityUsd: number;
  lastPriceUsd: number;              // price when the chat was last told about a move
  lastStatus: "holding" | "weakening" | "broken";
  lastAlertAt?: string;
  lastCheckedAt?: string;
}
