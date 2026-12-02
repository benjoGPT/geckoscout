"use client";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";

interface Preview { outAmountUi: number; minOutUi: number; priceImpactPct: number; route: string[]; effectivePriceUsd: number; warnings: string[]; slippageBps: number }

export default function SwapPanel({ mint, symbol, refPrice }: { mint: string; symbol: string; refPrice?: number }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [usd, setUsd] = useState(10);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function doPreview() {
    setBusy(true); setStatus(""); setPreview(null);
    const r = await fetch(`/api/preview?mint=${encodeURIComponent(mint)}&usd=${usd}${refPrice ? `&ref=${refPrice}` : ""}`);
    const j = await r.json();
    if (j.error) setStatus(j.error); else setPreview(j);
    setBusy(false);
  }

  async function doSwap() {
    if (!publicKey) return;
    setBusy(true); setStatus("Building transaction…");
    try {
      const r = await fetch("/api/swap", { method: "POST", body: JSON.stringify({ mint, usd, wallet: publicKey.toBase58() }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      const tx = VersionedTransaction.deserialize(Buffer.from(j.swapTransaction, "base64"));
      setStatus("Approve in your wallet…");
      const sig = await sendTransaction(tx, connection);
      setStatus(`Sent: ${sig.slice(0, 8)}… — confirming`);
      await connection.confirmTransaction(sig, "confirmed");
      setStatus(`Confirmed ✓ https://solscan.io/tx/${sig}`);
    } catch (e: any) { setStatus(e.message ?? "Swap failed"); }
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
