"use client";
import { useEffect, useState } from "react";

interface Status { lastScoutAt: string | null; scoutsInRun: number; picksTotal: number; picksMatured: number }
// Keep in sync with the SCOUT_EVERY_HOURS repo variable (set NEXT_PUBLIC_SCOUT_EVERY_HOURS in Vercel).
const SCOUT_EVERY_H = Number(process.env.NEXT_PUBLIC_SCOUT_EVERY_HOURS || 3);
const BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
const REPO = "https://github.com/benjoGPT/geckoscout";

function ago(iso: string) {
  const m = (Date.now() - Date.parse(iso)) / 60000;
  return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : `${(m / 60).toFixed(m < 600 ? 1 : 0)}h ago`;
}

const STEPS = [
  ["Discover", `Every ${SCOUT_EVERY_H}h, pulls trending + new Solana pools from CoinGecko's onchain API`],
  ["Score", "Rates each token on opportunity and risk: liquidity, buyers, holders, authorities"],
  ["Explain", "Claude writes a skeptical scout report and verdict from the numbers alone"],
  ["Keep score", "Logs every pick at scout time and tracks it hourly against SOL, in public"],
];

export default function AgentHeader() {
  const [st, setSt] = useState<Status | null>(null);
  useEffect(() => { fetch("/api/status").then(r => r.json()).then(setSt).catch(() => {}); }, []);
  // Scheduled runs can be delayed by GitHub; only call it late after 1.5x the interval.
  const lateH = SCOUT_EVERY_H * 1.5;
  const healthy = st?.lastScoutAt ? (Date.now() - Date.parse(st.lastScoutAt)) / 3.6e6 < lateH : false;
  return (
    <section>
      <p className="lede">
        An autonomous AI agent that scouts long-tail Solana tokens, explains what it finds in plain English, and keeps an honest public record of how its picks perform.
      </p>
      <div className="status-row">
        <span className="pill" role="status">
          <span className={`dot${healthy ? " live" : ""}`} style={{ background: st ? (healthy ? "var(--accent)" : "var(--warn)") : "var(--muted)" }} />
          <span>{st?.lastScoutAt
            ? <>Agent last ran <b>{ago(st.lastScoutAt)}</b> · every {SCOUT_EVERY_H}h · <span className="num">{st.picksTotal}</span> picks tracked{!healthy && " · run delayed"}</>
            : st ? "Agent hasn't run yet" : "Checking agent…"}</span>
        </span>
        <a href="/performance">Track record →</a>
        {BOT && <a href={`https://t.me/${BOT}`} target="_blank" rel="noopener noreferrer">Telegram alerts →</a>}
        <a href={REPO} target="_blank" rel="noopener noreferrer">Source →</a>
      </div>
      <ol className="steps">
        {STEPS.map(([t, d], i) => (
          <li key={t}>
            <div><span className="n num">0{i + 1}</span><b>{t}</b></div>
            <div className="d">{d}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
