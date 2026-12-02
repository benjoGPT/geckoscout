"use client";
// Shared UI pieces: logo, header, verdict badge, score bars, number formatting.
import dynamic from "next/dynamic";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import logo from "./logo.png";
import wordmark from "./wordmark.png";

// Wallet button touches window; load client-only to avoid hydration mismatch.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then(m => m.WalletMultiButton), { ssr: false });

/** One original gecko mark for both themes; preserve the source pixels. */
export function Logo({ size = 32, priority = false }: { size?: number; priority?: boolean }) {
  return <Image src={logo} alt="" width={size} height={size} priority={priority} unoptimized />;
}

/** Both themes use the same 480 × 120 artwork, without retracing the lettering.
 * Clip at the gaps between the mark and the two words; only the lettering changes tone.
 */
function BrandWordmark() {
  return (
    <svg className="wordmark" width="480" height="120" viewBox="0 0 480 120" role="img" aria-label="GeckoScout">
      <defs>
        <clipPath id="brand-mark-clip"><rect width="150" height="120" /></clipPath>
        <clipPath id="brand-gecko-clip"><rect x="150" width="175" height="120" /></clipPath>
        <clipPath id="brand-scout-clip"><rect x="325" width="155" height="120" /></clipPath>
        <clipPath id="brand-text-clip"><rect x="150" width="330" height="120" /></clipPath>
      </defs>
      <image href={wordmark.src} width="480" height="120" clipPath="url(#brand-mark-clip)" />
      <g className="wm-dark">
        <image href={wordmark.src} width="480" height="120" clipPath="url(#brand-text-clip)" />
      </g>
      <g className="wm-light">
        <image href={wordmark.src} width="480" height="120" clipPath="url(#brand-gecko-clip)" style={{ filter: "brightness(0.08)" }} />
        <image href={wordmark.src} width="480" height="120" clipPath="url(#brand-scout-clip)" style={{ filter: "brightness(0.55)" }} />
      </g>
    </svg>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const cur = (p: string) => (path === p ? "page" : undefined);
  return (
    <header className="site-header">
      <div className="wrap bar">
        <div className="brand">
          <a href="/" aria-label="GeckoScout home">
            <BrandWordmark />
          </a>
          <span className="credit">Built by <a href="https://benjobuilds.com" target="_blank" rel="noopener">@benjobuilds</a></span>
        </div>
        <nav className="nav" aria-label="Main">
          <a href="/" aria-current={cur("/")}>Scouts</a>
          <a href="/performance" aria-current={cur("/performance")}><span className="long">Track record</span><span className="short">Record</span></a>
        </nav>
        <ThemeToggle />
        <WalletMultiButton />
      </div>
    </header>
  );
}

const BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
const REPO = "https://github.com/benjoGPT/geckoscout";

/** One footer for every page: what this is, where to go next, and the disclaimer. */
export function SiteFooter() {
  const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="foot-grid">
          <div className="foot-about">
            <b>GeckoScout</b>
            <p>An autonomous AI agent that scouts long-tail Solana tokens with CoinGecko data and keeps a public record of every call. Built by <a href="https://benjobuilds.com" {...ext}>@benjobuilds</a> for the Long Tail Solana hackathon.</p>
          </div>
          <nav className="foot-col" aria-label="App">
            <span>App</span>
            <a href="/">Latest scouts</a>
            <a href="/performance">Track record</a>
            {BOT && <a href={`https://t.me/${BOT}`} {...ext}>Telegram bot</a>}
          </nav>
          <nav className="foot-col" aria-label="Project">
            <span>Project</span>
            <a href={REPO} {...ext}>Source code</a>
            <a href={`${REPO}/actions/workflows/agent.yml`} {...ext}>Agent runs</a>
            <a href="https://www.coingecko.com/en/api" {...ext}>Data: CoinGecko API</a>
          </nav>
        </div>
        <p className="foot-legal">Automated analysis, not financial advice. Micro-cap tokens are extremely risky and most go to zero. Never trade more than you can afford to lose. Returns shown are paper returns at the CoinGecko pool price.</p>
      </div>
    </footer>
  );
}

type Theme = "light" | "dark";
const currentTheme = (): Theme =>
  (document.documentElement.dataset.theme as Theme | undefined) ?? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");

/** Light/dark switch. Starts from the OS setting; a click is remembered (see the inline script in layout.tsx). */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => { setTheme(currentTheme()); }, []);
  const flip = () => {
    const next: Theme = currentTheme() === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    setTheme(next);
    window.dispatchEvent(new Event("themechange"));
  };
  const label = theme === "light" ? "Switch to dark mode" : "Switch to light mode";
  return (
    <button className="theme-toggle" onClick={flip} aria-label={label} title={label}>
      {theme === "light"
        ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
        : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>}
    </button>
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
    : kind === "opp" ? "var(--good)" : "var(--brand)";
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

// ---------- Token logos ----------
let iconsReq: Promise<Record<string, string | null>> | null = null;
/** Logos for all tokens on the site, fetched once per page load and shared by every TokenIcon. */
export function useTokenIcons() {
  const [icons, setIcons] = useState<Record<string, string | null>>({});
  useEffect(() => {
    iconsReq ??= fetch("/api/icons").then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    let live = true;
    iconsReq.then(m => { if (live) setIcons(m); });
    return () => { live = false; };
  }, []);
  return icons;
}

/** Round token logo; falls back to the symbol's first letter when there's no image or it fails to load. */
export function TokenIcon({ src, symbol, size = 24 }: { src?: string | null; symbol: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  return src && !broken
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className="tok-icon" src={src} alt="" width={size} height={size} style={style} referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} />
    : <span className="tok-icon tok-icon-fallback" style={style} aria-hidden="true">{symbol.slice(0, 1).toUpperCase()}</span>;
}
