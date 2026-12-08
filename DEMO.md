# GeckoScout · Rug or Rocket: demo video script

**Target: ~3:00.** Check the submission rules for the real limit. Record **12–13 Dec**; 14 Dec is the buffer.
**Rule for the whole video:** every token, call and score on screen is real. Don't stage outcomes. If the Gecko is losing to humans, say so: it's the better story.

## Before you record

- [ ] **Agent running on schedule for 3+ days** (cron-job.org → GitHub `workflow_dispatch`). `npm run game` locally, or the track run log, shows rounds frozen and sets curated.
- [ ] **Real players.** Get 5–10 people playing from 10 Dec (web or Telegram), so the leaderboard and season aren't empty. One Telegram group with `/board` working is worth showing.
- [ ] **Don't play today's set before recording.** Record your first play of the day so the reveal is genuine. Have a second browser profile that already played, as backup.
- [ ] At least one finished day, so the **season** and the **Gecko's notebook** have entries.
- [ ] Browser: clean profile, zoom 110–125%, bookmarks hidden. Phone with Telegram open in a DM with the bot, and the test group.
- [ ] **Hide secrets.** Close `.env`, Vercel env pages, Supabase settings, cron-job.org job headers (they hold your GitHub token).

## Script

### 0:00–0:15 · Hook
**Screen:** geckoscout.xyz, the five cards.
> "Thousands of Solana tokens launch every day. Most rug. Could you tell which, from the chart and the numbers alone? GeckoScout turns that into a daily game, and you're playing against an AI agent."

### 0:15–1:00 · Play
**Screen:** scroll Token A: chart up to T, liquidity, holders, flow, mint/freeze authority. Make five calls, reading one tell out loud on each. Lock in.
> "Five real tokens, frozen at a moment we call T. Names, addresses and dates are hidden, prices rebased to 100, so you can't look them up. Rocket is +50% a day later, rug is −50% or a pulled pool, chop is everything in between."

### 1:00–1:40 · The reveal
**Screen:** score vs the Gecko, then one card: the 24h after T drawn in, your call, the Gecko's call and its one-line reason, the breakdown, "Check it on GeckoTerminal".
> "Here's what actually happened. The Gecko made its call before today's set went live, from exactly the data I saw. Then it explains the tells. And every token is real: click through and check it on GeckoTerminal."

### 1:40–2:20 · It's an agent
**Screen:** GitHub Actions run log for a track run (`Game resolve`, `Game sets: … curated`, `notebook …`), then the season section and the Gecko's notebook on the home page.
> "Nobody curates this. Every few hours the agent pulls pools from CoinGecko's onchain API and freezes them. Pools vanish, so it can't fetch history later. 24 hours on, it judges each one, picks a balanced five for the day, and plays them blind. After each day it writes itself a lesson from what it got wrong, and reads its latest lessons before its next calls. The season table is the honest scoreboard: humans [X]% vs the Gecko [Y]%."

### 2:20–2:50 · Telegram
**Screen:** phone. `/play` in the group → "Play today's set" button → DM, tap through a token or two → result → back in the group, `/board`.
> "It's in Telegram too. In a group, you play in a DM so nobody spoils it, and the group gets its own leaderboard."

### 2:50–3:00 · Close
> "GeckoScout: Rug or Rocket. Real tokens, real outcomes, an AI that plays fair and keeps score in public. Can you beat the Gecko?"

## If something breaks on the day

- **No set today** (the agent fell behind): play a past set via Practice (`/?day=…`) and say it's practice mode.
- **Gecko shows "no call"** for a token: a Claude call failed; the next track run retries. Use a past day.
- **Telegram buttons don't respond:** send the bot any command once (the webhook adds button support on first use), or run `npm run webhook -- https://geckoscout.xyz`.
