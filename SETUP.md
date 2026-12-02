# GeckoScout — setup checklist

Do these in order. Each step ends with a **✅ Check** so you know it worked before moving on.
Never paste a secret key into chat, a commit, or a screenshot. Keys go in `.env` (local), GitHub Secrets, and Vercel env vars only.

---

## 1. Get your API keys (≈15 min)

| Key | Where | Notes |
|---|---|---|
| `COINGECKO_API_KEY` | coingecko.com → Developer Dashboard | Analyst plan key from the hackathon |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys | Set a monthly spend limit (e.g. $20) under Billing |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | helius.dev → free plan → copy mainnet RPC URL | The public Solana RPC often blocks browser wallets |
| Telegram bot token + chat id | Step 4 | |
| Supabase URL + secret key | Step 2 | |

## 2. Create the database (≈10 min)

1. supabase.com → **New project** (any name, pick the region nearest you, save the DB password somewhere safe).
2. **SQL Editor** → New query → paste all of `supabase/schema.sql` → **Run**.
3. **Project Settings → API**: copy the **Project URL** → `SUPABASE_URL`, and the **secret** key (`sb_secret_…`, or the legacy `service_role` key) → `SUPABASE_SECRET_KEY`.
   ⚠️ Not the publishable/anon key. The secret key bypasses security, so it must never appear in browser code or a `NEXT_PUBLIC_` variable.

✅ **Check:** Table Editor shows three empty tables: `scout_runs`, `picks` and `watches` (the Telegram `/watch` list). Already set up before `watches` existed? Run just the `watches` block at the bottom of `supabase/schema.sql`; until then `/watch` replies that it isn't switched on yet, and everything else works.

## 3. First local run (≈10 min)

```bash
cp .env.example .env        # then fill in the keys from steps 1–2
npm install
node --env-file=.env node_modules/.bin/tsx scripts/scout.ts
```

✅ **Check:** the terminal prints a table of tokens and `[supabase] Logged N new picks`, and Supabase → `picks` has rows.
If it prints `[file]`, your Supabase vars aren't loaded. If CoinGecko errors with a field/404, send me the error text (not your key).

Then look at the app:

```bash
node --env-file=.env node_modules/.bin/next dev
```

✅ **Check:** localhost:3000 shows scout cards with Claude reports; `/performance` shows your picks (stats will say "small sample", which is expected).

## 4. Telegram (≈10 min)

1. In Telegram, message **@BotFather** → `/newbot` → copy the token → `TELEGRAM_BOT_TOKEN`.
2. Send your new bot any message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser → copy `message.chat.id` → `TELEGRAM_CHAT_ID`.
3. Make up a webhook secret: 32+ random letters/digits → `TELEGRAM_WEBHOOK_SECRET`.

✅ **Check (local):** `node --env-file=.env node_modules/.bin/tsx scripts/bot.ts`, then send `/top` to your bot → it replies. Stop it with Ctrl+C.

## 5. Put the code on GitHub (≈5 min)

1. github.com → **New repository** → name `geckoscout` → **Private** is fine (Actions still work) → don't add a README.
2. Tell me the repo name and I'll push this code to it.

## 6. Schedule the agent with GitHub Actions (≈10 min)

1. Repo → **Settings → Secrets and variables → Actions → New repository secret**. Add each:
   `COINGECKO_API_KEY`, `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
2. **Actions** tab → enable workflows if asked → **GeckoScout agent** → **Run workflow** → job `scout`.

✅ **Check:** the run goes green in ~2–3 min and new rows appear in Supabase. Then run it once with `track`.
From now on it runs by itself: scout every 3h, track hourly. (GitHub can delay scheduled runs; that's normal.)

## 7. Deploy the web app to Vercel (≈15 min)

1. vercel.com → **Add New → Project** → import the GitHub repo → framework auto-detects Next.js.
2. Before deploying, add **Environment Variables**:
   `COINGECKO_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`, `SOLANA_RPC_URL` (your Helius URL), `NEXT_PUBLIC_SOLANA_RPC_URL` (same URL).
   (`ANTHROPIC_API_KEY` isn't needed on Vercel; reports are written by the scheduled job.)
3. **Deploy.**

✅ **Check:** your live site (https://geckoscout.xyz, or the `….vercel.app` URL before the domain is attached) shows the same scouts as localhost. If you deploy under a different domain, set `SITE_URL` in Vercel and GitHub so Telegram links point at it.

## 8. Point Telegram at the live app (≈2 min)

```bash
node --env-file=.env node_modules/.bin/tsx scripts/webhook.ts https://geckoscout.xyz
```

✅ **Check:** prints `"ok":true`; `/top` in Telegram now answers with your laptop closed.
(To go back to local polling: `… scripts/webhook.ts --delete`.)

## 9. Test a real swap, tiny (≈10 min)

1. Use a **separate burner wallet** in Phantom with ~$5 USDC and ~0.02 SOL for fees.
2. On the live app: pick a token → **Trade…** → $1 → **Preview swap**. Compare the price impact with jup.ag for the same trade.
3. If they match, **Confirm in wallet** and check the Solscan link.

✅ **Check:** the transaction confirms and the token shows in the wallet. If price impact differs ~100× from jup.ag, tell me (that's the units assumption I flagged).

---

## Daily until Dec 15
- Glance at Actions: runs should be green. A red run → open it, copy the error, send it to me.
- Glance at `/performance` and the "By Claude verdict" table: this is your demo's evidence.
