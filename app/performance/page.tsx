"use client";
import { useEffect, useState } from "react";
import type { Pick, PerfSummary, GroupStats } from "@/lib/types";
import { VerdictBadge, pct, tone } from "../ui";

const ratio = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(0)}%`);
const ageLabel = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3.6e6; return h < 48 ? `${Math.round(h)}h` : `${(h / 24).toFixed(1)}d`; };

function Stat({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return <div className="stat"><div className="label">{label}</div><div className={`value num ${cls ?? ""}`}>{value}</div></div>;
}

export default function Performance() {
  const [d, setD] = useState<{ summary: PerfSummary; picks: Pick[] } | null>(null);
  useEffect(() => { fetch("/api/performance").then(r => r.json()).then(setD); }, []);
  if (!d) return <main className="wrap"><p className="muted" style={{ marginTop: 24 }}>Loading track record…</p></main>;
  const { summary: s, picks } = d, o = s.overall;
  return (
    <main className="wrap">
      <h1>Track record</h1>
      <p className="muted small" style={{ maxWidth: 760 }}>
        Every pick is logged at scout time (including “avoid” verdicts) and re-priced from CoinGecko hourly candles. Only picks ≥ {s.minAgeHours}h old count toward the stats
        ({s.matured} of {s.total}). Pools that disappear count as −100%. Returns are paper returns at the pool price: they ignore slippage and exit liquidity, so real results would be worse.
      </p>
      {s.matured < 20 && <div className="notice warn">⚠ Small sample ({s.matured} matured picks). Treat these numbers as anecdotes, not evidence.</div>}
      <div className="stats">
        <Stat label="Median return" value={pct(o.medianReturnPct)} cls={tone(o.medianReturnPct)} />
        <Stat label="Median vs SOL" value={pct(o.medianExcessVsSolPct)} cls={tone(o.medianExcessVsSolPct)} />
        <Stat label="Win rate" value={ratio(o.winRate)} />
        <Stat label="Dead / rugged" value={ratio(o.deadRate)} cls={o.deadRate ? "bad" : undefined} />
        <Stat label="Avg peak" value={pct(o.avgPeakPct)} cls="good" />
        <Stat label="Avg drawdown" value={pct(o.avgDrawdownPct)} cls="bad" />
      </div>

      <h2>By Claude verdict <span className="muted small" style={{ fontWeight: 400 }}>· does the report add signal?</span></h2>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Verdict</th><th className="num">Picks</th><th className="num">Win rate</th><th className="num">Median</th><th className="num">vs SOL</th><th className="num">Dead</th></tr></thead>
          <tbody>{Object.entries(s.byVerdict).map(([v, g]: [string, GroupStats]) => (
            <tr key={v}><td><VerdictBadge verdict={v} /></td><td className="num">{g.n}</td><td className="num">{ratio(g.winRate)}</td>
              <td className={`num ${tone(g.medianReturnPct)}`}>{pct(g.medianReturnPct)}</td><td className={`num ${tone(g.medianExcessVsSolPct)}`}>{pct(g.medianExcessVsSolPct)}</td>
              <td className="num">{ratio(g.deadRate)}</td></tr>))}</tbody>
        </table>
      </div>

      <h2>Median return by time since pick</h2>
      <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))" }}>
        {(["h1", "h6", "h24", "h72", "d7"] as const).map(k => <Stat key={k} label={k === "d7" ? "+7d" : `+${k.slice(1)}h`} value={pct(s.checkpointMedians[k])} cls={tone(s.checkpointMedians[k])} />)}
      </div>

      <h2>All picks</h2>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Token</th><th className="num">Age</th><th className="hide-sm">Verdict</th><th className="num">Return</th><th className="num hide-sm">Peak</th><th className="num hide-sm">Drawdown</th><th className="num">vs SOL</th><th className="hide-sm">Status</th></tr></thead>
          <tbody>{picks.map(p => {
            const r = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
            const ex = r != null && sol != null ? r - sol : null;
            const st = p.perf?.status ?? "untracked";
            return (
              <tr key={p.id}>
                <td><a href={`/token/${encodeURIComponent(p.tokenAddress)}`} style={{ color: "var(--text)", fontWeight: 600 }}>{p.symbol}</a>
                  {st !== "active" && <span className="bad tiny sm-only" style={{ marginLeft: 6 }}>{st}</span>}
                  <div className="sub hide-sm">{p.headline}</div></td>
                <td className="num muted">{ageLabel(p.pickedAt)}</td>
                <td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td>
                <td className={`num ${tone(r)}`} style={{ fontWeight: 600 }}>{pct(r)}</td>
                <td className="num good hide-sm">{pct(p.perf?.peakReturnPct)}</td>
                <td className="num bad hide-sm">{pct(p.perf?.maxDrawdownPct)}</td>
                <td className={`num ${tone(ex)}`}>{pct(ex)}</td>
                <td className={`hide-sm ${st === "active" ? "muted" : "bad"}`}>{st}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {picks.length === 0 && <p className="muted">No picks yet. Run <code>npm run scout</code>, then <code>npm run track</code>.</p>}
    </main>
  );
}
