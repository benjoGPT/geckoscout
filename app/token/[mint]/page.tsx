"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import type { Pick, Scout } from "@/lib/types";
import { rankScore } from "@/lib/scoring";
import SwapPanel from "../../SwapPanel";

const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then(m => m.WalletMultiButton), { ssr: false });

const usd = (n: number | null | undefined) => (n == null ? "?" : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${n.toPrecision(3)}`);
const pct = (x: number | null | undefined) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(0)}%`);
const col = (x: number | null | undefined) => (x == null ? "#8b949e" : x >= 0 ? "#3fb950" : "#f85149");
const ago = (iso: string | null) => {
  if (!iso) return "unknown";
  const h = (Date.now() - Date.parse(iso)) / 3.6e6;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)}h ago` : `${(h / 24).toFixed(1)} days ago`;
};
const VERDICT: Record<string, { label: string; color: string }> = {
  avoid: { label: "AVOID", color: "#f85149" }, watchlist: { label: "WATCHLIST", color: "#d29922" }, small_allocation: { label: "SMALL ALLOCATION", color: "#3fb950" },
};
const card = { background: "#121923", border: "1px solid #223", borderRadius: 12, padding: 16, marginTop: 12 } as const;
const FRESH_HOURS = 6;   // older scout data isn't used as a price reference for the swap preview

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [d, setD] = useState<{ scout: Scout | null; scoutedAt: string | null; picks: Pick[] } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/token/${encodeURIComponent(mint)}`).then(async r => { const j = await r.json(); if (!r.ok) setErr(j.error ?? "Not found"); else setD(j); });
  }, [mint]);

  if (err) return <main style={{ maxWidth: 900, margin: "0 auto", padding: 24 }}><a href="/" style={{ color: "#58a6ff" }}>← Scouts</a><p>{err}.</p></main>;
  if (!d) return <main style={{ padding: 24 }}>Loading…</main>;

  const s = d.scout, r = s?.report, v = r ? VERDICT[r.verdict] : null;
  const latestPick = d.picks.at(-1);
  const symbol = s?.pool.tokenSymbol ?? latestPick?.symbol ?? "token";
  const pool = s?.pool.poolAddress ?? latestPick?.poolAddress;
  const status = latestPick?.perf?.status;
  const dead = status === "dead" || status === "missing";
  const fresh = d.scoutedAt != null && (Date.now() - Date.parse(d.scoutedAt)) / 3.6e6 < FRESH_HOURS;

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <a href="/" style={{ color: "#58a6ff", fontSize: 13 }}>← Scouts</a>
        <WalletMultiButton />
      </div>
      <h1 style={{ marginBottom: 4 }}>{symbol} {v && <span style={{ color: v.color, fontSize: 14, verticalAlign: "middle" }}>{v.label}</span>}</h1>
      <code style={{ fontSize: 12, opacity: 0.6, wordBreak: "break-all" }}>{mint}</code>
      <div style={{ fontSize: 13, margin: "8px 0" }}>
        {pool && <a style={{ color: "#58a6ff" }} target="_blank" rel="noopener noreferrer" href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}`}>Chart</a>}
        {" · "}<a style={{ color: "#58a6ff" }} target="_blank" rel="noopener noreferrer" href={`https://solscan.io/token/${encodeURIComponent(mint)}`}>Solscan</a>
        {" · "}<a style={{ color: "#58a6ff" }} target="_blank" rel="noopener noreferrer" href={`https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}`}>RugCheck</a>
      </div>

      {dead && (
        <div style={{ ...card, borderColor: "#f85149", color: "#f85149" }}>
          <b>⚠ This token looks {status === "missing" ? "delisted" : "dead"}.</b> Since it was scouted, {status === "missing" ? "its pool stopped appearing in CoinGecko data" : "liquidity collapsed or the price fell 90%+"}. Trading is disabled here.
        </div>
      )}

      {s && (
        <div style={card}>
          <div style={{ fontSize: 12, opacity: 0.6 }}>Scout data as of {ago(d.scoutedAt)}{!fresh && " (stale: check the live chart)"}</div>
          <div style={{ margin: "6px 0" }}>Score <b>{rankScore(s)}</b> · Opportunity <b style={{ color: "#3fb950" }}>{s.opportunity}</b> · Risk <b style={{ color: "#f85149" }}>{s.risk}</b></div>
          <div style={{ fontSize: 13, opacity: 0.75 }}>
            Liq {usd(s.pool.liquidityUsd)} · Vol24h {usd(s.pool.volume.h24)} · FDV {usd(s.pool.fdvUsd)} · 24h {pct(s.pool.priceChangePct.h24)}
            {s.info?.holderCount != null && <> · {s.info.holderCount.toLocaleString()} holders</>}
            {s.info?.top10Pct != null && <> · top 10 hold {s.info.top10Pct.toFixed(0)}%</>}
          </div>
          {r ? (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontWeight: 600 }}>{r.headline}</div>
              <p style={{ margin: "6px 0", fontSize: 14 }}>{r.summary}</p>
              {r.why_interesting.map(h => <div key={h} style={{ color: "#3fb950", fontSize: 13 }}>✓ {h}</div>)}
              {r.key_risks.map(f => <div key={f} style={{ color: "#d29922", fontSize: 13 }}>⚠ {f}</div>)}
              <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>{r.verdict_reason} (confidence: {r.confidence})</div>
            </div>
          ) : (
            <div style={{ marginTop: 10 }}>
              {s.highlights.map(h => <div key={h} style={{ color: "#3fb950", fontSize: 13 }}>✓ {h}</div>)}
              {s.flags.map(f => <div key={f} style={{ color: "#d29922", fontSize: 13 }}>⚠ {f}</div>)}
            </div>
          )}
        </div>
      )}

      {d.picks.length > 0 && (
        <div style={card}>
          <b>Pick history</b>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 6 }}>
            <thead><tr style={{ opacity: 0.6, textAlign: "left" }}><th>Picked</th><th>Verdict</th><th>Entry</th><th>Return</th><th>Peak</th><th>vs SOL</th><th>Status</th></tr></thead>
            <tbody>{d.picks.map(p => {
              const ret = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
              return (
                <tr key={p.id}><td>{ago(p.pickedAt)}</td><td>{p.verdict?.replace("_", " ") ?? "–"}</td><td>{usd(p.entryPriceUsd)}</td>
                  <td style={{ color: col(ret), fontWeight: 600 }}>{pct(ret)}</td><td style={{ color: "#3fb950" }}>{pct(p.perf?.peakReturnPct)}</td>
                  <td style={{ color: col(ret != null && sol != null ? ret - sol : null) }}>{ret != null && sol != null ? pct(ret - sol) : "–"}</td>
                  <td>{p.perf?.status ?? "untracked"}</td></tr>);
            })}</tbody>
          </table>
        </div>
      )}

      {!dead && (
        <div style={card}>
          <b>Trade</b>
          <p style={{ fontSize: 12, opacity: 0.6, margin: "4px 0 0" }}>Live Jupiter quote. Capped at $25 and 3% price impact. Your wallet signs; GeckoScout never holds funds.</p>
          <SwapPanel mint={mint} symbol={symbol} refPrice={fresh ? s?.pool.priceUsd : undefined} />
        </div>
      )}
      <p style={{ opacity: 0.5, fontSize: 12, marginTop: 16 }}>Automated analysis, not financial advice. Micro-cap tokens are extremely risky; most go to zero.</p>
    </main>
  );
}
