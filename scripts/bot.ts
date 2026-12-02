// Local long-polling bot for development. In production use the webhook (app/api/telegram) instead —
// Telegram allows only one of the two at a time, so run `npm run webhook -- --delete` before using this.
import { CHAT_ID, send } from "../lib/telegram";
import { handleUpdate } from "../lib/bot";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN || !CHAT_ID()) { console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID."); process.exit(1); }

async function main() {
  console.log("Bot polling…");
  let offset = 0;
  for (;;) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${TOKEN}/getUpdates?timeout=50&offset=${offset}`);
      const j: any = await res.json();
      for (const u of j.result ?? []) {
        offset = u.update_id + 1;
        const out = await handleUpdate(u);
        if (out) await send(out.text, out.chatId);
      }
    } catch (e) { console.error("poll error:", (e as Error).message.replace(TOKEN!, "***")); await new Promise(r => setTimeout(r, 5000)); }
  }
}
main();
