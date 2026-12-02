"use client";
import { useEffect, useState } from "react";
import type { Pick, PerfSummary, GroupStats } from "@/lib/types";
import { scoreBand, SCORE_NAME } from "@/lib/scoring";
import { effectiveReturn } from "@/lib/stats";
import { TokenIcon, VerdictBadge, VERDICT, useTokenIcons, pct } from "../ui";

const ratio = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(0)}%`);
const ageLabel = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3.6e6; return h < 48 ? `${Math.round(h)}h` : `${(h / 24).toFixed(1)}d`; };
/** Like tone(), but a flat 0% is neutral rather than green. */
const tone0 = (x: number | null | undefined) => (x == null || Math.round(x) === 0 ? "muted" : x > 0 ? "good" : "bad");
const scoreOf = (p: Pick) => Math.round(p.opportunity - 0.6 * p.risk);

function Stat({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return <div className="stat"><div className="label">{label}</div><div className={`value num ${cls ?? ""}`}>{value}</div></div>;
}

type GroupKey = "score" | "verdict" | "gate";
const GROUPS: { key: GroupKey; tab: string; question: string }[] = [
  { key: "score", tab: SCORE_NAME, question: `Do higher-scored picks do better?` },
  { key: "verdict", tab: "Claude's verdict", question: "Does the written report add signal?" },
  { key: "gate", tab: "Quality gate", question: "Do the stricter checks pick better tokens?" },
];
const GATE_LABEL: Record<string, [string, string]> = { passed: ["good", "Passed the gate"], screened: ["bad", "Screened out"], before: ["muted", "Before the gate"] };
const BAND_TONE: Record<string, string> = { Strong: "good", Fair: "warn", Weak: "bad" };

function rowsFor(s: PerfSummary, key: GroupKey): { id: string; label: React.ReactNode; g: GroupStats }[] {
  if (key === "score") return ["Strong", "Fair", "Weak"].filter(k => s.byScore?.[k]).map(k => ({
    id: k, g: s.byScore[k],
    label: <span className={`badge ${BAND_TONE[k]}`}>{k} <span className="muted">{k === "Strong" ? "60+" : k === "Fair" ? "45–59" : "under 45"}</span></span>,
  }));
  if (key === "verdict") return Object.entries(s.byVerdict).map(([v, g]) => ({ id: v, g, label: VERDICT[v] ? <VerdictBadge verdict={v} /> : <span className="badge muted">Unrated</span> }));
  return (["passed", "screened", "before"] as const).filter(k => s.byGate?.[k]).map(k => ({ id: k, g: s.byGate[k], label: <span className={`badge ${GATE_LABEL[k][0]}`}>{GATE_LABEL[k][1]}</span> }));
}

/** Median return at each checkpoint, as columns growing up (gain) or down (loss) from a zero line. */
function CheckpointChart({ m }: { m: PerfSummary["checkpointMedians"] }) {
  const items = [["+1h", m.h1], ["+6h", m.h6], ["+24h", m.h24], ["+72h", m.h72], ["+7d", m.d7]] as const;
  // One linear scale; the space above and below zero is split by the biggest gain and the biggest loss.
  const up = Math.max(0, ...items.map(([, v]) => v ?? 0)), down = Math.max(0, ...items.map(([, v]) => -(v ?? 0)));
  const max = Math.max(10, up + down), upShare = Math.min(92, Math.max(8, (Math.max(up, 1) / Math.max(up + down, 2)) * 100));
  return (
    <div className="cp-chart" role="table" aria-label="Median return by time since the pick">
      {items.map(([k, v]) => {
        const half = v != null && v < 0 ? 100 - upShare : upShare;
        const h = v == null ? 0 : Math.min(100, Math.max(3, ((Math.abs(v) / max) * 100 / half) * 100));
        return (
          <div className="cp-col" role="row" key={k}>
            <span role="rowheader" className="cp-k">{k}</span>
            <div className="cp-plot" aria-hidden="true">
              <div className="cp-half up" style={{ flexBasis: `${upShare}%` }}>{v != null && v > 0 && <span className="good" style={{ height: `${h}%` }} />}</div>
              <div className="cp-half down" style={{ flexBasis: `${100 - upShare}%` }}>{v != null && v < 0 && <span className="bad" style={{ height: `${h}%` }} />}</div>
            </div>
            <b role="cell" className={`num cp-v ${tone0(v)}`}>{pct(v)}</b>
          </div>
        );
      })}
    </div>
  );
}

type PickFilter = "all" | "active" | "dead";
type SortKey = "age" | "score" | "return" | "vsSol";
type Sort = { key: SortKey; desc: boolean };

/** A header cell whose label sorts the table. Clicking the active column flips the direction. */
function SortTh({ k, sort, setSort, className, title, children }: { k: SortKey; sort: Sort; setSort: (s: Sort) => void; className?: string; title?: string; children: React.ReactNode }) {
  const on = sort.key === k;
  return (
    <th className={className} title={title} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
      <button type="button" className="th-sort" onClick={() => setSort({ key: k, desc: on ? !sort.desc : k !== "age" })}>
        {children}{on && <i aria-hidden="true">{sort.desc ? "▼" : "▲"}</i>}
      </button>
    </th>
  );
}

export default function Performance() {
  const [d, setD] = useState<{ summary: PerfSummary; picks: Pick[] } | null>(null);
  const [groupBy, setGroupBy] = useState<GroupKey>("score");
  const [filter, setFilter] = useState<PickFilter>("all");
  const [sort, setSort] = useState<Sort>({ key: "age", desc: false });
  const icons = useTokenIcons();
  useEffect(() => { fetch("/api/performance").then(r => r.json()).then(setD); }, []);
  if (!d) return <main className="wrap"><div className="page-head"><p className="muted">Loading track record…</p></div></main>;
  const { summary: s, picks } = d, o = s.overall;
  const grp = GROUPS.find(g => g.key === groupBy)!;
  const rows = rowsFor(s, groupBy);
  const isDead = (p: Pick) => p.perf?.status === "dead" || p.perf?.status === "missing";
  const exVsSol = (p: Pick) => { const r = effectiveReturn(p), sol = p.perf?.solReturnPct; return r != null && sol != null ? r - sol : null; };
  const sortVal: Record<SortKey, (p: Pick) => number | null> = {
    age: p => -Date.parse(p.pickedAt), score: scoreOf, return: p => effectiveReturn(p), vsSol: exVsSol,
  };
  // Picks with no number yet (too new to price) always sink to the bottom, whichever way the column is sorted.
  const shown = picks.filter(p => filter === "all" || (filter === "dead" ? isDead(p) : p.perf?.status === "active"))
    .map(p => ({ p, v: sortVal[sort.key](p) }))
    .sort((a, b) => a.v == null ? (b.v == null ? 0 : 1) : b.v == null ? -1 : (sort.desc ? b.v - a.v : a.v - b.v))
    .map(x => x.p);
  const deadCount = picks.filter(isDead).length;

  return (
    <main className="wrap perf">
      <div className="page-head">
        <div className="eyebrow">Public track record</div>
        <h1>Every pick, win or lose.</h1>
        <p className="lead">Every scouted token is logged and re-priced from CoinGecko, including the ones GeckoScout said to avoid. Dead pools count as −100%.</p>
        <details className="method">
          <summary>How this is measured</summary>
          <p>Picks are logged at scout time and re-priced from CoinGecko hourly candles. Only picks at least {s.minAgeHours}h old count toward the numbers below ({s.matured} of {s.total}). A pool that vanishes counts as a total loss, so dead tokens can&apos;t quietly drop out. “vs SOL” is the return minus what SOL did over the same window. These are paper returns at the pool price; real results after slippage and fees would be worse.</p>
        </details>
      </div>
      {s.matured < 20 && <div className="notice warn perf-notice">Small sample: {s.matured} matured picks. Treat these numbers as anecdotes, not evidence.</div>}

      <div className="stats perf-stats">
        <Stat label="Median return" value={pct(o.medianReturnPct)} cls={tone0(o.medianReturnPct)} />
        <Stat label="Median vs SOL" value={pct(o.medianExcessVsSolPct)} cls={tone0(o.medianExcessVsSolPct)} />
        <Stat label="Win rate" value={ratio(o.winRate)} />
        <Stat label="Dead / rugged" value={ratio(o.deadRate)} cls={o.deadRate ? "bad" : undefined} />
        <Stat label="Avg peak" value={pct(o.avgPeakPct)} cls={tone0(o.avgPeakPct)} />
        <Stat label="Avg drawdown" value={pct(o.avgDrawdownPct)} cls={tone0(o.avgDrawdownPct)} />
      </div>

      <div className="section-head"><h2>What predicts returns</h2><span className="meta">{grp.question}</span></div>
      <div className="seg" role="tablist" aria-label="Group picks by">
        {GROUPS.map(g => <button key={g.key} role="tab" aria-selected={groupBy === g.key} className={groupBy === g.key ? "on" : ""} onClick={() => setGroupBy(g.key)}>{g.tab}</button>)}
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="data group-table">
            <thead><tr><th>Group</th><th className="r">Picks</th><th className="r">Win rate</th><th className="r">Median</th><th className="r">vs SOL</th><th className="r hide-sm">Dead</th></tr></thead>
            <tbody>{rows.map(({ id, label, g }) => (
              <tr key={id}><td>{label}</td><td className="r num">{g.n}</td><td className="r num">{ratio(g.winRate)}</td>
                <td className={`r num ${tone0(g.medianReturnPct)}`}>{pct(g.medianReturnPct)}</td><td className={`r num ${tone0(g.medianExcessVsSolPct)}`}>{pct(g.medianExcessVsSolPct)}</td>
                <td className="r num hide-sm">{ratio(g.deadRate)}</td></tr>))}</tbody>
          </table>
        </div>
      ) : <p className="muted">No matured picks in this view yet.</p>}
      {groupBy === "gate" && <p className="fine">Screened-out tokens are still logged and tracked, so the gate is judged on the same terms as everything else.</p>}
      {groupBy === "score" && <p className="fine">{SCORE_NAME} at the moment of the pick: opportunity − 0.6 × risk.</p>}

      <div className="section-head"><h2>Median return over time</h2><span className="meta">Since the pick was made</span></div>
      <CheckpointChart m={s.checkpointMedians} />

      <div className="section-head"><h2>All picks</h2><span className="meta">{picks.length} logged</span></div>
      <div className="chips perf-chips" role="group" aria-label="Filter picks">
        {([["all", `All ${picks.length}`], ["active", "Active"], ["dead", `Dead ${deadCount}`]] as const).map(([k, label]) =>
          <button key={k} className={`chip${filter === k ? " on" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
      </div>
      <div className="table-wrap">
        <table className="data picks-table">
          <thead><tr><th>Token</th>
            <SortTh k="score" sort={sort} setSort={setSort} className="r" title={SCORE_NAME}>Score</SortTh>
            <SortTh k="age" sort={sort} setSort={setSort} className="r" title="Time since the pick">Age</SortTh>
            <th className="hide-sm">Verdict</th>
            <SortTh k="return" sort={sort} setSort={setSort} className="r">Return</SortTh>
            <th className="r hide-sm">Peak</th><th className="r hide-sm">Drawdown</th>
            <SortTh k="vsSol" sort={sort} setSort={setSort} className="r">vs SOL</SortTh></tr></thead>
          <tbody>{shown.map(p => {
            const r = effectiveReturn(p), ex = exVsSol(p);
            const st = p.perf?.status ?? "untracked", sc = scoreOf(p);
            return (
              <tr key={p.id}>
                <td>
                  <a className="tok-name" href={`/token/${encodeURIComponent(p.tokenAddress)}`}><TokenIcon src={icons[p.tokenAddress]} symbol={p.symbol} size={20} /><b>{p.symbol}</b></a>
                  {st !== "active" && <span className={`pick-st ${st === "untracked" ? "muted" : "bad"}`}>{st === "missing" ? "delisted" : st}</span>}
                  <div className="sub hide-sm">{p.headline}</div>
                </td>
                <td className={`r num ${scoreBand(sc).tone}`}>{sc}</td>
                <td className="r num muted">{ageLabel(p.pickedAt)}</td>
                <td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td>
                <td className={`r num ${tone0(r)}`}>{pct(r)}</td>
                <td className={`r num hide-sm ${tone0(p.perf?.peakReturnPct)}`}>{pct(p.perf?.peakReturnPct)}</td>
                <td className={`r num hide-sm ${tone0(p.perf?.maxDrawdownPct)}`}>{pct(p.perf?.maxDrawdownPct)}</td>
                <td className={`r num ${tone0(ex)}`}>{pct(ex)}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {picks.length === 0 && <p className="muted">No picks yet. Run <code>npm run scout</code>, then <code>npm run track</code>.</p>}
      {picks.length > 0 && !shown.length && <p className="muted">No picks match this filter.</p>}
    </main>
  );
}
