import React from 'react';
import type { GoldBotSignalOutput, IndicatorVote } from '../utils/goldBotEngine';

interface GoldBotSignalPanelProps {
  signal: GoldBotSignalOutput;
  precision: number;
  isDark: boolean;
}

function gaugePoint(score: number, radius = 44, cx = 62, cy = 54): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(100, score));
  const rad = Math.PI * (1 - clamped / 100);
  return {
    x: Number((cx + radius * Math.cos(rad)).toFixed(2)),
    y: Number((cy - radius * Math.sin(rad)).toFixed(2)),
  };
}

function gaugeArcPath(fromScore: number, toScore: number, radius = 44, cx = 62, cy = 54): string {
  const p1 = gaugePoint(fromScore, radius, cx, cy);
  const p2 = gaugePoint(toScore, radius, cx, cy);
  const largeArc = toScore - fromScore > 50 ? 1 : 0;
  return `M ${p1.x} ${p1.y} A ${radius} ${radius} 0 ${largeArc} 1 ${p2.x} ${p2.y}`;
}

export const GoldBotSignalPanel: React.FC<GoldBotSignalPanelProps> = ({
  signal,
  precision,
  isDark,
}) => {
  const needleDeg = (signal.scalpScore / 100) * 180 - 90;

  const scalpColor =
    signal.scalpStatus === 'BUY'
      ? '#059669'
      : signal.scalpStatus === 'SELL'
        ? '#E11D48'
        : isDark
          ? '#CBD5E1'
          : '#475569';

  const trendBg =
    signal.trendSide === 'BUY'
      ? '#059669'
      : signal.trendSide === 'SELL'
        ? '#E11D48'
        : '#475569';

  // Order 12 segments: BUY (Emerald) left -> NEUTRAL (Slate) middle -> SELL (Rose) right
  const segments: IndicatorVote[] = [
    ...Array.from({ length: signal.buyCount }, () => 'BUY' as const),
    ...Array.from({ length: signal.neutralCount }, () => 'NEUTRAL' as const),
    ...Array.from({ length: signal.sellCount }, () => 'SELL' as const),
  ];

  return (
    <div className="space-y-[3px] sm:space-y-1">
      {/* Top Dual Row: GoldBot Scalping Gauge (0-100: <=30 SELL, 40-60 HOLD, >=70 BUY) + 8-Indicator Trend Signal */}
      <div className="grid grid-cols-12 items-stretch gap-1 sm:gap-2.5">
        {/* Left: Semi-Circular Scalping Gauge (0 SELL -> 100 BUY) */}
        <div
          aria-label="Scalping Signal Gauge"
          className="col-span-5 sm:col-span-5 flex items-center gap-1 sm:gap-2 rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-50/90 dark:bg-[#0F172A] px-1 sm:px-2 py-1 min-w-0"
        >
          <div className="relative w-[44px] sm:w-[86px] shrink-0 flex flex-col items-center">
            <svg
              viewBox="0 0 124 64"
              className="w-full h-[26px] sm:h-[46px] overflow-visible"
              aria-hidden="true"
            >
              {/* 0..30 SELL (Red) */}
              <path
                d={gaugeArcPath(0, 30)}
                fill="none"
                stroke="#E11D48"
                strokeWidth="9"
                strokeLinecap="round"
              />
              {/* 31..69 HOLD / WAIT (Neutral) */}
              <path
                d={gaugeArcPath(31, 69)}
                fill="none"
                stroke={isDark ? '#334155' : '#CBD5E1'}
                strokeWidth="9"
                strokeLinecap="butt"
              />
              {/* 70..100 BUY (Green) */}
              <path
                d={gaugeArcPath(70, 100)}
                fill="none"
                stroke="#059669"
                strokeWidth="9"
                strokeLinecap="round"
              />

              {/* Threshold ticks at 30 and 70 */}
              <line
                x1={gaugePoint(30, 36).x}
                y1={gaugePoint(30, 36).y}
                x2={gaugePoint(30, 51).x}
                y2={gaugePoint(30, 51).y}
                stroke={isDark ? '#0F172A' : '#FFFFFF'}
                strokeWidth="1.5"
              />
              <line
                x1={gaugePoint(70, 36).x}
                y1={gaugePoint(70, 36).y}
                x2={gaugePoint(70, 51).x}
                y2={gaugePoint(70, 51).y}
                stroke={isDark ? '#0F172A' : '#FFFFFF'}
                strokeWidth="1.5"
              />

              {/* Live Animated Needle */}
              <g
                style={{
                  transform: `rotate(${needleDeg}deg)`,
                  transformOrigin: '62px 54px',
                  transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                <line
                  x1="62"
                  y1="54"
                  x2="62"
                  y2="16"
                  stroke={isDark ? '#F8FAFC' : '#0F172A'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </g>
              <circle
                cx="62"
                cy="54"
                r="4"
                fill={isDark ? '#F8FAFC' : '#0F172A'}
              />
            </svg>
            <div className="flex w-full items-center justify-between text-[6px] sm:text-[8px] font-mono-tabular font-semibold leading-none -mt-0.5">
              <span className="text-[#E11D48] dark:text-rose-400">0 SELL</span>
              <span className="text-[#059669] dark:text-emerald-400">100 BUY</span>
            </div>
          </div>

          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <span className="text-[9px] sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300 leading-tight whitespace-nowrap">
              Scalping
            </span>
            <div className="flex items-baseline gap-0.5 sm:gap-1 leading-none mt-0.5">
              <span
                className="text-[11.5px] sm:text-base font-bold tracking-tight whitespace-nowrap"
                style={{ color: scalpColor }}
              >
                {signal.scalpStatus}
              </span>
              <span className="font-mono-tabular text-[10px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200">
                {signal.scalpScore}
              </span>
            </div>
            <span className="text-[6.5px] sm:text-[8.5px] tracking-tighter sm:tracking-normal font-mono-tabular text-slate-500 dark:text-slate-400 leading-tight whitespace-nowrap mt-0.5">
              &le;30 SELL &bull; &ge;70 BUY
            </span>
          </div>
        </div>

        {/* Right: 12-Indicator Paid Consensus Trend Signal ("calls a side at 7 of 12") */}
        <div
          aria-label="Trend Signal 12-Indicator Consensus"
          className="col-span-7 sm:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-50/90 dark:bg-[#0F172A] px-1.5 sm:px-2.5 py-1 gap-1 min-w-0"
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 shrink-0">
              <span className="text-[9px] sm:text-[10.5px] tracking-tight sm:tracking-normal font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0">
                12 Paid Ind.
              </span>
              {signal.keySupport !== null && signal.keyResistance !== null && (
                <span className="hidden sm:inline font-mono-tabular text-[8.5px] sm:text-[9.5px] text-slate-500 dark:text-slate-400 truncate">
                  S <strong className="text-[#059669] dark:text-emerald-400">{signal.keySupport.toFixed(precision)}</strong>
                  {' · '}
                  R <strong className="text-[#E11D48] dark:text-rose-400">{signal.keyResistance.toFixed(precision)}</strong>
                </span>
              )}
            </div>

            <span
              className="inline-flex items-center rounded-md px-1 sm:px-2 py-0.5 text-[7.5px] sm:text-[10px] font-bold tracking-normal sm:tracking-wide text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: trendBg }}
            >
              {signal.signalBadge}
            </span>
          </div>

          {/* 12-Segment Progress Bar */}
          <div
            role="meter"
            aria-valuemin={0}
            aria-valuemax={12}
            aria-valuenow={signal.dominantCount}
            aria-label={`${signal.buyCount} Buy, ${signal.sellCount} Sell out of 12 paid indicators`}
            className="grid grid-cols-12 gap-[2px] h-2 w-full"
          >
            {segments.map((seg, idx) => (
              <div
                key={idx}
                className={`h-full rounded-[2px] transition-colors duration-150 ${
                  seg === 'BUY'
                    ? 'bg-[#059669]'
                    : seg === 'SELL'
                      ? 'bg-[#E11D48]'
                      : 'bg-slate-200 dark:bg-slate-700/80'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-between gap-1 text-[8px] sm:text-[9.5px] font-mono-tabular leading-tight">
            <span className="text-slate-600 dark:text-slate-300 truncate">
              <strong className="text-[#059669] dark:text-emerald-400">{signal.buyCount}B</strong>
              {' / '}
              <strong className="text-[#E11D48] dark:text-rose-400">{signal.sellCount}S</strong>
              {signal.htf1hLocked ? (
                <span className="ml-1 rounded bg-amber-100 px-1 py-[0.5px] text-[7.5px] font-bold text-amber-800">
                  1H {signal.htf1hBias} LOCK
                </span>
              ) : (
                <span className="text-slate-400 dark:text-slate-500"> · 7 of 12</span>
              )}
            </span>
            <span className="font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0">
              {signal.dominantCount}/12{signal.actionable ? ` · ${signal.rrText}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Compact 12-Indicator Paid Breakdown Grid (3x4 mobile / 4x3 desktop) */}
      <div
        aria-label="12-Indicator Institutional Breakdown"
        className="grid grid-cols-3 sm:grid-cols-4 gap-[2px] sm:gap-1"
      >
        {signal.indicators.map((ind) => {
          const isBuy = ind.vote === 'BUY';
          const isSell = ind.vote === 'SELL';
          return (
            <div
              key={ind.id}
              title={`${ind.label}: ${ind.vote} (${ind.detail})`}
              className={`flex items-center justify-between gap-1 rounded-md px-1 sm:px-1.5 py-[2px] sm:py-0.5 text-[8.5px] sm:text-[9.5px] font-medium leading-tight whitespace-nowrap overflow-hidden ${
                isBuy
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400'
                  : isSell
                    ? 'bg-rose-50 dark:bg-rose-500/15 text-[#E11D48] dark:text-rose-400'
                    : 'bg-slate-100/80 dark:bg-[#0F172A] text-slate-600 dark:text-slate-400'
              }`}
            >
              <span className="flex items-center gap-0.5 min-w-0 truncate">
                <span className="shrink-0 font-bold">
                  {isBuy ? '▲' : isSell ? '▼' : '·'}
                </span>
                <span className="truncate">{ind.shortLabel}</span>
              </span>
              <span className="hidden sm:inline font-mono-tabular text-[8.5px] opacity-85 shrink-0">
                {ind.detail}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
