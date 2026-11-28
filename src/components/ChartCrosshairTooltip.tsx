import React, { useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from 'lightweight-charts';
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
  containerRef,
}) => {
  const [hoverData, setHoverData] = useState<{
    open: string;
    high: string;
    low: string;
    close: string;
    range: string;
    pips: string;
    point: { x: number; y: number };
  } | null>(null);

  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const precisionRef = useRef(precision);
  precisionRef.current = precision;

  useEffect(() => {
    if (!chart || !candleSeries) return;

    const handleCrosshairMove = (param: any) => {
      if (!param || !param.point || !param.time) {
        setHoverData(null);
        return;
      }
      const rawBar = candlesRef.current.find((c) => c.time === param.time);
      const rawData = param.seriesData.get(candleSeries) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      const bar = rawBar ?? (rawData && typeof rawData.open === 'number' ? rawData : null);
      if (!bar || typeof bar.open !== 'number' || typeof bar.high !== 'number' || typeof bar.low !== 'number' || typeof bar.close !== 'number') {
        setHoverData(null);
        return;
      }

      const prec = precisionRef.current;
      const totalRng = Math.max(1e-6, bar.high - bar.low);
      const rangeVal = totalRng.toFixed(prec);
      const pips = (totalRng / 0.1).toFixed(1);

      setHoverData({
        open: bar.open.toFixed(prec),
        high: bar.high.toFixed(prec),
        low: bar.low.toFixed(prec),
        close: bar.close.toFixed(prec),
        range: rangeVal,
        pips,
        point: param.point,
      });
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

  if (!hoverData) return null;

  const containerW = containerRef.current?.clientWidth ?? 400;

  return (
    <div
      data-chart-crosshair-tooltip="true"
      className="pointer-events-none absolute z-[50] rounded-lg border border-white/20 bg-[#060911]/95 px-3 py-2 font-mono-tabular text-[10px] font-extrabold text-[#FFFFFF] shadow-2xl backdrop-blur-md whitespace-nowrap"
      style={{
        left: Math.min(Math.max(12, hoverData.point.x + 16), Math.max(100, containerW - 200)),
        top: Math.max(12, hoverData.point.y - 44),
      }}
    >
      <div className="grid grid-cols-4 gap-2.5 border-b border-white/15 pb-1.5 mb-1.5 text-[9px]">
        <div>
          <span className="text-white/60 block text-[7.5px] uppercase font-bold">Open</span>
          <span className="text-[#FFFFFF]">{hoverData.open}</span>
        </div>
        <div>
          <span className="text-white/60 block text-[7.5px] uppercase font-bold">High</span>
          <span className="text-[#10B981]">{hoverData.high}</span>
        </div>
        <div>
          <span className="text-white/60 block text-[7.5px] uppercase font-bold">Low</span>
          <span className="text-[#F43F5E]">{hoverData.low}</span>
        </div>
        <div>
          <span className="text-white/60 block text-[7.5px] uppercase font-bold">Close</span>
          <span className="text-[#FFFFFF]">{hoverData.close}</span>
        </div>
      </div>
      <div className="flex items-center justify-between text-[9.5px] gap-4">
        <span className="text-white/70 uppercase tracking-wider">Range (H-L):</span>
        <span className="text-[#F59E0B] font-extrabold">{hoverData.range} pts ({hoverData.pips}p)</span>
      </div>
    </div>
  );
};
