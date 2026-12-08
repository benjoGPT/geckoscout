"use client";
// The game chart. No real dates or prices ever reach it: time is minutes relative to T, price is rebased so T = 100.
// Before the reveal it shows the 24h up to T; after, the 24h that followed is drawn on top in lighter candles.
import { useEffect, useRef } from "react";
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from "lightweight-charts";
import type { PuzzleCandle } from "@/lib/game";

const BASE = 1_700_000_000;              // arbitrary epoch: the chart library needs absolute times
const toTime = (m: number) => (BASE + m * 60) as UTCTimestamp;
const rel = (t: Time) => {
  const m = Math.round((Number(t) - BASE) / 60);
  if (Math.abs(m) < 8) return "T";
  const h = m / 60;
  return `${h > 0 ? "+" : "−"}${Math.abs(h) >= 1 ? `${Math.round(Math.abs(h))}h` : `${Math.abs(m)}m`}`;
};

function palette() {
  const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim();
  return { text: v("--muted"), line: v("--line"), strong: v("--line-strong"), good: v("--good"), bad: v("--bad"), brand: v("--brand") };
}
const alpha = (hex: string, a: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex + a : hex);

export default function GameChart({ before, after }: { before: PuzzleCandle[]; after?: PuzzleCandle[] | null }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const s = useRef<{ b: ISeriesApi<"Candlestick">; a: ISeriesApi<"Candlestick"> } | null>(null);
  const props = useRef({ before, after });
  props.current = { before, after };

  function paint() {
    if (!chart.current || !s.current) return;
    const p = palette(), { before: b, after: a } = props.current;
    chart.current.applyOptions({ layout: { textColor: p.text }, grid: { vertLines: { visible: false }, horzLines: { color: alpha(p.line, "90") } } });
    s.current.b.applyOptions({ upColor: p.good, downColor: p.bad, wickUpColor: p.good, wickDownColor: p.bad });
    s.current.a.applyOptions({ upColor: alpha(p.good, "66"), downColor: alpha(p.bad, "66"), wickUpColor: alpha(p.good, "66"), wickDownColor: alpha(p.bad, "66") });
    s.current.b.setData(b.map(k => ({ time: toTime(k.m), open: k.o, high: k.h, low: k.l, close: k.c })));
    s.current.a.setData((a ?? []).map(k => ({ time: toTime(k.m), open: k.o, high: k.h, low: k.l, close: k.c })));
    const last = b.at(-1);
    s.current.b.setMarkers(a?.length && last ? [{ time: toTime(last.m), position: "aboveBar", shape: "arrowDown", color: p.brand, text: "T" }] : []);
    chart.current.timeScale().fitContent();
  }

  useEffect(() => {
    let disposed = false;
    const on = () => paint();
    import("lightweight-charts").then(({ createChart, ColorType, LineStyle }) => {
      if (disposed || !box.current) return;
      const c = createChart(box.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, fontFamily: "var(--font-geist-mono), ui-monospace, monospace", fontSize: 10, attributionLogo: false },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
        timeScale: { borderVisible: false, tickMarkFormatter: (t: Time) => rel(t), fixLeftEdge: true, fixRightEdge: true },
        localization: { timeFormatter: (t: Time) => rel(t), priceFormatter: (v: number) => v.toFixed(v >= 1000 ? 0 : 1) },
        crosshair: { vertLine: { style: LineStyle.Dashed, width: 1 }, horzLine: { style: LineStyle.Dashed, width: 1 } },
        handleScroll: false, handleScale: false,
      });
      const b = c.addCandlestickSeries({ borderVisible: false, lastValueVisible: false, priceLineVisible: false });
      const a = c.addCandlestickSeries({ borderVisible: false, lastValueVisible: false, priceLineVisible: false });
      b.createPriceLine({ price: 100, color: palette().strong, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "T" });
      chart.current = c; s.current = { b, a };
      paint();
    });
    const mq = matchMedia("(prefers-color-scheme: light)");
    window.addEventListener("themechange", on); mq.addEventListener("change", on);
    return () => {
      disposed = true; window.removeEventListener("themechange", on); mq.removeEventListener("change", on);
      chart.current?.remove(); chart.current = null; s.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { paint(); }, [before, after]);

  return <div className="g-chart" ref={box} role="img" aria-label={after?.length ? "Price chart: 24 hours before T and 24 hours after" : "Price chart: the 24 hours before T, rebased to 100 at T"} />;
}
