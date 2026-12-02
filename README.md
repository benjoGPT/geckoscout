# 🦎 GeckoScout

[![Agent schedule](https://github.com/benjoGPT/geckoscout/actions/workflows/agent.yml/badge.svg)](https://github.com/benjoGPT/geckoscout/actions/workflows/agent.yml?query=event%3Aschedule)
[![Tests](https://github.com/benjoGPT/geckoscout/actions/workflows/test.yml/badge.svg)](https://github.com/benjoGPT/geckoscout/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**An autonomous AI scout for long-tail Solana tokens that keeps a public, honest record of its own calls.** Every few hours it pulls new and trending pools from the CoinGecko onchain API, scores each token on opportunity *and* risk, has Claude write a plain-English scout report, and logs every pick, including the ones it says to avoid, so anyone can check whether it's any good. Users can act on a scout with a small, capped Jupiter swap from their own wallet, and get Telegram alerts when something clears the bar or a past pick turns into a rug.

> Built for the Long Tail Solana hackathon (CoinGecko API × Superteam). Tracks: **AI Agents**, Trading, Analytics.

**Live app:** [geckoscout.xyz](https://geckoscout.xyz) · **Track record:** [geckoscout.xyz/performance](https://geckoscout.xyz/performance) · **Telegram:** [@GeckoScoutBot](https://t.me/GeckoScoutBot) · **Demo video:** `<link>`

![GeckoScout home page](docs/screenshots/hero.png)

| Scout cards (hover for the checks behind the score) | Track record |
|---|---|
| ![Scout cards](docs/screenshots/home.png) | ![Track record](docs/screenshots/performance.png) |

| Token page: live chart, GeckoScout Score, capped trade panel | On a phone | Trade sheet |
|---|---|---|
| ![Token page](docs/screenshots/token.png) | <img src="docs/screenshots/phone-token.png" alt="Token page on a phone" width="220"> | <img src="docs/screenshots/phone-trade.png" alt="Trade sheet on a phone" width="220"> |

<sub>Screenshots are from a local build with sample data; live market panels (chart, trades, price impact) are filled with mock data. The real thing is at [geckoscout.xyz](https://geckoscout.xyz).</sub>

## Try it in 2 minutes

1. **[geckoscout.xyz](https://geckoscout.xyz)**: the latest scout run as cards, ranked by the **GeckoScout Score** (🟢 Strong 60+, 🟡 Fair 45–59, 🔴 Weak under 45). Hover a card for the headline and the checks behind the score; tokens that fail the quality gate sit under "Screened out". The hero shows when the agent last ran.
2. **Click any token** for its full report: live chart with the entry marked, whether the call is still holding up, recent trades and buy/sell flow, holder and authority checks, price impact by trade size, and a swap preview. No wallet is needed to preview; the preview checks the Jupiter fill against CoinGecko's *live* pool price.
3. **[/performance](https://geckoscout.xyz/performance)**: every pick since launch, scored against simply holding SOL, broken down by GeckoScout Score band, Claude's verdict and the quality gate, plus the median return at +1h, +6h, +24h, +72h and +7d. Picks count once they're 24h old.
4. **Telegram:** message [@GeckoScoutBot](https://t.me/GeckoScoutBot) `/top`, `/token SYMBOL`, `/check SYMBOL`, `/recent`, `/gate` or `/track`. `/watch SYMBOL` messages you when a token weakens, breaks, recovers or moves 20%+ (checked on each tracking run; `/watchlist`, `/unwatch`). Commands are open to everyone, rate-limited per chat.
5. **Check it's really autonomous:** the [scheduled runs](https://github.com/benjoGPT/geckoscout/actions/workflows/agent.yml?query=event%3Aschedule) on GitHub Actions. Nobody presses a button.
6. **Check the maths:** `npm test` runs the unit tests for the track-record rules, ranking and swap safety checks (no keys needed).

**Track-record status:** the agent started logging picks on 2 Dec 2026. Until there are a few days of matured picks, treat the numbers as anecdotes; the page labels small samples.

---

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
