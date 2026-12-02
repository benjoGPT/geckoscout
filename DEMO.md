# GeckoScout — demo video script

**Target length: ~3:00.** Check the hackathon submission rules for the actual limit and cut the "optional" lines if it's shorter.
**Rule for the whole video:** every token, number and alert on screen must be real data from your running system. Don't stage outcomes. If the track record is negative, show it anyway (see "If the numbers are bad" below).

---

## Before you record (the day before)

- [ ] System has been running on schedule for **at least 5–7 days** (more picks = more convincing track record).
- [ ] Pick your two hero tokens from real history (see "Choosing the hero tokens").
- [ ] Burner wallet in Phantom with ~$5 USDC + ~0.02 SOL. **Not your main wallet.**
- [ ] Browser: clean profile, no other extensions visible, bookmarks bar hidden, zoom 110–125% so text is readable.
- [ ] **Hide secrets.** Close `.env`, Vercel env-var pages, Supabase API settings, and any terminal that printed keys. Check every frame before publishing.
- [ ] Telegram open on your phone (or Telegram Desktop) with a recent real alert visible.
- [ ] Do one full dry run. Record a **backup clip of the swap** in case the live one fails on the day.

## Choosing the hero tokens

Open `/performance` and pick:

1. **A "caught it" token:** a pick flagged `watchlist` or `small_allocation` at least 24h ago that did well, *or*
2. **A "warned you" token:** a pick Claude marked `avoid` (or with serious flags) that later died. This is often the stronger story: the agent protecting a user is more credible than the agent finding a winner.

Ideally show one of each. Note each one's pick time, the verdict, and the outcome; you'll narrate them.

---

## Script

### 0:00–0:15 · Hook
**Screen:** GeckoTerminal's new-pools page scrolling fast, then cut to the GeckoScout home page.
**Say:**
> "Thousands of new Solana tokens launch every day. Most are rugs, wash trades, or held by a few wallets, and you usually find out after it's too late. GeckoScout is an AI agent that scouts the long tail for you, and keeps an honest record of how its picks actually do."

### 0:15–0:40 · It's autonomous
**Screen:** GitHub Actions run history (a column of green runs), then the Supabase `picks` table, then back to the app.
**Say:**
> "Every three hours the agent pulls trending and new pools from CoinGecko's onchain API, enriches each token with holder data, liquidity and contract authorities, and scores it. Nobody presses a button: these are the scheduled runs, and every pick lands in the database at the moment it's made, before anyone knows the outcome."

### 0:40–1:30 · A real scout report
**Screen:** Home page. Point at one card: Opportunity and Risk scores, verdict badge, Claude's summary, green ✓ reasons, yellow ⚠ risks. Click **Chart** to show the token on GeckoTerminal.
**Say:**
> "Here's [TOKEN], which the agent flagged [N] days ago. Two scores, not one: opportunity [X], risk [Y], because a token can be interesting *and* dangerous, and you deserve to see both."
>
> "Claude writes the report from the numbers alone. It's told to use only the data it's given, treat anything unknown as risk, and be skeptical by default. So it says why this is interesting, [read one ✓], and what could go wrong, [read one ⚠]."
>
> *(Hero token #2)* "And here's [TOKEN 2]. Claude said **avoid** because [reason from its report]. [N] hours later, liquidity collapsed by [X]%. That's the agent doing its most important job."

### 1:30–2:05 · Acting on it
**Screen:** Connect Phantom → **Trade…** → $1 → **Preview swap** → show output, price impact, route → **Confirm in wallet** → Phantom popup → Solscan confirmation.
**Say:**
> "If you want in, you can act directly. Jupiter finds the route; you see the price impact before anything happens. Trades are capped at 25 dollars and refused above 3% impact. This is a scouting tool, not a casino. Your wallet signs; GeckoScout never touches your keys."

### 2:05–2:25 · Telegram
**Screen:** Phone or Telegram Desktop: a real new-pick alert, then a real "looks dead" warning if you have one. Type `/track` and show the reply.
**Say:**
> "You don't have to watch the dashboard. High-conviction picks arrive on Telegram, and if a pick you were alerted about turns into a rug, the agent tells you that too."

### 2:25–2:55 · The track record
**Screen:** `/performance`. Point at median return, *vs SOL*, dead rate, then the **By Claude verdict** table.
**Say (adapt to your real numbers):**
> "And this is what makes GeckoScout different: it keeps score in public. Every pick is logged, including the ones it told you to avoid. Tokens that vanish count as a total loss. Everything is benchmarked against simply holding SOL."
>
> "Over [N] picks, the median is [X]% versus [Y]% for SOL. And here's the question that matters: did tokens Claude marked 'avoid' do worse than the ones it liked? [Answer with your real numbers.]"

### 2:55–3:00 · Close
**Screen:** Home page with the logo.
**Say:**
> "GeckoScout: an AI scout for the long tail, built on CoinGecko's onchain data, that's honest about what it gets wrong. Thanks for watching."

---

## If the numbers are bad

They might be. Most micro-caps lose money, so a negative median is the likeliest outcome, and **showing it is a strength, not a weakness**. Judges see plenty of demos with cherry-picked winners. Reframe around what the data does show:

- "Median pick is down [X]%, which is what the long tail does. But 'avoid' picks died at [A]% versus [B]% for the ones Claude liked: the risk layer is doing real work." *(Only if true.)*
- "Peak return averaged +[X]%, but the median close is [Y]%. These tokens spike and fade, which is exactly why the alerts matter."
- If the verdicts show **no** signal: say so, and say what you'd change next (e.g. weighting holder concentration more heavily). Owning it is more credible than hiding it.

Never edit numbers, delete losing picks, or reset the database before recording.

## Judge Q&A prep

**"How is this different from DexScreener or GeckoTerminal?"**
Those show data; GeckoScout makes a call, explains it in plain English, acts on it, and keeps a public scorecard of its own calls.

**"Is the AI deciding the scores?"**
No. Scores are deterministic code, so they're reproducible. Claude turns the numbers into a report and verdict. That split keeps the numbers auditable and makes it much harder for the model to invent facts.

**"What stops a token from manipulating the AI?"**
Token names and descriptions are attacker-controlled, so they're passed to Claude as explicitly untrusted data and HTML-escaped everywhere they're displayed.

**"Do you hold user funds?"**
No. The server builds an unsigned transaction; the user's wallet signs it. Trades are capped at $25 and 3% price impact.

**"How do you know the track record isn't cherry-picked?"**
Picks are logged at scout time, before outcomes exist; "avoid" picks are tracked; vanished pools count as −100%; medians, not means; and everything is benchmarked against SOL.

**"Which CoinGecko endpoints?"**
Trending pools, new pools, pools sorted by volume, token info, multi-pool lookups and hourly OHLCV, plus the SOL market chart for benchmarking. The table is in the README.

**"What would you build next?"**
Pick one: smarter scoring calibrated on the track record itself; holder-flow analysis using top-holder data; per-user watchlists and alert thresholds; or multi-token "baskets" executed as one signed flow.

## Submission checklist

- [ ] Video uploaded (unlisted is usually fine; check the rules) and link added to the README
- [ ] Live Vercel URL in the README and the submission form
- [ ] Repo public, or access granted to judges, per the rules
- [ ] README screenshots: home page, a scout report, `/performance`
- [ ] No secrets anywhere in the repo history (`.env` is gitignored; double-check)
- [ ] Track selected: AI Agents (and Trading/Analytics if multiple are allowed)
