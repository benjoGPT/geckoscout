"use client";
// Candlestick + volume chart from CoinGecko onchain OHLCV, with GeckoScout's pick entries marked on it.
import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, SeriesMarker, Time, UTCTimestamp } from "lightweight-charts";

interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }
interface Entry { at: string; price: number; label: string }
const TFS = ["15m", "1h", "4h", "1d"] as const;
type Tf = (typeof TFS)[number];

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

  // Create the chart once.
  useEffect(() => {
    let disposed = false;
    import("lightweight-charts").then(({ createChart, ColorType, CrosshairMode }) => {
      if (disposed || !box.current) return;
      const c = createChart(box.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#7d8899", fontFamily: "var(--font-geist-mono), ui-monospace, monospace", fontSize: 11 },
        grid: { vertLines: { color: "rgba(255,255,255,0.03)" }, horzLines: { color: "rgba(255,255,255,0.04)" } },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.26 } },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
        crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#34405a", labelBackgroundColor: "#1a2130" }, horzLine: { color: "#34405a", labelBackgroundColor: "#1a2130" } },
        handleScroll: { vertTouchDrag: false },
      });
      const candles = c.addCandlestickSeries({
        upColor: "#3fcf6e", downColor: "#ff5c5c", borderVisible: false, wickUpColor: "#3fcf6e", wickDownColor: "#ff5c5c",
      });
      const vol = c.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      chart.current = c; series.current = { c: candles, v: vol };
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
      series.current.v.setData(cs.map(k => ({ time: k.time as UTCTimestamp, value: k.volume, color: k.close >= k.open ? "rgba(63,207,110,0.35)" : "rgba(255,92,92,0.35)" })));
      // Mark each GeckoScout pick on the candle it falls in.
      const markers: SeriesMarker<Time>[] = [];
      for (const e of entries) {
        const t = Date.parse(e.at) / 1000;
        if (t < cs[0].time) continue;
        let bar = cs[0];
        for (const k of cs) { if (k.time <= t) bar = k; else break; }
        markers.push({ time: bar.time as UTCTimestamp, position: "belowBar", color: "#2ee6c4", shape: "arrowUp", text: "Pick" });
      }
      series.current.c.setMarkers(markers.sort((a, b) => (a.time as number) - (b.time as number)));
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
