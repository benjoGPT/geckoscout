// Storage layer. Supabase (Postgres) when SUPABASE_URL + SUPABASE_SECRET_KEY are set, local JSON files otherwise.
// Server-only: the secret key bypasses row-level security, so never import this from a "use client" file.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Pick, Scout } from "./types";

export interface ScoutRun { createdAt: string | null; scouts: Scout[] }

export interface Store {
  latestScouts(): Promise<Scout[]>;
  /** Latest run including when it happened (for the "agent last ran" heartbeat). */
  latestRun(): Promise<ScoutRun>;
  /** Most recent run that contained this token, and the token's scout from it. */
  findScout(mint: string): Promise<{ createdAt: string | null; scout: Scout } | null>;
  picksForToken(mint: string): Promise<Pick[]>;
  saveScouts(scouts: Scout[]): Promise<void>;
  loadPicks(): Promise<Pick[]>;
  /** Insert or update ONLY the given picks (by id). Never rewrites the whole table, so concurrent jobs can't clobber each other. */
  upsertPicks(picks: Pick[]): Promise<void>;
  kind: "supabase" | "file";
}

// ---------- File backend (local dev) ----------
const SCOUTS_FILE = "data/scouts.json";
const PICKS_FILE = process.env.PICKS_FILE ?? "data/picks.json";
const readJson = <T>(f: string, fallback: T): T => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback; } catch { return fallback; } };
const writeJson = (f: string, v: unknown) => { mkdirSync("data", { recursive: true }); writeFileSync(f, JSON.stringify(v, null, 2)); };

const fileStore: Store = {
  kind: "file",
  async latestScouts() { return readJson<Scout[]>(SCOUTS_FILE, []); },
  async latestRun() {
    return { createdAt: existsSync(SCOUTS_FILE) ? statSync(SCOUTS_FILE).mtime.toISOString() : null, scouts: readJson<Scout[]>(SCOUTS_FILE, []) };
  },
  async findScout(mint) {
    const run = await this.latestRun();
    const scout = run.scouts.find(s => s.pool.tokenAddress === mint);
    return scout ? { createdAt: run.createdAt, scout } : null;
  },
  async picksForToken(mint) { return readJson<Pick[]>(PICKS_FILE, []).filter(p => p.tokenAddress === mint); },
  async saveScouts(s) { writeJson(SCOUTS_FILE, s); },
  async loadPicks() { return readJson<Pick[]>(PICKS_FILE, []); },
  async upsertPicks(changed) {
    const all = readJson<Pick[]>(PICKS_FILE, []);
    const byId = new Map(all.map(p => [p.id, p]));
    for (const p of changed) byId.set(p.id, p);
    writeJson(PICKS_FILE, [...byId.values()].sort((a, b) => a.pickedAt.localeCompare(b.pickedAt)));
  },
};

// ---------- Supabase backend ----------
function supabaseStore(sb: SupabaseClient): Store {
  const check = <T>(r: { data: T; error: { message: string } | null }, what: string): T => {
    if (r.error) throw new Error(`Supabase ${what}: ${r.error.message}`);
    return r.data;
  };
  return {
    kind: "supabase",
    async latestScouts() {
      const rows = check(await sb.from("scout_runs").select("scouts").order("created_at", { ascending: false }).limit(1), "latestScouts");
      return (rows?.[0]?.scouts as Scout[]) ?? [];
    },
    async latestRun() {
      const rows = check(await sb.from("scout_runs").select("created_at, scouts").order("created_at", { ascending: false }).limit(1), "latestRun");
      return { createdAt: (rows?.[0]?.created_at as string) ?? null, scouts: (rows?.[0]?.scouts as Scout[]) ?? [] };
    },
    async findScout(mint) {
      // jsonb containment: runs whose scouts array has an element with this tokenAddress.
      // Must pass JSON text: a JS array would be sent as a Postgres array literal and never match a jsonb column.
      const rows = check(await sb.from("scout_runs").select("created_at, scouts")
        .contains("scouts", JSON.stringify([{ pool: { tokenAddress: mint } }])).order("created_at", { ascending: false }).limit(1), "findScout");
      const row = rows?.[0];
      const scout = (row?.scouts as Scout[] | undefined)?.find(s => s.pool.tokenAddress === mint);
      return row && scout ? { createdAt: row.created_at as string, scout } : null;
    },
    async picksForToken(mint) {
      const rows = check(await sb.from("picks").select("data").eq("token_address", mint).order("picked_at", { ascending: true }), "picksForToken");
      return (rows ?? []).map(r => r.data as Pick);
    },
    async saveScouts(scouts) {
      check(await sb.from("scout_runs").insert({ scouts }), "saveScouts");
    },
    async loadPicks() {
      const out: Pick[] = [];
      for (let from = 0; ; from += 1000) {               // PostgREST caps responses at 1000 rows
        const rows = check(await sb.from("picks").select("data").order("picked_at", { ascending: true }).range(from, from + 999), "loadPicks");
        out.push(...(rows ?? []).map(r => r.data as Pick));
        if (!rows || rows.length < 1000) return out;
      }
    },
    async upsertPicks(picks) {
      for (let i = 0; i < picks.length; i += 500) {
        const rows = picks.slice(i, i + 500).map(p => ({ id: p.id, token_address: p.tokenAddress, picked_at: p.pickedAt, data: p }));
        check(await sb.from("picks").upsert(rows, { onConflict: "id" }), "upsertPicks");
      }
    },
  };
}

let cached: Store | null = null;
export function store(): Store {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  cached = url && key ? supabaseStore(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })) : fileStore;
  return cached;
}
