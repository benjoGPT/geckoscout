"use client";
// One scout as a card. The front shows the essentials; on hover (or keyboard focus) a sheet slides up with the
// report headline and the checks behind the score. The whole card links to the full token page.
import type { Scout } from "@/lib/types";
import { rankScore, scoreBand, SCORE_NAME } from "@/lib/scoring";
import { gateReason } from "@/lib/gate";
import { TokenIcon, VerdictBadge, usd, pct, tone } from "./ui";

function Ring({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, Math.round(value))), r = 21, c = 2 * Math.PI * r, band = scoreBand(value);
  return (
    <div className={`ring ${band.tone}`} role="img" aria-label={`${SCORE_NAME} ${Math.round(value)} out of 100, ${band.label.toLowerCase()}`}>
      <svg viewBox="0 0 50 50" aria-hidden="true">
        <circle cx="25" cy="25" r={r} className="ring-track" />
        <circle cx="25" cy="25" r={r} className="ring-fill" strokeDasharray={`${(v / 100) * c} ${c}`} />
      </svg>
      <b className="num" aria-hidden="true">{v}</b>
    </div>
  );
}

/** 1h / 6h / 24h price change as three small bars around a zero line. */
function Momentum({ ch }: { ch: { h1: number; h6: number; h24: number } }) {
  const items = [["1h", ch.h1], ["6h", ch.h6], ["24h", ch.h24]] as const;
  const max = Math.max(20, ...items.map(([, v]) => Math.abs(v)));
  return (
    <div className="mom" role="img" aria-label={`Price change: 1h ${pct(ch.h1)}, 6h ${pct(ch.h6)}, 24h ${pct(ch.h24)}`}>
      {items.map(([k, v]) => (
        <div className="mom-col" key={k} aria-hidden="true">
          <div className="mom-bar"><span className={v >= 0 ? "up" : "down"} style={{ height: `${Math.max(4, (Math.abs(v) / max) * 50)}%` }} /></div>
          <span className="mom-k">{k}</span>
        </div>
      ))}
    </div>
  );
}

export default function ScoutCard({ s, icon, starred, onStar, screened }: {
  s: Scout; icon?: string | null; starred: boolean; onStar: () => void; screened: boolean;
}) {
  const p = s.pool, quote = p.poolName.split(" / ")[1], mint = p.tokenAddress;
  const top10 = s.deep?.insiderTop10Pct ?? s.info?.top10Pct ?? null;
  const fails = s.gate?.fails ?? [];
  return (
    <article className={`card${screened ? " screened" : ""}`}>
      <a className="card-link" href={`/token/${encodeURIComponent(mint)}`} aria-label={`${p.tokenSymbol}: open the full report`} />
      <button className={`star${starred ? " on" : ""}`} onClick={onStar} aria-pressed={starred} aria-label={`${starred ? "Unstar" : "Star"} ${p.tokenSymbol}`}>★</button>

      <div className="card-face">
        <div className="card-top">
          <TokenIcon src={icon} symbol={p.tokenSymbol} size={32} />
          <div className="card-name">
            <div className="sym">{p.tokenSymbol}</div>
            <div className="pair">{quote ? `${quote} · ` : ""}{p.dex}</div>
          </div>
        </div>
        <div className="card-mid">
          <Ring value={rankScore(s)} />
          <div className="card-ch">
            <b className={`num ${tone(p.priceChangePct.h24)}`}>{pct(p.priceChangePct.h24)}</b>
            <span>24h</span>
          </div>
          <Momentum ch={p.priceChangePct} />
        </div>
        <div className="card-foot">
          {screened ? <span className="badge muted">Screened out</span> : <VerdictBadge verdict={s.report?.verdict} />}
          <span className="num"><span className="k">Liq</span> {usd(p.liquidityUsd)}</span>
        </div>
      </div>

      <div className="card-more" aria-hidden="true">
        {s.report?.headline && <p className="card-hl">{s.report.headline}</p>}
        <dl className="card-kv">
          <div><dt>Opportunity</dt><dd className="num">{s.opportunity}</dd></div>
          <div><dt>Risk</dt><dd className={`num ${s.risk >= 50 ? "bad" : s.risk >= 35 ? "warn" : ""}`}>{s.risk}</dd></div>
          <div><dt>Volume 24h</dt><dd className="num">{usd(p.volume.h24)}</dd></div>
          <div><dt>Buyers 24h</dt><dd className="num">{p.txns24h.buyers.toLocaleString("en-US")}</dd></div>
          <div><dt>Top 10 hold</dt><dd className={`num ${top10 != null && top10 >= 35 ? "warn" : ""}`}>{top10 == null ? "–" : `${Math.round(top10)}%`}</dd></div>
          <div><dt>Age</dt><dd className="num">{p.ageHours == null ? "–" : p.ageHours < 48 ? `${Math.round(p.ageHours)}h` : `${Math.round(p.ageHours / 24)}d`}</dd></div>
        </dl>
        <div className="card-gate">
          {!s.gate ? null : s.gate.pass
            ? <><span className="dot good" />Passed the quality gate</>
            : <><span className="dot bad" />{gateReason(fails[0] ?? "Screened out")}{fails.length > 1 ? ` +${fails.length - 1}` : ""}</>}
        </div>
        <span className="card-cta">Full report <span aria-hidden="true">→</span></span>
      </div>
    </article>
  );
}
