// Trade size limit, shared by the server (enforced) and the UI (shown). No imports: safe in client code.
// The cap scales with pool liquidity: 0.25% of liquidity, never below $25 and never above $250.
// The 3% price-impact block in lib/jupiter.ts still applies on top of this.
export const MIN_CAP_USD = 25;
export const MAX_CAP_USD = 250;
export const CAP_LIQ_SHARE = 0.0025;
export const tradeCapUsd = (liquidityUsd?: number | null) =>
  liquidityUsd && liquidityUsd > 0 ? Math.round(Math.min(MAX_CAP_USD, Math.max(MIN_CAP_USD, liquidityUsd * CAP_LIQ_SHARE))) : MIN_CAP_USD;
