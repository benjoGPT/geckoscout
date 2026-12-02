"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Pick, Scout } from "@/lib/types";
import { rankScore } from "@/lib/scoring";
import SwapPanel from "../../SwapPanel";
import { ScoreMeters, VerdictBadge, usd, pct, tone } from "../../ui";

const ago = (iso: string | null) => {
  if (!iso) return "unknown";
  const h = (Date.now() - Date.parse(iso)) / 3.6e6;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)}h ago` : `${(h / 24).toFixed(1)} days ago`;
};
const FRESH_HOURS = 6;   // older scout data isn't used as a price reference for the swap preview

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [d, setD] = useState<{ scout: Scout | null; scoutedAt: string | null; picks: Pick[] } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/token/${encodeURIComponent(mint)}`).then(async r => { const j = await r.json(); if (!r.ok) setErr(j.error ?? "Not found"); else setD(j); });
  }, [mint]);

  if (err) return <main className="wrap"><p style={{ marginTop: 24 }}><a href="/">← Scouts</a></p><p>{err}.</p></main>;
  if (!d) return <main className="wrap"><p className="muted" style={{ marginTop: 24 }}>Loading report…</p></main>;

  const s = d.scout, r = s?.report;
  const latestPick = d.picks.at(-1);
  const symbol = s?.pool.tokenSymbol ?? latestPick?.symbol ?? "token";
  const pool = s?.pool.poolAddress ?? latestPick?.poolAddress;
  const status = latestPick?.perf?.status;
  const dead = status === "dead" || status === "missing";
  const fresh = d.scoutedAt != null && (Date.now() - Date.parse(d.scoutedAt)) / 3.6e6 < FRESH_HOURS;
  const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

  return (
    <main className="wrap">
      <p className="small" style={{ margin: "16px 0 0" }}><a href="/">← Scouts</a></p>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
        <h1 style={{ margin: 0 }}>{symbol}</h1>
        <VerdictBadge verdict={r?.verdict ?? latestPick?.verdict} />
      </div>
      <code className="tiny muted" style={{ display: "block", wordBreak: "break-all", marginTop: 6 }}>{mint}</code>
      <div className="small" style={{ display: "flex", gap: 14, flexWrap: "wrap", margin: "8px 0 4px" }}>
        {pool && <a {...ext} href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}`}>Chart ↗</a>}
        <a {...ext} href={`https://solscan.io/token/${encodeURIComponent(mint)}`}>Solscan ↗</a>
        <a {...ext} href={`https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}`}>RugCheck ↗</a>
      </div>

      {dead && (
        <div className="notice bad">
          <b>⚠ This token looks {status === "missing" ? "delisted" : "dead"}.</b> Since it was scouted, {status === "missing" ? "its pool stopped appearing in CoinGecko data" : "liquidity collapsed or the price fell 90%+"}. Trading is disabled here.
        </div>
      )}

      {s && (
        <section className="card" style={{ marginTop: 12 }}>
          <div className="tiny muted" style={{ marginBottom: 10 }}>Scout data as of {ago(d.scoutedAt)}{!fresh && " (stale: check the live chart)"}</div>
          <ScoreMeters score={rankScore(s)} opp={s.opportunity} risk={s.risk} />
          <div className="facts">
            <span>Liq <b>{usd(s.pool.liquidityUsd)}</b></span>
            <span>Vol 24h <b>{usd(s.pool.volume.h24)}</b></span>
            <span>FDV <b>{usd(s.pool.fdvUsd)}</b></span>
            <span>24h <b className={tone(s.pool.priceChangePct.h24)}>{pct(s.pool.priceChangePct.h24)}</b></span>
            {s.info?.holderCount != null && <span>Holders <b>{s.info.holderCount.toLocaleString()}</b></span>}
            {s.info?.top10Pct != null && <span>Top 10 hold <b>{s.info.top10Pct.toFixed(0)}%</b></span>}
          </div>
          {r ? (
            <div style={{ marginTop: 16 }}>
              <h2 style={{ margin: "0 0 6px" }}>{r.headline}</h2>
              <p style={{ color: "#c9d4df" }}>{r.summary}</p>
              <div className="points" style={{ gap: 4 }}>
                {r.why_interesting.map(h => <div key={h} className="good" style={{ whiteSpace: "normal" }}>✓ {h}</div>)}
                {r.key_risks.map(f => <div key={f} className="warn" style={{ whiteSpace: "normal" }}>⚠ {f}</div>)}
              </div>
              <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>{r.verdict_reason} <span className="tiny">· confidence: {r.confidence}</span></p>
            </div>
          ) : (
            <div className="points" style={{ gap: 4 }}>
              {s.highlights.map(h => <div key={h} className="good" style={{ whiteSpace: "normal" }}>✓ {h}</div>)}
              {s.flags.map(f => <div key={f} className="warn" style={{ whiteSpace: "normal" }}>⚠ {f}</div>)}
            </div>
          )}
        </section>
      )}

      {d.picks.length > 0 && (
        <>
          <h2>Pick history</h2>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Picked</th><th className="hide-sm">Verdict</th><th className="num">Entry</th><th className="num">Return</th><th className="num hide-sm">Peak</th><th className="num">vs SOL</th><th className="hide-sm">Status</th></tr></thead>
              <tbody>{d.picks.map(p => {
                const ret = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
                const ex = ret != null && sol != null ? ret - sol : null;
                return (
                  <tr key={p.id}><td className="muted">{ago(p.pickedAt)}</td><td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td><td className="num">{usd(p.entryPriceUsd)}</td>
                    <td className={`num ${tone(ret)}`} style={{ fontWeight: 600 }}>{pct(ret)}</td><td className="num good hide-sm">{pct(p.perf?.peakReturnPct)}</td>
                    <td className={`num ${tone(ex)}`}>{pct(ex)}</td>
                    <td className="hide-sm muted">{p.perf?.status ?? "untracked"}</td></tr>);
              })}</tbody>
            </table>
          </div>
        </>
      )}

      {!dead && (
        <section className="card" style={{ marginTop: 24 }}>
          <div className="card-title">Trade {symbol}</div>
          <p className="tiny muted" style={{ margin: 0 }}>Live Jupiter quote. Capped at $25 and 3% price impact. Your wallet signs; GeckoScout never holds funds.</p>
          <SwapPanel mint={mint} symbol={symbol} pool={s?.pool.poolAddress} />
        </section>
      )}
      <p className="footer-note">Automated analysis, not financial advice. Micro-cap tokens are extremely risky; most go to zero.</p>
    </main>
  );
}
