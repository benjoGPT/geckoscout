// Storage for Rug or Rocket: rounds (frozen tokens), daily sets and plays. Supabase when configured, local JSON otherwise.
// Server-only. Only ADDS rows to the three game tables; never touches scout_runs, picks or watches.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./store";
import type { DailySet, GameRound, Play, RoundRow } from "./game";

export interface GameStore {
  kind: "supabase" | "file";
  countRounds(): Promise<number>;
  /** Mints snapshotted at or after `sinceIso` (to avoid freezing the same token twice in a day). */
  mintsSince(sinceIso: string): Promise<Set<string>>;
  /** Rounds still waiting for their 24h outcome whose T is at or before `beforeIso`, oldest first. */
  unresolved(beforeIso: string, limit: number): Promise<GameRound[]>;
  /** Resolved, non-void rounds not yet used in a set. */
  playable(): Promise<GameRound[]>;
  roundsByIds(ids: string[]): Promise<GameRound[]>;
  upsertRounds(rounds: GameRound[]): Promise<void>;
  getDay(day: string): Promise<DailySet | null>;
  saveDay(set: DailySet): Promise<void>;
  /** Sets from `fromDay` to `toDay` inclusive, oldest first. */
  days(fromDay: string, toDay: string): Promise<DailySet[]>;
  getPlay(day: string, playerId: string): Promise<Play | null>;
  savePlay(play: Play): Promise<void>;
  plays(day: string): Promise<Play[]>;
  playsFrom(fromDay: string): Promise<Play[]>;
  /** The days one player has played, from `fromDay`. */
  daysPlayed(playerId: string, fromDay: string): Promise<string[]>;
  /** A light row per round (no charts), for health stats. */
  roundRows(): Promise<RoundRow[]>;
}

/** A game table is missing (the SQL hasn't been run yet). Callers turn this into a friendly message or skip. */
export class GameTablesMissing extends Error { constructor() { super("game tables missing: run the Rug or Rocket SQL in supabase/schema.sql"); } }

// ---------- File backend (local dev) ----------
const F = { rounds: "data/game_rounds.json", days: "data/game_days.json", plays: "data/game_plays.json" };
const readJson = <T>(f: string, fb: T): T => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fb; } catch { return fb; } };
const writeJson = (f: string, v: unknown) => { mkdirSync("data", { recursive: true }); writeFileSync(f, JSON.stringify(v)); };
const isResolved = (r: GameRound) => !!r.outcome;

const fileGame: GameStore = {
  kind: "file",
  async countRounds() { return readJson<GameRound[]>(F.rounds, []).length; },
  async mintsSince(since) { return new Set(readJson<GameRound[]>(F.rounds, []).filter(r => r.snapshotAt >= since).map(r => r.tokenAddress)); },
  async unresolved(before, limit) {
    return readJson<GameRound[]>(F.rounds, []).filter(r => !isResolved(r) && r.snapshotAt <= before)
      .sort((a, b) => a.snapshotAt.localeCompare(b.snapshotAt)).slice(0, limit);
  },
  async playable() { return readJson<GameRound[]>(F.rounds, []).filter(r => r.outcome && r.outcome.result !== "void" && !r.usedOn); },
  async roundsByIds(ids) { const all = readJson<GameRound[]>(F.rounds, []); return ids.map(id => all.find(r => r.id === id)).filter((r): r is GameRound => !!r); },
  async upsertRounds(rounds) {
    const byId = new Map(readJson<GameRound[]>(F.rounds, []).map(r => [r.id, r]));
    for (const r of rounds) byId.set(r.id, r);
    writeJson(F.rounds, [...byId.values()]);
  },
  async getDay(day) { return readJson<DailySet[]>(F.days, []).find(d => d.day === day) ?? null; },
  async saveDay(set) { writeJson(F.days, [...readJson<DailySet[]>(F.days, []).filter(d => d.day !== set.day), set].sort((a, b) => a.day.localeCompare(b.day))); },
  async days(from, to) { return readJson<DailySet[]>(F.days, []).filter(d => d.day >= from && d.day <= to); },
  async getPlay(day, id) { return readJson<Play[]>(F.plays, []).find(p => p.day === day && p.playerId === id) ?? null; },
  async savePlay(play) { writeJson(F.plays, [...readJson<Play[]>(F.plays, []).filter(p => !(p.day === play.day && p.playerId === play.playerId)), play]); },
  async plays(day) { return readJson<Play[]>(F.plays, []).filter(p => p.day === day); },
  async playsFrom(from) { return readJson<Play[]>(F.plays, []).filter(p => p.day >= from); },
  async daysPlayed(id, from) { return readJson<Play[]>(F.plays, []).filter(p => p.playerId === id && p.day >= from).map(p => p.day); },
  async roundRows() {
    return readJson<GameRound[]>(F.rounds, []).map(r => ({ outcome: r.outcome?.result ?? null, usedOn: r.usedOn ?? null, snapshotAt: r.snapshotAt, returnPct: r.outcome?.returnPct ?? null }));
  },
};

// ---------- Supabase backend ----------
function supabaseGame(sb: SupabaseClient): GameStore {
  const check = <T>(r: { data: T; error: { message: string; code?: string } | null }, what: string): T => {
    if (r.error) {
      if (r.error.code === "42P01" || r.error.code === "PGRST205") throw new GameTablesMissing();
      throw new Error(`Supabase ${what}: ${r.error.message}`);
    }
    return r.data;
  };
  const roundRow = (r: GameRound) => ({
    id: r.id, token_address: r.tokenAddress, snapshot_at: r.snapshotAt,
    outcome: r.outcome?.result ?? null, used_on: r.usedOn ?? null, data: r,
  });
  // PostgREST caps a response at 1000 rows.
  async function all<T>(q: (from: number) => PromiseLike<{ data: any[] | null; error: any }>, what: string, map: (row: any) => T): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = check(await q(from), what) ?? [];
      out.push(...rows.map(map));
      if (rows.length < 1000) return out;
    }
  }
  return {
    kind: "supabase",
    async countRounds() {
      const r = await sb.from("game_rounds").select("id", { count: "exact", head: true });
      check(r, "countRounds");
      return r.count ?? 0;
    },
    async mintsSince(since) {
      const rows = await all(f => sb.from("game_rounds").select("token_address").gte("snapshot_at", since).range(f, f + 999), "mintsSince", x => x.token_address as string);
      return new Set(rows);
    },
    async unresolved(before, limit) {
      const rows = check(await sb.from("game_rounds").select("data").is("outcome", null).lte("snapshot_at", before)
        .order("snapshot_at", { ascending: true }).limit(limit), "unresolved");
      return (rows ?? []).map(r => r.data as GameRound);
    },
    async playable() {
      return all(f => sb.from("game_rounds").select("data").not("outcome", "is", null).neq("outcome", "void").is("used_on", null)
        .order("snapshot_at", { ascending: true }).range(f, f + 999), "playable", x => x.data as GameRound);
    },
    async roundsByIds(ids) {
      if (!ids.length) return [];
      const rows = check(await sb.from("game_rounds").select("data").in("id", ids), "roundsByIds");
      const byId = new Map((rows ?? []).map(r => [(r.data as GameRound).id, r.data as GameRound]));
      return ids.map(id => byId.get(id)).filter((r): r is GameRound => !!r);
    },
    async upsertRounds(rounds) {
      for (let i = 0; i < rounds.length; i += 200) check(await sb.from("game_rounds").upsert(rounds.slice(i, i + 200).map(roundRow), { onConflict: "id" }), "upsertRounds");
    },
    async getDay(day) {
      const rows = check(await sb.from("game_days").select("data").eq("day", day).limit(1), "getDay");
      return (rows?.[0]?.data as DailySet) ?? null;
    },
    async saveDay(set) { check(await sb.from("game_days").upsert({ day: set.day, data: set }, { onConflict: "day" }), "saveDay"); },
    async days(from, to) {
      const rows = check(await sb.from("game_days").select("data").gte("day", from).lte("day", to).order("day", { ascending: true }), "days");
      return (rows ?? []).map(r => r.data as DailySet);
    },
    async getPlay(day, id) {
      const rows = check(await sb.from("game_plays").select("data").eq("day", day).eq("player_id", id).limit(1), "getPlay");
      return (rows?.[0]?.data as Play) ?? null;
    },
    async savePlay(play) {
      check(await sb.from("game_plays").upsert({ day: play.day, player_id: play.playerId, data: play }, { onConflict: "day,player_id" }), "savePlay");
    },
    async plays(day) { return all(f => sb.from("game_plays").select("data").eq("day", day).range(f, f + 999), "plays", x => x.data as Play); },
    async playsFrom(from) { return all(f => sb.from("game_plays").select("data").gte("day", from).range(f, f + 999), "playsFrom", x => x.data as Play); },
    async roundRows() {
      return all(f => sb.from("game_rounds").select("outcome, used_on, snapshot_at, ret:data->outcome->returnPct").order("snapshot_at", { ascending: true }).range(f, f + 999), "roundRows",
        x => ({ outcome: x.outcome ?? null, usedOn: x.used_on ?? null, snapshotAt: new Date(x.snapshot_at).toISOString(), returnPct: x.ret == null ? null : Number(x.ret) }));
    },
    async daysPlayed(id, from) {
      return all(f => sb.from("game_plays").select("day").eq("player_id", id).gte("day", from).range(f, f + 999), "daysPlayed", x => String(x.day));
    },
  };
}

let cached: GameStore | null = null;
export function gameStore(): GameStore {
  if (cached) return cached;
  const sb = supabase();
  cached = sb ? supabaseGame(sb) : fileGame;
  return cached;
}
