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
}

export interface GroupStats { n: number; winRate: number | null; medianReturnPct: number | null; medianExcessVsSolPct: number | null; deadRate: number | null }
export interface PerfSummary {
  asOf: string;
  total: number; matured: number;       // matured = picks aged >= minAgeHours
  minAgeHours: number;
  overall: GroupStats & { meanReturnPct: number | null; bestPct: number | null; worstPct: number | null; avgPeakPct: number | null; avgDrawdownPct: number | null };
  byVerdict: Record<string, GroupStats>;
  checkpointMedians: { h1: number | null; h6: number | null; h24: number | null; h72: number | null; d7: number | null };
}
