import React, { useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, Time } from 'lightweight-charts';
import type { TerminalCandle } from '../utils/chartAnalysis';

interface ChartCrosshairTooltipProps {
  chart: IChartApi | null;
  candleSeries: ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time> | null;
  candles: TerminalCandle[];
  precision: number;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
}

export const ChartCrosshairTooltip: React.FC<ChartCrosshairTooltipProps> = ({
  chart,
  candleSeries,
  candles,
  precision,
}) => {
  const [hoverPoints, setHoverPoints] = useState<string | null>(null);

  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const precisionRef = useRef(precision);
  precisionRef.current = precision;
  const isTouchingRef = useRef(false);

  useEffect(() => {
    if (!chart || !candleSeries) return;

    const handleTouchStart = () => {
      isTouchingRef.current = true;
      setHoverPoints(null);
    };

    const handleTouchEnd = () => {
      isTouchingRef.current = false;
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    const handleCrosshairMove = (param: any) => {
      if (isTouchingRef.current) {
        setHoverPoints(null);
        return;
      }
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
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      try {
        chart.unsubscribeCrosshairMove(handleCrosshairMove);
      } catch {
        // ignore
      }
    };
  }, [chart, candleSeries]);

  if (!hoverPoints) return null;

  return (
    <div
      data-chart-crosshair-tooltip="true"
      aria-live="polite"
      className="pointer-events-none absolute top-2 left-2 z-[50] inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/90 px-2.5 py-1 font-mono-tabular text-[11px] font-extrabold text-slate-900 shadow-sm backdrop-blur-md whitespace-nowrap dark:border-white/20 dark:bg-[#0F1626]/90 dark:text-white"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B] shrink-0" />
      <span>{hoverPoints} pts</span>
    </div>
  );
};
