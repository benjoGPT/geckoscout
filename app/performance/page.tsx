"use client";
import { useEffect, useState } from "react";
import type { Pick, PerfSummary, GroupStats } from "@/lib/types";
import { TokenIcon, VerdictBadge, useTokenIcons, pct, tone } from "../ui";

const ratio = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(0)}%`);
const ageLabel = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3.6e6; return h < 48 ? `${Math.round(h)}h` : `${(h / 24).toFixed(1)}d`; };

function Stat({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return <div className="stat"><div className="label">{label}</div><div className={`value num ${cls ?? ""}`}>{value}</div></div>;
}

export default function Performance() {
  const [d, setD] = useState<{ summary: PerfSummary; picks: Pick[] } | null>(null);
  const icons = useTokenIcons();
  useEffect(() => { fetch("/api/performance").then(r => r.json()).then(setD); }, []);
  if (!d) return <main className="wrap"><div className="page-head"><p className="muted">Loading track record…</p></div></main>;
  const { summary: s, picks } = d, o = s.overall;
  return (
    <main className="wrap">
      <div className="page-head">
        <div className="eyebrow">Public track record</div>
        <h1>Every pick, win or lose.</h1>
        <p className="lead">
          Picks are logged at scout time, including “avoid” verdicts, and re-priced from CoinGecko hourly candles. Only picks at least {s.minAgeHours}h old count
          ({s.matured} of {s.total}). Vanished pools count as −100%. These are paper returns at the pool price, so real results after slippage would be worse.
        </p>
      </div>
      {s.matured < 20 && <div className="notice warn" style={{ marginBottom: 16 }}>Small sample: {s.matured} matured picks. Treat these numbers as anecdotes, not evidence.</div>}
      <div className="stats">
        <Stat label="Median return" value={pct(o.medianReturnPct)} cls={tone(o.medianReturnPct)} />
        <Stat label="Median vs SOL" value={pct(o.medianExcessVsSolPct)} cls={tone(o.medianExcessVsSolPct)} />
        <Stat label="Win rate" value={ratio(o.winRate)} />
        <Stat label="Dead / rugged" value={ratio(o.deadRate)} cls={o.deadRate ? "bad" : undefined} />
        <Stat label="Avg peak" value={pct(o.avgPeakPct)} cls="good" />
        <Stat label="Avg drawdown" value={pct(o.avgDrawdownPct)} cls="bad" />
      </div>

      <div className="section-head"><h2>By Claude&apos;s verdict</h2><span className="meta">Does the report add signal?</span></div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Verdict</th><th className="r">Picks</th><th className="r">Win rate</th><th className="r">Median</th><th className="r">vs SOL</th><th className="r hide-sm">Dead</th></tr></thead>
          <tbody>{Object.entries(s.byVerdict).map(([v, g]: [string, GroupStats]) => (
            <tr key={v}><td><VerdictBadge verdict={v} /></td><td className="r num">{g.n}</td><td className="r num">{ratio(g.winRate)}</td>
              <td className={`r num ${tone(g.medianReturnPct)}`}>{pct(g.medianReturnPct)}</td><td className={`r num ${tone(g.medianExcessVsSolPct)}`}>{pct(g.medianExcessVsSolPct)}</td>
              <td className="r num hide-sm">{ratio(g.deadRate)}</td></tr>))}</tbody>
        </table>
      </div>

      <div className="section-head"><h2>By quality gate</h2><span className="meta">Do the stricter checks pick better tokens?</span></div>
      {Object.keys(s.byGate ?? {}).length ? (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Group</th><th className="r">Picks</th><th className="r">Win rate</th><th className="r">Median</th><th className="r">vs SOL</th><th className="r hide-sm">Dead</th></tr></thead>
            <tbody>{(["passed", "screened", "before"] as const).filter(k => s.byGate[k]).map(k => { const g = s.byGate[k]; return (
              <tr key={k}><td>{k === "passed" ? <span className="badge good">Passed the gate</span> : k === "screened" ? <span className="badge bad">Screened out</span> : <span className="badge muted">Before the gate</span>}</td>
                <td className="r num">{g.n}</td><td className="r num">{ratio(g.winRate)}</td>
                <td className={`r num ${tone(g.medianReturnPct)}`}>{pct(g.medianReturnPct)}</td><td className={`r num ${tone(g.medianExcessVsSolPct)}`}>{pct(g.medianExcessVsSolPct)}</td>
                <td className="r num hide-sm">{ratio(g.deadRate)}</td></tr>); })}</tbody>
          </table>
        </div>
      ) : <p className="muted">No matured picks yet.</p>}
      <p className="fine">Screened-out tokens are still logged and tracked, so the gate is judged on the same terms as everything else.</p>

      <div className="section-head"><h2>Median return over time</h2><span className="meta">Since the pick was made</span></div>
      <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>
        {(["h1", "h6", "h24", "h72", "d7"] as const).map(k => <Stat key={k} label={k === "d7" ? "+7 days" : `+${k.slice(1)}h`} value={pct(s.checkpointMedians[k])} cls={tone(s.checkpointMedians[k])} />)}
      </div>

      <div className="section-head"><h2>All picks</h2><span className="meta">{picks.length} logged</span></div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Token</th><th className="r">Age</th><th className="hide-sm">Verdict</th><th className="r">Return</th><th className="r hide-sm">Peak</th><th className="r hide-sm">Drawdown</th><th className="r">vs SOL</th></tr></thead>
          <tbody>{picks.map(p => {
            const r = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
            const ex = r != null && sol != null ? r - sol : null;
            const st = p.perf?.status ?? "untracked";
            return (
              <tr key={p.id}>
                <td><a className="tok-name" href={`/token/${encodeURIComponent(p.tokenAddress)}`} style={{ fontWeight: 600 }}><TokenIcon src={icons[p.tokenAddress]} symbol={p.symbol} size={20} />{p.symbol}</a>
                  {st !== "active" && <span className="bad" style={{ marginLeft: 8, fontSize: 12 }}>{st}</span>}
                  <div className="sub hide-sm">{p.headline}</div></td>
                <td className="r num muted">{ageLabel(p.pickedAt)}</td>
                <td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td>
                <td className={`r num ${tone(r)}`}>{pct(r)}</td>
                <td className="r num good hide-sm">{pct(p.perf?.peakReturnPct)}</td>
                <td className="r num bad hide-sm">{pct(p.perf?.maxDrawdownPct)}</td>
                <td className={`r num ${tone(ex)}`}>{pct(ex)}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {picks.length === 0 && <p className="muted">No picks yet. Run <code>npm run scout</code>, then <code>npm run track</code>.</p>}
      <p className="footer">Paper returns at the CoinGecko pool price. Not financial advice.</p>
    </main>
  );
}
