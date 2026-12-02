import type { Pick, Scout } from "./types";
import { tokenUrl } from "./config";

const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN ?? "";
export const CHAT_ID = () => process.env.TELEGRAM_CHAT_ID ?? "";
const API = (m: string) => `https://api.telegram.org/bot${TOKEN()}/${m}`;

// Alert thresholds (env-tunable). Deliberately strict: an alert channel that cries wolf gets muted.
const MIN_OPP = () => Number(process.env.ALERT_MIN_OPP ?? 70);
const MAX_RISK = () => Number(process.env.ALERT_MAX_RISK ?? 45);
export const MAX_ALERTS_PER_RUN = Number(process.env.ALERT_MAX_PER_RUN ?? 3);

/** Token names, descriptions and LLM text are attacker-influenced. Escape everything interpolated into HTML. */
export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const usd = (n: number | null | undefined) => (n == null ? "?" : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}k`);
const pctS = (n: number | null | undefined, d = 0) => (n == null ? "–" : `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`);

export function shouldAlert(s: Scout): boolean {
  if (s.report?.verdict === "avoid") return false;
  return s.opportunity >= MIN_OPP() && s.risk <= MAX_RISK();
}

const links = (mint: string, pool: string) =>
  `<a href="https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}">Chart</a> · <a href="https://solscan.io/token/${encodeURIComponent(mint)}">Solscan</a> · <a href="https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}">RugCheck</a>`;

export function formatPickAlert(s: Scout): string {
  const p = s.pool, r = s.report;
  const lines = [
    `🦎 <b>GeckoScout: ${esc(p.tokenSymbol)}</b>${r ? ` — ${esc(r.verdict.replace("_", " ").toUpperCase())}` : ""}`,
    r ? `<i>${esc(r.headline)}</i>` : "",
    `Opportunity <b>${s.opportunity}</b> · Risk <b>${s.risk}</b>${r ? ` · Confidence ${esc(r.confidence)}` : ""}`,
    `Liq ${usd(p.liquidityUsd)} · Vol24h ${usd(p.volume.h24)} · FDV ${usd(p.fdvUsd)} · 24h ${pctS(p.priceChangePct.h24)}`,
    "",
    r ? esc(r.summary) : "",
    ...(r?.why_interesting ?? s.highlights).slice(0, 3).map(x => `✅ ${esc(x)}`),
    ...(r?.key_risks ?? s.flags).slice(0, 3).map(x => `⚠️ ${esc(x)}`),
    "",
    `📊 <a href="${tokenUrl(p.tokenAddress)}"><b>Full report &amp; swap preview →</b></a>`,
    links(p.tokenAddress, p.poolAddress),
    `<code>${esc(p.tokenAddress)}</code>`,
    "<i>Automated analysis, not financial advice. Micro-caps often go to zero.</i>",
  ];
  return lines.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n").slice(0, 3900);
}

export function formatDeadAlert(p: Pick): string {
  const perf = p.perf!;
  return [
    `🚨 <b>${esc(p.symbol)} looks dead</b>`,
    `Return since scout: <b>${pctS(perf.returnPct)}</b> · Liquidity ${usd(p.entryLiquidityUsd)} → ${usd(perf.liquidityUsd)}`,
    `Picked ${esc(p.pickedAt.slice(0, 16).replace("T", " "))} UTC${p.verdict ? ` as ${esc(p.verdict.replace("_", " "))}` : ""}.`,
    `<a href="${tokenUrl(p.tokenAddress)}">Pick history →</a> · ` + links(p.tokenAddress, p.poolAddress),
    "<i>Logged to the track record as a loss.</i>",
  ].join("\n");
}

/** Send via Bot API. With no credentials configured, prints to console (dry run) so everything works offline. */
export async function send(html: string, chatId = CHAT_ID()): Promise<boolean> {
  if (!TOKEN() || !chatId) { console.log("[telegram dry-run]\n" + html.replace(/<[^>]+>/g, "") + "\n"); return false; }
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API("sendMessage"), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
    });
    if (res.ok) return true;
    if (res.status === 429) {                       // respect Telegram's retry_after
      const j: any = await res.json().catch(() => ({}));
      await new Promise(r => setTimeout(r, ((j?.parameters?.retry_after ?? 2) + 0.5) * 1000));
      continue;
    }
    console.error(`telegram send failed ${res.status}:`, (await res.text()).slice(0, 200).replace(TOKEN(), "***"));
    return false;
  }
  return false;
}
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
