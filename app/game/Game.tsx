"use client";
// Rug or Rocket. Today's 5 tokens, your calls, the reveal against the Gecko, and the day's leaderboard.
// Practice: ?day=YYYY-MM-DD plays a past set (scored in the browser, not on the leaderboard).
import { useCallback, useEffect, useMemo, useState } from "react";
import GameChart from "./GameChart";
import {
  OUTCOME_EMOJI, OUTCOME_LABEL, RULES, scorePlay, shareText,
  type Outcome, type PuzzleToken, type RevealToken, type Breakdown, type GeckoCall,
} from "@/lib/game";
import type { Board, NotebookEntry, SetView } from "@/lib/play";
import type { Season } from "@/lib/game";

const ORDER: Outcome[] = ["rug", "chop", "rocket"];
const PLAYER_KEY = "rr-player", NAME_KEY = "rr-name";
const draftKey = (day: string) => `rr-draft:${day}`;
const practiceKey = (day: string) => `rr-practice:${day}`;

function playerId(): string {
  try {
    let id = localStorage.getItem(PLAYER_KEY);
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) { id = crypto.randomUUID(); localStorage.setItem(PLAYER_KEY, id); }
    return id;
  } catch { return crypto.randomUUID(); }
}
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} } };

const money = (n: number | null) => n == null ? "–" : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
const count = (n: number | null) => n == null ? "–" : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n);
const chg = (x: number | null) => x == null ? "–" : `${x > 0 ? "+" : ""}${x}%`;
const tone = (x: number | null) => x == null ? "" : x > 0 ? "good" : x < 0 ? "bad" : "";
const age = (h: number | null) => h == null ? "Unknown" : h < 48 ? `${h}h` : `${Math.round(h / 24)} days`;
const auth = (b: boolean | null) => b == null ? <span className="muted">Unknown</span> : b ? <span className="good">Renounced</span> : <span className="bad">Active</span>;
const yesNo = (b: boolean | null) => b == null ? "–" : b ? "Yes" : "No";

function untilNextSet(now = Date.now()) {
  const next = new Date(now); next.setUTCHours(24, 0, 0, 0);
  const m = Math.max(0, Math.round((next.getTime() - now) / 60000));
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export default function Game({ day }: { day: string | null }) {
  const [view, setView] = useState<SetView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "error">("loading");
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<(Outcome | null)[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [practiceDone, setPracticeDone] = useState(false);
  const [board, setBoard] = useState<Board | null>(null);
  const [archive, setArchive] = useState<{ day: string; number: number }[]>([]);
  const [copied, setCopied] = useState(false);
  const [season, setSeason] = useState<(Season & { notebook: NotebookEntry[] }) | null>(null);
  const pid = useMemo(() => (typeof window === "undefined" ? "" : playerId()), []);

  const loadBoard = useCallback((d: string) => {
    fetch(`/api/game/board?day=${d}&player=${pid}`).then(r => (r.ok ? r.json() : null)).then(setBoard).catch(() => {});
  }, [pid]);

  useEffect(() => {
    setName(ls.get(NAME_KEY) ?? "");
    fetch(`/api/game/set?player=${pid}${day ? `&day=${day}` : ""}`).then(async r => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 404) { setState("none"); return; }
      if (!r.ok) { setError(j.error ?? "Couldn't load the game."); setState("error"); return; }
      const v = j as SetView;
      setView(v);
      const saved = JSON.parse(ls.get(v.isToday ? draftKey(v.day) : practiceKey(v.day)) ?? "null");
      setAnswers(v.reveal?.play?.answers ?? (Array.isArray(saved) && saved.length === v.tokens.length ? saved : v.tokens.map(() => null)));
      if (!v.isToday && Array.isArray(saved) && saved.every(Boolean) && ls.get(practiceKey(v.day) + ":done")) setPracticeDone(true);
      setState("ready");
      if (v.isToday) loadBoard(v.day);
    }).catch(() => { setError("Couldn't reach GeckoScout. Check your connection."); setState("error"); });
    fetch("/api/game/archive").then(r => (r.ok ? r.json() : [])).then(setArchive).catch(() => {});
    fetch("/api/game/season").then(r => (r.ok ? r.json() : null)).then(setSeason).catch(() => {});
  }, [day, pid, loadBoard]);

  const choose = (i: number, o: Outcome) => setAnswers(prev => {
    const next = [...prev]; next[i] = o;
    if (view) ls.set(view.isToday ? draftKey(view.day) : practiceKey(view.day), JSON.stringify(next));
    return next;
  });

  const lockIn = async () => {
    if (!view || answers.some(a => !a)) return;
    if (!view.isToday) { ls.set(practiceKey(view.day) + ":done", "1"); setPracticeDone(true); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setBusy(true); setError("");
    ls.set(NAME_KEY, name);
    try {
      const r = await fetch("/api/game/play", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day: view.day, player: pid, name, answers }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Couldn't lock in.");
      setView(j); setAnswers(j.reveal?.play?.answers ?? answers); loadBoard(view.day);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  // What's revealed: today's after locking in (server decides), a practice day once you've locked in locally.
  const reveal = view?.reveal && (view.isToday || practiceDone) ? view.reveal : null;
  const mine = reveal ? (reveal.play?.answers ?? (answers as Outcome[])) : null;
  const result = reveal && mine ? scorePlay(mine, reveal.truth) : null;
  const share = view && result ? shareText(view, result.correct, reveal!.geckoScore, `${location.origin}${view.isToday ? "" : `/?day=${view.day}`}`, view.isToday ? view.streak?.current ?? 0 : 0) : "";
  const streak = view?.isToday ? view.streak : null;

  const copy = async () => {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text: share });
      else { await navigator.clipboard.writeText(share); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    } catch {}
  };

  return (
    <main className="wrap game">
      <section className="g-hero">
        <p className="g-kicker">GeckoScout · daily game{view ? ` · #${view.number}` : ""}{view && !view.isToday ? " · practice" : ""}</p>
        <h1>Rug or <em>Rocket</em>?</h1>
        <p className="sub">Five real Solana tokens, frozen at a moment we call <b>T</b>. Names hidden, prices rebased to 100. Call what happened in the next {RULES.horizonHours} hours, then see if you beat the Gecko, our AI.</p>
        <ul className="g-rules" aria-label="Rules">
          <li><span aria-hidden="true">{OUTCOME_EMOJI.rocket}</span><b>Rocket</b> +{RULES.rocketPct}% or more at T+{RULES.horizonHours}h</li>
          <li><span aria-hidden="true">{OUTCOME_EMOJI.chop}</span><b>Chop</b> anything in between</li>
          <li><span aria-hidden="true">{OUTCOME_EMOJI.rug}</span><b>Rug</b> {RULES.rugPct}% or worse, or liquidity pulled</li>
        </ul>
      </section>

      {state === "loading" && <p className="muted">Loading today&apos;s tokens…</p>}
      {state === "error" && <div className="empty">{error}</div>}
      {state === "none" && (
        <div className="empty">
          <b>{day ? "No set for that day." : "Today's set is still being prepared."}</b> The agent freezes tokens every few hours and needs 24h to know how they did. {archive.length > 0 ? "Try a past set below in the meantime." : "Check back soon."}
        </div>
      )}

      {reveal && result && view && (
        <section className="g-score" aria-live="polite">
          <div className="g-score-main">
            <div><span className="muted">You</span><b className="num">{result.score}/{view.tokens.length}</b></div>
            <div className="vs" aria-hidden="true">vs</div>
            <div><span className="muted">🦎 Gecko</span><b className="num">{reveal.geckoScore ?? "–"}/{view.tokens.length}</b></div>
          </div>
          <p className="g-verdict">
            {reveal.geckoScore == null ? "The Gecko sat this one out." : result.score > reveal.geckoScore ? "You beat the Gecko." : result.score === reveal.geckoScore ? "Dead heat with the Gecko." : "The Gecko wins this one."}
            {view.isToday && <> Next set in {untilNextSet()}.</>}
          </p>
          {streak && streak.current >= 1 && (
            <p className="g-streak">🔥 <b>{streak.current}-day streak</b>{streak.best > streak.current ? <span className="muted"> · best {streak.best}</span> : null}</p>
          )}
          <pre className="g-share">{share}</pre>
          <button className="btn primary" onClick={copy}>{copied ? "Copied" : "Share result"}</button>
        </section>
      )}

      {view && (
        <ol className="g-list">
          {view.tokens.map((t, i) => (
            <TokenCard key={t.slot} t={t} answer={answers[i] ?? null} onChoose={o => choose(i, o)} locked={!!reveal}
              rv={reveal?.tokens[i] ?? null} gecko={reveal?.gecko[i] ?? null} bd={reveal?.breakdowns[i] ?? null} mine={mine?.[i] ?? null} />
          ))}
        </ol>
      )}

      {view && !reveal && (
        <div className="g-lock">
          {view.isToday && (
            <label className="g-name">
              <span>Name on the leaderboard</span>
              <input value={name} onChange={e => setName(e.target.value)} maxLength={20} placeholder="Optional" autoComplete="nickname" />
            </label>
          )}
          <button className="btn primary" disabled={busy || answers.some(a => !a)} onClick={lockIn}>
            {busy ? "Locking in…" : answers.some(a => !a) ? `Call all ${view.tokens.length} to lock in (${answers.filter(Boolean).length}/${view.tokens.length})` : "Lock in my calls"}
          </button>
          {streak && streak.current >= 1 && <p className="g-streak">🔥 You&apos;re on a {streak.current}-day streak. Lock in to make it {streak.current + 1}.</p>}
          {error && <p className="bad">{error}</p>}
          <p className="muted small">{view.isToday ? "One go per day. The Gecko already made its calls from exactly the same data you see." : "Practice round: scored in your browser, not on the leaderboard."}</p>
        </div>
      )}

      {view?.isToday && board && <Leaderboard b={board} />}

      {season && season.days.length > 0 && <SeasonView s={season} />}

      {archive.length > 0 && (
        <section className="g-archive">
          <div className="section-head"><h2>Practice</h2><span className="meta">Past sets. Not on the leaderboard.</span></div>
          <div className="chips">
            {day && <a className="chip" href="/">Today&apos;s set</a>}
            {archive.map(a => <a key={a.day} className={`chip${a.day === day ? " on" : ""}`} href={`/?day=${a.day}`}>#{a.number}</a>)}
          </div>
        </section>
      )}

      <section className="g-how">
        <div className="section-head"><h2>How the Gecko plays</h2></div>
        <p>Every few hours GeckoScout&apos;s agent pulls new and trending pools from the CoinGecko onchain API and freezes each one: chart, liquidity, holders, buy and sell flow, contract authorities. 24 hours later it re-prices every token and labels what happened. Each day it picks a balanced five and makes its own call on each, blind, from exactly the data you see. Then it writes up the tells. Nothing is staged: every token is real, and you can check it on GeckoTerminal after the reveal.</p>
      </section>
    </main>
  );
}

function Stat({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="g-stat"><dt>{k}</dt><dd>{children}</dd></div>;
}

function TokenCard({ t, answer, onChoose, locked, rv, gecko, bd, mine }: {
  t: PuzzleToken; answer: Outcome | null; onChoose: (o: Outcome) => void; locked: boolean;
  rv: RevealToken | null; gecko: GeckoCall | null; bd: Breakdown | null; mine: Outcome | null;
}) {
  const s = t.stats, f = s.flow1h;
  const right = rv && mine ? mine === rv.outcome : null;
  return (
    <li className={`g-card${rv ? ` revealed ${rv.outcome}` : ""}`}>
      <div className="g-card-head">
        <h3>{rv ? <>{t.label}: <span className="g-sym">{rv.symbol}</span></> : t.label}</h3>
        {rv && <span className={`g-outcome ${rv.outcome}`}>{OUTCOME_EMOJI[rv.outcome]} {OUTCOME_LABEL[rv.outcome]} <span className="num">{rv.reason === "pool_gone" ? "pool gone" : rv.reason === "liquidity_pulled" ? "liquidity pulled" : chg(rv.returnPct == null ? null : Math.round(rv.returnPct))}</span></span>}
      </div>
      <GameChart before={t.chart} after={rv?.after} />
      <dl className="g-stats">
        <Stat k="Age">{age(s.ageHours)}</Stat>
        <Stat k="Liquidity">{money(s.liquidityUsd)}</Stat>
        <Stat k="Market cap">{money(s.mcapUsd)}</Stat>
        <Stat k="Volume 24h">{money(s.volume24hUsd)}</Stat>
        <Stat k="Change 1h · 6h · 24h"><span className={tone(s.change.h1)}>{chg(s.change.h1)}</span> · <span className={tone(s.change.h6)}>{chg(s.change.h6)}</span> · <span className={tone(s.change.h24)}>{chg(s.change.h24)}</span></Stat>
        <Stat k="Buyers · sellers 24h">{count(s.buyers24h)} · {count(s.sellers24h)}</Stat>
        <Stat k="Buys · sells 1h">{count(s.buys1h)} · {count(s.sells1h)}</Stat>
        {f && <Stat k="Flow 1h (buy · sell)"><span className="good">{money(f.buyUsd)}</span> · <span className="bad">{money(f.sellUsd)}</span>{f.bigSells ? ` · ${f.bigSells} big sells` : ""}</Stat>}
        <Stat k="Holders">{count(s.holders)}{s.holderGrowth7dPct != null ? <span className={tone(s.holderGrowth7dPct)}> ({chg(s.holderGrowth7dPct)} 7d)</span> : null}</Stat>
        <Stat k="Top 10 hold">{s.insiderTop10Pct ?? s.top10Pct ?? "–"}{(s.insiderTop10Pct ?? s.top10Pct) != null ? "%" : ""}</Stat>
        <Stat k="Mint authority">{auth(s.mintRenounced)}</Stat>
        <Stat k="Freeze authority">{auth(s.freezeRenounced)}</Stat>
        <Stat k="Website · X">{yesNo(s.hasWebsite)} · {yesNo(s.hasTwitter)}</Stat>
      </dl>

      {!locked && (
        <div className="g-choices" role="radiogroup" aria-label={`Your call on ${t.label}`}>
          {ORDER.map(o => (
            <button key={o} role="radio" aria-checked={answer === o} className={`g-choice ${o}${answer === o ? " on" : ""}`} onClick={() => onChoose(o)}>
              <span aria-hidden="true">{OUTCOME_EMOJI[o]}</span> {OUTCOME_LABEL[o]}
            </button>
          ))}
        </div>
      )}

      {rv && (
        <div className="g-reveal">
          <div className="g-calls">
            <p><span className="muted">You</span> <b>{mine ? `${OUTCOME_EMOJI[mine]} ${OUTCOME_LABEL[mine]}` : "–"}</b> {right == null ? null : right ? <span className="good">✓</span> : <span className="bad">✗</span>}</p>
            <p><span className="muted">🦎 Gecko</span> {gecko ? <><b>{OUTCOME_EMOJI[gecko.call]} {OUTCOME_LABEL[gecko.call]}</b> {gecko.call === rv.outcome ? <span className="good">✓</span> : <span className="bad">✗</span>} <span className="muted">· {gecko.confidence} confidence</span></> : <span className="muted">no call</span>}</p>
            {gecko && <p className="g-quote">&ldquo;{gecko.reason}&rdquo;</p>}
          </div>
          {bd && (
            <div className="g-bd">
              <b>{bd.headline}</b>
              <ul>{bd.tells.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <p className="muted">{bd.hindsight}</p>
            </div>
          )}
          <p className="small muted">
            {rv.name} · best {chg(rv.peakPct == null ? null : Math.round(rv.peakPct))} · worst {chg(rv.troughPct == null ? null : Math.round(rv.troughPct))} in the 24h ·{" "}
            <a href={`https://www.geckoterminal.com/solana/pools/${encodeURIComponent(rv.poolAddress)}`} target="_blank" rel="noopener noreferrer">Check it on GeckoTerminal</a>
          </p>
        </div>
      )}
    </li>
  );
}

function Leaderboard({ b }: { b: Board }) {
  return (
    <section className="g-board" id="board">
      <div className="section-head">
        <h2>Today&apos;s leaderboard</h2>
        <span className="meta">
          {b.players} player{b.players === 1 ? "" : "s"}{b.avg != null ? ` · average ${b.avg.toFixed(1)}` : ""}
          {b.geckoScore != null ? ` · 🦎 Gecko ${b.geckoScore}/5 · ${b.beatGecko} beat it` : ""}
        </span>
      </div>
      {b.rows.length === 0 ? <div className="empty">No one has locked in yet. Be first.</div> : (
        <table className="data g-table">
          <thead><tr><th>#</th><th>Player</th><th className="r">Score</th></tr></thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i} className={r.you ? "you" : ""}>
                <td className="num">{r.rank}</td>
                <td>{r.name}{r.telegram ? <span className="muted small"> · Telegram</span> : null}{r.you ? <span className="muted small"> · you</span> : null}</td>
                <td className="r num">{r.score}/5</td>
              </tr>
            ))}
            {b.you && !b.rows.some(r => r.you) && (
              <tr className="you"><td className="num">{b.you.rank}</td><td>{b.you.name} <span className="muted small">· you</span></td><td className="r num">{b.you.score}/5</td></tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}

function SeasonView({ s }: { s: Season & { notebook: NotebookEntry[] } }) {
  const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
  const g = pctOf(s.gecko.correct, s.gecko.total), h = pctOf(s.humans.correct, s.humans.total);
  return (
    <section className="g-season" id="season">
      <div className="section-head">
        <h2>Season: humans vs the Gecko</h2>
        <span className="meta">{s.days.length} day{s.days.length === 1 ? "" : "s"} · {s.humans.players} players · finished days only</span>
      </div>
      <div className="g-season-main">
        <div><span className="muted">🦎 Gecko right</span><b className="num">{g == null ? "–" : `${g}%`}</b><span className="muted small">{s.gecko.correct}/{s.gecko.total} calls</span></div>
        <div><span className="muted">Humans right</span><b className="num">{h == null ? "–" : `${h}%`}</b><span className="muted small">{s.humans.correct}/{s.humans.total} calls</span></div>
      </div>
      <table className="data g-table">
        <thead><tr><th>Set</th><th className="r">Gecko</th><th className="r">Players</th><th className="r">Average</th><th className="r">Beat the Gecko</th><th></th></tr></thead>
        <tbody>
          {s.days.map(d => (
            <tr key={d.day}>
              <td className="num">#{d.number}</td>
              <td className="r num">{d.gecko ?? "–"}/5</td>
              <td className="r num">{d.players}</td>
              <td className="r num">{d.avg == null ? "–" : d.avg.toFixed(1)}</td>
              <td className="r num">{d.players ? d.beat : "–"}</td>
              <td className="r"><a href={`/?day=${d.day}`}>Practice</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      {s.notebook.length > 0 && (
        <div className="g-notebook">
          <h3>📓 The Gecko&apos;s notebook</h3>
          <p className="small muted">After each day it writes a lesson from its misses, and reads its latest five before its next calls.</p>
          <ul>{s.notebook.map(n => <li key={n.day}><span className="muted num">#{n.number}</span> {n.text ?? <span className="muted">No misses that day.</span>}</li>)}</ul>
        </div>
      )}
      {s.top.length > 0 && (
        <p className="small muted">Top players: {s.top.slice(0, 5).map((p, i) => `${i + 1}. ${p.name} (${p.correct} right in ${p.played})`).join(" · ")}</p>
      )}
    </section>
  );
}
