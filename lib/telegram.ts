import type { Pick, Scout } from "./types";
import { SITE_URL, tokenUrl } from "./config";
import { rankScore, scoreBand, SCORE_NAME } from "./scoring";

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
  if (s.gate && !s.gate.pass) return false;   // only tokens that clear the quality gate are alerted
  return s.opportunity >= MIN_OPP() && s.risk <= MAX_RISK();
}

const links = (mint: string, pool: string) =>
  `<a href="https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}">Chart</a> · <a href="https://solscan.io/token/${encodeURIComponent(mint)}">Solscan</a> · <a href="https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}">RugCheck</a>`;

export function formatPickAlert(s: Scout): string {
  const p = s.pool, r = s.report;
  const lines = [
    `🦎 <b>GeckoScout: ${esc(p.tokenSymbol)}</b>${r ? ` — ${esc(r.verdict.replace("_", " ").toUpperCase())}` : ""}`,
    r ? `<i>${esc(r.headline)}</i>` : "",
    `${scoreBand(rankScore(s)).emoji} ${SCORE_NAME} <b>${rankScore(s)}</b> · Opportunity ${s.opportunity} · Risk ${s.risk}${r ? ` · Confidence ${esc(r.confidence)}` : ""}`,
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

export function formatBrokenAlert(p: Pick, reason: string): string {
  const perf = p.perf!;
  return [
    `⚠️ <b>${esc(p.symbol)}: the call has broken</b>`,
    `${esc(reason)}. Return since pick: <b>${pctS(perf.returnPct)}</b> · Liquidity ${usd(p.entryLiquidityUsd)} → ${usd(perf.liquidityUsd)}`,
    `Picked ${esc(p.pickedAt.slice(0, 16).replace("T", " "))} UTC${p.verdict ? ` as ${esc(p.verdict.replace("_", " "))}` : ""}.`,
    `<a href="${tokenUrl(p.tokenAddress)}">Live check →</a> · ` + links(p.tokenAddress, p.poolAddress),
    "<i>Not financial advice. GeckoScout tracks this pick to the end either way.</i>",
  ].join("\n");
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
/** `silent` delivers without a notification sound (used for routine run summaries). */
export async function send(html: string, chatId = CHAT_ID(), opts: { silent?: boolean } = {}): Promise<boolean> {
  if (!TOKEN() || !chatId) { console.log("[telegram dry-run]\n" + html.replace(/<[^>]+>/g, "") + "\n"); return false; }
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API("sendMessage"), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true }, disable_notification: !!opts.silent }),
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

// ---------- Run heartbeat ----------
type Env = Record<string, string | undefined>;
/** Link to this GitHub Actions run (empty when run locally). */
export const runLink = (env: Env = process.env) =>
  env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : "";
/** "scheduled" / "manual" / "local", so the summary shows whether GitHub's own timer fired. */
export const runKind = (env: Env = process.env) =>
  env.GITHUB_EVENT_NAME === "schedule" ? "scheduled" : env.GITHUB_EVENT_NAME === "workflow_dispatch" ? "manual" : env.GITHUB_EVENT_NAME ? env.GITHUB_EVENT_NAME : "local";
const hhmm = (d: Date) => d.toISOString().slice(11, 16) + " UTC";

export interface RunStats { candidates: number; reports: number; added: number; alerted: number; picksTotal: number; top: Scout | null }

/** Sent (silently) after every scout run, so a quiet chat means "nothing worth alerting", not "didn't run". */
export function formatRunSummary(r: RunStats, at = new Date(), env: Env = process.env): string {
  const link = runLink(env);
  return [
    `🦎 <b>Scout run done</b> · ${runKind(env)} · ${hhmm(at)}`,
    `${r.candidates} candidates → ${r.reports} reports → ${r.added} new pick${r.added === 1 ? "" : "s"} · ${r.alerted} alert${r.alerted === 1 ? "" : "s"}`,
    r.added === 0 ? "<i>No new picks: the top tokens were already picked in the last 7 days.</i>" : "",
    r.top ? `Top now: <a href="${tokenUrl(r.top.pool.tokenAddress)}"><b>${esc(r.top.pool.tokenSymbol)}</b></a> · ${scoreBand(rankScore(r.top)).emoji} ${rankScore(r.top)} (opp ${r.top.opportunity} / risk ${r.top.risk})` : "",
    `${r.picksTotal} picks tracked · ${link ? `<a href="${link}">Run log</a> · ` : ""}<a href="${SITE_URL}">Open app</a>`,
  ].filter(Boolean).join("\n");
}

/** Sent (with sound) when a scheduled job crashes or can't reach its data. */
export function formatRunFailure(job: "scout" | "track", err: unknown, at = new Date(), env: Env = process.env): string {
  const msg = err instanceof Error ? err.message : String(err);
  const link = runLink(env);
  return [
    `⚠️ <b>GeckoScout ${job} run failed</b> · ${runKind(env)} · ${hhmm(at)}`,
    `<code>${esc(msg.slice(0, 300))}</code>`,
    link ? `<a href="${link}">Open the run log →</a>` : "",
  ].filter(Boolean).join("\n");
}

/** Keep the bot's "/" menu in step with COMMANDS. Reads first, so it only writes when something changed. */
export async function syncCommands(commands: { command: string; description: string }[]): Promise<void> {
  if (!TOKEN()) return;
  const want = commands.map(c => ({ command: c.command, description: c.description }));
  const have: any = await fetch(API("getMyCommands")).then(r => r.json()).catch(() => null);
  if (JSON.stringify(have?.result ?? null) === JSON.stringify(want)) return;
  const res = await fetch(API("setMyCommands"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commands: want }) });
  console.log(res.ok ? "Telegram command menu updated." : `setMyCommands failed ${res.status}`);
}
