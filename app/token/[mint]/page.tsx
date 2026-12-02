"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Pick, Scout } from "@/lib/types";
import { rankScore } from "@/lib/scoring";
import SwapPanel from "../../SwapPanel";
import { Meter, VerdictBadge, usd, pct, tone } from "../../ui";

const ago = (iso: string | null) => {
  if (!iso) return "unknown";
  const h = (Date.now() - Date.parse(iso)) / 3.6e6;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)}h ago` : `${(h / 24).toFixed(1)} days ago`;
};
const FRESH_HOURS = 6;

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [d, setD] = useState<{ scout: Scout | null; scoutedAt: string | null; picks: Pick[] } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/token/${encodeURIComponent(mint)}`).then(async r => { const j = await r.json(); if (!r.ok) setErr(j.error ?? "Not found"); else setD(j); });
  }, [mint]);

  if (err) return <main className="wrap"><div className="page-head"><a className="back" href="/">← All scouts</a><p>{err}.</p></div></main>;
  if (!d) return <main className="wrap"><div className="page-head"><p className="muted">Loading report…</p></div></main>;

  const s = d.scout, r = s?.report;
  const latestPick = d.picks.at(-1);
  const symbol = s?.pool.tokenSymbol ?? latestPick?.symbol ?? "token";
  const pool = s?.pool.poolAddress ?? latestPick?.poolAddress;
  const status = latestPick?.perf?.status;
  const dead = status === "dead" || status === "missing";
  const fresh = d.scoutedAt != null && (Date.now() - Date.parse(d.scoutedAt)) / 3.6e6 < FRESH_HOURS;
  const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
  const why = r?.why_interesting ?? s?.highlights ?? [], risks = r?.key_risks ?? s?.flags ?? [];

  return (
    <main className="wrap">
      <div className="page-head">
        <a className="back" href="/">← All scouts</a>
        <div className="token-title">
          <h1>{symbol}</h1>
          <VerdictBadge verdict={r?.verdict ?? latestPick?.verdict} />
        </div>
        <code className="addr">{mint}</code>
        <div className="ext">
          {pool && <a {...ext} href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}`}>Chart ↗</a>}
          <a {...ext} href={`https://solscan.io/token/${encodeURIComponent(mint)}`}>Solscan ↗</a>
          <a {...ext} href={`https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}`}>RugCheck ↗</a>
        </div>
      </div>

      {dead && (
        <div className="notice bad" style={{ marginBottom: 20 }}>
          <b>This token looks {status === "missing" ? "delisted" : "dead"}.</b> Since it was scouted, {status === "missing" ? "its pool stopped appearing in CoinGecko data" : "liquidity collapsed or the price fell 90%+"}. Trading is disabled here.
        </div>
      )}

      <div className="token-grid">
        <div style={{ display: "grid", gap: 20, minWidth: 0 }}>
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
                      <tr key={p.id}><td className="muted">{ago(p.pickedAt)}</td><td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td><td className="r num">{usd(p.entryPriceUsd)}</td>
                        <td className={`r num ${tone(ret)}`}>{pct(ret)}</td><td className="r num good hide-sm">{pct(p.perf?.peakReturnPct)}</td>
                        <td className={`r num ${tone(ex)}`}>{pct(ex)}</td></tr>);
                  })}</tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <aside className="side">
          {s && (
            <div className="panel">
              <div className="panel-title">Scores</div>
              <Meter label="Overall score" value={rankScore(s)} kind="score" />
              <Meter label="Opportunity" value={s.opportunity} kind="opp" />
              <Meter label="Risk" value={s.risk} kind="risk" />
            </div>
          )}
          {s && (
            <div className="panel">
              <div className="panel-title">Market</div>
              <dl className="kv">
                <dt>Liquidity</dt><dd className="num">{usd(s.pool.liquidityUsd)}</dd>
                <dt>Volume 24h</dt><dd className="num">{usd(s.pool.volume.h24)}</dd>
                <dt>FDV</dt><dd className="num">{usd(s.pool.fdvUsd)}</dd>
                <dt>Change 24h</dt><dd className={`num ${tone(s.pool.priceChangePct.h24)}`}>{pct(s.pool.priceChangePct.h24)}</dd>
                {s.info?.holderCount != null && <><dt>Holders</dt><dd className="num">{s.info.holderCount.toLocaleString()}</dd></>}
                {s.info?.top10Pct != null && <><dt>Top 10 wallets</dt><dd className="num">{s.info.top10Pct.toFixed(0)}%</dd></>}
              </dl>
              <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>As of {ago(d.scoutedAt)}{!fresh && " · stale, check the live chart"}</p>
            </div>
          )}
          {!dead && (
            <div className="panel">
              <div className="panel-title">Trade {symbol}</div>
              <SwapPanel mint={mint} symbol={symbol} pool={s?.pool.poolAddress} />
              <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>Live Jupiter quote, capped at $25 and 3% price impact. Your wallet signs; GeckoScout never holds funds.</p>
            </div>
          )}
        </aside>
      </div>
      <p className="footer">Automated analysis, not financial advice. Micro-cap tokens are extremely risky; most go to zero.</p>
    </main>
  );
}
