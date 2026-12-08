"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import type { GroupStats, Pick, PoolSnapshot, Scout, TokenInfo } from "@/lib/types";
import type { TokenLinks } from "@/lib/discovery";
import type { ThesisCheck } from "@/lib/thesis";
import { rankScore, scoreBand, SCORE_NAME, RANK_EXPLAINER } from "@/lib/scoring";
import SwapPanel from "../../SwapPanel";
// Money stays out of the game: the swap only shows when NEXT_PUBLIC_SWAP=on.
const SWAP_ON = process.env.NEXT_PUBLIC_SWAP === "on";
import { Meter, TokenIcon, VerdictBadge, useTokenIcons, usd, pct, tone, VERDICT } from "../../ui";
import { tradeCapUsd } from "@/lib/limits";
import { DeepChecks, FlowSummary, GateList, ImpactTable, TradeFeed, useTrades } from "./parts";

const PriceChart = dynamic(() => import("../../PriceChart"), { ssr: false, loading: () => <div className="chart"><div className="chart-box"><div className="chart-msg">Loading chart…</div></div></div> });

interface TokenData { scout: Scout | null; scoutedAt: string | null; picks: Pick[]; record?: { byVerdict: Record<string, GroupStats>; matured: number; minAgeHours: number } }
interface Live { at: string; pool: PoolSnapshot | null; info: TokenInfo | null; links: TokenLinks | null; thesis: ThesisCheck | null }

const ago = (iso: string | null | undefined) => {
  if (!iso) return "unknown";
  const s = (Date.now() - Date.parse(iso)) / 1000, h = s / 3600;
  return s < 90 ? "just now" : h < 1 ? `${Math.round(s / 60)} min ago` : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)} days ago`;
};
const age = (h: number | null | undefined) => h == null ? "–" : h < 48 ? `${Math.round(h)}h` : h < 24 * 60 ? `${Math.round(h / 24)} days` : `${(h / 24 / 30).toFixed(1)} mo`;
const price = (p: number | null | undefined) => p == null ? "–" : p >= 1 ? `$${p.toFixed(3)}` : `$${p.toPrecision(4)}`;
const count = (n: number) => n.toLocaleString();
const LIVE_EVERY_MS = 20_000;

const THESIS = {
  holding: { label: "Holding up", tone: "good" },
  weakening: { label: "Weakening", tone: "warn" },
  broken: { label: "Broken", tone: "bad" },
} as const;

/** Two-sided bar, e.g. buys vs sells. */
function Split({ left, right, leftLabel, rightLabel }: { left: number; right: number; leftLabel: string; rightLabel: string }) {
  const tot = left + right, l = tot ? (left / tot) * 100 : 50;
  return (
    <div className="split">
      <div className="split-top"><span><b className="num good">{count(left)}</b> {leftLabel}</span><span>{rightLabel} <b className="num bad">{count(right)}</b></span></div>
      <div className="split-bar" role="img" aria-label={`${leftLabel} ${Math.round(l)}%, ${rightLabel} ${Math.round(100 - l)}%`}>
        <span style={{ width: `${l}%`, background: "var(--good)" }} /><span style={{ width: `${100 - l}%`, background: "var(--bad)" }} />
      </div>
    </div>
  );
}

type Tone = "good" | "warn" | "bad" | "muted";
function Check({ t, label, value, hint }: { t: Tone; label: string; value: string; hint?: string }) {
  return (
    <li className="check">
      <span className={`ico ${t}`} aria-hidden="true" />
      <div><div>{label}</div>{hint && <div className="hint">{hint}</div>}</div>
      <span className={`num ${t === "muted" ? "muted" : ""}`}>{value}</span>
    </li>
  );
}

const BREAKDOWN_LABELS: Record<string, string> = {
  liquidity: "Liquidity", activity: "Trading activity", momentum: "Momentum", distribution: "Holder spread", legitimacy: "Legitimacy", age: "Maturity",
};
// "Trades" only shows on phones; on wider screens the trade tape sits beside the chart instead.
const TABS = [["analysis", "Analysis"], ["trades", "Trades"], ["tracking", "Since the pick"], ["market", "Market"], ["safety", "Safety"]] as const;
type Tab = (typeof TABS)[number][0];

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [d, setD] = useState<TokenData | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<Tab>("analysis");
  const [sheet, setSheet] = useState(false);
  const dockBtn = useRef<HTMLButtonElement>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);
  const icons = useTokenIcons();

  useEffect(() => {
    fetch(`/api/token/${encodeURIComponent(mint)}`).then(async r => { const j = await r.json(); if (!r.ok) setErr(j.error ?? "Not found"); else setD(j); });
  }, [mint]);
  // Live price/liquidity/links, refreshed every minute while the tab is visible.
  useEffect(() => {
    let stop = false;
    const get = () => { if (document.visibilityState === "visible") fetch(`/api/live?mint=${encodeURIComponent(mint)}`).then(r => r.ok ? r.json() : null).then(j => { if (!stop && j) setLive(j); }).catch(() => {}); };
    get();
    const id = setInterval(get, LIVE_EVERY_MS);
    return () => { stop = true; clearInterval(id); };
  }, [mint]);
  const trades = useTrades(mint);
  // Flash the price green/red when a live update moves it.
  const lastPx = useRef<number | null>(null);
  const [flash, setFlash] = useState<"" | "up" | "down">("");
  useEffect(() => {
    const p = live?.pool?.priceUsd;
    if (p == null) return;
    const prev = lastPx.current;
    lastPx.current = p;
    if (prev == null || p === prev) return;
    setFlash(p > prev ? "up" : "down");
    const t = setTimeout(() => setFlash(""), 900);
    return () => clearTimeout(t);
  }, [live]);
  // Mobile trade sheet: Escape closes it, the page behind doesn't scroll, focus moves in and back out.
  useEffect(() => {
    if (!sheet) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sheetClose.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); dockBtn.current?.focus(); };
  }, [sheet]);
  const chartPicks = useMemo(() => (d?.picks ?? []).map(p => ({ at: p.pickedAt, price: p.entryPriceUsd })), [d]);

  if (err) return <main className="wrap"><div className="page-head"><a className="back" href="/scouts">← All scouts</a><p>{err}.</p></div></main>;
  if (!d) return <main className="wrap"><div className="page-head"><p className="muted">Loading…</p></div></main>;

  const s = d.scout, r = s?.report, snap = s?.pool;
  const M = live?.pool ?? snap;                       // market numbers: live when we have them
  const info = live?.info ?? s?.info ?? null;
  const links = live?.links;
  const latestPick = d.picks.at(-1);
  const verdict = r?.verdict ?? latestPick?.verdict ?? null;
  const symbol = M?.tokenSymbol ?? latestPick?.symbol ?? "token";
  const pool = M?.poolAddress ?? latestPick?.poolAddress;
  const status = latestPick?.perf?.status;
  const dead = status === "dead" || status === "missing";
  const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
  const why = r?.why_interesting ?? s?.highlights ?? [], risks = r?.key_risks ?? s?.flags ?? [];
  const turnover = M && M.liquidityUsd > 0 ? M.volume.h24 / M.liquidityUsd : null;
  const liqFdv = M?.fdvUsd ? (M.liquidityUsd / M.fdvUsd) * 100 : null;
  const quote = M?.poolName.split(" / ")[1];
  const auth = (v: boolean | null | undefined): Tone => v == null ? "muted" : v ? "good" : "bad";
  const thesis = live?.thesis;
  const rec = verdict ? d.record?.byVerdict[verdict] : undefined;
  const perf = latestPick?.perf;
  const sinceRet = status === "missing" ? -100 : perf?.returnPct ?? null;
  const score = s ? rankScore(s) : null, band = score != null ? scoreBand(score) : null;
  const tradeBody = (
    <>
      {SWAP_ON && <SwapPanel mint={mint} symbol={symbol} pool={M?.poolAddress} liquidityUsd={M?.liquidityUsd} />}
      <p className="fine">Live Jupiter quote. Size is capped at 0.25% of pool liquidity (${tradeCapUsd(M?.liquidityUsd)} here, $250 at most) and 3% price impact. Your wallet signs; GeckoScout never holds funds.</p>
      <ImpactTable mint={mint} />
    </>
  );

  const socials = [
    ...(links?.websites ?? []).map((u, i) => ({ href: u, label: i ? "Website 2" : "Website" })),
    links?.twitter && { href: `https://x.com/${links.twitter}`, label: "X" },
    links?.telegram && { href: `https://t.me/${links.telegram}`, label: "Telegram" },
    links?.discord && { href: links.discord, label: "Discord" },
  ].filter(Boolean) as { href: string; label: string }[];
  const explorers = [
    pool && { href: `https://www.geckoterminal.com/solana/pools/${encodeURIComponent(pool)}`, label: "GeckoTerminal" },
    { href: `https://solscan.io/token/${encodeURIComponent(mint)}`, label: "Solscan" },
    { href: `https://rugcheck.xyz/tokens/${encodeURIComponent(mint)}`, label: "RugCheck" },
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <main className="wrap tk">
      <a className="back" href="/scouts">← All scouts</a>

      {/* Identity */}
      <header className="tk-head">
        <div className="tk-id">
          <TokenIcon src={links?.image ?? icons[mint]} symbol={symbol} size={40} />
          <div>
            <div className="tk-name"><h1>{symbol}</h1>{quote && <span className="tk-pair">/ {quote}</span>}<VerdictBadge verdict={verdict} /></div>
            <div className="tk-meta">
              {M?.dex && <span>{M.dex}</span>}
              <span className="tk-addr"><code title={mint}>{mint.slice(0, 4)}…{mint.slice(-4)}</code>
                <button className="copy" onClick={() => navigator.clipboard?.writeText(mint).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })} aria-label="Copy token address">{copied ? "Copied" : "Copy"}</button></span>
            </div>
          </div>
        </div>
        <nav className="tk-links" aria-label="Project and explorer links">
          {socials.map(l => <a key={l.href} className="link-chip" {...ext} href={l.href}>{l.label}</a>)}
          {socials.length > 0 && <span className="tk-sep" aria-hidden="true" />}
          {explorers.map(l => <a key={l.href} className="link-chip quiet" {...ext} href={l.href}>{l.label}</a>)}
        </nav>
      </header>

      {/* Ticker bar */}
      {M && (
        <section className="ticker" aria-label="Market">
          <div className="tk-price">
            <div className={`num big ${flash ? `flash-${flash}` : ""}`}>{price(M.priceUsd)}</div>
            <div className={`num ${tone(M.priceChangePct.h24)}`}>{pct(M.priceChangePct.h24, 1)} <span className="muted">24h</span></div>
          </div>
          <dl className="tk-stats">
            <div><dt>Liquidity</dt><dd className="num">{usd(M.liquidityUsd)}</dd></div>
            <div><dt>24h volume</dt><dd className="num">{usd(M.volume.h24)}</dd></div>
            <div><dt>FDV</dt><dd className="num">{usd(M.fdvUsd)}</dd></div>
            {M.marketCapUsd != null && <div><dt>Market cap</dt><dd className="num">{usd(M.marketCapUsd)}</dd></div>}
            <div><dt>Holders</dt><dd className="num">{info?.holderCount != null ? count(info.holderCount) : "–"}</dd></div>
            <div><dt>Pool age</dt><dd className="num">{age(M.ageHours)}</dd></div>
          </dl>
          <div className="tk-fresh">{live?.pool ? <><span className="live-dot" aria-hidden="true" />Live</> : <>Scout data · {ago(d.scoutedAt)}</>}</div>
        </section>
      )}

      {dead && (
        <div className="notice bad tk-notice">
          <b>This token looks {status === "missing" ? "delisted" : "dead"}.</b> Since it was scouted, {status === "missing" ? "its pool stopped appearing in CoinGecko data" : "liquidity collapsed or the price fell 90%+"}. Trading is disabled here.
        </div>
      )}

      {/* Chart + order panel */}
      <div className="tk-grid">
        <section className="panel chart-panel tk-chart" aria-label="Price chart"><PriceChart mint={mint} picks={chartPicks} /></section>
        <aside className="tk-side">
          {s && (
            <div className="panel call">
              <div className="call-top">
                <div>
                  <div className="sub-title" title={RANK_EXPLAINER}>{SCORE_NAME}</div>
                  <div className="call-score-row"><div className={`call-score num ${band!.tone}`}>{score}<span>/100</span></div><span className={`score-pill ${band!.tone}`}>{band!.label}</span></div>
                </div>
              </div>
              <Meter label="Opportunity" value={s.opportunity} kind="opp" />
              <Meter label="Risk (lower is safer)" value={s.risk} kind="risk" />
              {s.gate && (
                <button className="call-status" onClick={() => { setTab("safety"); document.getElementById("tk-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                  <span>Quality gate</span>
                  <span className={`badge ${s.gate.pass ? "good" : "bad"}`}>{s.gate.pass ? "Passed" : `Screened out · ${s.gate.fails.length}`}</span>
                </button>
              )}
              {thesis && (
                <button className="call-status" onClick={() => { setTab("tracking"); document.getElementById("tk-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                  <span>Call since scout</span>
                  <span className={`badge ${THESIS[thesis.status].tone}`}>{THESIS[thesis.status].label}</span>
                </button>
              )}
            </div>
          )}
          {!dead && (
            <div className="panel tk-trade">
              <div className="panel-title">Trade {symbol}</div>
              {!sheet && tradeBody}
            </div>
          )}
          <div className="tk-feed"><TradeFeed trades={trades.data?.trades ?? null} failed={trades.failed} /></div>
        </aside>

      {/* Detail tabs: under the chart on desktop, so the page reads chart → details with the order column alongside. */}
      <div className="tk-details">
      <div className="tabs" role="tablist" aria-label="Token details" id="tk-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" id={`tab-${id}`} aria-controls={`pane-${id}`} aria-selected={tab === id} className={`${tab === id ? "on" : ""}${id === "trades" ? " tab-m" : ""}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      <div role="tabpanel" id={`pane-${tab}`} aria-labelledby={`tab-${tab}`} className="tab-pane">
        {tab === "analysis" && (
          s ? (
            <article className="report">
              <p className="byline">AI report · written by Claude from the numbers GeckoScout collected, {ago(d.scoutedAt)}</p>
              <h2>{r ? r.headline : "No written report for this scout"}</h2>
              {r && <p className="summary">{r.summary}</p>}
              <div className="pts">
                {why.length > 0 && <div className="why"><h3>Why it&apos;s interesting</h3><ul>{why.map(h => <li key={h}>{h}</li>)}</ul></div>}
                {risks.length > 0 && <div className="risk"><h3>Key risks</h3><ul>{risks.map(f => <li key={f}>{f}</li>)}</ul></div>}
              </div>
              {r && <p className="verdict-line"><b>Verdict.</b> {r.verdict_reason} <span className="muted">Confidence: {r.confidence}.</span></p>}
            </article>
          ) : <p className="muted">No scout report is stored for this token.</p>
        )}

        {tab === "trades" && <TradeFeed trades={trades.data?.trades ?? null} failed={trades.failed} />}

        {tab === "tracking" && (
          <div className="pane-grid">
            <section>
              <h3 className="pane-title">Is the call still holding up?</h3>
              {thesis ? (
                <>
                  <p className={`thesis-status ${THESIS[thesis.status].tone}`}><span className={`badge ${THESIS[thesis.status].tone}`}>{THESIS[thesis.status].label}</span> compared with the scout {ago(d.scoutedAt)}</p>
                  <ul className="notes">{thesis.notes.map(n => <li key={n.text} className={n.tone}>{n.text}</li>)}</ul>
                  <p className="fine">Rechecked against live CoinGecko data every minute while this page is open.</p>
                </>
              ) : <p className="muted">Checking live data…</p>}
            </section>
            <section>
              <h3 className="pane-title">Since GeckoScout picked it</h3>
              {latestPick ? (
                <dl className="kv">
                  <dt>Picked</dt><dd>{ago(latestPick.pickedAt)} at <span className="num">{price(latestPick.entryPriceUsd)}</span></dd>
                  <dt>Return</dt><dd className={`num ${tone(sinceRet)}`}>{pct(sinceRet, 1)}</dd>
                  <dt>SOL over the same time</dt><dd className={`num ${tone(perf?.solReturnPct)}`}>{pct(perf?.solReturnPct, 1)}</dd>
                  <dt>Best point</dt><dd className="num good">{pct(perf?.peakReturnPct, 1)}</dd>
                  <dt>Worst point</dt><dd className="num bad">{pct(perf?.maxDrawdownPct, 1)}</dd>
                </dl>
              ) : <p className="muted">Scouted but not picked, so there&apos;s no tracked entry.</p>}
              {verdict && (
                <div className="record">
                  <div className="sub-title">How GeckoScout&apos;s “{VERDICT[verdict]?.label}” calls have done</div>
                  {rec && rec.n > 0 ? (
                    <p><b className="num">{rec.n}</b> picks over {d.record?.minAgeHours}h old · <b className="num">{rec.winRate != null ? `${Math.round(rec.winRate * 100)}%` : "–"}</b> in profit · median <b className={`num ${tone(rec.medianReturnPct)}`}>{pct(rec.medianReturnPct)}</b> · median vs SOL <b className={`num ${tone(rec.medianExcessVsSolPct)}`}>{pct(rec.medianExcessVsSolPct)}</b>. <a href="/performance">Full record →</a></p>
                  ) : <p className="muted">Not enough matured picks with this verdict yet. <a href="/performance">Track record →</a></p>}
                </div>
              )}
            </section>
            {d.picks.length > 1 && (
              <section className="span-2">
                <h3 className="pane-title">Every pick of {symbol}</h3>
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>Picked</th><th className="hide-sm">Verdict</th><th className="r">Entry</th><th className="r">Return</th><th className="r hide-sm">Peak</th><th className="r">vs SOL</th></tr></thead>
                    <tbody>{d.picks.map(p => {
                      const ret = p.perf?.status === "missing" ? -100 : p.perf?.returnPct, sol = p.perf?.solReturnPct;
                      const ex = ret != null && sol != null ? ret - sol : null;
                      return (
                        <tr key={p.id}><td className="muted">{ago(p.pickedAt)}</td><td className="hide-sm"><VerdictBadge verdict={p.verdict} /></td><td className="r num">{price(p.entryPriceUsd)}</td>
                          <td className={`r num ${tone(ret)}`}>{pct(ret)}</td><td className="r num good hide-sm">{pct(p.perf?.peakReturnPct)}</td>
                          <td className={`r num ${tone(ex)}`}>{pct(ex)}</td></tr>);
                    })}</tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}

        {tab === "market" && M && (
          <div className="pane-grid">
            <section>
              <h3 className="pane-title">Price and volume</h3>
              <div className="tf-table" role="table" aria-label="Price change and volume by window">
                <div role="row" className="tf-row head"><span role="columnheader" /><span role="columnheader">1h</span><span role="columnheader">6h</span><span role="columnheader">24h</span></div>
                <div role="row" className="tf-row"><span role="rowheader">Price change</span>
                  {(["h1", "h6", "h24"] as const).map(k => <span key={k} role="cell" className={`num ${tone(M.priceChangePct[k])}`}>{pct(M.priceChangePct[k], 1)}</span>)}</div>
                <div role="row" className="tf-row"><span role="rowheader">Volume</span>
                  {(["h1", "h6", "h24"] as const).map(k => <span key={k} role="cell" className="num">{usd(M.volume[k])}</span>)}</div>
              </div>
              <dl className="kv ratios">
                <dt>Volume ÷ liquidity <span className="hint">How many times the pool turned over today</span></dt><dd className="num">{turnover != null ? `${turnover.toFixed(1)}×` : "–"}</dd>
                <dt>Liquidity ÷ FDV <span className="hint">Under about 5% means big sells move the price hard</span></dt><dd className={`num ${liqFdv != null && liqFdv < 5 ? "warn" : ""}`}>{liqFdv != null ? `${liqFdv.toFixed(1)}%` : "–"}</dd>
              </dl>
            </section>
            <section>
              <h3 className="pane-title">Order flow, recent trades</h3>
              <FlowSummary flow={trades.data?.flow ?? s?.deep?.flow} />
            </section>
            <section>
              <h3 className="pane-title">Who is trading</h3>
              <div className="split-stack">
                <div><div className="sub-title">Trades, 24h</div><Split left={M.txns24h.buys} right={M.txns24h.sells} leftLabel="buys" rightLabel="sells" /></div>
                <div><div className="sub-title">Unique wallets, 24h</div><Split left={M.txns24h.buyers} right={M.txns24h.sellers} leftLabel="buyers" rightLabel="sellers" /></div>
                <div><div className="sub-title">Unique wallets, last hour</div><Split left={M.txns1h.buyers} right={M.txns1h.sellers} leftLabel="buyers" rightLabel="sellers" /></div>
              </div>
            </section>
          </div>
        )}

        {tab === "safety" && s && (
          <div className="pane-grid">
            <section className="span-2">
              <h3 className="pane-title">Quality gate</h3>
              <GateList gate={s.gate} />
              <p className="fine">To be shown and alerted as a pick, a token needs: $100K+ liquidity, 24h+ age, mint and freeze authority renounced, top 10 wallets under 35%, 300+ buyers a day, volume between 0.5× and 15× liquidity, no parabolic move, and no heavy selling, wallet-concentrated volume or shrinking holder count.</p>
            </section>
            <section>
              <h3 className="pane-title">Safety checks</h3>
              <ul className="checks">
                <Check t={auth(info?.mintAuthorityRenounced)} label="Mint authority" value={info?.mintAuthorityRenounced == null ? "Unknown" : info.mintAuthorityRenounced ? "Renounced" : "Active"} hint="Active means more tokens can be printed" />
                <Check t={auth(info?.freezeAuthorityRenounced)} label="Freeze authority" value={info?.freezeAuthorityRenounced == null ? "Unknown" : info.freezeAuthorityRenounced ? "Renounced" : "Active"} hint="Active means wallets can be frozen" />
                <Check t={info?.top10Pct == null ? "muted" : info.top10Pct < 30 ? "good" : info.top10Pct < 50 ? "warn" : "bad"} label="Top 10 wallets hold" value={info?.top10Pct != null ? `${info.top10Pct.toFixed(0)}%` : "–"} />
                <Check t={M?.ageHours == null ? "muted" : M.ageHours < 24 ? "bad" : M.ageHours < 24 * 7 ? "warn" : "good"} label="Pool age" value={age(M?.ageHours)} />
                <Check t={info ? (info.hasWebsite && info.hasTwitter ? "good" : info.hasWebsite || info.hasTwitter ? "warn" : "bad") : "muted"} label="Website and X account"
                  value={info ? [info.hasWebsite && "Site", info.hasTwitter && "X"].filter(Boolean).join(" + ") || "None" : "–"} />
                <Check t={info?.gtScore == null ? "muted" : info.gtScore >= 60 ? "good" : info.gtScore >= 40 ? "warn" : "bad"} label="GeckoTerminal score" value={info?.gtScore != null ? `${Math.round(info.gtScore)}/100` : "–"} />
              </ul>
              <DeepChecks deep={s.deep} />
              <p className="fine">{live?.info ? "From live CoinGecko data." : `From scout data, ${ago(d.scoutedAt)}.`}{s.deep ? ` Holder growth, range and all-pool liquidity from the scout ${ago(d.scoutedAt)}.` : ""}</p>
            </section>
            <section>
              <h3 className="pane-title">What drives the score</h3>
              <ul className="mini-bars">
                {Object.entries(s.breakdown).map(([k, v]) => (
                  <li key={k}><span>{BREAKDOWN_LABELS[k] ?? k}</span><span className="mini"><span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></span><b className="num">{Math.round(v)}</b></li>
                ))}
              </ul>
              <p className="fine">Each part is scored 0–100 from CoinGecko data at scout time. The overall score weighs opportunity against risk.</p>
            </section>
          </div>
        )}
      </div>
      </div>
      </div>


      {/* Phones: a docked bar with the score and a Trade button that opens the order panel as a bottom sheet. */}
      <div className="tk-dock">
        {band ? (
          <div className="dock-score" title={RANK_EXPLAINER}>
            <span className={`dock-num num ${band.tone}`}>{score}</span>
            <span className="dock-label"><span>{SCORE_NAME}</span><b className={band.tone}>{band.label}</b></span>
          </div>
        ) : <span />}
        {!dead && <button ref={dockBtn} className="btn primary" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-expanded={sheet}>Trade {symbol}</button>}
      </div>
      {sheet && (
        <div className="sheet-wrap">
          <div className="sheet-backdrop" onClick={() => setSheet(false)} aria-hidden="true" />
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
            <div className="sheet-head">
              <h2 id="sheet-title">Trade {symbol}</h2>
              <button ref={sheetClose} className="sheet-x" onClick={() => setSheet(false)} aria-label="Close">×</button>
            </div>
            {tradeBody}
          </div>
        </div>
      )}
    </main>
  );
}
