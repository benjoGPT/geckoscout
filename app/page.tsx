"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { Scout } from "@/lib/types";
import SwapPanel from "./SwapPanel";
import AgentHeader from "./AgentHeader";
import { rankScouts, rankScore, RANK_EXPLAINER } from "@/lib/scoring";

// Wallet button touches window; load client-only to avoid hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then(m => m.WalletMultiButton), { ssr: false });

const fmt = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}k`);
const VERDICT: Record<string, { label: string; color: string }> = {
  avoid: { label: "AVOID", color: "#f85149" },
  watchlist: { label: "WATCHLIST", color: "#d29922" },
  small_allocation: { label: "SMALL ALLOCATION", color: "#3fb950" },
};

export default function Home() {
  const [scouts, setScouts] = useState<Scout[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { fetch("/api/scouts").then(r => r.json()).then((s: Scout[]) => setScouts(rankScouts(s))); }, []);
  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <h1 style={{ margin: "8px 0" }}>GeckoScout <small style={{ opacity: 0.5, fontSize: 14, whiteSpace: "nowrap" }}>long-tail Solana radar</small></h1>
        <WalletMultiButton />
      </div>
      <AgentHeader />
      <h2 style={{ fontSize: 18, margin: "8px 0 4px" }}>Latest scouts</h2>
      {scouts.length > 0 && <p style={{ opacity: 0.6, fontSize: 12, margin: "0 0 4px" }}>{RANK_EXPLAINER}. Click a token for its full report and pick history.</p>}
      <p style={{ opacity: 0.6, fontSize: 12, marginTop: 0 }}>Automated analysis, not financial advice. Micro-cap tokens are extremely risky — most go to zero. Never trade more than you can lose.</p>
      {scouts.length === 0 && <p>No scouts yet.</p>}
      <div style={{ display: "grid", gap: 12 }}>
        {scouts.map(s => {
          const r = s.report, v = r ? VERDICT[r.verdict] : null;
          return (
            <div key={s.pool.poolAddress} style={{ background: "#121923", border: "1px solid #223", borderRadius: 12, padding: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "4px 12px" }}>
                <a href={`/token/${encodeURIComponent(s.pool.tokenAddress)}`} style={{ color: "inherit", fontWeight: 700, whiteSpace: "nowrap" }}>{s.pool.poolName} ↗</a>
                <span>
                  {v && <span style={{ color: v.color, fontWeight: 700, marginRight: 12, fontSize: 12 }}>{v.label}</span>}
                  Score <b>{rankScore(s)}</b> · Opp <b style={{ color: "#3fb950" }}>{s.opportunity}</b> · Risk <b style={{ color: "#f85149" }}>{s.risk}</b>
                </span>
              </div>
              <div style={{ opacity: 0.7, fontSize: 13, margin: "6px 0" }}>
                Liq {fmt(s.pool.liquidityUsd)} · Vol24h {fmt(s.pool.volume.h24)} · FDV {s.pool.fdvUsd ? fmt(s.pool.fdvUsd) : "?"} · 24h {s.pool.priceChangePct.h24.toFixed(0)}%
              </div>
              {r ? (
                <div style={{ margin: "8px 0" }}>
                  <div style={{ fontWeight: 600 }}>{r.headline}</div>
                  <p style={{ margin: "4px 0", fontSize: 14 }}>{r.summary}</p>
                  {r.why_interesting.map(h => <div key={h} style={{ color: "#3fb950", fontSize: 13 }}>✓ {h}</div>)}
                  {r.key_risks.map(f => <div key={f} style={{ color: "#d29922", fontSize: 13 }}>⚠ {f}</div>)}
                  <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>{r.verdict_reason} (confidence: {r.confidence})</div>
                </div>
              ) : (
                <>
                  {s.highlights.map(h => <div key={h} style={{ color: "#3fb950", fontSize: 13 }}>✓ {h}</div>)}
                  {s.flags.map(f => <div key={f} style={{ color: "#d29922", fontSize: 13 }}>⚠ {f}</div>)}
                </>
              )}
              <button onClick={() => setOpen(open === s.pool.poolAddress ? null : s.pool.poolAddress)}
                style={{ marginTop: 8, background: "none", color: "#58a6ff", border: 0, cursor: "pointer", padding: 0 }}>
                {open === s.pool.poolAddress ? "Hide trade" : "Trade…"}
              </button>
              {open === s.pool.poolAddress && <SwapPanel mint={s.pool.tokenAddress} symbol={s.pool.tokenSymbol} refPrice={s.pool.priceUsd} />}
            </div>
          );
        })}
      </div>
    </main>
  );
}
