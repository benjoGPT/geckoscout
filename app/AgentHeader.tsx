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
  ["Discover", "Every 3h, pulls trending + new Solana pools from CoinGecko's onchain API"],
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
  const link = { color: "#58a6ff" } as const;

  return (
    <section style={{ margin: "8px 0 20px" }}>
      <p style={{ fontSize: 16, margin: "0 0 12px", maxWidth: 720, lineHeight: 1.5 }}>
        An autonomous AI agent that scouts long-tail Solana tokens, explains what it finds in plain English, and keeps an honest public record of how its picks perform.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", fontSize: 13 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#121923", border: "1px solid #223", borderRadius: 14, padding: "5px 12px" }}>
          <span style={{ flex: "none", width: 8, height: 8, borderRadius: 999, background: st ? (healthy ? "#3fb950" : "#d29922") : "#8b949e" }} />
          <span>{st?.lastScoutAt
            ? <>Agent last ran <b>{ago(st.lastScoutAt)}</b> · runs every {SCOUT_EVERY_H}h · {st.picksTotal} picks tracked{!healthy && " · run delayed"}</>
            : st ? "Agent hasn't run yet" : "Checking agent…"}</span>
        </span>
        <a href="/performance" style={link}>Track record →</a>
        {BOT && <a href={`https://t.me/${BOT}`} target="_blank" rel="noopener noreferrer" style={link}>Telegram bot →</a>}
        <a href={REPO} target="_blank" rel="noopener noreferrer" style={link}>Source →</a>
      </div>
      <ol style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, listStyle: "none", padding: 0, margin: "16px 0 0" }}>
        {STEPS.map(([t, d], i) => (
          <li key={t} style={{ background: "#121923", border: "1px solid #223", borderRadius: 10, padding: 12, fontSize: 13 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}><span style={{ opacity: 0.5 }}>{i + 1}.</span> {t}</div>
            <div style={{ opacity: 0.75, lineHeight: 1.4 }}>{d}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
