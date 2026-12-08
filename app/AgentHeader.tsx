"use client";
import { useEffect, useState } from "react";
import { Logo } from "./ui";

interface Status { lastScoutAt: string | null; scoutsInRun: number; picksTotal: number; picksMatured: number }
// Keep in sync with the SCOUT_EVERY_HOURS repo variable (set NEXT_PUBLIC_SCOUT_EVERY_HOURS in Vercel).
const SCOUT_EVERY_H = Number(process.env.NEXT_PUBLIC_SCOUT_EVERY_HOURS || 3);
const BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
const REPO = "https://github.com/benjoGPT/geckoscout";

export function ago(iso: string) {
  const m = (Date.now() - Date.parse(iso)) / 60000;
  return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : `${(m / 60).toFixed(m < 600 ? 1 : 0)}h ago`;
}

const STEPS = [
  ["Discover", `Every ${SCOUT_EVERY_H}h it pulls trending and new Solana pools from CoinGecko's onchain API.`],
  ["Score", "Each token is rated on opportunity and risk: liquidity, buyers, holders, authorities."],
  ["Explain", "Claude writes a sceptical report and verdict from the numbers alone."],
  ["Keep score", "Every pick is logged and tracked hourly against SOL, in public."],
];

export default function AgentHeader() {
  const [st, setSt] = useState<Status | null>(null);
  useEffect(() => { fetch("/api/status").then(r => r.json()).then(setSt).catch(() => {}); }, []);
  // Scheduled runs can be delayed by GitHub; only call it late after 1.5x the interval.
  const healthy = st?.lastScoutAt ? (Date.now() - Date.parse(st.lastScoutAt)) / 3.6e6 < SCOUT_EVERY_H * 1.5 : false;

  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">Autonomous AI agent · Solana</div>
          <h1>Long-tail Solana tokens, <em>scouted and scored</em> by AI.</h1>
          <p className="sub">GeckoScout finds small Solana tokens on CoinGecko, has Claude explain the risks in plain English, and keeps an honest public record of how every pick performs.</p>
          <div className="hero-actions">
            <a className="btn primary" href="#scouts-list" style={{ height: 44, padding: "0 20px" }}>View today&apos;s scouts <span className="arrow" aria-hidden="true">→</span></a>
            <a className="text-link" href="/performance">Track record <span className="arrow" aria-hidden="true">→</span></a>
            {BOT && (
              <a className="text-link" href={`https://t.me/${BOT}`} target="_blank" rel="noopener noreferrer">
                <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M21.9 4.3 18.7 19.4c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1 1.4 11.6c-1-.3-1-1 .2-1.5L20.6 2.8c.9-.3 1.6.2 1.3 1.5z"/></svg>
                Telegram alerts
              </a>
            )}
          </div>
          <div className="status" role="status">
            <span className={`dot ${st ? (healthy ? "live" : "late") : ""}`} />
            {st?.lastScoutAt
              ? <span>Last run {ago(st.lastScoutAt)} · every {SCOUT_EVERY_H}h · <span className="num">{st.picksTotal}</span> picks tracked{!healthy && " · run delayed"} · <a className="link" href={REPO} target="_blank" rel="noopener noreferrer">Source</a></span>
              : <span>{st ? "Agent hasn't run yet" : "Checking agent…"}</span>}
          </div>
        </div>
        <div className="hero-art"><Logo size={360} priority /></div>
      </section>
      <ol className="steps">
        {STEPS.map(([t, d], i) => (
          <li key={t}><span className="n num">0{i + 1}</span><b>{t}</b><p>{d}</p></li>
        ))}
      </ol>
    </>
  );
}
