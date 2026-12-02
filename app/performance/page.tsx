"use client";
import { useEffect, useState } from "react";
import type { Pick, PerfSummary, GroupStats } from "@/lib/types";

const f = (x: number | null | undefined, d = 0) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);
const col = (x: number | null | undefined) => (x == null ? "#8b949e" : x >= 0 ? "#3fb950" : "#f85149");
const card = { background: "#121923", border: "1px solid #223", borderRadius: 12, padding: 14 } as const;

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return <div style={card}><div style={{ fontSize: 12, opacity: 0.6 }}>{label}</div><div style={{ fontSize: 22, fontWeight: 700, color }}>{value}</div></div>;
}
const ageLabel = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3.6e6; return h < 48 ? `${Math.round(h)}h` : `${(h / 24).toFixed(1)}d`; };

export default function Performance() {
  const [d, setD] = useState<{ summary: PerfSummary; picks: Pick[] } | null>(null);
  useEffect(() => { fetch("/api/performance").then(r => r.json()).then(setD); }, []);
  if (!d) return <main style={{ padding: 24 }}>Loading…</main>;
  const { summary: s, picks } = d, o = s.overall;
  const th = { textAlign: "left", padding: "6px 8px", opacity: 0.6, fontWeight: 500 } as const;
  const td = { padding: "6px 8px", borderTop: "1px solid #223" } as const;
  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: 24 }}>
      <a href="/" style={{ color: "#58a6ff", fontSize: 13 }}>← Scouts</a>
      <h1>Track record</h1>
      <p style={{ opacity: 0.7, fontSize: 13 }}>
        Every pick is logged at scout time (including “avoid” verdicts) and re-priced from CoinGecko hourly candles. Only picks ≥ {s.minAgeHours}h old count toward the stats
        ({s.matured} of {s.total}). Pools that disappear are counted as −100%. Returns are paper returns at the pool price: they ignore slippage and exit liquidity, so real results would be worse.
      </p>
      {s.matured < 20 && <p style={{ color: "#d29922", fontSize: 13 }}>⚠ Small sample ({s.matured} picks) — treat these numbers as anecdotes, not evidence.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, margin: "12px 0" }}>
        <Stat label="Median return" value={f(o.medianReturnPct)} color={col(o.medianReturnPct)} />
        <Stat label="Median vs SOL" value={f(o.medianExcessVsSolPct)} color={col(o.medianExcessVsSolPct)} />
        <Stat label="Win rate" value={o.winRate == null ? "–" : `${(o.winRate * 100).toFixed(0)}%`} />
        <Stat label="Dead / rugged" value={o.deadRate == null ? "–" : `${(o.deadRate * 100).toFixed(0)}%`} color={o.deadRate ? "#f85149" : undefined} />
        <Stat label="Avg peak" value={f(o.avgPeakPct)} color="#3fb950" />
        <Stat label="Avg drawdown" value={f(o.avgDrawdownPct)} color="#f85149" />
      </div>

      <h3>By Claude verdict <small style={{ opacity: 0.5, fontWeight: 400 }}>— does the report add signal?</small></h3>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead><tr><th style={th}>Verdict</th><th style={th}>Picks</th><th style={th}>Win rate</th><th style={th}>Median</th><th style={th}>vs SOL</th><th style={th}>Dead</th></tr></thead>
        <tbody>{Object.entries(s.byVerdict).map(([v, g]: [string, GroupStats]) => (
          <tr key={v}><td style={td}>{v.replace("_", " ")}</td><td style={td}>{g.n}</td><td style={td}>{g.winRate == null ? "–" : `${(g.winRate * 100).toFixed(0)}%`}</td>
            <td style={{ ...td, color: col(g.medianReturnPct) }}>{f(g.medianReturnPct)}</td><td style={{ ...td, color: col(g.medianExcessVsSolPct) }}>{f(g.medianExcessVsSolPct)}</td>
            <td style={td}>{g.deadRate == null ? "–" : `${(g.deadRate * 100).toFixed(0)}%`}</td></tr>))}</tbody>
      </table>

      <h3>Median return by time since pick</h3>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {(["h1", "h6", "h24", "h72", "d7"] as const).map(k => <Stat key={k} label={`+${k.replace("h", "").replace("d7", "7d")}${k === "d7" ? "" : "h"}`} value={f(s.checkpointMedians[k])} color={col(s.checkpointMedians[k])} />)}
      </div>

      <h3>All picks</h3>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead><tr><th style={th}>Token</th><th style={th}>Age</th><th style={th}>Verdict</th><th style={th}>Return</th><th style={th}>Peak</th><th style={th}>Drawdown</th><th style={th}>vs SOL</th><th style={th}>Status</th></tr></thead>
        <tbody>{picks.map(p => {
          const r = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
          return (
            <tr key={p.id}><td style={td}><a href={`/token/${encodeURIComponent(p.tokenAddress)}`} style={{ color: "inherit", fontWeight: 700 }}>{p.symbol}</a><div style={{ opacity: 0.5, fontSize: 11 }}>{p.headline}</div></td>
              <td style={td}>{ageLabel(p.pickedAt)}</td><td style={td}>{p.verdict?.replace("_", " ") ?? "–"}</td>
              <td style={{ ...td, color: col(r), fontWeight: 600 }}>{f(r)}</td><td style={{ ...td, color: "#3fb950" }}>{f(p.perf?.peakReturnPct)}</td>
              <td style={{ ...td, color: "#f85149" }}>{f(p.perf?.maxDrawdownPct)}</td>
              <td style={{ ...td, color: col(r != null && sol != null ? r - sol : null) }}>{r != null && sol != null ? f(r - sol) : "–"}</td>
              <td style={{ ...td, color: p.perf?.status === "active" || !p.perf ? undefined : "#f85149" }}>{p.perf?.status ?? "untracked"}</td></tr>);
        })}</tbody>
      </table>
      {picks.length === 0 && <p>No picks yet — run <code>npm run scout</code>, then <code>npm run track</code>.</p>}
    </main>
  );
}
