"use client";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { tradeCapUsd } from "@/lib/limits";

interface Preview { outAmountUi: number; minOutUi: number; priceImpactPct: number; route: string[]; effectivePriceUsd: number; warnings: string[]; slippageBps: number; refPriceUsd?: number | null }

// `pool`: the scouted pool address. The server fetches its live CoinGecko price at preview time for the price sanity check.
export default function SwapPanel({ mint, symbol, pool, liquidityUsd }: { mint: string; symbol: string; pool?: string; liquidityUsd?: number | null }) {
  const cap = tradeCapUsd(liquidityUsd);
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();
  const [usd, setUsd] = useState(10);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function doPreview() {
    setBusy(true); setStatus(""); setPreview(null);
    const r = await fetch(`/api/preview?mint=${encodeURIComponent(mint)}&usd=${usd}${pool ? `&pool=${encodeURIComponent(pool)}` : ""}`);
    const j = await r.json();
    if (j.error) setStatus(j.error); else setPreview(j);
    setBusy(false);
  }

  async function doSwap() {
    if (!publicKey) return;
    if (!signTransaction) { setStatus("This wallet can't sign transactions here — try Phantom, Solflare or Backpack."); return; }
    setBusy(true); setStatus("Building and simulating transaction…");
    try {
      // Server builds the tx, checks it has one signer + an explicit compute-unit limit, and simulates it on our RPC.
      // If any of that fails we show the reason and never open the wallet.
      const r = await fetch("/api/swap", { method: "POST", body: JSON.stringify({ mint, usd, wallet: publicKey.toBase58() }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      const tx = VersionedTransaction.deserialize(Buffer.from(j.swapTransaction, "base64"));
      setStatus("Simulation passed ✓ — approve in your wallet…");
      const signed = await signTransaction(tx);           // wallet only signs; we submit
      setStatus("Submitting…");
      const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
      setStatus(`Sent: ${sig.slice(0, 8)}… — confirming`);
      const res = await connection.confirmTransaction({ signature: sig, blockhash: tx.message.recentBlockhash, lastValidBlockHeight: j.lastValidBlockHeight }, "confirmed");
      if (res.value.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(res.value.err)} — https://solscan.io/tx/${sig}`);
      setStatus(`Confirmed ✓ https://solscan.io/tx/${sig}`);
    } catch (e: any) {
      const m = String(e?.message ?? "Swap failed");
      setStatus(/reject|cancel|declin/i.test(m) ? "Cancelled in wallet." : m);
    }
    setBusy(false);
  }

  return (
    <div className="swap">
      <label htmlFor={`usd-${mint}`} className="muted" style={{ fontSize: 12, display: "block", marginBottom: 6 }}>Spend (USDC, max ${cap})</label>
      <div className="swap-row">
        <div className="input-wrap">
          <span className="muted">$</span>
          <input id={`usd-${mint}`} className="num" type="number" min={1} max={cap} value={usd}
            onChange={e => { setUsd(Number(e.target.value)); setPreview(null); }} />
        </div>
        <button className="btn" disabled={busy} onClick={doPreview}>{busy && !preview ? "Quoting…" : "Preview"}</button>
      </div>
      {preview && (
        <div className="swap-out">
          <div className="big">≈ <b className="num">{preview.outAmountUi.toLocaleString(undefined, { maximumFractionDigits: 4 })}</b> {symbol}</div>
          <div className="muted">Min {preview.minOutUi.toLocaleString(undefined, { maximumFractionDigits: 4 })} at {preview.slippageBps / 100}% slippage</div>
          <div className="muted">Price impact <b className={`num ${preview.priceImpactPct > 1 ? "bad" : "good"}`}>{preview.priceImpactPct.toFixed(2)}%</b> · {preview.route.join(" → ") || "n/a"}</div>
          {preview.refPriceUsd ? <div className="muted">Your price <span className="num">${preview.effectivePriceUsd.toPrecision(4)}</span> vs live CoinGecko <span className="num">${preview.refPriceUsd.toPrecision(4)}</span></div> : null}
          {preview.warnings.map(w => <div key={w} className="warn">⚠ {w}</div>)}
          {publicKey
            ? <button className="btn primary" style={{ marginTop: 6, width: "100%" }} disabled={busy} onClick={doSwap}>Confirm in wallet</button>
            : <div className="muted" style={{ marginTop: 4 }}>Connect a wallet (top right) to buy.</div>}
        </div>
      )}
      {status && <div role="status" style={{ marginTop: 10, fontSize: 13, wordBreak: "break-all" }}>{status}</div>}
    </div>
  );
}
