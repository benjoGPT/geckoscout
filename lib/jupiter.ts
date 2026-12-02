// Jupiter Swap API v1 helpers (server-side). Free tier: https://lite-api.jup.ag ; keyed: https://api.jup.ag + x-api-key.
import { ComputeBudgetProgram, Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { MAX_CAP_USD, MIN_CAP_USD } from "./limits";

const BASE = process.env.JUPITER_BASE_URL ?? "https://lite-api.jup.ag/swap/v1";
const HEADERS: Record<string, string> = { "content-type": "application/json", ...(process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {}) };

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const MAX_USD_PER_TRADE = MIN_CAP_USD; // default cap when the pool's liquidity is unknown (see lib/limits.ts)
export const MAX_PRICE_IMPACT_PCT = 3;        // refuse to build txs above this
const DEFAULT_SLIPPAGE_BPS = 150;
const MAX_PRIORITY_FEE_LAMPORTS = Number(process.env.MAX_PRIORITY_FEE_LAMPORTS ?? 50_000); // 0.00005 SOL cap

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
  refPriceUsd?: number | null;     // live CoinGecko pool price the warning compared against (null = unavailable)
  quote: unknown;      // raw quote, echoed back to /api/swap
}

/** Quote buying `usd` worth of `mint` with USDC. */
export async function previewBuy(mint: string, usd: number, referencePriceUsd?: number, slippageBps = DEFAULT_SLIPPAGE_BPS, capUsd = MAX_USD_PER_TRADE): Promise<SwapPreview> {
  const cap = Math.min(MAX_CAP_USD, capUsd);
  if (!(usd > 0) || usd > cap) throw new Error(`Amount must be between $0 and $${cap} for this pool`);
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
  if (referencePriceUsd && eff > referencePriceUsd * 1.05) warnings.push(`Effective price ${((eff / referencePriceUsd - 1) * 100).toFixed(1)}% above the live CoinGecko pool price`);
  return {
    mint, inUsd: usd, inAmountUsdc: q.inAmount, outAmount: q.outAmount, outAmountUi: outUi, decimals,
    priceImpactPct: impact, slippageBps, minOutUi: Number(q.otherAmountThreshold) / 10 ** decimals,
    route: (q.routePlan ?? []).map((r: any) => r.swapInfo?.label).filter(Boolean),
    effectivePriceUsd: eff, warnings, refPriceUsd: referencePriceUsd ?? null, quote: q,
  };
}

/** Price impact (%) of buying `usd` of `mint` with USDC. Quote only: no transaction, no size cap. */
export async function quoteImpact(mint: string, usd: number): Promise<number | null> {
  const url = new URL(`${BASE}/quote`);
  url.search = new URLSearchParams({ inputMint: USDC_MINT, outputMint: mint, amount: String(Math.round(usd * 1e6)), slippageBps: String(DEFAULT_SLIPPAGE_BPS), restrictIntermediateTokens: "true" }).toString();
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) return null;
  const q: any = await res.json();
  const v = Math.abs(Number(q.priceImpactPct ?? NaN)) * 100;
  return Number.isFinite(v) ? v : null;
}

/** Build an unsigned swap transaction (base64) for the user's wallet to sign. Re-quotes server-side so a tampered client quote can't be used. */
export async function buildSwapTx(mint: string, usd: number, userPublicKey: string, slippageBps = DEFAULT_SLIPPAGE_BPS, capUsd = MAX_USD_PER_TRADE) {
  new PublicKey(userPublicKey); // validates
  const preview = await previewBuy(mint, usd, undefined, slippageBps, capUsd);
  if (preview.priceImpactPct > MAX_PRICE_IMPACT_PCT) throw new Error(`Price impact ${preview.priceImpactPct.toFixed(1)}% exceeds ${MAX_PRICE_IMPACT_PCT}% limit`);
  const res = await fetch(`${BASE}/swap`, {
    method: "POST", headers: HEADERS,
    body: JSON.stringify({
      quoteResponse: preview.quote, userPublicKey, wrapAndUnwrapSol: true,
      // Jupiter simulates and writes an explicit SetComputeUnitLimit (+margin) into the tx, plus a capped SetComputeUnitPrice.
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: MAX_PRIORITY_FEE_LAMPORTS, priorityLevel: "medium" } },
    }),
  });
  if (!res.ok) throw new Error(`Jupiter swap ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const { swapTransaction, lastValidBlockHeight } = (await res.json()) as any;
  const simulation = await checkSwapTx(swapTransaction, userPublicKey);
  return { swapTransaction: swapTransaction as string, lastValidBlockHeight: lastValidBlockHeight as number, preview, simulation };
}

/** Thrown when a tx fails our pre-sign checks; the UI shows it instead of opening the wallet. */
export class SimulationError extends Error {}

/**
 * Pre-sign checks (what Phantom recommends so it doesn't flag the dApp):
 *  - exactly one signer, and it is the user (fee payer)
 *  - an explicit compute-unit limit instruction
 *  - simulates cleanly on our RPC (sigVerify off, since it's unsigned)
 */
export async function checkSwapTx(base64: string, userPublicKey: string, conn: Pick<Connection, "simulateTransaction"> = rpc()) {
  const tx = VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
  const msg = tx.message;
  if (msg.header.numRequiredSignatures !== 1 || !msg.staticAccountKeys[0].equals(new PublicKey(userPublicKey)))
    throw new SimulationError("Transaction needs a signer other than your wallet — refusing to send it.");
  const cb = ComputeBudgetProgram.programId;
  const hasCuLimit = msg.compiledInstructions.some(ix => msg.staticAccountKeys[ix.programIdIndex]?.equals(cb) && ix.data[0] === 2);
  if (!hasCuLimit) throw new SimulationError("Transaction has no compute-unit limit — refusing to send it.");
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: false, commitment: "confirmed" });
  if (sim.value.err) throw new SimulationError(explainSimError(sim.value.err, sim.value.logs ?? []));
  return { unitsConsumed: sim.value.unitsConsumed ?? null };
}

function explainSimError(err: unknown, logs: string[]): string {
  const text = (JSON.stringify(err) + " " + logs.join(" ")).toLowerCase();
  const base = "Simulation failed, so the wallet was not opened: ";
  if (text.includes("accountnotfound") || text.includes("no record of a prior credit"))
    return base + "your wallet needs a little SOL (≈0.01) for network fees and a USDC balance.";
  if (text.includes("insufficient funds") || text.includes("insufficient lamports"))
    return base + "not enough USDC (or SOL for fees) in this wallet.";
  if (text.includes("0x1771") || text.includes("slippage"))
    return base + "the price moved beyond the slippage limit. Preview again and retry.";
  if (text.includes("blockhashnotfound"))
    return base + "the quote expired. Preview again and retry.";
  return base + JSON.stringify(err).slice(0, 160);
}
