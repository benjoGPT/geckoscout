// Shared formatting for every Telegram message, so numbers, verdicts and scores read the same everywhere.
// Layout convention: a bold title line, the key facts, a blank line, then links (and a disclaimer where needed).
import { scoreBand } from "./scoring";

/** Token names, descriptions and LLM text are attacker-influenced. Escape everything interpolated into HTML. */
export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** $950, $588K, $11.3M, $1.2B. */
export const usd = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
};

/** +12%, -5.2%, +0.4%: one decimal under 10%, none above. A change that rounds to zero is "0%". */
export const pct = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return "–";
  const d = Math.abs(x) < 10 ? 1 : 0, s = Math.abs(x).toFixed(d);
  return Number(s) === 0 ? "0%" : `${x > 0 ? "+" : "-"}${s}%`;
};

const VERDICTS: Record<string, string> = { small_allocation: "Small allocation", watchlist: "Watchlist", avoid: "Avoid" };
export const verdict = (v: string | null | undefined) => (v ? VERDICTS[v] ?? esc(v.replace(/_/g, " ")) : "");

/** "🟢 <b>74</b> Strong" */
export const scoreChip = (score: number) => { const b = scoreBand(score); return `${b.emoji} <b>${Math.round(score)}</b> ${b.label}`; };

export const ago = (iso: string | null | undefined, now = Date.now()) => {
  if (!iso) return "never";
  const m = (now - Date.parse(iso)) / 60000;
  return m < 60 ? `${Math.max(1, Math.round(m))}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "24 Nov, 06:55 UTC" */
export const when = (iso: string) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${iso.slice(11, 16)} UTC`; };

/** Chart · Solscan · RugCheck */
export const extLinks = (mint: string, pool: string) =>
  `<a href="https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}">Chart</a> · <a href="https://solscan.io/token/${encodeURIComponent(mint)}">Solscan</a> · <a href="https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}">RugCheck</a>`;

/** Join lines, dropping empty entries but keeping single blank lines ("\n" entries) as section breaks. */
export const lines = (...xs: (string | false | null | undefined)[]) =>
  xs.filter((x): x is string => typeof x === "string" && x !== "")
    .map(x => (x === "\n" ? "" : x))
    .filter((x, i, a) => x !== "" || (i > 0 && a[i - 1] !== "" && i < a.length - 1))
    .join("\n");
export const GAP = "\n";
