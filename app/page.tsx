"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Scout } from "@/lib/types";
import AgentHeader, { ago } from "./AgentHeader";
import SwapPanel from "./SwapPanel";
import { ScoreBar, TokenIcon, VerdictBadge, useTokenIcons, usd, pct, tone } from "./ui";
import { rankScouts, rankScore, RANK_EXPLAINER } from "@/lib/scoring";

type SortKey = "score" | "token" | "liq" | "ch";
const VERDICTS = [["all", "All"], ["small_allocation", "Small allocation"], ["watchlist", "Watchlist"], ["avoid", "Avoid"]] as const;
const STAR_KEY = "starred";

// Starred tokens live in this browser only (localStorage); every access is guarded so private mode still works.
function loadStars(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(STAR_KEY) ?? "[]")); } catch { return new Set(); }
}
function saveStars(s: Set<string>) { try { localStorage.setItem(STAR_KEY, JSON.stringify([...s])); } catch {} }

// Scouts from before the quality gate existed have no gate result: treat them as shown.
const passes = (s: Scout) => !s.gate || s.gate.pass;

export default function Home() {
  const [scouts, setScouts] = useState<Scout[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [verdict, setVerdict] = useState<(typeof VERDICTS)[number][0]>("all");
  const [showScreened, setShowScreened] = useState(false);
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [stars, setStars] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "score", dir: -1 });
  const search = useRef<HTMLInputElement>(null);
  const icons = useTokenIcons();

  useEffect(() => {
    fetch("/api/scouts").then(r => r.json()).then((s: Scout[]) => setScouts(rankScouts(s))).catch(() => setScouts([]));
    setStars(loadStars());
  }, []);
  // "/" focuses search, like most trading terminals. Escape clears it.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); search.current?.focus(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const toggleStar = (mint: string) => setStars(prev => {
    const next = new Set(prev);
    if (next.has(mint)) next.delete(mint); else next.add(mint);
    saveStars(next);
    return next;
  });

  const screenedCount = scouts?.filter(s => !passes(s)).length ?? 0;
  const rows = useMemo(() => {
    if (!scouts) return [];
    const ql = q.trim().toLowerCase().replace(/^\$/, "");
    const list = scouts.filter(s =>
      (showScreened || passes(s)) &&
      (verdict === "all" || s.report?.verdict === verdict) &&
      (!onlyStarred || stars.has(s.pool.tokenAddress)) &&
      (!ql || s.pool.tokenSymbol.toLowerCase().includes(ql) || s.pool.tokenAddress.toLowerCase() === ql));
    const val = (s: Scout): number | string =>
      sort.key === "token" ? s.pool.tokenSymbol.toLowerCase() : sort.key === "liq" ? s.pool.liquidityUsd : sort.key === "ch" ? s.pool.priceChangePct.h24 : rankScore(s);
    return [...list].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  }, [scouts, q, verdict, showScreened, onlyStarred, stars, sort]);

  const setSortKey = (key: SortKey) => setSort(s => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "token" ? 1 : -1 }));
  const Th = ({ k, label, right }: { k: SortKey; label: string; right?: boolean }) => (
    <button className={`th${right ? " r" : ""}${sort.key === k ? " on" : ""}`} onClick={() => setSortKey(k)}
      aria-label={`Sort by ${label}`} aria-pressed={sort.key === k}>
      {label}{sort.key === k && <span aria-hidden="true">{sort.dir === -1 ? " ↓" : " ↑"}</span>}
    </button>
  );

  const at = scouts?.[0]?.scoutedAt;
  const anyGate = scouts?.some(s => s.gate) ?? false;
  return (
    <main className="wrap">
      <AgentHeader />
      <div className="section-head" id="scouts">
        <h2>Latest scouts</h2>
        <span className="meta">{at ? `Updated ${ago(at)} · ` : ""}<span title={RANK_EXPLAINER}>ranked by risk-adjusted score</span></span>
      </div>

      {!!scouts?.length && (
        <div className="toolbar">
          <label className="search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input ref={search} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Escape") { setQ(""); e.currentTarget.blur(); } }}
              placeholder="Search symbol or address" aria-label="Search tokens" spellCheck={false} />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <div className="chips" role="group" aria-label="Filter by verdict">
            {VERDICTS.map(([v, label]) => <button key={v} className={`chip${verdict === v ? " on" : ""}`} aria-pressed={verdict === v} onClick={() => setVerdict(v)}>{label}</button>)}
            <button className={`chip${onlyStarred ? " on" : ""}`} aria-pressed={onlyStarred} onClick={() => setOnlyStarred(v => !v)}>★ Starred{stars.size ? ` ${stars.size}` : ""}</button>
            {anyGate && screenedCount > 0 && (
              <button className={`chip${showScreened ? " on" : ""}`} aria-pressed={showScreened} onClick={() => setShowScreened(v => !v)}>
                Screened out {screenedCount}
              </button>
            )}
          </div>
        </div>
      )}

      {scouts == null && <p className="muted">Loading scouts…</p>}
      {scouts?.length === 0 && <p className="muted">No scouts yet.</p>}
      {!!scouts?.length && !rows.length && (
        <div className="empty">
          {!showScreened && anyGate && !scouts.some(passes)
            ? <><b>No token passed the quality gate in the latest run.</b> That&apos;s the gate doing its job. <button className="text-btn" onClick={() => setShowScreened(true)}>Show the {screenedCount} screened out</button></>
            : <>Nothing matches these filters. <button className="text-btn" onClick={() => { setQ(""); setVerdict("all"); setOnlyStarred(false); }}>Clear filters</button></>}
        </div>
      )}
      {!!rows.length && (
        <div className="list">
          <div className="list-head">
            <span aria-hidden="true" /><Th k="token" label="Token" /><span>Verdict</span><Th k="score" label="Score" /><Th k="liq" label="Liquidity" right /><Th k="ch" label="24h" right /><span />
          </div>
          {rows.map(s => {
            const ch = s.pool.priceChangePct.h24, quote = s.pool.poolName.split(" / ")[1];
            const id = s.pool.poolAddress, isOpen = open === id, mint = s.pool.tokenAddress, starred = stars.has(mint);
            const screened = !passes(s);
            return (
              <Fragment key={id}>
                <div className={`row${isOpen ? " open" : ""}${screened ? " screened" : ""}`}>
                  {/* The whole row links to the report; the star and Trade buttons sit above the link. */}
                  <a className="row-link" href={`/token/${encodeURIComponent(mint)}`} aria-label={`${s.pool.tokenSymbol}: full report`} />
                  <button className={`star${starred ? " on" : ""}`} onClick={() => toggleStar(mint)} aria-pressed={starred} aria-label={`${starred ? "Unstar" : "Star"} ${s.pool.tokenSymbol}`}>★</button>
                  <div className="tok">
                    <div className="tok-name"><TokenIcon src={icons[mint]} symbol={s.pool.tokenSymbol} size={22} /><span className="sym">{s.pool.tokenSymbol}</span><span className="pair">{quote ? `/ ${quote} · ` : ""}{s.pool.dex}</span></div>
                    {s.report && <div className="hl hide-sm-row">{s.report.headline}</div>}
                  </div>
                  {s.report && <div className="hl-m">{s.report.headline}</div>}
                  <div className="c-verdict">
                    <VerdictBadge verdict={s.report?.verdict} />
                    {screened && <div className="cell-sub">Screened out</div>}
                  </div>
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
                    <SwapPanel mint={mint} symbol={s.pool.tokenSymbol} pool={id} liquidityUsd={s.pool.liquidityUsd} />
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
