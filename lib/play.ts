// Server-side game API logic, shared by the web routes and the Telegram bot.
// The one rule that matters: today's outcomes, the Gecko's calls and the breakdowns are only ever returned to a
// player who has already locked in (or for a day that's over). Before that, only puzzleView() leaves the server.
import { gameStore } from "./gamestore";
import {
  addDays, dayKey, geckoScore, seasonStats, streakOf, summarizeRounds, RULES, type RoundSummary, GAME_EPOCH, type Season, type Streak, parseAnswers, puzzleView, rankPlays, revealView, scorePlay,
  type BoardRow, type Breakdown, type DailySet, type GameRound, type GeckoCall, type Outcome, type Play, type PuzzleToken, type RevealToken,
} from "./game";

export interface Reveal {
  tokens: RevealToken[];
  truth: Outcome[];
  gecko: (GeckoCall | null)[];
  breakdowns: (Breakdown | null)[];
  geckoScore: number | null;
  play: Play | null;
}
export interface SetView {
  day: string; number: number; isToday: boolean;
  tokens: PuzzleToken[];
  reveal: Reveal | null;               // present only once the player has played today's set, or for past days
  streak?: Streak | null;              // days in a row this player has played (today's set only)
}
export interface Board { day: string; number: number; players: number; avg: number | null; geckoScore: number | null; beatGecko: number; rows: BoardRow[]; you: BoardRow | null }

export class GameError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

async function load(day: string): Promise<{ set: DailySet; rounds: GameRound[] } | null> {
  const db = gameStore();
  const set = await db.getDay(day);
  if (!set) return null;
  const rounds = await db.roundsByIds(set.roundIds);
  return rounds.length === set.roundIds.length ? { set, rounds } : null;
}

function reveal(set: DailySet, rounds: GameRound[], play: Play | null): Reveal {
  const tokens = rounds.map((r, i) => revealView(r, i)).filter((t): t is RevealToken => !!t);
  const truth = tokens.map(t => t.outcome);
  const gecko = set.roundIds.map(id => set.gecko[id] ?? null);
  return { tokens, truth, gecko, breakdowns: set.roundIds.map(id => set.breakdowns[id] ?? null), geckoScore: geckoScore(gecko, truth), play };
}

/** Today's set (or a past day's, for practice). `playerId` is the full id ("web:..." / "tg:..."). */
export async function getSet(day: string | null, playerId: string | null, now = new Date()): Promise<SetView | null> {
  const today = dayKey(now), d = day ?? today;
  if (d > today) throw new GameError("That set isn't out yet.", 404);
  const x = await load(d);
  if (!x) return null;
  const isToday = d === today;
  const play = playerId ? await gameStore().getPlay(d, playerId) : null;
  return {
    day: d, number: x.set.number, isToday,
    tokens: x.rounds.map((r, i) => puzzleView(r, i)),
    reveal: !isToday || play ? reveal(x.set, x.rounds, play) : null,
    streak: isToday && playerId ? streakOf(await gameStore().daysPlayed(playerId, GAME_EPOCH), today) : null,
  };
}

/** Lock in today's answers. First submission wins: a second one just returns the first. */
export async function submit(input: { day: string; playerId: string; name: string; answers: unknown; chats?: string[] }, now = new Date()): Promise<SetView> {
  const today = dayKey(now);
  if (input.day !== today) throw new GameError(input.day < today ? "That set has closed. You can still play it in practice." : "That set isn't out yet.");
  const x = await load(today);
  if (!x) throw new GameError("Today's set isn't ready yet.", 404);
  const db = gameStore();
  const existing = await db.getPlay(today, input.playerId);
  if (existing) {
    if (input.chats?.length && input.chats.some(c => !existing.chats?.includes(c))) {
      existing.chats = [...new Set([...(existing.chats ?? []), ...input.chats])];
      await db.savePlay(existing);
    }
    return (await getSet(today, input.playerId, now))!;
  }
  const answers = parseAnswers(input.answers, x.rounds.length);
  if (!answers) throw new GameError(`Make a call on all ${x.rounds.length} tokens first.`);
  const r = reveal(x.set, x.rounds, null);
  const { correct, score } = scorePlay(answers, r.truth);
  const play: Play = {
    day: today, playerId: input.playerId, name: input.name, answers, correct, score, geckoScore: r.geckoScore,
    ...(input.chats?.length ? { chats: input.chats } : {}), at: now.toISOString(),
  };
  await db.savePlay(play);
  return {
    day: today, number: x.set.number, isToday: true, tokens: x.rounds.map((rd, i) => puzzleView(rd, i)), reveal: { ...r, play },
    streak: streakOf([...await db.daysPlayed(input.playerId, GAME_EPOCH), today], today),
  };
}

/** The day's leaderboard; `chatId` narrows it to players who played from that Telegram group. */
export async function board(day: string, playerId: string | null, opts: { chatId?: string; limit?: number } = {}): Promise<Board | null> {
  const db = gameStore();
  const set = await db.getDay(day);
  if (!set) return null;
  let plays = await db.plays(day);
  if (opts.chatId) plays = plays.filter(p => p.chats?.includes(opts.chatId!));
  const rows = rankPlays(plays, playerId ?? undefined);
  const gs = plays.find(p => p.geckoScore != null)?.geckoScore ?? null;
  return {
    day, number: set.number, players: plays.length,
    avg: plays.length ? plays.reduce((a, p) => a + p.score, 0) / plays.length : null,
    geckoScore: gs, beatGecko: gs == null ? 0 : plays.filter(p => p.score > gs).length,
    rows: rows.slice(0, opts.limit ?? 25), you: rows.find(r => r.you) ?? null,
  };
}

/** Past sets for practice, newest first. */
export async function archive(now = new Date(), days = 30): Promise<{ day: string; number: number }[]> {
  const today = dayKey(now);
  return (await gameStore().days(addDays(today, -days), addDays(today, -1))).reverse().map(d => ({ day: d.day, number: d.number }));
}

export interface NotebookEntry { day: string; number: number; text: string | null; misses: number }
/** Humans vs the Gecko over every finished day (today is left out until it's over), plus the Gecko's notebook. */
export async function season(now = new Date()): Promise<Season & { notebook: NotebookEntry[] }> {
  const db = gameStore(), yesterday = addDays(dayKey(now), -1);
  const sets = await db.days(GAME_EPOCH, yesterday);
  const withTruth = [];
  for (const set of sets) {
    let truth = set.truth;
    if (!truth?.length) truth = (await db.roundsByIds(set.roundIds)).map(r => r.outcome?.result).filter((o): o is Outcome => !!o && o !== "void");
    if (truth.length === set.roundIds.length) withTruth.push({ set, truth });
  }
  const notebook = [...sets].reverse().filter(d => d.lesson).slice(0, 10)
    .map(d => ({ day: d.day, number: d.number, text: d.lesson!.text, misses: d.lesson!.misses }));
  return { ...seasonStats(withTruth, await db.playsFrom(GAME_EPOCH)), notebook };
}

export interface GameStatus {
  now: string; rules: typeof RULES; rounds: RoundSummary;
  sets: { day: string; ready: boolean; geckoCalls: number; breakdowns: number; lesson: boolean }[];
}
/** Health for /api/game/status: counts only, nothing that could hint at today's answers. */
export async function status(now = new Date()): Promise<GameStatus> {
  const db = gameStore(), today = dayKey(now);
  const rows = await db.roundRows();
  const days = await db.days(addDays(today, -1), addDays(today, 1));
  return {
    now: now.toISOString(), rules: RULES, rounds: summarizeRounds(rows, now),
    sets: [addDays(today, -1), today, addDays(today, 1)].map(d => {
      const s = days.find(x => x.day === d);
      return { day: d, ready: !!s, geckoCalls: s ? Object.values(s.gecko).filter(Boolean).length : 0, breakdowns: s ? Object.values(s.breakdowns).filter(Boolean).length : 0, lesson: !!s?.lesson };
    }),
  };
}
