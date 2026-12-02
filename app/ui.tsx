"use client";
// Shared UI pieces: logo, header, verdict badge, score meters, number formatting.
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

// Wallet button touches window; load client-only to avoid hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then(m => m.WalletMultiButton), { ssr: false });

/** The mark: a gecko's eye (green iris, slit pupil), i.e. "the scout that's watching". */
export function GeckoMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#13261a" />
      <circle cx="16" cy="16" r="10" fill="#3fb950" />
      <circle cx="16" cy="16" r="10" fill="none" stroke="#7ee08a" strokeWidth="1.2" opacity=".6" />
      <ellipse cx="16" cy="16" rx="2.4" ry="8" fill="#0b0f14" />
      <circle cx="19.5" cy="11.5" r="1.6" fill="#e6edf3" opacity=".85" />
    </svg>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const cur = (p: string) => (path === p ? "page" : undefined);
  return (
    <header className="site-header">
      <div className="wrap bar" style={{ paddingBottom: 0 }}>
        <a href="/" className="brand" aria-label="GeckoScout home"><GeckoMark /> GeckoScout <span className="tag">long-tail Solana radar</span></a>
        <nav className="nav" aria-label="Main">
          <a href="/" aria-current={cur("/")} className="hide-sm">Scouts</a>
          <a href="/performance" aria-current={cur("/performance")}>Track record</a>
        </nav>
        <WalletMultiButton />
      </div>
    </header>
  );
}

export const VERDICT: Record<string, { label: string; tone: "good" | "warn" | "bad" }> = {
  avoid: { label: "AVOID", tone: "bad" },
  watchlist: { label: "WATCHLIST", tone: "warn" },
  small_allocation: { label: "SMALL ALLOCATION", tone: "good" },
};

export function VerdictBadge({ verdict }: { verdict?: string | null }) {
  const v = verdict ? VERDICT[verdict] : null;
  return v ? <span className={`badge ${v.tone}`}>{v.label}</span> : null;
}

/** 0-100 bar. Risk is "lower is better", so it's coloured by how bad it is. */
export function Meter({ label, value, kind }: { label: string; value: number; kind: "score" | "opp" | "risk" }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const color = kind === "risk" ? (v >= 50 ? "var(--bad)" : v >= 35 ? "var(--warn)" : "var(--accent)")
    : kind === "opp" ? "var(--accent)" : "var(--link)";
  return (
    <div role="img" aria-label={`${label} ${v} out of 100${kind === "risk" ? " (lower is safer)" : ""}`}>
      <div className="meter-row" aria-hidden="true"><span>{label}</span><b className="num">{v}</b></div>
      <div className="meter" aria-hidden="true"><span style={{ width: `${v}%`, background: color }} /></div>
    </div>
  );
}

export function ScoreMeters({ score, opp, risk }: { score: number; opp: number; risk: number }) {
  return (
    <div className="meters">
      <Meter label="Score" value={score} kind="score" />
      <Meter label="Opportunity" value={opp} kind="opp" />
      <Meter label="Risk" value={risk} kind="risk" />
    </div>
  );
}

export const usd = (n: number | null | undefined) =>
  n == null ? "?" : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${n.toPrecision(3)}`;
export const pct = (x: number | null | undefined, d = 0) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);
export const tone = (x: number | null | undefined) => (x == null ? "muted" : x >= 0 ? "good" : "bad");
