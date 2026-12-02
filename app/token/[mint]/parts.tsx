"use client";
// Token page pieces: live trade feed, order-flow stats, price impact by size, quality gate checklist.
import { useEffect, useState } from "react";
import type { DeepData, FlowStats, GateResult, Trade } from "@/lib/types";
import { usd } from "../../ui";

const TRADES_EVERY_MS = 20_000;

/** Recent trades + flow stats, refreshed every 20s while the tab is visible. */
export function useTrades(mint: string) {
  const [data, setData] = useState<{ trades: Trade[]; flow: FlowStats | null } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    const get = () => {
      if (document.visibilityState !== "visible") return;
      fetch(`/api/trades?mint=${encodeURIComponent(mint)}`).then(r => (r.ok ? r.json() : Promise.reject()))
        .then(j => { if (!stop) { setData(j); setFailed(false); } }).catch(() => { if (!stop) setFailed(true); });
    };
    get();
    const id = setInterval(get, TRADES_EVERY_MS);
    return () => { stop = true; clearInterval(id); };
  }, [mint]);
  return { data, failed };
}

const since = (ms: number) => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
};
const px = (p: number | null) => (p == null ? "–" : p >= 1 ? p.toFixed(3) : p.toPrecision(4));
const short = (a: string) => (a ? `${a.slice(0, 4)}…${a.slice(-3)}` : "–");

export function TradeFeed({ trades, failed }: { trades: Trade[] | null; failed: boolean }) {
  return (
    <div className="panel feed">
      <div className="panel-title">Recent trades</div>
      {!trades ? <p className="muted fine">{failed ? "Trades are unavailable right now." : "Loading…"}</p>
        : !trades.length ? <p className="muted fine">No trades in the last 24h.</p> : (
          <div className="tape" role="table" aria-label="Recent trades">
            <div className="tape-row head" role="row"><span role="columnheader">Time</span><span role="columnheader">Price</span><span role="columnheader" className="r">Size</span><span role="columnheader" className="r">Wallet</span></div>
            <div className="tape-body">
              {trades.slice(0, 40).map((t, i) => (
                <div className={`tape-row ${t.side}`} role="row" key={`${t.tx}-${i}`}>
                  <span role="cell" className="muted num">{since(t.at)}</span>
                  <span role="cell" className={`num ${t.side === "buy" ? "good" : "bad"}`}>{px(t.priceUsd)}</span>
                  <span role="cell" className="num r">{usd(t.usd)}</span>
                  <span role="cell" className="r">{t.wallet ? <a className="num" href={`https://solscan.io/account/${encodeURIComponent(t.wallet)}`} target="_blank" rel="noopener noreferrer">{short(t.wallet)}</a> : "–"}</span>
                </div>
              ))}
            </div>
          </div>
        )}
    </div>
  );
}

export function FlowSummary({ flow }: { flow: FlowStats | null | undefined }) {
  if (!flow) return <p className="muted">Order-flow data is unavailable right now.</p>;
  const tot = flow.buyUsd + flow.sellUsd, buyShare = tot ? (flow.buyUsd / tot) * 100 : 50;
  const tot1h = flow.buyUsd1h + flow.sellUsd1h, buy1h = tot1h ? (flow.buyUsd1h / tot1h) * 100 : null;
  const span = flow.windowMin < 90 ? `${flow.windowMin} min` : `${Math.round(flow.windowMin / 60)}h`;
  return (
    <>
      <div className="split">
        <div className="split-top"><span><b className="num good">{usd(flow.buyUsd)}</b> bought</span><span>sold <b className="num bad">{usd(flow.sellUsd)}</b></span></div>
        <div className="split-bar" role="img" aria-label={`Buys ${Math.round(buyShare)}% of volume`}>
          <span style={{ width: `${buyShare}%`, background: "var(--good)" }} /><span style={{ width: `${100 - buyShare}%`, background: "var(--bad)" }} />
        </div>
      </div>
      <dl className="kv ratios">
        <dt>Trades analysed <span className="hint">The latest {flow.trades} trades, covering {span}</span></dt><dd className="num">{flow.wallets} wallets</dd>
        <dt>Buy share, last hour</dt><dd className={`num ${buy1h == null ? "" : buy1h >= 50 ? "good" : "bad"}`}>{buy1h == null ? "–" : `${Math.round(buy1h)}%`}</dd>
        <dt>Large sells, last hour <span className="hint">Sells of at least $2K or 1% of liquidity</span></dt><dd className={`num ${flow.bigSells1h >= 3 ? "bad" : ""}`}>{flow.bigSells1h ? `${flow.bigSells1h} · ${usd(flow.bigSellUsd1h)}` : "None"}</dd>
        <dt>Top 5 wallets&apos; share of volume <span className="hint">High means a few wallets drive the trading</span></dt><dd className={`num ${flow.topWalletsVolPct >= 50 ? "warn" : ""}`}>{Math.round(flow.topWalletsVolPct)}%</dd>
        <dt>Round-trip wallets <span className="hint">Bought and sold 2+ times each: a wash-trading tell</span></dt><dd className={`num ${flow.roundTripWallets >= 5 ? "warn" : ""}`}>{flow.roundTripWallets}</dd>
      </dl>
    </>
  );
}

/** Jupiter price impact at a few sizes, so you can see how much the pool can take. */
export function ImpactTable({ mint }: { mint: string }) {
  const [d, setD] = useState<{ capUsd: number; rows: { usd: number; impactPct: number | null }[] } | null>(null);
  useEffect(() => { fetch(`/api/impact?mint=${encodeURIComponent(mint)}`).then(r => (r.ok ? r.json() : null)).then(setD).catch(() => {}); }, [mint]);
  if (!d) return null;
  const cls = (v: number | null) => (v == null ? "muted" : v < 1 ? "good" : v < 3 ? "warn" : "bad");
  return (
    <div className="impact">
      <div className="sub-title">Price impact by size</div>
      <div className="impact-row">
        {d.rows.map(r => (
          <div key={r.usd}><span className="muted">${r.usd >= 1000 ? `${r.usd / 1000}K` : r.usd}</span><b className={`num ${cls(r.impactPct)}`}>{r.impactPct == null ? "–" : `${r.impactPct < 0.01 ? "<0.01" : r.impactPct.toFixed(2)}%`}</b></div>
        ))}
      </div>
    </div>
  );
}

export function GateList({ gate }: { gate: GateResult | null | undefined }) {
  if (!gate) return <p className="muted">This token was scouted before the quality gate existed.</p>;
  return gate.pass
    ? <p className="gate-ok"><span className="badge good">Passed every check</span></p>
    : <ul className="notes">{gate.fails.map(f => <li key={f} className="bad">{f}</li>)}</ul>;
}

export function DeepChecks({ deep }: { deep: DeepData | null | undefined }) {
  if (!deep) return null;
  const g = deep.holderGrowth7dPct, ins = deep.insiderTop10Pct, r = deep.range;
  const rows: [string, string, string, string?][] = [];
  if (g != null) rows.push(["Holder growth, 7 days", `${g >= 0 ? "+" : ""}${g.toFixed(0)}%`, g <= -5 ? "bad" : g >= 10 ? "good" : "warn"]);
  if (ins != null) rows.push(["Top 10, excluding pools", `${ins.toFixed(0)}%`, ins < 30 ? "good" : ins < 45 ? "warn" : "bad", "Skips wallets labelled as pools or programs"]);
  if (deep.totalLiquidityUsd != null) rows.push(["Liquidity, all pools", `${usd(deep.totalLiquidityUsd)}${deep.pools ? ` · ${deep.pools} pools` : ""}`, deep.totalLiquidityUsd >= 100_000 ? "good" : "warn"]);
  if (r) rows.push(["7-day range", `${r.fromHighPct.toFixed(0)}% from high`, r.run7dPct > 300 && r.fromHighPct > -10 ? "bad" : "good", `Up ${Math.round(r.run7dPct)}% from the 7-day low`]);
  if (!rows.length) return null;
  return (
    <ul className="checks" style={{ marginTop: 10 }}>
      {rows.map(([label, value, t, hint]) => (
        <li className="check" key={label}><span className={`ico ${t}`} aria-hidden="true" /><div><div>{label}</div>{hint && <div className="hint">{hint}</div>}</div><span className="num">{value}</span></li>
      ))}
    </ul>
  );
}
