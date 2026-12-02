"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import type { Pick, Scout } from "@/lib/types";
import { rankScore } from "@/lib/scoring";
import SwapPanel from "../../SwapPanel";
import { Meter, VerdictBadge, usd, pct, tone, VERDICT } from "../../ui";

const PriceChart = dynamic(() => import("../../PriceChart"), { ssr: false, loading: () => <div className="chart"><div className="chart-box"><div className="chart-msg">Loading chart…</div></div></div> });

const ago = (iso: string | null) => {
  if (!iso) return "unknown";
  const h = (Date.now() - Date.parse(iso)) / 3.6e6;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)}h ago` : `${(h / 24).toFixed(1)} days ago`;
};
const age = (h: number | null | undefined) => h == null ? "–" : h < 48 ? `${Math.round(h)} hours` : h < 24 * 60 ? `${Math.round(h / 24)} days` : `${(h / 24 / 30).toFixed(1)} months`;
const price = (p: number | null | undefined) => p == null ? "–" : p >= 1 ? `$${p.toFixed(3)}` : `$${p.toPrecision(4)}`;
const count = (n: number) => n.toLocaleString();
const FRESH_HOURS = 6;

/** Two-sided bar, e.g. buys vs sells. */
function Split({ left, right, leftLabel, rightLabel }: { left: number; right: number; leftLabel: string; rightLabel: string }) {
  const tot = left + right, l = tot ? (left / tot) * 100 : 50;
  return (
    <div className="split">
      <div className="split-top"><span><b className="num good">{count(left)}</b> {leftLabel}</span><span>{rightLabel} <b className="num bad">{count(right)}</b></span></div>
      <div className="split-bar" role="img" aria-label={`${leftLabel} ${Math.round(l)}%, ${rightLabel} ${Math.round(100 - l)}%`}>
        <span style={{ width: `${l}%`, background: "var(--good)" }} /><span style={{ width: `${100 - l}%`, background: "var(--bad)" }} />
      </div>
    </div>
  );
}

type Tone = "good" | "warn" | "bad" | "muted";
function Check({ t, label, value, hint }: { t: Tone; label: string; value: string; hint?: string }) {
  const icon = t === "good" ? "✓" : t === "bad" ? "✕" : t === "warn" ? "!" : "?";
  return (
    <li className="check">
      <span className={`ico ${t}`} aria-hidden="true">{icon}</span>
      <div><div>{label}</div>{hint && <div className="hint">{hint}</div>}</div>
      <span className={`num ${t === "muted" ? "muted" : ""}`}>{value}</span>
    </li>
  );
}

const BREAKDOWN_LABELS: Record<string, string> = {
  liquidity: "Liquidity", activity: "Trading activity", momentum: "Momentum", distribution: "Holder spread", legitimacy: "Legitimacy", age: "Maturity",
};

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [d, setD] = useState<{ scout: Scout | null; scoutedAt: string | null; picks: Pick[] } | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    fetch(`/api/token/${encodeURIComponent(mint)}`).then(async r => { const j = await r.json(); if (!r.ok) setErr(j.error ?? "Not found"); else setD(j); });
  }, [mint]);
  const entries = useMemo(() => (d?.picks ?? []).map(p => ({ at: p.pickedAt, price: p.entryPriceUsd, label: `Picked${p.verdict ? ` · ${VERDICT[p.verdict]?.label ?? ""}` : ""}` })), [d]);

  if (err) return <main className="wrap"><div className="page-head"><a className="back" href="/">← All scouts</a><p>{err}.</p></div></main>;
  if (!d) return <main className="wrap"><div className="page-head"><p className="muted">Loading report…</p></div></main>;

  const s = d.scout, r = s?.report, P = s?.pool, info = s?.info;
  const latestPick = d.picks.at(-1);
  const symbol = P?.tokenSymbol ?? latestPick?.symbol ?? "token";
  const pool = P?.poolAddress ?? latestPick?.poolAddress;
  const status = latestPick?.perf?.status;
  const dead = status === "dead" || status === "missing";
  const fresh = d.scoutedAt != null && (Date.now() - Date.parse(d.scoutedAt)) / 3.6e6 < FRESH_HOURS;
  const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
  const why = r?.why_interesting ?? s?.highlights ?? [], risks = r?.key_risks ?? s?.flags ?? [];
  const turnover = P && P.liquidityUsd > 0 ? P.volume.h24 / P.liquidityUsd : null;
  const liqFdv = P?.fdvUsd ? (P.liquidityUsd / P.fdvUsd) * 100 : null;
  const quote = P?.poolName.split(" / ")[1];
  const auth = (v: boolean | null | undefined): Tone => v == null ? "muted" : v ? "good" : "bad";

  return (
    <main className="wrap">
      <div className="page-head token-head">
        <a className="back" href="/">← All scouts</a>
        <div className="token-top">
          <div>
            <div className="token-title"><h1>{symbol}</h1><VerdictBadge verdict={r?.verdict ?? latestPick?.verdict} /></div>
            <div className="token-meta">
              {quote && <span>{symbol} / {quote}</span>}{P?.dex && <span>{P.dex}</span>}
              <code title={mint}>{mint.slice(0, 4)}…{mint.slice(-4)}</code>
              <button className="copy" onClick={() => navigator.clipboard?.writeText(mint).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })} aria-label="Copy token address">{copied ? "Copied" : "Copy"}</button>
            </div>
          </div>
          {P && (
            <div className="token-price">
              <div className="num big">{price(P.priceUsd)}</div>
              <div className={`num ${tone(P.priceChangePct.h24)}`}>{pct(P.priceChangePct.h24, 1)} <span className="muted">24h</span></div>
            </div>
          )}
        </div>
      </div>

      {dead && (
        <div className="notice bad" style={{ marginBottom: 20 }}>
          <b>This token looks {status === "missing" ? "delisted" : "dead"}.</b> Since it was scouted, {status === "missing" ? "its pool stopped appearing in CoinGecko data" : "liquidity collapsed or the price fell 90%+"}. Trading is disabled here.
        </div>
      )}

      {P && (
        <div className="stats glance">
          <div className="stat"><div className="label">Liquidity</div><div className="value num">{usd(P.liquidityUsd)}</div></div>
          <div className="stat"><div className="label">Volume 24h</div><div className="value num">{usd(P.volume.h24)}</div></div>
          <div className="stat"><div className="label">FDV</div><div className="value num">{usd(P.fdvUsd)}</div></div>
          <div className="stat"><div className="label">Holders</div><div className="value num">{info?.holderCount != null ? count(info.holderCount) : "–"}</div></div>
          <div className="stat"><div className="label">Pool age</div><div className="value">{age(P.ageHours)}</div></div>
          <div className="stat"><div className="label">Score</div><div className="value num">{s ? rankScore(s) : "–"}<span className="muted" style={{ fontSize: 14 }}> /100</span></div></div>
        </div>
      )}

      <section className="panel chart-panel">
        <div className="panel-row">
          <div className="panel-title" style={{ margin: 0 }}>Price</div>
          <div className="ext">
            {pool && <a {...ext} href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}`}>GeckoTerminal ↗</a>}
            <a {...ext} href={`https://solscan.io/token/${encodeURIComponent(mint)}`}>Solscan ↗</a>
            <a {...ext} href={`https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}`}>RugCheck ↗</a>
          </div>
        </div>
        <PriceChart mint={mint} entries={entries} />
      </section>

      <div className="token-grid">
        <div className="main-col">
          {s && (
            <article className="panel report">
              <div className="panel-title">Claude&apos;s report</div>
              {r ? <h2>{r.headline}</h2> : <h2>No written report for this scout</h2>}
              {r && <p className="summary">{r.summary}</p>}
              <div className="pts">
                {why.length > 0 && <div className="why"><h3 className="good">Why it&apos;s interesting</h3><ul>{why.map(h => <li key={h}>{h}</li>)}</ul></div>}
                {risks.length > 0 && <div className="risk"><h3 className="warn">Key risks</h3><ul>{risks.map(f => <li key={f}>{f}</li>)}</ul></div>}
              </div>
              {r && <p className="verdict-line"><b style={{ color: "var(--text)" }}>Verdict:</b> {r.verdict_reason} <span className="muted">· confidence {r.confidence}</span></p>}
            </article>
          )}

          {P && (
            <section className="panel">
              <div className="panel-title">Trading activity</div>
              <div className="tf-table" role="table" aria-label="Price change and volume by window">
                <div role="row" className="tf-row head"><span role="columnheader" /><span role="columnheader">1h</span><span role="columnheader">6h</span><span role="columnheader">24h</span></div>
                <div role="row" className="tf-row"><span role="rowheader">Price change</span>
                  {(["h1", "h6", "h24"] as const).map(k => <span key={k} role="cell" className={`num ${tone(P.priceChangePct[k])}`}>{pct(P.priceChangePct[k], 1)}</span>)}</div>
                <div role="row" className="tf-row"><span role="rowheader">Volume</span>
                  {(["h1", "h6", "h24"] as const).map(k => <span key={k} role="cell" className="num">{usd(P.volume[k])}</span>)}</div>
              </div>
              <div className="split-grid">
                <div><div className="sub-title">Trades, 24h</div><Split left={P.txns24h.buys} right={P.txns24h.sells} leftLabel="buys" rightLabel="sells" /></div>
                <div><div className="sub-title">Unique wallets, 24h</div><Split left={P.txns24h.buyers} right={P.txns24h.sellers} leftLabel="buyers" rightLabel="sellers" /></div>
              </div>
              <dl className="kv ratios">
                <dt>Volume ÷ liquidity <span className="hint">how many times the pool turned over today</span></dt><dd className="num">{turnover != null ? `${turnover.toFixed(1)}×` : "–"}</dd>
                <dt>Liquidity ÷ FDV <span className="hint">under ~5% means big sells move price hard</span></dt><dd className={`num ${liqFdv != null && liqFdv < 5 ? "warn" : ""}`}>{liqFdv != null ? `${liqFdv.toFixed(1)}%` : "–"}</dd>
                {P.marketCapUsd != null && <><dt>Market cap</dt><dd className="num">{usd(P.marketCapUsd)}</dd></>}
              </dl>
            </section>
          )}

          {d.picks.length > 0 && (
            <section>
              <div className="panel-title" style={{ marginTop: 8 }}>Pick history</div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Picked</th><th className="hide-sm">Verdict</th><th className="r">Entry</th><th className="r">Return</th><th className="r hide-sm">Peak</th><th className="r">vs SOL</th></tr></thead>
                  <tbody>{d.picks.map(p => {
                    const ret = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
                    const ex = ret != null && sol != null ? ret - sol : null;
                    return (
                      <tr key={p.id}><td className="muted">{ago(p.pickedAt)}</td><td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td><td className="r num">{price(p.entryPriceUsd)}</td>
                        <td className={`r num ${tone(ret)}`}>{pct(ret)}</td><td className="r num good hide-sm">{pct(p.perf?.peakReturnPct)}</td>
                        <td className={`r num ${tone(ex)}`}>{pct(ex)}</td></tr>);
                  })}</tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <aside className="side">
          {!dead && (
            <div className="panel">
              <div className="panel-title">Trade {symbol}</div>
              <SwapPanel mint={mint} symbol={symbol} pool={P?.poolAddress} />
              <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>Live Jupiter quote, capped at $25 and 3% price impact. Your wallet signs; GeckoScout never holds funds.</p>
            </div>
          )}
          {s && (
            <div className="panel">
              <div className="panel-title">Scores</div>
              <Meter label="Overall" value={rankScore(s)} kind="score" />
              <Meter label="Opportunity" value={s.opportunity} kind="opp" />
              <Meter label="Risk (lower is safer)" value={s.risk} kind="risk" />
              <div className="sub-title" style={{ marginTop: 18 }}>What drives the score</div>
              <ul className="mini-bars">
                {Object.entries(s.breakdown).map(([k, v]) => (
                  <li key={k}><span>{BREAKDOWN_LABELS[k] ?? k}</span><span className="mini"><span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></span><b className="num">{Math.round(v)}</b></li>
                ))}
              </ul>
            </div>
          )}
          {s && (
            <div className="panel">
              <div className="panel-title">Safety checks</div>
              <ul className="checks">
                <Check t={auth(info?.mintAuthorityRenounced)} label="Mint authority" value={info?.mintAuthorityRenounced == null ? "Unknown" : info.mintAuthorityRenounced ? "Renounced" : "Active"} hint="Active means more tokens can be printed" />
                <Check t={auth(info?.freezeAuthorityRenounced)} label="Freeze authority" value={info?.freezeAuthorityRenounced == null ? "Unknown" : info.freezeAuthorityRenounced ? "Renounced" : "Active"} hint="Active means wallets can be frozen" />
                <Check t={info?.top10Pct == null ? "muted" : info.top10Pct < 30 ? "good" : info.top10Pct < 50 ? "warn" : "bad"} label="Top 10 wallets hold" value={info?.top10Pct != null ? `${info.top10Pct.toFixed(0)}%` : "–"} />
                <Check t={P?.ageHours == null ? "muted" : P.ageHours < 24 ? "bad" : P.ageHours < 24 * 7 ? "warn" : "good"} label="Pool age" value={age(P?.ageHours)} />
                <Check t={info ? (info.hasWebsite && info.hasTwitter ? "good" : info.hasWebsite || info.hasTwitter ? "warn" : "bad") : "muted"} label="Website / X account"
                  value={info ? [info.hasWebsite && "Site", info.hasTwitter && "X"].filter(Boolean).join(" + ") || "None" : "–"} />
                <Check t={info?.gtScore == null ? "muted" : info.gtScore >= 60 ? "good" : info.gtScore >= 40 ? "warn" : "bad"} label="GeckoTerminal score" value={info?.gtScore != null ? `${Math.round(info.gtScore)}/100` : "–"} />
              </ul>
              <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>From scout data {ago(d.scoutedAt)}{!fresh && " · may be stale"}.</p>
            </div>
          )}
        </aside>
      </div>
      <p className="footer">Automated analysis, not financial advice. Micro-cap tokens are extremely risky; most go to zero.</p>
    </main>
  );
}
