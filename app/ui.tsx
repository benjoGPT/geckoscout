"use client";
// Shared UI pieces: logo, header, verdict badge, score bars, number formatting.
import dynamic from "next/dynamic";
import Image from "next/image";
import { usePathname } from "next/navigation";
import logo from "./logo.png";
import wordmark from "./wordmark.png";

// Wallet button touches window; load client-only to avoid hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then(m => m.WalletMultiButton), { ssr: false });

export function Logo({ size = 32, priority = false }: { size?: number; priority?: boolean }) {
  return <Image src={logo} alt="" width={size} height={size} priority={priority} />;
}

export function SiteHeader() {
  const path = usePathname();
  const cur = (p: string) => (path === p ? "page" : undefined);
  return (
    <header className="site-header">
      <div className="wrap bar">
        <div className="brand">
          <a href="/" aria-label="GeckoScout home"><Image src={wordmark} alt="GeckoScout" className="wordmark" priority /></a>
          <span className="credit">Built by <a href="https://benjobuilds.com" target="_blank" rel="noopener">@benjobuilds</a></span>
        </div>
        <nav className="nav" aria-label="Main">
          <a href="/" aria-current={cur("/")}>Scouts</a>
          <a href="/performance" aria-current={cur("/performance")}>Track record</a>
        </nav>
        <WalletMultiButton />
      </div>
    </header>
  );
}

export const VERDICT: Record<string, { label: string; tone: "good" | "warn" | "bad" }> = {
  avoid: { label: "Avoid", tone: "bad" },
  watchlist: { label: "Watchlist", tone: "warn" },
  small_allocation: { label: "Small allocation", tone: "good" },
};

export function VerdictBadge({ verdict }: { verdict?: string | null }) {
  const v = verdict ? VERDICT[verdict] : null;
  return v ? <span className={`badge ${v.tone}`}>{v.label}</span> : null;
}

/** Compact bar + number for the overall score (used in the scout list). */
export function ScoreBar({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="score" role="img" aria-label={`Score ${v} out of 100`}>
      <div className="bar" aria-hidden="true"><span style={{ width: `${v}%` }} /></div>
      <b className="num" aria-hidden="true">{v}</b>
    </div>
  );
}

/** Labelled 0-100 bar. Risk is "lower is better", so it's coloured by how bad it is. */
export function Meter({ label, value, kind }: { label: string; value: number; kind: "score" | "opp" | "risk" }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const color = kind === "risk" ? (v >= 50 ? "var(--bad)" : v >= 35 ? "var(--warn)" : "var(--good)")
    : kind === "opp" ? "var(--good)" : "linear-gradient(90deg, var(--brand-deep), var(--brand))";
  return (
    <div className="meter" role="img" aria-label={`${label} ${v} out of 100${kind === "risk" ? " (lower is safer)" : ""}`}>
      <div className="top" aria-hidden="true"><span>{label}</span><b className="num">{v}</b></div>
      <div className="bar" aria-hidden="true"><span style={{ width: `${v}%`, background: color }} /></div>
    </div>
  );
}

export const usd = (n: number | null | undefined) =>
  n == null ? "–" : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${n.toPrecision(3)}`;
export const pct = (x: number | null | undefined, d = 0) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`);
export const tone = (x: number | null | undefined) => (x == null ? "muted" : x >= 0 ? "good" : "bad");
