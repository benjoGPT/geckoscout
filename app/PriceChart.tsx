"use client";
// Candlestick + volume chart from CoinGecko onchain OHLCV. GeckoScout's pick shows as a dashed entry line
// with a small dot on the candle it was made in, and an OHLC readout follows the cursor.
import { useEffect, useRef, useState } from "react";
import type { IChartApi, IPriceLine, ISeriesApi, MouseEventParams, SeriesMarker, Time, UTCTimestamp } from "lightweight-charts";

interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }
export interface ChartPick { at: string; price: number }
const TFS = ["15m", "1h", "4h", "1d"] as const;
type Tf = (typeof TFS)[number];

// Chart colours come from the CSS theme tokens so light and dark mode both work.
function palette() {
  const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim();
  return { text: v("--muted"), line: v("--line"), strong: v("--line-strong"), good: v("--good"), bad: v("--bad"), brand: v("--brand"), bg: v("--panel") };
}
const alpha = (hex: string, a: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex + a : hex);

// Enough decimals for micro-cap prices (e.g. $0.00001234).
function precisionFor(p: number) {
  if (!(p > 0)) return 4;
  return Math.min(10, Math.max(2, Math.ceil(-Math.log10(p)) + 3));
}
const compact = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toFixed(0);

export default function PriceChart({ mint, picks }: { mint: string; picks: ChartPick[] }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<{ c: ISeriesApi<"Candlestick">; v: ISeriesApi<"Histogram"> } | null>(null);
  const pickLine = useRef<IPriceLine | null>(null);
  const data = useRef<{ cs: Candle[]; markers: SeriesMarker<Time>[]; precision: number } | null>(null);
  const [tf, setTf] = useState<Tf>("1h");
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [hover, setHover] = useState<Candle | null>(null);
  const [last, setLast] = useState<Candle | null>(null);
  const latestPick = picks.at(-1);

  // (Re)colour everything from the current theme; called on create, on data load and when the theme flips.
  function applyTheme() {
    if (!chart.current || !series.current) return;
    const p = palette();
    chart.current.applyOptions({
      layout: { textColor: p.text },
      grid: { vertLines: { visible: false }, horzLines: { color: alpha(p.line, "90") } },
      crosshair: { vertLine: { color: p.strong, labelBackgroundColor: p.strong }, horzLine: { color: p.strong, labelBackgroundColor: p.strong } },
    });
    series.current.c.applyOptions({ upColor: p.good, downColor: p.bad, wickUpColor: p.good, wickDownColor: p.bad });
    if (data.current) {
      const { cs, markers } = data.current;
      series.current.v.setData(cs.map(k => ({ time: k.time as UTCTimestamp, value: k.volume, color: alpha(k.close >= k.open ? p.good : p.bad, "40") })));
      series.current.c.setMarkers(markers.map(m => ({ ...m, color: p.brand })));
    }
    pickLine.current?.applyOptions({ color: p.brand, axisLabelColor: p.brand, axisLabelTextColor: p.bg });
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
    import("lightweight-charts").then(({ createChart, ColorType, CrosshairMode, LineStyle }) => {
      if (disposed || !box.current) return;
      const c = createChart(box.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, fontFamily: "var(--font-geist-mono), ui-monospace, monospace", fontSize: 11, attributionLogo: false },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.22 } },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 6 },
        crosshair: { mode: CrosshairMode.Magnet, vertLine: { style: LineStyle.Dashed, width: 1 }, horzLine: { style: LineStyle.Dashed, width: 1 } },
        handleScroll: { vertTouchDrag: false },
      });
      const candles = c.addCandlestickSeries({ borderVisible: false, priceLineStyle: LineStyle.Dotted });
      const vol = c.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      c.subscribeCrosshairMove((e: MouseEventParams<Time>) => {
        const bar = e.time != null && data.current ? data.current.cs.find(k => k.time === e.time) ?? null : null;
        setHover(bar);
      });
      chart.current = c; series.current = { c: candles, v: vol };
      applyTheme();
    });
    return () => { disposed = true; chart.current?.remove(); chart.current = null; series.current = null; pickLine.current = null; };
  }, []);

  // Load data whenever the timeframe changes (or once the chart is ready).
  useEffect(() => {
    let cancelled = false;
    setState("loading");
    const load = async () => {
      for (let i = 0; i < 50 && !series.current; i++) await new Promise(r => setTimeout(r, 50)); // wait for the chart
      const r = await fetch(`/api/chart?mint=${encodeURIComponent(mint)}&tf=${tf}`);
      const j = await r.json();
      if (cancelled || !series.current || !chart.current) return;
      if (!r.ok) { setState("error"); return; }
      const cs: Candle[] = j.candles ?? [];
      if (!cs.length) { setState("empty"); return; }
      const precision = precisionFor(cs[cs.length - 1].close);
      series.current.c.applyOptions({ priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision } });
      // The volume pane sits under the candles; never label that empty space with negative prices.
      chart.current.applyOptions({ localization: { priceFormatter: (v: number) => (v < 0 ? "" : v.toFixed(precision)) } });
      series.current.c.setData(cs.map(k => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));

      // A small dot on the candle each pick was made in (no text: the entry line carries the label).
      const markers: SeriesMarker<Time>[] = [];
      for (const e of picks) {
        const t = Date.parse(e.at) / 1000;
        if (t < cs[0].time) continue;
        let bar = cs[0];
        for (const k of cs) { if (k.time <= t) bar = k; else break; }
        markers.push({ time: bar.time as UTCTimestamp, position: "belowBar", color: "", shape: "circle", size: 0.6 });
      }
      // Dashed entry line at the latest pick's price.
      if (pickLine.current) { series.current.c.removePriceLine(pickLine.current); pickLine.current = null; }
      if (latestPick) {
        const { LineStyle } = await import("lightweight-charts");
        pickLine.current = series.current.c.createPriceLine({ price: latestPick.price, color: palette().brand, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "Pick" });
      }
      data.current = { cs, markers: markers.sort((a, b) => (a.time as number) - (b.time as number)), precision };
      applyTheme();   // sets volume colours, markers and the entry line in the current theme
      chart.current.timeScale().fitContent();
      setLast(cs[cs.length - 1]);
      setState("ready");
    };
    load().catch(() => !cancelled && setState("error"));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mint, tf, JSON.stringify(picks)]);

  const k = hover ?? last, prec = data.current?.precision ?? 4;
  const chg = k ? ((k.close - k.open) / k.open) * 100 : null;
  return (
    <div className="chart">
      <div className="chart-head">
        <div className="seg" role="tablist" aria-label="Timeframe">
          {TFS.map(t => <button key={t} role="tab" aria-selected={tf === t} className={tf === t ? "on" : ""} onClick={() => setTf(t)}>{t}</button>)}
        </div>
        {k && state === "ready" && (
          <div className="ohlc num" aria-live="off">
            <span>O <b>{k.open.toFixed(prec)}</b></span><span>H <b>{k.high.toFixed(prec)}</b></span>
            <span>L <b>{k.low.toFixed(prec)}</b></span><span>C <b className={k.close >= k.open ? "good" : "bad"}>{k.close.toFixed(prec)}</b></span>
            <span className="hide-sm">{chg != null && <b className={chg >= 0 ? "good" : "bad"}>{chg >= 0 ? "+" : ""}{chg.toFixed(2)}%</b>}</span>
            <span className="hide-sm">Vol <b>${compact(k.volume)}</b></span>
          </div>
        )}
      </div>
      <div className="chart-box" ref={box}>
        {state !== "ready" && (
          <div className="chart-msg">
            {state === "loading" ? "Loading chart…" : state === "empty" ? "No trades in this timeframe yet." : "Chart data is unavailable right now."}
          </div>
        )}
      </div>
      <div className="chart-foot">
        {latestPick ? <span><span className="pick-key" aria-hidden="true" /> GeckoScout entry</span> : <span />}
        <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">Charts by TradingView</a>
      </div>
    </div>
  );
}
