// Register (or delete) the Telegram webhook.
//   npm run webhook -- https://your-app.vercel.app      -> points the bot at /api/telegram
//   npm run webhook -- --delete                          -> back to polling (npm run bot)
const TOKEN = process.env.TELEGRAM_BOT_TOKEN, SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
const arg = process.argv[2];

async function main() {
  if (!TOKEN) throw new Error("Set TELEGRAM_BOT_TOKEN");
  const api = (m: string, body: object) => fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(r => r.json());
  if (arg === "--delete") return console.log(await api("deleteWebhook", { drop_pending_updates: true }));
  if (!arg?.startsWith("https://")) throw new Error("Usage: npm run webhook -- https://your-app.vercel.app");
  if (!SECRET || !/^[A-Za-z0-9_-]{16,256}$/.test(SECRET)) throw new Error("Set TELEGRAM_WEBHOOK_SECRET (16+ chars of A-Z a-z 0-9 _ -)");
  const url = arg.replace(/\/$/, "") + "/api/telegram";
  console.log(await api("setWebhook", { url, secret_token: SECRET, allowed_updates: ["message"], drop_pending_updates: true }));
  console.log(await api("setMyCommands", { commands: [
    { command: "top", description: "Best tokens from the latest scout run" },
    { command: "token", description: "One token's scout report: /token SYMBOL" },
    { command: "track", description: "How past picks performed" },
    { command: "help", description: "What GeckoScout is" },
  ] }));
}
main().catch(e => { console.error(e.message); process.exit(1); });
