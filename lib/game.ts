// Rug or Rocket: the pure game logic. No network, no database: everything here is unit-tested.
//
// A "round" is one real Solana token frozen at a moment T: the pool, token info and a 15-minute chart up to T.
// 24h later the agent re-prices it and labels the outcome. Each day the agent curates 5 resolved rounds into a
// daily set. Players see an anonymised view (no name, no address, no dates, prices rebased to 100 at T).
import type { DeepData, PoolSnapshot, TokenInfo } from "./types";

export type Outcome = "rug" | "rocket" | "chop";
export const OUTCOMES: Outcome[] = ["rug", "rocket", "chop"];
export const OUTCOME_EMOJI: Record<Outcome, string> = { rug: "💀", rocket: "🚀", chop: "🦀" };
export const OUTCOME_LABEL: Record<Outcome, string> = { rug: "Rug", rocket: "Rocket", chop: "Chop" };

/**
 * The rules, judged on the price exactly 24h after T, against the price at T:
 *   Rocket: +50% or more.  Rug: -50% or worse, or the pool vanished / liquidity was pulled.  Chop: anything between.
 * One simple, unexploitable rule beats a cleverer one: players can read it in one line.
 */
export const RULES = { rocketPct: 50, rugPct: -50, liquidityPulledShare: 0.3, horizonHours: 24 } as const;

/** [start_seconds, open, high, low, close, volume_usd], 15-minute candles. */
export type Candle = [number, number, number, number, number, number];
export const CANDLE_SEC = 900;

export interface RoundOutcome {
  result: Outcome | "void";            // void = no trades after T and no other evidence: never used in a set
  returnPct: number | null;            // price at T+24h vs price at T
  peakPct: number | null;              // best high within the 24h
  troughPct: number | null;            // worst low within the 24h
  reason: "price" | "pool_gone" | "liquidity_pulled" | "no_trades";
  after: Candle[];                     // the 24h after T, for the reveal chart
  liquidityAfterUsd: number | null;
  resolvedAt: string;
}

export interface GameRound {
  id: string;                          // `${tokenAddress}:${snapshotAt}`
  tokenAddress: string;
  poolAddress: string;
  symbol: string;
  name: string;                        // pool name, e.g. "FOO / SOL"
  snapshotAt: string;                  // T, ISO
  source: "live" | "backfill";         // live = snapshotted at T; backfill = rebuilt later from a saved scout run
  pool: PoolSnapshot;                  // market at T
  info: TokenInfo | null;
  deep: DeepData | null;
  before: Candle[];                    // up to 24h of closed candles ending at T
  candleSec?: number;                  // candle length: 900 (15 min), or 3600 when only hourly history was available
  outcome?: RoundOutcome | null;
  usedOn?: string | null;              // the day (YYYY-MM-DD) this round was used in a daily set
}

export const roundId = (mint: string, at: string) => `${mint}:${at}`;

const pct = (a: number, b: number) => (b > 0 && Number.isFinite(a) ? (a / b - 1) * 100 : null);

/** Candles that had fully CLOSED by `tSec`: nothing from after T can slip into the puzzle chart. `sec` = candle length. */
export function candlesBefore(candles: Candle[], tSec: number, hours = 24, sec = CANDLE_SEC): Candle[] {
  return candles.filter(k => k[0] + sec <= tSec && k[0] >= tSec - hours * 3600).sort((a, b) => a[0] - b[0]);
}
/** Candles from the one containing T up to the last one that closed by T+24h. */
export function candlesAfter(candles: Candle[], tSec: number, hours = RULES.horizonHours, sec = CANDLE_SEC): Candle[] {
  const start = Math.floor(tSec / sec) * sec, end = tSec + hours * 3600;
  return candles.filter(k => k[0] >= start && k[0] + sec <= end).sort((a, b) => a[0] - b[0]);
}

/** Raw CoinGecko OHLCV list -> clean candles (drops malformed rows). */
export const parseCandles = (list: unknown): Candle[] =>
  (Array.isArray(list) ? list : [])
    .filter((k): k is number[] => Array.isArray(k) && k.length >= 5 && k.slice(0, 5).every(x => Number.isFinite(Number(x))))
    .map(k => [Number(k[0]), Number(k[1]), Number(k[2]), Number(k[3]), Number(k[4]), Number(k[5] ?? 0)] as Candle);

export function classify(returnPct: number | null): Outcome | null {
  if (returnPct == null) return null;
  return returnPct >= RULES.rocketPct ? "rocket" : returnPct <= RULES.rugPct ? "rug" : "chop";
}

/**
 * Judge a round. `after` = candles covering T..T+24h (already cut with candlesAfter).
 * `poolGone` = the API no longer knows the pool. `liquidityAfterUsd` is only passed when it was read close to T+24h.
 */
export function resolveOutcome(
  r: Pick<GameRound, "pool" | "snapshotAt">, after: Candle[], opts: { poolGone?: boolean; liquidityAfterUsd?: number | null } = {}, now = new Date(),
): RoundOutcome {
  const entry = r.pool.priceUsd, liqAfter = opts.liquidityAfterUsd ?? null;
  const base = { after, liquidityAfterUsd: liqAfter, resolvedAt: now.toISOString() };
  if (opts.poolGone) return { ...base, result: "rug", reason: "pool_gone", returnPct: -100, peakPct: null, troughPct: -100 };
  const returnPct = after.length ? pct(after[after.length - 1][4], entry) : null;
  const peakPct = after.length ? pct(Math.max(...after.map(k => k[2])), entry) : null;
  const troughPct = after.length ? pct(Math.min(...after.map(k => k[3])), entry) : null;
  if (liqAfter != null && r.pool.liquidityUsd > 0 && liqAfter < RULES.liquidityPulledShare * r.pool.liquidityUsd)
    return { ...base, result: "rug", reason: "liquidity_pulled", returnPct, peakPct, troughPct };
  const result = classify(returnPct);
  return { ...base, result: result ?? "void", reason: result ? "price" : "no_trades", returnPct, peakPct, troughPct };
}

// ---------------------------------------------------------------------------------------------------------------
// The anonymised view. This is the ONLY shape of a round that may reach a player before they lock in.

/** 2 significant figures: $1,234,567 -> 1,200,000. Exact figures make a token searchable. */
export const sig2 = (n: number | null | undefined): number | null => {
  if (n == null || !Number.isFinite(n)) return null;
  if (n === 0) return 0;
  const m = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 1);
  return Math.round(n / m) * m;
};
const round0 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n));

export interface PuzzleCandle { m: number; o: number; h: number; l: number; c: number; v: number } // m = minutes from T (<= 0)
export interface PuzzleToken {
  slot: number;                        // 1..5
  label: string;                       // "Token A"
  chart: PuzzleCandle[];               // prices rebased so the price at T = 100; volume as % of the biggest candle
  stats: {
    ageHours: number | null;
    liquidityUsd: number | null; mcapUsd: number | null; volume24hUsd: number | null;
    change: { h1: number | null; h6: number | null; h24: number | null };
    buyers24h: number | null; sellers24h: number | null; buys1h: number | null; sells1h: number | null;
    holders: number | null; top10Pct: number | null; insiderTop10Pct: number | null; holderGrowth7dPct: number | null;
    mintRenounced: boolean | null; freezeRenounced: boolean | null; hasWebsite: boolean | null; hasTwitter: boolean | null;
    flow1h: { buyUsd: number | null; sellUsd: number | null; bigSells: number | null } | null;
  };
}

export const slotLabel = (i: number) => `Token ${String.fromCharCode(65 + i)}`;

export function puzzleView(r: GameRound, slot: number): PuzzleToken {
  const tSec = Date.parse(r.snapshotAt) / 1000, entry = r.pool.priceUsd;
  const maxV = Math.max(1, ...r.before.map(k => k[5]));
  const rb = (x: number) => Math.round((x / entry) * 100 * 100) / 100;
  const p = r.pool, i = r.info, d = r.deep;
  return {
    slot: slot + 1,
    label: slotLabel(slot),
    chart: entry > 0 ? r.before.map(k => ({
      m: Math.round((k[0] - tSec) / 60), o: rb(k[1]), h: rb(k[2]), l: rb(k[3]), c: rb(k[4]), v: Math.round((k[5] / maxV) * 100),
    })) : [],
    stats: {
      ageHours: p.ageHours == null ? null : p.ageHours < 48 ? Math.round(p.ageHours) : Math.round(p.ageHours / 24) * 24,
      liquidityUsd: sig2(p.liquidityUsd), mcapUsd: sig2(p.marketCapUsd ?? p.fdvUsd), volume24hUsd: sig2(p.volume.h24),
      change: { h1: round0(p.priceChangePct.h1), h6: round0(p.priceChangePct.h6), h24: round0(p.priceChangePct.h24) },
      buyers24h: sig2(p.txns24h.buyers), sellers24h: sig2(p.txns24h.sellers), buys1h: sig2(p.txns1h.buys), sells1h: sig2(p.txns1h.sells),
      holders: sig2(i?.holderCount), top10Pct: round0(i?.top10Pct), insiderTop10Pct: round0(d?.insiderTop10Pct), holderGrowth7dPct: round0(d?.holderGrowth7dPct),
      mintRenounced: i?.mintAuthorityRenounced ?? null, freezeRenounced: i?.freezeAuthorityRenounced ?? null,
      hasWebsite: i?.hasWebsite ?? null, hasTwitter: i?.hasTwitter ?? null,
      flow1h: d?.flow ? { buyUsd: sig2(d.flow.buyUsd1h), sellUsd: sig2(d.flow.sellUsd1h), bigSells: d.flow.bigSells1h } : null,
    },
  };
}

/** The reveal, shown only after a player has locked in (or the day is over). */
export interface RevealToken {
  slot: number; label: string;
  symbol: string; name: string; tokenAddress: string; poolAddress: string; snapshotAt: string;
  outcome: Outcome; returnPct: number | null; peakPct: number | null; troughPct: number | null; reason: RoundOutcome["reason"];
  after: PuzzleCandle[];               // the 24h after T, same rebasing as the puzzle chart
}
export function revealView(r: GameRound, slot: number): RevealToken | null {
  const o = r.outcome;
  if (!o || o.result === "void") return null;
  const tSec = Date.parse(r.snapshotAt) / 1000, entry = r.pool.priceUsd;
  const rb = (x: number) => Math.round((x / entry) * 100 * 100) / 100;
  return {
    slot: slot + 1, label: slotLabel(slot), symbol: r.symbol, name: r.name, tokenAddress: r.tokenAddress, poolAddress: r.poolAddress,
    snapshotAt: r.snapshotAt, outcome: o.result, returnPct: o.returnPct, peakPct: o.peakPct, troughPct: o.troughPct, reason: o.reason,
    after: entry > 0 ? o.after.map(k => ({ m: Math.round((k[0] - tSec) / 60), o: rb(k[1]), h: rb(k[2]), l: rb(k[3]), c: rb(k[4]), v: 0 })) : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Days and curation

export const GAME_EPOCH = "2026-12-08";       // set #1
export const SET_SIZE = 5;
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => dayKey(new Date(Date.parse(day + "T00:00:00Z") + n * 864e5));
export const setNumber = (day: string) => Math.round((Date.parse(day) - Date.parse(GAME_EPOCH)) / 864e5) + 1;

/** Deterministic RNG seeded from a string, so a day's set can be reproduced and tested. */
export function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffle = <T>(xs: T[], r: () => number) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** A round can go in a set only if it resolved cleanly and has enough chart for a player to read. */
export const playable = (r: GameRound) =>
  !!r.outcome && r.outcome.result !== "void" && !r.usedOn && r.before.length >= 8 && r.pool.priceUsd > 0;

/**
 * Pick the day's set. Balanced but not predictable: the mix (e.g. 2 rugs, 1 rocket, 2 chop) is drawn at random each
 * day, at most 3 of any outcome, at least 2 different outcomes, and mixes with all three are 3x as likely. So
 * "always answer Chop" doesn't work, and neither does counting. One round per token; tokens used in `avoidMints` are skipped.
 */
export function pickDailySet(rounds: GameRound[], day: string, avoidMints: Set<string> = new Set(), n = SET_SIZE): GameRound[] {
  const r = rng(`rug-or-rocket:${day}`);
  const seen = new Set<string>();
  const buckets: Record<Outcome, GameRound[]> = { rug: [], rocket: [], chop: [] };
  for (const x of shuffle(rounds.filter(playable), r)) {
    if (avoidMints.has(x.tokenAddress) || seen.has(x.tokenAddress)) continue;
    seen.add(x.tokenAddress);
    buckets[x.outcome!.result as Outcome].push(x);
  }
  const comps: [number, number, number][] = [];
  for (let a = 0; a <= 3; a++) for (let b = 0; b <= 3; b++) { const c = n - a - b; if (c >= 0 && c <= 3 && [a, b, c].filter(Boolean).length >= 2) comps.push([a, b, c]); }
  const feasible = comps.filter(([a, b, c]) => buckets.rug.length >= a && buckets.rocket.length >= b && buckets.chop.length >= c);
  let picked: GameRound[];
  if (feasible.length) {
    const w = feasible.map(c => (c.every(Boolean) ? 3 : 1));
    let x = r() * w.reduce((s, v) => s + v, 0), i = 0;
    while (x >= w[i]) x -= w[i++];
    const [a, b, c] = feasible[i];
    picked = [...buckets.rug.slice(0, a), ...buckets.rocket.slice(0, b), ...buckets.chop.slice(0, c)];
  } else {
    // Not enough supply for a balanced set: take what there is, round-robin. Usually comes back short, and the agent
    // then waits for more rounds instead of publishing a lopsided set.
    picked = [];
    // k < 3: still never more than 3 of one outcome.
    for (let k = 0; picked.length < n && k < 3; k++) for (const o of OUTCOMES) if (picked.length < n && buckets[o][k]) picked.push(buckets[o][k]);
  }
  return shuffle(picked, r);
}

// ---------------------------------------------------------------------------------------------------------------
// Playing

export interface GeckoCall { call: Outcome; confidence: "low" | "medium" | "high"; reason: string; model: string; at: string }
export interface Breakdown { headline: string; tells: string[]; hindsight: string; model: string }

/** One entry in the Gecko's notebook: what it learned from its misses on a finished day. */
export interface Lesson { text: string | null; misses: number; model: string; at: string }

/** The notebook the Gecko reads before its next calls: its latest lessons (days with misses only), newest first. */
export const notebookOf = (sets: DailySet[], n = 5): string[] =>
  [...sets].sort((a, b) => b.day.localeCompare(a.day)).map(s => s.lesson?.text).filter((t): t is string => !!t).slice(0, n);

export interface DailySet {
  day: string;                         // YYYY-MM-DD (UTC)
  number: number;                      // #1, #2...
  roundIds: string[];                  // in slot order
  gecko: Record<string, GeckoCall | null>;      // the AI's blind call per round (made from the puzzle view only)
  breakdowns: Record<string, Breakdown | null>; // written with the outcome known; shown only after the reveal
  truth?: Outcome[];                   // outcomes in slot order (server-side only; used for season stats)
  lesson?: Lesson | null;              // the Gecko's note to itself after the day is over
  createdAt: string;
}

export interface Play {
  day: string;
  playerId: string;                    // "web:<random>" or "tg:<telegram user id>"
  name: string;
  answers: Outcome[];                  // one per slot
  correct: boolean[];
  score: number;
  geckoScore: number | null;
  chats?: string[];                    // Telegram groups this player's score counts in
  at: string;
}

export function scorePlay(answers: Outcome[], truth: Outcome[]): { correct: boolean[]; score: number } {
  const correct = truth.map((t, i) => answers[i] === t);
  return { correct, score: correct.filter(Boolean).length };
}

/** Wordle-style share text. Shows right/wrong only, never the answers, so it can't spoil the day. */
export function shareText(set: Pick<DailySet, "number">, correct: boolean[], geckoScore: number | null, url: string, streak = 0): string {
  const score = correct.filter(Boolean).length;
  return [
    `Rug or Rocket #${set.number} · ${score}/${correct.length}${streak >= 2 ? ` · 🔥${streak}` : ""}`,
    correct.map(c => (c ? "🟩" : "🟥")).join(""),
    geckoScore == null ? null : `🦎 Gecko ${geckoScore}/${correct.length}${score > geckoScore ? " · beat the Gecko" : score === geckoScore ? " · tied the Gecko" : ""}`,
    url,
  ].filter(Boolean).join("\n");
}

/** The Gecko's score on a set: how many of its blind calls matched. Null when it made no calls. */
export function geckoScore(calls: (GeckoCall | null | undefined)[], truth: Outcome[]): number | null {
  if (!calls.some(Boolean)) return null;
  return truth.filter((t, i) => calls[i]?.call === t).length;
}

export interface BoardRow { rank: number; name: string; score: number; at: string; telegram: boolean; you?: boolean }
/** Daily leaderboard: most correct first, earliest lock-in breaks ties. Equal score and time share a rank. */
export function rankPlays(plays: Play[], you?: string): BoardRow[] {
  const sorted = [...plays].sort((a, b) => b.score - a.score || a.at.localeCompare(b.at));
  let rank = 0;
  return sorted.map((p, i) => {
    if (i === 0 || p.score !== sorted[i - 1].score || p.at !== sorted[i - 1].at) rank = i + 1;
    return { rank, name: p.name, score: p.score, at: p.at, telegram: p.playerId.startsWith("tg:"), ...(you && p.playerId === you ? { you: true } : {}) };
  });
}

/** Player-chosen display names: letters, numbers, spaces and _ . - only, 1-20 characters. */
export function cleanName(raw: unknown, fallback: string): string {
  const s = typeof raw === "string" ? raw.normalize("NFKC").replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 20) : "";
  return s || fallback;
}
/** Web player ids are random strings the browser makes up; anything else is refused. */
export const validWebId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(id);
export const parseAnswers = (x: unknown, n: number): Outcome[] | null =>
  Array.isArray(x) && x.length === n && x.every(a => (OUTCOMES as string[]).includes(a)) ? (x as Outcome[]) : null;

// ---------------------------------------------------------------------------------------------------------------
// The season: humans vs the Gecko, over every finished day.

export interface SeasonDay { day: string; number: number; gecko: number | null; players: number; avg: number | null; beat: number }
export interface SeasonPlayer { name: string; telegram: boolean; played: number; correct: number }
export interface Season {
  days: SeasonDay[];
  gecko: { correct: number; total: number };
  humans: { plays: number; correct: number; total: number; players: number };
  top: SeasonPlayer[];
}

/** `sets` must be finished days only (today's Gecko score would hint at today's answers). */
export function seasonStats(sets: { set: DailySet; truth: Outcome[] }[], plays: Play[], topN = 10): Season {
  const days: SeasonDay[] = [];
  let gC = 0, gT = 0;
  for (const { set, truth } of sets) {
    const g = geckoScore(set.roundIds.map(id => set.gecko[id] ?? null), truth);
    if (g != null) { gC += g; gT += truth.length; }
    const ps = plays.filter(p => p.day === set.day);
    days.push({ day: set.day, number: set.number, gecko: g, players: ps.length,
      avg: ps.length ? ps.reduce((a, p) => a + p.score, 0) / ps.length : null, beat: g == null ? 0 : ps.filter(p => p.score > g).length });
  }
  const done = new Set(sets.map(s => s.set.day));
  const counted = plays.filter(p => done.has(p.day));
  const byPlayer = new Map<string, SeasonPlayer & { last: string }>();
  for (const p of counted) {
    const x = byPlayer.get(p.playerId) ?? { name: p.name, telegram: p.playerId.startsWith("tg:"), played: 0, correct: 0, last: "" };
    x.played++; x.correct += p.score;
    if (p.day >= x.last) { x.last = p.day; x.name = p.name; }
    byPlayer.set(p.playerId, x);
  }
  return {
    days: days.reverse(),
    gecko: { correct: gC, total: gT },
    humans: { plays: counted.length, correct: counted.reduce((a, p) => a + p.score, 0), total: counted.reduce((a, p) => a + p.correct.length, 0), players: byPlayer.size },
    top: [...byPlayer.values()].sort((a, b) => b.correct - a.correct || a.played - b.played).slice(0, topN).map(({ last, ...x }) => x),
  };
}

export interface Streak { current: number; best: number }
/**
 * Days-in-a-row streak from the days a player played. The current streak runs up to today, or up to yesterday if
 * they haven't played today yet (so it doesn't look broken first thing in the morning).
 */
export function streakOf(days: string[], today: string): Streak {
  const set = new Set(days);
  let best = 0, run = 0, prev: string | null = null;
  for (const d of [...set].sort()) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  let cur = 0, d = set.has(today) ? today : addDays(today, -1);
  while (set.has(d)) { cur++; d = addDays(d, -1); }
  return { current: cur, best };
}

// ---------------------------------------------------------------------------------------------------------------
// Health: what the agent has frozen and judged, for /api/game/status and threshold tuning. Counts only.

export interface RoundRow { outcome: string | null; usedOn: string | null; snapshotAt: string; returnPct: number | null }
export interface RoundSummary {
  frozen: number; waiting: number; lastSnapshotAt: string | null;
  judged: Record<"rug" | "rocket" | "chop" | "void", number>;
  playable: Record<Outcome, number>;
  returns: { n: number; p10: number | null; p25: number | null; p50: number | null; p75: number | null; p90: number | null; atLeastPlus30: number; atMostMinus30: number };
  frozenLast24h: number;
}
const quantile = (xs: number[], q: number) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(q * xs.length))] : null);
export function summarizeRounds(rows: RoundRow[], now = new Date()): RoundSummary {
  const judged = { rug: 0, rocket: 0, chop: 0, void: 0 }, playable = { rug: 0, rocket: 0, chop: 0 };
  for (const r of rows) {
    if (r.outcome && r.outcome in judged) judged[r.outcome as keyof typeof judged]++;
    if (r.outcome && r.outcome !== "void" && !r.usedOn && r.outcome in playable) playable[r.outcome as Outcome]++;
  }
  const rets = rows.map(r => r.returnPct).filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  const r0 = (x: number | null) => (x == null ? null : Math.round(x));
  const since = now.getTime() - 864e5;
  return {
    frozen: rows.length, waiting: rows.filter(r => !r.outcome).length,
    lastSnapshotAt: rows.reduce<string | null>((a, r) => (!a || r.snapshotAt > a ? r.snapshotAt : a), null),
    judged, playable,
    returns: { n: rets.length, p10: r0(quantile(rets, 0.1)), p25: r0(quantile(rets, 0.25)), p50: r0(quantile(rets, 0.5)), p75: r0(quantile(rets, 0.75)), p90: r0(quantile(rets, 0.9)),
      atLeastPlus30: rets.filter(x => x >= 30).length, atMostMinus30: rets.filter(x => x <= -30).length },
    frozenLast24h: rows.filter(r => Date.parse(r.snapshotAt) >= since).length,
  };
}
