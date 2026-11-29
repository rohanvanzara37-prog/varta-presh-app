import React, { useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, Time } from 'lightweight-charts';
import type { TerminalCandle } from '../utils/chartAnalysis';

interface ChartCrosshairTooltipProps {
  chart: IChartApi | null;
  candleSeries: ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time> | null;
  candles: TerminalCandle[];
  precision: number;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  manualPoints?: string | null;
  onClear?: () => void;
}

export const ChartCrosshairTooltip: React.FC<ChartCrosshairTooltipProps> = ({
  chart,
  candleSeries,
  candles,
  precision,
  manualPoints,
  onClear,
}) => {
  const [hoverPoints, setHoverPoints] = useState<string | null>(null);

  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const precisionRef = useRef(precision);
  precisionRef.current = precision;

  useEffect(() => {
    if (!chart || !candleSeries) return;

    const handleCrosshairMove = (param: any) => {
      if (!param || !param.point || !param.time) {
        setHoverPoints(null);
        return;
      }
      const rawBar = candlesRef.current.find((c) => c.time === param.time);
      const rawData = param.seriesData.get(candleSeries) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      const bar = rawBar ?? (rawData && typeof rawData.high === 'number' && typeof rawData.low === 'number' ? rawData : null);
      if (!bar || typeof bar.high !== 'number' || typeof bar.low !== 'number') {
        setHoverPoints(null);
        return;
      }

      const prec = precisionRef.current;
      const totalRng = Math.max(0, bar.high - bar.low);
      setHoverPoints(totalRng.toFixed(prec));
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

    return () => {
      try {
        chart.unsubscribeCrosshairMove(handleCrosshairMove);
      } catch {
        // ignore
      }
    };
  }, [chart, candleSeries]);

  const displayPoints = manualPoints ?? hoverPoints;

  if (!displayPoints) return null;

  return (
    <div
      data-chart-crosshair-tooltip="true"
      aria-live="polite"
      className="pointer-events-none absolute top-2 left-2 z-[50] inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/90 px-2.5 py-1 font-mono-tabular text-[11px] font-extrabold text-slate-900 shadow-sm backdrop-blur-md whitespace-nowrap dark:border-white/20 dark:bg-[#0F1626]/90 dark:text-white"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B] shrink-0" />
      <span>{displayPoints} pts</span>
      {onClear && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
          title="Unlock crosshair mark"
          aria-label="Unlock crosshair mark"
          className="pointer-events-auto ml-1 -mr-1 flex h-4 w-4 items-center justify-center rounded-full bg-slate-200/70 text-[10px] font-bold text-slate-600 hover:bg-slate-300 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
        >
          ×
        </button>
      )}
    </div>
  );
};
