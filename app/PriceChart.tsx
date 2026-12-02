"use client";
// Candlestick + volume chart from CoinGecko onchain OHLCV, with GeckoScout's pick entries marked on it.
import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, SeriesMarker, Time, UTCTimestamp } from "lightweight-charts";

interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }
interface Entry { at: string; price: number; label: string }
const TFS = ["15m", "1h", "4h", "1d"] as const;
type Tf = (typeof TFS)[number];

// Chart colours come from the CSS theme tokens so light and dark mode both work.
function palette() {
  const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim();
  return { text: v("--muted"), line: v("--line"), strong: v("--line-strong"), panel: v("--panel"), good: v("--good"), bad: v("--bad"), brand: v("--brand") };
}
const alpha = (hex: string, a: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex + a : hex);

// Enough decimals for micro-cap prices (e.g. $0.00001234).
function precisionFor(p: number) {
  if (!(p > 0)) return 4;
  return Math.min(10, Math.max(2, Math.ceil(-Math.log10(p)) + 3));
}

export default function PriceChart({ mint, entries }: { mint: string; entries: Entry[] }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<{ c: ISeriesApi<"Candlestick">; v: ISeriesApi<"Histogram"> } | null>(null);
  const [tf, setTf] = useState<Tf>("1h");
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const data = useRef<{ cs: Candle[]; markers: SeriesMarker<Time>[] } | null>(null);

  // (Re)colour everything from the current theme; called on create, on data load and when the theme flips.
  function applyTheme() {
    if (!chart.current || !series.current) return;
    const p = palette();
    chart.current.applyOptions({
      layout: { textColor: p.text },
      grid: { vertLines: { color: alpha(p.line, "80") }, horzLines: { color: alpha(p.line, "b0") } },
      crosshair: { vertLine: { color: p.strong, labelBackgroundColor: p.strong }, horzLine: { color: p.strong, labelBackgroundColor: p.strong } },
    });
    series.current.c.applyOptions({ upColor: p.good, downColor: p.bad, wickUpColor: p.good, wickDownColor: p.bad });
    if (data.current) {
      const { cs, markers } = data.current;
      series.current.v.setData(cs.map(k => ({ time: k.time as UTCTimestamp, value: k.volume, color: alpha(k.close >= k.open ? p.good : p.bad, "59") })));
      series.current.c.setMarkers(markers.map(m => ({ ...m, color: p.brand })));
    }
  }
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: light)");
    const on = () => applyTheme();
    window.addEventListener("themechange", on); mq.addEventListener("change", on);
    return () => { window.removeEventListener("themechange", on); mq.removeEventListener("change", on); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Create the chart once.
  useEffect(() => {
    let disposed = false;
    import("lightweight-charts").then(({ createChart, ColorType, CrosshairMode }) => {
      if (disposed || !box.current) return;
      const c = createChart(box.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, fontFamily: "var(--font-geist-mono), ui-monospace, monospace", fontSize: 11 },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.26 } },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
        crosshair: { mode: CrosshairMode.Normal },
        handleScroll: { vertTouchDrag: false },
      });
      const candles = c.addCandlestickSeries({ borderVisible: false });
      const vol = c.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      chart.current = c; series.current = { c: candles, v: vol };
      applyTheme();
    });
    return () => { disposed = true; chart.current?.remove(); chart.current = null; series.current = null; };
  }, []);

  // Load data whenever the timeframe changes (or once the chart is ready).
  useEffect(() => {
    let cancelled = false;
    setState("loading");
    const load = async () => {
      // Wait for the chart to exist (dynamic import).
      for (let i = 0; i < 50 && !series.current; i++) await new Promise(r => setTimeout(r, 50));
      const r = await fetch(`/api/chart?mint=${encodeURIComponent(mint)}&tf=${tf}`);
      const j = await r.json();
      if (cancelled || !series.current || !chart.current) return;
      if (!r.ok) { setState("error"); return; }
      const cs: Candle[] = j.candles ?? [];
      if (!cs.length) { setState("empty"); return; }
      const last = cs[cs.length - 1].close, precision = precisionFor(last);
      series.current.c.applyOptions({ priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision } });
      // The volume pane sits under the candles; never label that empty space with negative prices.
      chart.current.applyOptions({ localization: { priceFormatter: (v: number) => (v < 0 ? "" : v.toFixed(precision)) } });
      series.current.c.setData(cs.map(k => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
      // Mark each GeckoScout pick on the candle it falls in.
      const markers: SeriesMarker<Time>[] = [];
      for (const e of entries) {
        const t = Date.parse(e.at) / 1000;
        if (t < cs[0].time) continue;
        let bar = cs[0];
        for (const k of cs) { if (k.time <= t) bar = k; else break; }
        markers.push({ time: bar.time as UTCTimestamp, position: "belowBar", color: "", shape: "arrowUp", text: "Pick" });
      }
      data.current = { cs, markers: markers.sort((a, b) => (a.time as number) - (b.time as number)) };
      applyTheme();   // sets volume colours + markers in the current theme
      chart.current.timeScale().fitContent();
      setState("ready");
    };
    load().catch(() => !cancelled && setState("error"));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mint, tf, JSON.stringify(entries)]);

  return (
    <div className="chart">
      <div className="chart-head">
        <div className="seg" role="tablist" aria-label="Timeframe">
          {TFS.map(t => <button key={t} role="tab" aria-selected={tf === t} className={tf === t ? "on" : ""} onClick={() => setTf(t)}>{t}</button>)}
        </div>
        <span className="muted chart-legend"><span className="mk" /> GeckoScout pick</span>
      </div>
      <div className="chart-box" ref={box}>
        {state !== "ready" && (
          <div className="chart-msg">
            {state === "loading" ? "Loading chart…" : state === "empty" ? "No trades in this timeframe yet." : "Chart data is unavailable right now."}
          </div>
        )}
      </div>
    </div>
  );
}
