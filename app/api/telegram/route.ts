import { timingSafeEqual } from "node:crypto";
import { send, tgApi } from "@/lib/telegram";
import { handleUpdate } from "@/lib/bot";
export const dynamic = "force-dynamic";

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The game's buttons send "callback_query" updates, which webhooks registered before the game don't receive.
// Once per server instance, check the registration and add them (same URL and secret), so no manual re-run is needed.
let webhookChecked = false;
async function ensureCallbacks(secret: string) {
  if (webhookChecked) return;
  webhookChecked = true;
  const info = await tgApi("getWebhookInfo");
  if (!info?.url || (info.allowed_updates ?? []).includes("callback_query")) return;
  await tgApi("setWebhook", { url: info.url, secret_token: secret, allowed_updates: ["message", "callback_query"] });
  console.log("telegram webhook: now receiving button taps");
}

// Telegram webhook. Telegram echoes the secret we registered in this header; anything without it is not Telegram.
export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (!secret || !safeEq(req.headers.get("x-telegram-bot-api-secret-token") ?? "", secret)) return new Response("forbidden", { status: 403 });
  try {
    await ensureCallbacks(secret).catch(() => {});
    const out = await handleUpdate(await req.json());     // public read-only commands, owner unlimited
    if (out) await send(out.text, out.chatId);
  } catch (e) { console.error("telegram webhook error:", (e as Error).message); }
  return new Response("ok");                              // always 200, or Telegram retries the same update forever
}
