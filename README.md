# 🦎 GeckoScout

[![Agent schedule](https://github.com/benjoGPT/geckoscout/actions/workflows/agent.yml/badge.svg)](https://github.com/benjoGPT/geckoscout/actions/workflows/agent.yml?query=event%3Aschedule)
[![Tests](https://github.com/benjoGPT/geckoscout/actions/workflows/test.yml/badge.svg)](https://github.com/benjoGPT/geckoscout/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Rug or Rocket: a daily game on real long-tail Solana tokens, against an AI agent that plays blind.** Each day you get five real tokens frozen at a moment T: the 24h chart up to T, liquidity, holders, buy/sell flow, contract authorities. Names, addresses and dates are hidden and prices are rebased to 100. You call **Rug**, **Rocket** or **Chop** for the next 24 hours, then see what actually happened and whether you beat **the Gecko**, an AI that made its calls from exactly the same data before the day started.

> Built for the Long Tail Solana hackathon (CoinGecko API × Superteam), **AI Agents** track. No money involved: it's a game.

**Play:** [geckoscout.xyz](https://geckoscout.xyz) · **Telegram:** [@GeckoScoutBot](https://t.me/GeckoScoutBot) `/play` · **Demo video:** `<link>`

## How to play

1. Open **[geckoscout.xyz](https://geckoscout.xyz)**. Five cards: a candle chart up to T and the numbers a trader would check.
2. Call each one. 🚀 **Rocket** = +50% or more 24h after T. 💀 **Rug** = −50% or worse, or the pool vanished / liquidity was pulled. 🦀 **Chop** = anything in between.
3. Lock in (once per day). The reveal shows the 24h after T, the Gecko's call and its reason, a short breakdown of the tells, and a GeckoTerminal link so you can check the token yourself.
4. Share your grid (right/wrong only, never the answers), check the daily leaderboard and the **season: humans vs the Gecko**.
5. **Telegram:** `/play` in a DM plays the same set with buttons. In a group, `/play` posts a button that opens the game in a DM (no spoilers) and `/board` ranks just that group. `/season` shows humans vs the Gecko.
6. **Practice:** past sets are playable at `/?day=YYYY-MM-DD` (not on the leaderboard).

## Why it's an agent, not a quiz

Nobody curates anything by hand. The agent runs on a schedule and decides everything:

| Step | What the agent does | Where |
|---|---|---|
| **Freeze** | Every scout run it pulls new/trending pools from the CoinGecko onchain API, enriches the top 40 (token info, holders, authorities, trades, holder trend) and freezes each one at T with a 15-minute chart cut off at T. Tokens die and pools vanish, so it can't rely on fetching history later. | `lib/gameagent.ts` `snapshotLive` |
| **Judge** | 24h later it re-prices every frozen token and labels it rug / rocket / chop. A vanished pool or pulled liquidity is a rug, never dropped. | `resolvePending`, `lib/game.ts` `resolveOutcome` |
| **Curate** | Each day it picks five: a random but balanced mix (max 3 of one outcome, at least 2 kinds), one per token, no repeats within two weeks, so "always say Chop" doesn't work. | `pickDailySet` |
| **Play blind** | The Gecko (Claude) calls each token from the anonymised view only: the same JSON the player's screen is built from. No name, no date, no outcome. Calls are made the day before the set goes live. | `lib/gecko.ts` `geckoCall` |
| **Explain** | A separate call, with the outcome known, writes the breakdown of the tells. Shown only after you lock in. | `breakdown` |
| **Learn** | After each day it writes a lesson from its own misses into a public notebook, and reads its latest five before its next calls. The season table shows whether that helps. | `lesson`, `notebookOf` |

**Leak-proofing** (tested in `tests/game.test.ts`): the puzzle view contains no mint, pool, symbol, name, date, timestamp or absolute price; chart times are relative to T; figures are rounded to 2 significant figures; only candles that had *closed* by T are included; today's outcomes, the Gecko's calls and the breakdowns only leave the server for a player who has already locked in.

Under the game sits the original GeckoScout scout engine (below): it's what discovers and enriches the tokens. Its scout list and track record are still at [/scouts](https://geckoscout.xyz/scouts) and [/performance](https://geckoscout.xyz/performance).

## The problem

Thousands of new Solana pools launch every day. A few become real projects; most are wash-traded, concentrated in a handful of wallets, or rugged within hours. Retail traders usually hear about a token after the move, from someone who already holds it, with no structured view of the risk.

## What GeckoScout does

1. **Discovers.** Merges four CoinGecko feeds (trending 1h, trending 24h, new pools, top volume), dedupes by token, and filters for minimum liquidity, volume, unique buyers and age.
2. **Scores.** Six sub-scores (liquidity, activity, momentum, holder distribution, legitimacy, age) roll up into two separate numbers: **Opportunity** and **Risk**. Keeping them separate is deliberate: a token can be both interesting and dangerous, and the UI shows both. For ranking they combine into one **GeckoScout Score** = opportunity − 0.6 × risk, colour-coded Strong / Fair / Weak.
3. **Digs deeper and gates.** The top candidates get a deep dive (recent trades and buy/sell flow, top holders, holder trend, other pools) and a stricter **quality gate**: enough liquidity, age and buyers; mint and freeze authority renounced; top 10 holders under the limit; volume neither thin nor wash-traded; not mid-pump; no heavy selling in the last hour; holder count not shrinking. Tokens that fail are still logged and tracked, just labelled "Screened out", so the gate itself can be judged.
4. **Explains.** Claude turns the metrics into a short scout report: headline, why it's interesting, key risks, and a verdict of `avoid`, `watchlist` or `small_allocation`.
5. **Acts.** Users preview and execute a USDC→token swap through Jupiter, signed in their own wallet. Before the wallet opens, the transaction is simulated and checked; anything that would fail is explained in plain English instead.
6. **Keeps score.** Every pick, including the ones Claude said to avoid, is logged at scout time and re-priced on each tracking run. The `/performance` page shows median return, return vs. simply holding SOL, win rate, rug rate, and whether the score, Claude's verdicts and the gate actually separate winners from losers.
7. **Alerts.** Telegram messages for new picks that pass the gate, and a warning when an alerted pick dies. Anyone can `/watch` a token; the tracker re-checks the original call against live pool data and messages them when it weakens, breaks, recovers or moves 20%+.

## Architecture

```mermaid
flowchart LR
  subgraph GH["GitHub Actions (scheduled)"]
    S["scout · every 3h"] --> D[discover] --> E[enrich] --> SC[score] --> R["Claude report"]
    T["track · hourly"] --> P["re-price picks"]
  end
  CG[("CoinGecko<br/>onchain API")] --> D & E & P
  R --> DB[("Supabase")]
  P --> DB
  R & P --> TG["Telegram alerts"]
  DB --> APP["Next.js app<br/>(Vercel)"]
  APP --> JUP["Jupiter quote/swap"] --> W["User's wallet<br/>signs & sends"]
  TG <--> WH["/api/telegram webhook"] --> DB
```

| Path | What lives there |
|---|---|
| `lib/game.ts` | Rug or Rocket rules: outcomes, anonymised view, daily curation, scoring, season (pure, tested) |
| `lib/gameagent.ts` · `lib/gecko.ts` | The game agent loop (freeze, judge, curate) and the Gecko's Claude calls |
| `lib/play.ts` · `lib/tgame.ts` | Game API (answers gated until lock-in) and the Telegram game |
| `lib/coingecko.ts` | API client (auth, retry/backoff) |
| `lib/discovery.ts` | Feed merging, dedupe, filters, token enrichment |
| `lib/scoring.ts` | Deterministic opportunity/risk scores, GeckoScout Score and bands, flags |
| `lib/deep.ts` · `lib/gate.ts` | Deep dive (trades, flow, holders) and the quality gate |
| `lib/thesis.ts` · `lib/watch.ts` | "Is the call still holding up?" check, and Telegram /watch alerts |
| `lib/live.ts` | Cached live pool, trade and icon lookups for the app |
| `lib/report.ts` | Claude scout reports (structured output) |
| `lib/jupiter.ts` · `lib/limits.ts` | Quotes, swap transactions, size cap and safety checks |
| `lib/tracker.ts` · `lib/stats.ts` | Pick performance from hourly candles; scorecard |
| `lib/telegram.ts` · `lib/commands.ts` | Alerts and bot commands |
| `lib/store.ts` | Supabase storage (local JSON fallback) |
| `scripts/` | `scout`, `track`, `bot`, `webhook` entry points |
| `.github/workflows/agent.yml` | The schedule that makes it autonomous |
| `tests/` | Unit tests (`npm test`), run in CI on every push |

## How it uses the CoinGecko API

All onchain endpoints are under `/onchain/networks/solana/`.

| Endpoint | Used for |
|---|---|
| `trending_pools?duration=1h` and `24h` | Discovery: what's getting attention now |
| `new_pools` | Discovery: fresh launches |
| `pools?sort=h24_volume_usd_desc` | Discovery: where the volume is |
| `tokens/{mint}/info` | Holders, top-10 concentration, GeckoTerminal score, socials, mint/freeze authority |
| `pools/multi/{addresses}` | Re-pricing up to 30 picks per call; watchlist checks; live price check in swap previews |
| `pools/{pool}/trades` | Recent trades, buy/sell flow and repeat wallets (deep dive and token page) |
| `tokens/{mint}/top_holders` · `tokens/{mint}/holders_chart` | Holder concentration and whether holders are growing |
| `tokens/{mint}/pools` | Other pools for the token (liquidity split) |
| `tokens/multi/{mints}` | Token icons, batched |
| `pools/{pool}/ohlcv/hour` | Backfilling each pick's price path (checkpoints, peak, drawdown) |
| `/coins/solana/market_chart` | SOL benchmark for every pick's holding window |

Using hourly candles for tracking means the tracker doesn't have to run at exact intervals: if a run is missed, the next one backfills the history.

## Design decisions

**Claude explains; code scores.** The numbers come from deterministic, auditable code. Claude gets the finished metrics and writes the narrative and verdict, with instructions to use only the supplied data, treat unknowns as risk, and default to skepticism. This keeps scores reproducible and makes hallucinated facts much harder to slip in.

**Token metadata is treated as hostile.** Token names and descriptions are written by whoever launched the token. They're passed to Claude inside an explicitly untrusted block, and HTML-escaped everywhere they're displayed, including Telegram, where an unescaped name could otherwise inject a phishing link.

**Honest track record.**
- Every pick is logged *at scout time*, before the outcome is known.
- "Avoid" verdicts are tracked too, so you can see whether the verdict has signal.
- Pools that disappear count as −100%, not as missing data (no survivorship bias).
- Medians, not means, so one lucky 10× doesn't hide a row of losers.
- Every pick is benchmarked against holding SOL over the same window.
- Picks younger than 24h don't count toward headline stats, and small samples are labelled as such.
- Returns are paper returns at pool price; real fills would be worse, and the page says so.

**Non-custodial and capped.** The server builds an unsigned transaction; the user's wallet signs it. Swap size is capped at 0.25% of the pool's liquidity (never below $25 or above $250) and refused above 3% price impact. The server re-quotes rather than trusting a quote from the browser. Before the wallet is asked to sign, the server checks the transaction has exactly one signer (the user) and an explicit compute-unit limit, and simulates it; if anything would fail, the user gets the reason and the wallet never opens. The preview's "price above pool price" warning uses CoinGecko's live price, never a stored or browser-supplied one.

## Limitations (read before trusting any number)

- **This is not a profitable trading system, and it doesn't claim to be.** The scoring is heuristic. Long-tail tokens mostly go down, and the track record will show that.
- The hackathon window allows only ~2 weeks of picks: a small sample. Treat results as indicative.
- Paper returns ignore slippage and exit liquidity.
- Hourly candle resolution: checkpoint returns are approximate (±1h).
- Picks are re-priced for 14 days, then frozen; the scorecard reports where each pick stood at that point.
- Holder data depends on what CoinGecko has indexed for each token; unknown is flagged as risk.

## Run it locally

```bash
git clone https://github.com/benjoGPT/geckoscout && cd geckoscout
cp .env.example .env      # add COINGECKO_API_KEY and ANTHROPIC_API_KEY at minimum
npm install
node --env-file=.env node_modules/.bin/tsx scripts/scout.ts   # discover → score → report → log picks
node --env-file=.env node_modules/.bin/tsx scripts/track.ts   # re-price picks
node --env-file=.env node_modules/.bin/next dev               # http://localhost:3000
```

`npm test` runs the unit tests (no API keys or network needed; external APIs are mocked). They pin down the parts a silent bug would corrupt: how the track record counts returns (vanished pools = −100%, only picks ≥24h old), pick de-duplication, ranking, alert filtering, the pre-sign swap checks, and the live-price check in swap previews.

Without Supabase variables, data is stored in `data/*.json`. Without Telegram variables, alerts print to the console. Full deploy steps (Supabase, GitHub Actions, Vercel, Telegram webhook) are in [`SETUP.md`](SETUP.md).

## Running costs

- CoinGecko: about 80 calls per scout run (5 discovery + 25 enrichment + roughly 50 for the deep dive on top candidates), plus one OHLCV call per live pick and one `pools/multi` call per 30 watched tokens each track run. The web app's live panels are cached (20s for pools) so page views don't scale calls one-to-one. Picks are re-priced for 14 days (`TRACK_DAYS`), then frozen. Track is the big cost, so `TRACK_EVERY_HOURS` is the main lever: at ~30 new picks a day, hourly tracking is ~310k calls/month (Analyst plan); every 6h is ~60k (fits Basic). Checkpoint returns stay exact either way, because each run backfills the hourly candles it missed.
- Claude: reports for the top `REPORT_TOP_N` (default 8) tokens per scout run, about 64 a day by default. Measured on the first production run: 8 reports on Claude Opus 5.5 at medium effort cost about $0.16 (≈2¢ each), so roughly $1.25/day or $37/month. Each scout run logs its token usage and estimated cost.
- All cost knobs are GitHub repo variables, so changing them needs no code edit: `SCOUT_EVERY_HOURS`, `TRACK_EVERY_HOURS`, `CLAUDE_MODEL`, `REPORT_EFFORT`, `REPORT_TOP_N` (see the top of `.github/workflows/agent.yml`). If you change `SCOUT_EVERY_HOURS`, set `NEXT_PUBLIC_SCOUT_EVERY_HOURS` in Vercel too so the home page heartbeat matches.
- Supabase, Vercel, GitHub Actions, Telegram and Jupiter's lite API: free tiers.

## License

[MIT](LICENSE)

## Disclaimer

GeckoScout is an experimental research tool built for a hackathon. Nothing it produces is financial advice. Micro-cap tokens are extremely risky and most lose most of their value. Never trade more than you can afford to lose.
