"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Scout } from "@/lib/types";
import AgentHeader, { ago } from "./AgentHeader";
import ScoutCard from "./ScoutCard";
import { useTokenIcons } from "./ui";
import { rankScouts, rankScore, RANK_EXPLAINER, SCORE_NAME } from "@/lib/scoring";

type SortKey = "score" | "token" | "liq" | "ch";
const SORTS: [SortKey, string][] = [["score", "Score"], ["ch", "24h change"], ["liq", "Liquidity"], ["token", "Name"]];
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
  const [q, setQ] = useState("");
  const [verdict, setVerdict] = useState<(typeof VERDICTS)[number][0]>("all");
  const [showScreened, setShowScreened] = useState(false);
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [stars, setStars] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortKey>("score");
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
      sort === "token" ? s.pool.tokenSymbol.toLowerCase() : sort === "liq" ? s.pool.liquidityUsd : sort === "ch" ? s.pool.priceChangePct.h24 : rankScore(s);
    const dir = sort === "token" ? 1 : -1;
    return [...list].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  }, [scouts, q, verdict, showScreened, onlyStarred, stars, sort]);

  const at = scouts?.[0]?.scoutedAt;
  const anyGate = scouts?.some(s => s.gate) ?? false;
  return (
    <main className="wrap">
      <AgentHeader />
      <div className="section-head" id="scouts">
        <h2>Latest scouts</h2>
        <span className="meta">{at ? `Updated ${ago(at)} · ` : ""}<span title={RANK_EXPLAINER}>ranked by {SCORE_NAME}</span></span>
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
          <label className="sort">
            <span>Sort</span>
            <select value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="Sort scouts">
              {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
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
        <div className="cards">
          {rows.map(s => (
            <ScoutCard key={s.pool.poolAddress} s={s} icon={icons[s.pool.tokenAddress]} screened={!passes(s)}
              starred={stars.has(s.pool.tokenAddress)} onStar={() => toggleStar(s.pool.tokenAddress)} />
          ))}
        </div>
      )}
      <p className="footer">Automated analysis, not financial advice. Micro-cap tokens are extremely risky and most go to zero. Never trade more than you can afford to lose.</p>
    </main>
  );
}
