import type { Pick, Scout } from "./types";
import { SITE_URL, tokenUrl } from "./config";
import { rankScore } from "./scoring";
import { esc, usd, pct, verdict, scoreChip, when, extLinks, lines, GAP } from "./tgfmt";
export { esc } from "./tgfmt";

const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN ?? "";
export const CHAT_ID = () => process.env.TELEGRAM_CHAT_ID ?? "";
const API = (m: string) => `https://api.telegram.org/bot${TOKEN()}/${m}`;

// Alert thresholds (env-tunable). Deliberately strict: an alert channel that cries wolf gets muted.
const MIN_OPP = () => Number(process.env.ALERT_MIN_OPP ?? 70);
const MAX_RISK = () => Number(process.env.ALERT_MAX_RISK ?? 45);
export const MAX_ALERTS_PER_RUN = Number(process.env.ALERT_MAX_PER_RUN ?? 3);

export function shouldAlert(s: Scout): boolean {
  if (s.report?.verdict === "avoid") return false;
  if (s.gate && !s.gate.pass) return false;   // only tokens that clear the quality gate are alerted
  return s.opportunity >= MIN_OPP() && s.risk <= MAX_RISK();
}

export function formatPickAlert(s: Scout): string {
  const p = s.pool, r = s.report;
  return lines(
    `🦎 <b>New pick: ${esc(p.tokenSymbol)}</b>`,
    r && `<i>${esc(r.headline)}</i>`,
    GAP,
    `${scoreChip(rankScore(s))}${r ? ` · ${verdict(r.verdict)} · ${esc(r.confidence)} confidence` : ""}`,
    `Opportunity ${s.opportunity} · Risk ${s.risk}`,
    `${usd(p.liquidityUsd)} liquidity · ${usd(p.volume.h24)} volume 24h · ${pct(p.priceChangePct.h24)} 24h`,
    GAP,
    r && esc(r.summary),
    r && GAP,
    ...(r?.why_interesting ?? s.highlights).slice(0, 2).map(x => `✅ ${esc(x)}`),
    ...(r?.key_risks ?? s.flags).slice(0, 2).map(x => `⚠️ ${esc(x)}`),
    GAP,
    `<a href="${tokenUrl(p.tokenAddress)}"><b>Full report &amp; swap →</b></a> · ${extLinks(p.tokenAddress, p.poolAddress)}`,
    `<code>${esc(p.tokenAddress)}</code>`,
    "<i>Automated analysis, not financial advice.</i>",
  ).slice(0, 3900);
}

const pickedAs = (p: Pick) => `Picked ${when(p.pickedAt)}${p.verdict ? ` as ${verdict(p.verdict)}` : ""}.`;

export function formatBrokenAlert(p: Pick, reason: string): string {
  const perf = p.perf!;
  return lines(
    `⚠️ <b>${esc(p.symbol)}: the call has broken</b>`,
    `${esc(reason)}.`,
    GAP,
    `Since the pick: <b>${pct(perf.returnPct)}</b> · liquidity ${usd(p.entryLiquidityUsd)} → ${usd(perf.liquidityUsd)}`,
    pickedAs(p),
    GAP,
    `<a href="${tokenUrl(p.tokenAddress)}">Live check →</a> · ${extLinks(p.tokenAddress, p.poolAddress)}`,
    "<i>GeckoScout keeps tracking it either way. Not financial advice.</i>",
  );
}

export function formatDeadAlert(p: Pick): string {
  const perf = p.perf!;
  return lines(
    `🚨 <b>${esc(p.symbol)} looks dead</b>`,
    `Since the pick: <b>${pct(perf.returnPct)}</b> · liquidity ${usd(p.entryLiquidityUsd)} → ${usd(perf.liquidityUsd)}`,
    pickedAs(p),
    GAP,
    `<a href="${tokenUrl(p.tokenAddress)}">Pick history →</a> · ${extLinks(p.tokenAddress, p.poolAddress)}`,
    "<i>Logged to the track record as a loss.</i>",
  );
}

/** Send via Bot API. With no credentials configured, prints to console (dry run) so everything works offline. */
/** `silent` delivers without a notification sound (used for routine run summaries). */
/** `markup` is an inline keyboard (buttons under the message). */
export async function send(html: string, chatId = CHAT_ID(), opts: { silent?: boolean; markup?: object } = {}): Promise<boolean> {
  if (!TOKEN() || !chatId) { console.log("[telegram dry-run]\n" + html.replace(/<[^>]+>/g, "") + "\n"); return false; }
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API("sendMessage"), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true }, disable_notification: !!opts.silent,
        ...(opts.markup ? { reply_markup: opts.markup } : {}) }),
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
  return lines(
    `🦎 <b>Scout run done</b> · ${runKind(env)} · ${hhmm(at)}`,
    `${r.candidates} candidates → ${r.reports} reports → ${r.added} new pick${r.added === 1 ? "" : "s"} · ${r.alerted} alert${r.alerted === 1 ? "" : "s"}`,
    r.added === 0 && "<i>No new picks: the top tokens were already picked in the last 7 days.</i>",
    r.top && `Top now: <a href="${tokenUrl(r.top.pool.tokenAddress)}"><b>${esc(r.top.pool.tokenSymbol)}</b></a> · ${scoreChip(rankScore(r.top))}`,
    `${r.picksTotal} picks tracked · ${link ? `<a href="${link}">Run log</a> · ` : ""}<a href="${SITE_URL}">Open app</a>`,
  );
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

/** Raw Bot API call (editMessageText, answerCallbackQuery, getMe...). Returns the parsed reply, or null on failure. */
export async function tgApi(method: string, body: object = {}): Promise<any> {
  if (!TOKEN()) { console.log(`[telegram dry-run] ${method}`, JSON.stringify(body).slice(0, 300)); return null; }
  try {
    const res = await fetch(API(method), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j: any = await res.json().catch(() => null);
    if (!res.ok || !j?.ok) { console.error(`telegram ${method} failed ${res.status}:`, String(j?.description ?? "").slice(0, 200)); return null; }
    return j.result;
  } catch (e) { console.error(`telegram ${method} error:`, (e as Error).message); return null; }
}
