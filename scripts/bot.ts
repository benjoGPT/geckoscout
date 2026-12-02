// Local long-polling bot for development. In production use the webhook (app/api/telegram) instead —
// Telegram allows only one of the two at a time, so run `npm run webhook -- --delete` before using this.
import { CHAT_ID, send } from "../lib/telegram";
import { handleCommand } from "../lib/commands";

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
        const m = u.message;
        // Only the owner may use the bot. Anyone can find a bot's username; ignore all other chats silently.
        if (!m?.text || String(m.chat.id) !== CHAT_ID()) continue;
        const reply = await handleCommand(m.text);
        if (reply) await send(reply);
      }
    } catch (e) { console.error("poll error:", (e as Error).message.replace(TOKEN!, "***")); await new Promise(r => setTimeout(r, 5000)); }
  }
}
main();
