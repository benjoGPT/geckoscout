import type { GroupStats, PerfSummary, Pick } from "./types";
import { scoreBand } from "./scoring";

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Return used for scoring. A pick whose pool vanished from the API is counted as a TOTAL LOSS (-100%),
 * not dropped: dropping dead tokens is survivorship bias and would flatter every number on the page.
 */
export const effectiveReturn = (p: Pick): number | null =>
  p.perf?.status === "missing" ? -100 : p.perf?.returnPct ?? null;

function group(picks: Pick[]): GroupStats {
  const rets = picks.map(effectiveReturn).filter((x): x is number => x != null);
  const excess = picks
    .map(p => { const r = effectiveReturn(p); const s = p.perf?.solReturnPct; return r != null && s != null ? r - s : null; })
    .filter((x): x is number => x != null);
  const dead = picks.filter(p => p.perf && p.perf.status !== "active").length;
  return {
    n: picks.length,
    winRate: rets.length ? rets.filter(r => r > 0).length / rets.length : null,
    medianReturnPct: median(rets),
    medianExcessVsSolPct: median(excess),
    deadRate: picks.length ? dead / picks.length : null,
  };
}

/** Only picks at least `minAgeHours` old count toward headline stats: a 20-minute-old pick says nothing. */
export function summarize(picks: Pick[], now = new Date(), minAgeHours = 24): PerfSummary {
  const ageH = (p: Pick) => (now.getTime() - Date.parse(p.pickedAt)) / 3.6e6;
  const matured = picks.filter(p => ageH(p) >= minAgeHours && p.perf);
  const rets = matured.map(effectiveReturn).filter((x): x is number => x != null);
  const peaks = matured.map(p => p.perf?.peakReturnPct).filter((x): x is number => x != null);
  const dds = matured.map(p => p.perf?.maxDrawdownPct).filter((x): x is number => x != null);

  const byVerdict: Record<string, GroupStats> = {};
  for (const v of ["small_allocation", "watchlist", "avoid", "unrated"]) {
    const g = matured.filter(p => (p.verdict ?? "unrated") === v);
    if (g.length) byVerdict[v] = group(g);
  }
  const byGate: Record<string, GroupStats> = {};
  for (const [k, f] of [["passed", (p: Pick) => p.gated === true], ["screened", (p: Pick) => p.gated === false], ["before", (p: Pick) => p.gated == null]] as const) {
    const g = matured.filter(f);
    if (g.length) byGate[k] = group(g);
  }
  // Score band at pick time (opportunity − 0.6 × risk, same bands as the site): does a higher score do better?
  const byScore: Record<string, GroupStats> = {};
  for (const k of ["Strong", "Fair", "Weak"]) {
    const g = matured.filter(p => scoreBand(p.opportunity - 0.6 * p.risk).label === k);
    if (g.length) byScore[k] = group(g);
  }
  const cp = (k: "h1" | "h6" | "h24" | "h72" | "d7") =>
    median(picks.map(p => p.perf?.checkpoints[k]).filter((x): x is number => x != null));

  return {
    asOf: now.toISOString(), total: picks.length, matured: matured.length, minAgeHours,
    overall: {
      ...group(matured), meanReturnPct: mean(rets),
      bestPct: rets.length ? Math.max(...rets) : null, worstPct: rets.length ? Math.min(...rets) : null,
      avgPeakPct: mean(peaks), avgDrawdownPct: mean(dds),
    },
    byVerdict, byGate, byScore,
    checkpointMedians: { h1: cp("h1"), h6: cp("h6"), h24: cp("h24"), h72: cp("h72"), d7: cp("d7") },
  };
}
