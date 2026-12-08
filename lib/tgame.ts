// Rug or Rocket in Telegram.
// DMs: /play sends ONE message and edits it in place, token by token. The answers so far ride along in the buttons'
// callback data ("rr:20261209:rc:-100123"), so the bot keeps no state between taps (it runs serverless).
// Groups: /play posts a button that opens the bot in a DM with the group attached, so the player's score also counts
// on that group's /board, and nobody's calls are spoiled in the group chat.
import { tgApi, send } from "./telegram";
import { esc, lines, GAP, usd } from "./tgfmt";
import { SITE_URL } from "./config";
import { getSet, submit, board, season, type SetView } from "./play";
import { cleanName, dayKey, OUTCOME_EMOJI, OUTCOME_LABEL, RULES, shareText, type Outcome, type PuzzleToken } from "./game";

const CODE: Record<Outcome, string> = { rug: "r", chop: "c", rocket: "k" };
const DECODE: Record<string, Outcome> = { r: "rug", c: "chop", k: "rocket" };

export interface Cb { day: string; answers: Outcome[]; group: string | null }
/** Callback data is capped at 64 bytes by Telegram: "rr:YYYYMMDD:<answers>:<group id or ->". */
export const encodeCb = (c: Cb) => `rr:${c.day.replace(/-/g, "")}:${c.answers.map(a => CODE[a]).join("")}:${c.group ?? "-"}`;
export function decodeCb(data: string): Cb | null {
  const m = /^rr:(\d{4})(\d{2})(\d{2}):([rck]{0,5}):(-|-?\d{1,20})$/.exec(data);
  if (!m) return null;
  return { day: `${m[1]}-${m[2]}-${m[3]}`, answers: [...m[4]].map(ch => DECODE[ch]), group: m[5] === "-" ? null : m[5] };
}
/** Deep-link payload for a group: "g-100123" (Telegram allows A-Z a-z 0-9 _ - in /start payloads). */
export const groupFromStart = (arg: string) => (/^g-?\d{1,20}$/.test(arg) ? arg.slice(1) : null);

const BARS = "▁▂▃▄▅▆▇█";
/** A text sparkline of the closes, resampled to `width` points. */
export function sparkline(closes: number[], width = 16): string {
  if (closes.length < 2) return "";
  const pts = Array.from({ length: Math.min(width, closes.length) }, (_, i) => closes[Math.round((i * (closes.length - 1)) / (Math.min(width, closes.length) - 1))]);
  const lo = Math.min(...pts), hi = Math.max(...pts);
  return pts.map(v => BARS[hi > lo ? Math.round(((v - lo) / (hi - lo)) * (BARS.length - 1)) : 3]).join("");
}

const n = (x: number | null) => (x == null ? "–" : x >= 1e3 ? `${(x / 1e3).toFixed(x >= 1e4 ? 0 : 1)}K` : String(x));
const c = (x: number | null) => (x == null ? "–" : `${x > 0 ? "+" : ""}${x}%`);
const yn = (b: boolean | null, good: string, bad: string) => (b == null ? "❔ unknown" : b ? `✅ ${good}` : `⚠️ ${bad}`);

export function tokenMessage(v: Pick<SetView, "number" | "tokens">, t: PuzzleToken): string {
  const s = t.stats, closes = t.chart.map(k => k.c), first = closes[0];
  const run = first ? Math.round((100 / first - 1) * 100) : null;
  return lines(
    `🦎 <b>Rug or Rocket #${v.number}</b> · ${esc(t.label)} (${t.slot}/${v.tokens.length})`,
    GAP,
    closes.length > 1 && `<code>${sparkline(closes)}</code>  last ${Math.round(-t.chart[0].m / 60)}h to T: <b>${c(run)}</b>`,
    `Age ${s.ageHours == null ? "unknown" : s.ageHours < 48 ? `${s.ageHours}h` : `${Math.round(s.ageHours / 24)} days`} · liquidity ${usd(s.liquidityUsd)} · mcap ${usd(s.mcapUsd)}`,
    `Volume 24h ${usd(s.volume24hUsd)} · change 1h ${c(s.change.h1)} · 6h ${c(s.change.h6)} · 24h ${c(s.change.h24)}`,
    `Buyers/sellers 24h ${n(s.buyers24h)}/${n(s.sellers24h)} · buys/sells 1h ${n(s.buys1h)}/${n(s.sells1h)}`,
    s.flow1h && `Flow 1h: ${usd(s.flow1h.buyUsd)} bought, ${usd(s.flow1h.sellUsd)} sold${s.flow1h.bigSells ? `, ${s.flow1h.bigSells} big sells` : ""}`,
    `Holders ${n(s.holders)}${s.holderGrowth7dPct != null ? ` (${c(s.holderGrowth7dPct)} 7d)` : ""} · top 10 hold ${s.insiderTop10Pct ?? s.top10Pct ?? "–"}${(s.insiderTop10Pct ?? s.top10Pct) != null ? "%" : ""}`,
    `Mint ${yn(s.mintRenounced, "renounced", "active")} · Freeze ${yn(s.freezeRenounced, "renounced", "active")}`,
    `Website ${s.hasWebsite == null ? "–" : s.hasWebsite ? "yes" : "no"} · X ${s.hasTwitter == null ? "–" : s.hasTwitter ? "yes" : "no"}`,
    GAP,
    `<i>${OUTCOME_EMOJI.rocket} +${RULES.rocketPct}% or more at T+${RULES.horizonHours}h · ${OUTCOME_EMOJI.rug} ${RULES.rugPct}% or worse · ${OUTCOME_EMOJI.chop} in between</i>`,
  );
}

const keyboard = (cb: Cb) => ({
  inline_keyboard: [
    (["rug", "chop", "rocket"] as Outcome[]).map(o => ({ text: `${OUTCOME_EMOJI[o]} ${OUTCOME_LABEL[o]}`, callback_data: encodeCb({ ...cb, answers: [...cb.answers, o] }) })),
    [{ text: "See the candle chart ↗", url: SITE_URL }],
  ],
});

export function resultMessage(v: SetView): string {
  const r = v.reveal!, play = r.play!, size = v.tokens.length;
  const gs = r.geckoScore;
  return lines(
    `🦎 <b>Rug or Rocket #${v.number}</b> · you <b>${play.score}/${size}</b> · Gecko <b>${gs ?? "–"}/${size}</b>`,
    gs == null ? "The Gecko sat this one out." : play.score > gs ? "You beat the Gecko. 🏆" : play.score === gs ? "Dead heat with the Gecko." : "The Gecko wins this one.",
    GAP,
    ...r.tokens.flatMap((t, i) => {
      const mine = play.answers[i], g = r.gecko[i], bd = r.breakdowns[i];
      const move = t.reason === "pool_gone" ? "pool gone" : t.reason === "liquidity_pulled" ? "liquidity pulled" : c(t.returnPct == null ? null : Math.round(t.returnPct));
      return [
        `<b>${esc(t.label.replace("Token ", ""))}. ${esc(t.symbol)}</b>: ${OUTCOME_EMOJI[t.outcome]} ${OUTCOME_LABEL[t.outcome]} ${move}`,
        `You ${OUTCOME_EMOJI[mine]} ${mine === t.outcome ? "✓" : "✗"} · Gecko ${g ? `${OUTCOME_EMOJI[g.call]} ${g.call === t.outcome ? "✓" : "✗"}` : "–"}${bd ? ` · <i>${esc(bd.headline)}</i>` : ""}`,
      ];
    }),
    GAP,
    v.streak && v.streak.current >= 2 && `🔥 ${v.streak.current}-day streak${v.streak.best > v.streak.current ? ` (best ${v.streak.best})` : ""}`,
    `<code>${esc(shareText(v, play.correct, gs, SITE_URL, v.streak?.current ?? 0))}</code>`,
    GAP,
    `/board for today's leaderboard · /season for humans vs the Gecko · next set at 00:00 UTC`,
  );
}

const playerOf = (from: any) => ({ playerId: `tg:${from.id}`, name: cleanName([from.first_name, from.last_name].filter(Boolean).join(" ") || from.username, `Player ${String(from.id).slice(-4)}`) });

let botName: string | null = (process.env.TELEGRAM_BOT_USERNAME ?? "").replace(/^@/, "") || null;
async function botUsername(): Promise<string | null> { return (botName ??= (await tgApi("getMe"))?.username ?? null); }

/** /play (and /start g-123) in a DM: start or show today's set. In a group: a button to play in DM. */
export async function startPlay(chatId: string, chatType: string, from: any, group: string | null): Promise<void> {
  if (chatType !== "private") {
    const bot = await botUsername();
    if (!bot) { await send("Message me directly and send /play to play today's set.", chatId); return; }
    await send(lines(
      "🦎 <b>Rug or Rocket</b>",
      "Five real Solana tokens, names hidden. Call Rug, Rocket or Chop, then see if you beat the Gecko.",
      "You play in a DM so nobody's calls get spoiled here. Your score counts on this group's /board.",
    ), chatId, { markup: { inline_keyboard: [[{ text: "Play today's set", url: `https://t.me/${bot}?start=g${chatId}` }]] } });
    return;
  }
  const me = playerOf(from), today = dayKey(new Date());
  const v = await getSet(today, me.playerId).catch(() => null);
  if (!v) { await send("Today's set isn't ready yet. The agent needs 24h to know how its tokens did. Try again later.", chatId); return; }
  if (v.reveal?.play) {
    const again = group ? await submit({ day: today, ...me, answers: v.reveal.play.answers, chats: [group] }) : v;   // attach the group
    await send(lines(group ? "You'd already played today: your score now counts on that group's /board too." : "You've already played today.", GAP, resultMessage(again)), chatId);
    return;
  }
  await send(tokenMessage(v, v.tokens[0]), chatId, { markup: keyboard({ day: today, answers: [], group }) });
}

/** A button tap. Either shows the next token, or locks in and shows the result. */
export async function handleCallback(cq: any): Promise<void> {
  const cb = decodeCb(String(cq?.data ?? "")), msg = cq?.message;
  const answer = (text?: string) => tgApi("answerCallbackQuery", { callback_query_id: cq.id, ...(text ? { text, show_alert: true } : {}) });
  if (!cb || !msg || !cq.from) { await answer(); return; }
  const edit = (text: string, markup?: object) => tgApi("editMessageText", {
    chat_id: msg.chat.id, message_id: msg.message_id, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}),
  });
  const today = dayKey(new Date());
  if (cb.day !== today) { await answer("That set has closed. Send /play for today's."); return; }
  const me = playerOf(cq.from);
  const v = await getSet(today, me.playerId);
  if (!v) { await answer("Today's set isn't ready yet."); return; }
  if (v.reveal?.play) { await answer(); await edit(resultMessage(v)); return; }
  if (cb.answers.length < v.tokens.length) {
    await answer();
    await edit(tokenMessage(v, v.tokens[cb.answers.length]), keyboard(cb));
    return;
  }
  const done = await submit({ day: today, ...me, answers: cb.answers, chats: cb.group ? [cb.group] : undefined });
  await answer();
  await edit(resultMessage(done));
}

/** /board: today's leaderboard (this group's players only, in a group). */
export async function boardText(chatId: string): Promise<string> {
  const isGroup = chatId.startsWith("-");
  const b = await board(dayKey(new Date()), null, { chatId: isGroup ? chatId : undefined, limit: 10 });
  if (!b) return "Today's set isn't ready yet.";
  if (!b.players) return isGroup ? "Nobody here has played today's set yet. Send /play." : "Nobody has played today's set yet. Send /play.";
  return lines(
    `🏆 <b>Rug or Rocket #${b.number}</b>${isGroup ? " · this group" : ""}`,
    `${b.players} player${b.players === 1 ? "" : "s"} · average ${b.avg!.toFixed(1)}/5${b.geckoScore != null ? ` · 🦎 Gecko ${b.geckoScore}/5 · ${b.beatGecko} beat it` : ""}`,
    GAP,
    ...b.rows.map(r => `${r.rank}. ${esc(r.name)} <b>${r.score}/5</b>`),
    GAP,
    `<a href="${SITE_URL}/#board">Full leaderboard →</a>`,
  );
}

/** /season: humans vs the Gecko over every finished day. */
export async function seasonText(): Promise<string> {
  const s = await season();
  if (!s.days.length) return "The season starts once the first daily set is over. Send /play for today's.";
  const pctOf = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  return lines(
    "🦎 <b>Season: humans vs the Gecko</b>",
    `${s.days.length} day${s.days.length === 1 ? "" : "s"} · ${s.humans.players} players · ${s.humans.plays} plays`,
    GAP,
    `Gecko right <b>${pctOf(s.gecko.correct, s.gecko.total)}</b> of the time (${s.gecko.correct}/${s.gecko.total})`,
    `Humans right <b>${pctOf(s.humans.correct, s.humans.total)}</b> of the time (${s.humans.correct}/${s.humans.total})`,
    GAP,
    s.notebook[0] && GAP,
    s.notebook[0] && `📓 <b>Gecko's notebook</b> (#${s.notebook[0].number}): <i>${esc(s.notebook[0].text ?? "No misses that day.")}</i>`,
    GAP,
    s.top.length > 0 && "<b>Top players</b>",
    ...s.top.slice(0, 5).map((p, i) => `${i + 1}. ${esc(p.name)} · ${p.correct} right in ${p.played} day${p.played === 1 ? "" : "s"}`),
  );
}
