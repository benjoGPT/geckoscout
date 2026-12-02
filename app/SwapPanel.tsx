"use client";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";

interface Preview { outAmountUi: number; minOutUi: number; priceImpactPct: number; route: string[]; effectivePriceUsd: number; warnings: string[]; slippageBps: number; refPriceUsd?: number | null }

// `pool`: the scouted pool address. The server fetches its live CoinGecko price at preview time for the price sanity check.
export default function SwapPanel({ mint, symbol, pool }: { mint: string; symbol: string; pool?: string }) {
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

  const btn = { background: "#1f6feb", color: "#fff", border: 0, borderRadius: 8, padding: "6px 12px", cursor: "pointer" } as const;
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #223", fontSize: 13 }}>
      <label>Buy ${" "}
        <input type="number" min={1} max={25} value={usd} onChange={e => { setUsd(Number(e.target.value)); setPreview(null); }}
          style={{ width: 60, background: "#0b0f14", color: "inherit", border: "1px solid #334", borderRadius: 6, padding: 4 }} />
        {" "}of {symbol} with USDC (max $25)
      </label>{" "}
      <button style={btn} disabled={busy} onClick={doPreview}>Preview swap</button>
      {preview && (
        <div style={{ marginTop: 8, lineHeight: 1.6 }}>
          You receive ≈ <b>{preview.outAmountUi.toLocaleString(undefined, { maximumFractionDigits: 4 })} {symbol}</b> (min {preview.minOutUi.toLocaleString(undefined, { maximumFractionDigits: 4 })} at {preview.slippageBps / 100}% slippage)<br />
          Price impact <b style={{ color: preview.priceImpactPct > 1 ? "#f85149" : "#3fb950" }}>{preview.priceImpactPct.toFixed(2)}%</b> · Route {preview.route.join(" → ") || "n/a"}<br />
          {preview.refPriceUsd ? <>Your price ${preview.effectivePriceUsd.toPrecision(4)} vs live CoinGecko pool price ${preview.refPriceUsd.toPrecision(4)}<br /></> : null}
          {preview.warnings.map(w => <div key={w} style={{ color: "#d29922" }}>⚠ {w}</div>)}
          {publicKey
            ? <button style={{ ...btn, background: "#238636", marginTop: 6 }} disabled={busy} onClick={doSwap}>Confirm in wallet</button>
            : <i>Connect a wallet to execute.</i>}
        </div>
      )}
      {status && <div style={{ marginTop: 6, opacity: 0.85, wordBreak: "break-all" }}>{status}</div>}
    </div>
  );
}
