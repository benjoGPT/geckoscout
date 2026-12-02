"use client";
import { Fragment, useEffect, useState } from "react";
import type { Scout } from "@/lib/types";
import AgentHeader, { ago } from "./AgentHeader";
import SwapPanel from "./SwapPanel";
import { ScoreBar, TokenIcon, VerdictBadge, useTokenIcons, usd, pct, tone } from "./ui";
import { rankScouts, rankScore, RANK_EXPLAINER } from "@/lib/scoring";

export default function Home() {
  const [scouts, setScouts] = useState<Scout[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const icons = useTokenIcons();
  useEffect(() => {
    fetch("/api/scouts").then(r => r.json()).then((s: Scout[]) => setScouts(rankScouts(s))).catch(() => setScouts([]));
  }, []);
  const at = scouts?.[0]?.scoutedAt;
  return (
    <main className="wrap">
      <AgentHeader />
      <div className="section-head" id="scouts">
        <h2>Latest scouts</h2>
        <span className="meta">{at ? `Updated ${ago(at)} · ` : ""}<span title={RANK_EXPLAINER}>ranked by risk-adjusted score</span></span>
      </div>
      {scouts == null && <p className="muted">Loading scouts…</p>}
      {scouts?.length === 0 && <p className="muted">No scouts yet.</p>}
      {!!scouts?.length && (
        <div className="list">
          <div className="list-head" aria-hidden="true">
            <span>#</span><span>Token</span><span>Verdict</span><span>Score</span><span className="r">Liquidity</span><span className="r">24h</span><span />
          </div>
          {scouts.map((s, i) => {
            const ch = s.pool.priceChangePct.h24, quote = s.pool.poolName.split(" / ")[1];
            const id = s.pool.poolAddress, isOpen = open === id;
            return (
              <Fragment key={id}>
                <div className={`row${isOpen ? " open" : ""}`}>
                  {/* The whole row links to the report; the Trade button sits above the link. */}
                  <a className="row-link" href={`/token/${encodeURIComponent(s.pool.tokenAddress)}`} aria-label={`${s.pool.tokenSymbol}: full report`} />
                  <span className="rank num">{i + 1}</span>
                  <div className="tok">
                    <div className="tok-name"><TokenIcon src={icons[s.pool.tokenAddress]} symbol={s.pool.tokenSymbol} size={22} /><span className="sym">{s.pool.tokenSymbol}</span><span className="pair">{quote ? `/ ${quote} · ` : ""}{s.pool.dex}</span></div>
                    {s.report && <div className="hl hide-sm-row">{s.report.headline}</div>}
                  </div>
                  {s.report && <div className="hl-m">{s.report.headline}</div>}
                  <div className="c-verdict"><VerdictBadge verdict={s.report?.verdict} /></div>
                  <div className="c-score">
                    <ScoreBar value={rankScore(s)} />
                    <div className="cell-sub num">opp {s.opportunity} · risk {s.risk}</div>
                  </div>
                  <span className="c-liq r num">{usd(s.pool.liquidityUsd)}</span>
                  <span className={`c-ch r num ${tone(ch)}`}>{pct(ch)}</span>
                  <div className="c-trade">
                    <button className="btn ghost sm" aria-expanded={isOpen} aria-controls={`trade-${id}`} onClick={() => setOpen(isOpen ? null : id)}>
                      {isOpen ? "Close" : "Trade"}
                    </button>
                  </div>
                </div>
                {isOpen && (
                  <div className="trade-drawer" id={`trade-${id}`}>
                    <SwapPanel mint={s.pool.tokenAddress} symbol={s.pool.tokenSymbol} pool={id} />
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      )}
      <p className="footer">Automated analysis, not financial advice. Micro-cap tokens are extremely risky and most go to zero. Never trade more than you can afford to lose.</p>
    </main>
  );
}
