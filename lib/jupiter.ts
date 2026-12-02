// Jupiter Swap API v1 helpers (server-side). Free tier: https://lite-api.jup.ag ; keyed: https://api.jup.ag + x-api-key.
import { Connection, PublicKey } from "@solana/web3.js";

const BASE = process.env.JUPITER_BASE_URL ?? "https://lite-api.jup.ag/swap/v1";
const HEADERS: Record<string, string> = { "content-type": "application/json", ...(process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {}) };

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const MAX_USD_PER_TRADE = 25;          // hard cap: this is a scouting tool, not a degen terminal
export const MAX_PRICE_IMPACT_PCT = 3;        // refuse to build txs above this
const DEFAULT_SLIPPAGE_BPS = 150;

const rpc = () => new Connection(process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com", "confirmed");

export async function mintDecimals(mint: string): Promise<number> {
  const acc = await rpc().getParsedAccountInfo(new PublicKey(mint));
  const d = (acc.value?.data as any)?.parsed?.info?.decimals;
  if (typeof d !== "number") throw new Error("Could not read mint decimals");
  return d;
}

export interface SwapPreview {
  mint: string; inUsd: number; inAmountUsdc: string; outAmount: string; outAmountUi: number; decimals: number;
  priceImpactPct: number; slippageBps: number; minOutUi: number;
  route: string[]; effectivePriceUsd: number; warnings: string[];
  quote: unknown;      // raw quote, echoed back to /api/swap
}

/** Quote buying `usd` worth of `mint` with USDC. */
export async function previewBuy(mint: string, usd: number, referencePriceUsd?: number, slippageBps = DEFAULT_SLIPPAGE_BPS): Promise<SwapPreview> {
  if (!(usd > 0) || usd > MAX_USD_PER_TRADE) throw new Error(`Amount must be between $0 and $${MAX_USD_PER_TRADE}`);
  const amount = Math.round(usd * 1e6); // USDC has 6 decimals
  const url = new URL(`${BASE}/quote`);
  url.search = new URLSearchParams({ inputMint: USDC_MINT, outputMint: mint, amount: String(amount), slippageBps: String(slippageBps), restrictIntermediateTokens: "true" }).toString();
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`Jupiter quote ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const q: any = await res.json();
  const decimals = await mintDecimals(mint);
  const outUi = Number(q.outAmount) / 10 ** decimals;
  const impact = Math.abs(Number(q.priceImpactPct ?? 0)) * 100; // Jupiter returns a fraction string
  const eff = outUi > 0 ? usd / outUi : 0;
  const warnings: string[] = [];
  if (impact > 1) warnings.push(`Price impact ${impact.toFixed(2)}% — thin liquidity`);
  if (referencePriceUsd && eff > referencePriceUsd * 1.05) warnings.push(`Effective price ${((eff / referencePriceUsd - 1) * 100).toFixed(1)}% above CoinGecko pool price`);
  return {
    mint, inUsd: usd, inAmountUsdc: q.inAmount, outAmount: q.outAmount, outAmountUi: outUi, decimals,
    priceImpactPct: impact, slippageBps, minOutUi: Number(q.otherAmountThreshold) / 10 ** decimals,
    route: (q.routePlan ?? []).map((r: any) => r.swapInfo?.label).filter(Boolean),
    effectivePriceUsd: eff, warnings, quote: q,
  };
}

/** Build an unsigned swap transaction (base64) for the user's wallet to sign. Re-quotes server-side so a tampered client quote can't be used. */
export async function buildSwapTx(mint: string, usd: number, userPublicKey: string, slippageBps = DEFAULT_SLIPPAGE_BPS) {
  new PublicKey(userPublicKey); // validates
  const preview = await previewBuy(mint, usd, undefined, slippageBps);
  if (preview.priceImpactPct > MAX_PRICE_IMPACT_PCT) throw new Error(`Price impact ${preview.priceImpactPct.toFixed(1)}% exceeds ${MAX_PRICE_IMPACT_PCT}% limit`);
  const res = await fetch(`${BASE}/swap`, {
    method: "POST", headers: HEADERS,
    body: JSON.stringify({ quoteResponse: preview.quote, userPublicKey, dynamicComputeUnitLimit: true, wrapAndUnwrapSol: true }),
  });
  if (!res.ok) throw new Error(`Jupiter swap ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const { swapTransaction, lastValidBlockHeight } = (await res.json()) as any;
  return { swapTransaction: swapTransaction as string, lastValidBlockHeight, preview };
}
