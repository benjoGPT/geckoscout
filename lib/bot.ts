// Decides whether and how to answer one Telegram update. Shared by the webhook (production) and scripts/bot.ts (local).
import { CHAT_ID } from "./telegram";
import { handleCommand } from "./commands";
import { startPlay, handleCallback, groupFromStart } from "./tgame";

// Read-only commands are public by default so judges can try the bot. Alerts are separate and only ever go to CHAT_ID.
const isPublic = () => (process.env.BOT_PUBLIC ?? "true").toLowerCase() !== "false";
const BOT_USERNAME = () => (process.env.TELEGRAM_BOT_USERNAME ?? "").replace(/^@/, "").toLowerCase();

// Per-chat rate limit for non-owners. In-memory: on serverless this is per instance, so it limits bursts, not totals.
const WINDOW_MS = 60_000, MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();
export function rateLimited(chatId: string, now = Date.now()): boolean {
  const recent = (hits.get(chatId) ?? []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) { hits.set(chatId, recent); return true; }
  recent.push(now); hits.set(chatId, recent);
  if (hits.size > 5000) hits.clear();          // crude memory bound
  return false;
}

// Game button taps come in bursts (5 per play), so they get their own, looser limit per user.
const tapHits = new Map<string, number[]>();
export function tapLimited(userId: string, now = Date.now()): boolean {
  const recent = (tapHits.get(userId) ?? []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= 30) { tapHits.set(userId, recent); return true; }
  recent.push(now); tapHits.set(userId, recent);
  if (tapHits.size > 5000) tapHits.clear();
  return false;
}

export async function handleUpdate(u: any): Promise<{ chatId: string; text: string } | null> {
  const cq = u?.callback_query;
  if (cq) {
    if (String(cq.data ?? "").startsWith("rr:") && cq.from?.id != null && !tapLimited(String(cq.from.id))) await handleCallback(cq);
    return null;
  }
  const m = u?.message;
  const text: string | undefined = m?.text;
  if (!text || !text.startsWith("/") || m?.chat?.id == null) return null;   // only commands; never chat back to plain messages
  const chatId = String(m.chat.id);
  // In groups, "/top@SomeOtherBot" is addressed to another bot.
  const at = text.split(/\s/)[0].split("@")[1]?.toLowerCase();
  if (at && BOT_USERNAME() && at !== BOT_USERNAME()) return null;
  const owner = chatId === CHAT_ID();
  if (!owner && (!isPublic() || rateLimited(chatId))) return null;
  // Rug or Rocket: /play, and /start g<groupId> from a group's "Play today's set" button.
  const [cmd, arg = ""] = text.trim().split(/\s+/);
  const base = cmd.split("@")[0].toLowerCase();
  if (base === "/play" || (base === "/start" && groupFromStart(arg))) {
    await startPlay(chatId, String(m.chat.type ?? ""), m.from ?? { id: chatId }, base === "/start" ? groupFromStart(arg) : null);
    return null;
  }
  const reply = await handleCommand(text, chatId);
  return reply ? { chatId, text: reply } : null;
}
