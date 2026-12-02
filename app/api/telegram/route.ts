import { timingSafeEqual } from "node:crypto";
import { send } from "@/lib/telegram";
import { handleUpdate } from "@/lib/bot";
export const dynamic = "force-dynamic";

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Telegram webhook. Telegram echoes the secret we registered in this header; anything without it is not Telegram.
export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (!secret || !safeEq(req.headers.get("x-telegram-bot-api-secret-token") ?? "", secret)) return new Response("forbidden", { status: 403 });
  try {
    const out = await handleUpdate(await req.json());     // public read-only commands, owner unlimited
    if (out) await send(out.text, out.chatId);
  } catch (e) { console.error("telegram webhook error:", (e as Error).message); }
  return new Response("ok");                              // always 200, or Telegram retries the same update forever
}
