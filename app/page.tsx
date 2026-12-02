"use client";
import { useEffect, useState } from "react";
import type { Scout } from "@/lib/types";
import SwapPanel from "./SwapPanel";
import AgentHeader from "./AgentHeader";
import { ScoreMeters, VerdictBadge, usd, pct, tone } from "./ui";
import { rankScouts, rankScore, RANK_EXPLAINER } from "@/lib/scoring";

export default function Home() {
  const [scouts, setScouts] = useState<Scout[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/scouts").then(r => r.json()).then((s: Scout[]) => setScouts(rankScouts(s))).catch(() => setScouts([]));
  }, []);
  return (
    <main className="wrap">
      <AgentHeader />
      <h2>Latest scouts</h2>
      <p className="muted tiny">{RANK_EXPLAINER}. Tap a card for the full Claude report and pick history.</p>
      {scouts == null && <p className="muted">Loading scouts…</p>}
      {scouts?.length === 0 && <p className="muted">No scouts yet.</p>}
      <div className="scout-grid">
        {scouts?.map(s => {
          const r = s.report, id = s.pool.poolAddress;
          const reason = r?.why_interesting[0] ?? s.highlights[0];
          const risk = r?.key_risks[0] ?? s.flags[0];
          const ch = s.pool.priceChangePct.h24;
          return (
            <article key={id} className="card scout">
              <div className="scout-top">
                <a className="stretched scout-name" href={`/token/${encodeURIComponent(s.pool.tokenAddress)}`}>
                  {s.pool.tokenSymbol}<span className="scout-dex">{s.pool.poolName.split(" / ")[1] ? `/ ${s.pool.poolName.split(" / ")[1]}` : ""} · {s.pool.dex}</span>
                </a>
                <VerdictBadge verdict={r?.verdict} />
              </div>
              {r && <p className="headline">{r.headline}</p>}
              {!r && <div style={{ height: 12 }} />}
              <ScoreMeters score={rankScore(s)} opp={s.opportunity} risk={s.risk} />
              <div className="facts">
                <span>Liq <b>{usd(s.pool.liquidityUsd)}</b></span>
                <span>Vol 24h <b>{usd(s.pool.volume.h24)}</b></span>
                <span>FDV <b>{usd(s.pool.fdvUsd)}</b></span>
                <span>24h <b className={tone(ch)}>{pct(ch)}</b></span>
              </div>
              {(reason || risk) && (
                <div className="points">
                  {reason && <div className="good" title={reason}>✓ {reason}</div>}
                  {risk && <div className="warn" title={risk}>⚠ {risk}</div>}
                </div>
              )}
              <div className="card-actions above">
                <a href={`/token/${encodeURIComponent(s.pool.tokenAddress)}`} tabIndex={-1} aria-hidden="true">Full report →</a>
                <button className="linkish" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
                  {open === id ? "Hide trade" : "Trade…"}
                </button>
              </div>
              {open === id && <div className="above"><SwapPanel mint={s.pool.tokenAddress} symbol={s.pool.tokenSymbol} pool={id} /></div>}
            </article>
          );
        })}
      </div>
      <p className="footer-note">Automated analysis, not financial advice. Micro-cap tokens are extremely risky and most go to zero. Never trade more than you can afford to lose.</p>
    </main>
  );
}
