import React, { useMemo } from 'react';
import type { AcademyCandle, AcademyAction, AcademyDifficulty } from '../../types/academy';
import type { ThemeMode } from '../../types/news';

interface InteractiveChartStageProps {
  symbol: string;
  decimals: number;
  initialCount: number;
  visibleCandles: AcademyCandle[];
  decisionSubmitted: boolean;
  chosenAction?: AcademyAction | null;
  entry: number;
  tp: number;
  sl: number;
  outcomeStatus: 'idle' | 'replaying' | 'win' | 'loss' | 'wait';
  missedSetup?: boolean;
  themeMode?: ThemeMode;
  difficulty: AcademyDifficulty;
}

const VIEW_W = 760;
const VIEW_H = 380;
const PAD_L = 16;
const PAD_R = 78;
const PAD_T = 16;
const PAD_B = 26;
const PLOT_W = VIEW_W - PAD_L - PAD_R;
const PLOT_H = VIEW_H - PAD_T - PAD_B;

function formatPrice(val: number, decimals: number): string {
  return val.toFixed(decimals);
}

export const InteractiveChartStage: React.FC<InteractiveChartStageProps> = ({
  symbol,
  decimals,
  initialCount,
  visibleCandles,
  decisionSubmitted,
  chosenAction = null,
  entry,
  tp,
  sl,
  outcomeStatus,
  missedSetup = false,
  themeMode = 'light',
  difficulty,
}) => {
  const isDark = themeMode === 'dark';
  const canvasBg = isDark ? '#060911' : '#FFFFFF';
  const gridColor = isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9';
  const axisTextColor = isDark ? '#94A3B8' : '#64748B';
  const bullColor = '#059669';
  const bearColor = '#E11D48';
  const accentColor = '#2563EB';

  const decisionIdx = Math.max(0, initialCount - 1);

  const { minPrice, maxPrice } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of visibleCandles) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
    }
    if (decisionSubmitted) {
      lo = Math.min(lo, entry, tp, sl);
      hi = Math.max(hi, entry, tp, sl);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
      return { minPrice: 0, maxPrice: 100 };
    }
    const pad = (hi - lo) * 0.08;
    return { minPrice: lo - pad, maxPrice: hi + pad };
  }, [visibleCandles, decisionSubmitted, entry, tp, sl]);

  const priceToY = (price: number): number => {
    const ratio = (price - minPrice) / Math.max(1e-6, maxPrice - minPrice);
    return PAD_T + PLOT_H * (1 - ratio);
  };

  const totalSlots = decisionSubmitted
    ? Math.max(initialCount + 6, visibleCandles.length)
    : Math.max(initialCount + 3, visibleCandles.length);
  const colW = PLOT_W / totalSlots;
  const indexToX = (idx: number) => PAD_L + (idx + 0.5) * colW;
  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map((f) => minPrice + f * (maxPrice - minPrice));

  const decisionX = indexToX(decisionIdx);
  const entryY = priceToY(entry);
  const tpY = priceToY(tp);
  const slY = priceToY(sl);

  return (
    <div
      className="w-full h-[205px] min-[390px]:h-[225px] sm:h-[295px] rounded-2xl border border-slate-200 bg-white p-1 flex flex-col overflow-hidden relative"
    >
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="w-full h-full select-none rounded-xl"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`${symbol} ${difficulty} Trading Lab Chart`}
      >
        <rect x={0} y={0} width={VIEW_W} height={VIEW_H} fill={canvasBg} rx={12} />

        {/* Horizontal Gridlines & Right Price Axis */}
        {gridPrices.map((gp, i) => {
          const y = priceToY(gp);
          return (
            <g key={i}>
              <line x1={PAD_L} y1={y} x2={PAD_L + PLOT_W} y2={y} stroke={gridColor} strokeWidth={1} />
              <text
                x={PAD_L + PLOT_W + 8}
                y={y + 3.5}
                fill={axisTextColor}
                fontSize="10"
                fontWeight="500"
                className="font-mono-tabular"
              >
                {formatPrice(gp, decimals)}
              </text>
            </g>
          );
        })}

        {/* Vertical Decision Cutoff Line */}
        <line
          x1={decisionX + colW * 0.52}
          y1={PAD_T}
          x2={decisionX + colW * 0.52}
          y2={PAD_T + PLOT_H}
          stroke={accentColor}
          strokeWidth={1}
          strokeDasharray="4 4"
        />

        {!decisionSubmitted && (
          <g>
            <rect
              x={decisionX + colW * 0.62}
              y={PAD_T + 6}
              width={104}
              height={18}
              rx={6}
              fill="rgba(37, 99, 235, 0.10)"
              stroke="rgba(37, 99, 235, 0.35)"
              strokeWidth={0.8}
            />
            <text
              x={decisionX + colW * 0.62 + 52}
              y={PAD_T + 18}
              textAnchor="middle"
              fill={accentColor}
              fontSize="9"
              fontWeight="500"
            >
              NEXT 5 CANDLES ?
            </text>
          </g>
        )}

        {/* Thin Entry / TP / SL Lines after decision */}
        {decisionSubmitted && chosenAction !== 'WAIT' && (
          <g>
            <line
              x1={decisionX + colW * 0.52}
              y1={tpY}
              x2={PAD_L + PLOT_W}
              y2={tpY}
              stroke={bullColor}
              strokeWidth={1}
              strokeDasharray="4 3"
            />
            <rect x={PAD_L + PLOT_W + 3} y={tpY - 8} width={68} height={16} rx={4} fill={bullColor} />
            <text
              x={PAD_L + PLOT_W + 37}
              y={tpY + 3.5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9"
              fontWeight="500"
              className="tabular-nums"
            >
              TP {formatPrice(tp, decimals)}
            </text>

            <line
              x1={decisionX + colW * 0.52}
              y1={entryY}
              x2={PAD_L + PLOT_W}
              y2={entryY}
              stroke={accentColor}
              strokeWidth={1}
              strokeDasharray="3 2"
            />
            <rect
              x={PAD_L + PLOT_W + 3}
              y={entryY - 8}
              width={68}
              height={16}
              rx={4}
              fill={accentColor}
            />
            <text
              x={PAD_L + PLOT_W + 37}
              y={entryY + 3.5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="8.8"
              fontWeight="500"
              className="tabular-nums"
            >
              {chosenAction} {formatPrice(entry, decimals)}
            </text>

            <line
              x1={decisionX + colW * 0.52}
              y1={slY}
              x2={PAD_L + PLOT_W}
              y2={slY}
              stroke={bearColor}
              strokeWidth={1}
              strokeDasharray="4 3"
            />
            <rect x={PAD_L + PLOT_W + 3} y={slY - 8} width={68} height={16} rx={4} fill={bearColor} />
            <text
              x={PAD_L + PLOT_W + 37}
              y={slY + 3.5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9"
              fontWeight="500"
              className="tabular-nums"
            >
              SL {formatPrice(sl, decimals)}
            </text>
          </g>
        )}

        {/* Candlesticks */}
        {visibleCandles.map((c, idx) => {
          const cx = indexToX(idx);
          const isBull = c.close >= c.open;
          const color = isBull ? bullColor : bearColor;
          const yHigh = priceToY(c.high);
          const yLow = priceToY(c.low);
          const yOpen = priceToY(c.open);
          const yClose = priceToY(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(3, Math.abs(yOpen - yClose));
          const bodyW = Math.max(8, Math.min(20, colW * 0.6));
          const isLatestReplayed =
            decisionSubmitted && idx >= initialCount && idx === visibleCandles.length - 1;
          const isDecisionCandle = idx === decisionIdx;

          return (
            <g key={`${c.timeLabel}-${idx}`}>
              <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.8} />
              <rect
                x={cx - bodyW / 2}
                y={bodyTop}
                width={bodyW}
                height={bodyH}
                fill={color}
                stroke={
                  isLatestReplayed
                    ? accentColor
                    : isDecisionCandle
                      ? isDark
                        ? '#F8FAFC'
                        : '#0F172A'
                      : color
                }
                strokeWidth={isLatestReplayed ? 1.5 : isDecisionCandle ? 1.2 : 0.5}
                rx={1.5}
              />
              {(idx === 0 || idx === decisionIdx || idx === visibleCandles.length - 1 || idx % 3 === 0) && (
                <text
                  x={cx}
                  y={VIEW_H - 8}
                  textAnchor="middle"
                  fill={axisTextColor}
                  fontSize="9"
                  fontWeight="500"
                  className="font-mono-tabular"
                >
                  {c.timeLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Decision Candle Tag */}
        {(() => {
          const dc = visibleCandles[decisionIdx];
          if (!dc) return null;
          const yHigh = priceToY(dc.high);
          const badgeY = Math.max(PAD_T + 10, yHigh - 16);
          return (
            <g>
              <rect
                x={decisionX - 28}
                y={badgeY - 8}
                width={56}
                height={16}
                rx={4}
                fill={decisionSubmitted ? (isDark ? '#1E2433' : '#0F172A') : accentColor}
              />
              <text
                x={decisionX}
                y={badgeY + 3}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="8.5"
                fontWeight="500"
              >
                {decisionSubmitted ? 'ENTRY' : 'DECIDE'}
              </text>
            </g>
          );
        })()}

        {/* Outcome Badge Top Right */}
        {outcomeStatus !== 'idle' && (() => {
          const badgeLabel =
            outcomeStatus === 'replaying'
              ? 'REVEALING...'
              : outcomeStatus === 'win'
                ? '✓ SETUP WON'
                : outcomeStatus === 'wait'
                  ? '✓ TRAP AVOIDED'
                  : missedSetup
                    ? '✕ MISSED MOVE'
                    : '✕ HIT SL';
          const badgeW =
            outcomeStatus === 'replaying'
              ? 96
              : outcomeStatus === 'wait' || (outcomeStatus === 'loss' && missedSetup)
                ? 104
                : outcomeStatus === 'win'
                  ? 92
                  : 76;
          return (
            <g>
              <rect
                x={PAD_L + PLOT_W - badgeW - 4}
                y={6}
                width={badgeW}
                height={18}
                rx={5}
                fill={
                  outcomeStatus === 'win'
                    ? bullColor
                    : outcomeStatus === 'loss'
                      ? bearColor
                      : outcomeStatus === 'wait'
                        ? accentColor
                        : '#64748B'
                }
              />
              <text
                x={PAD_L + PLOT_W - badgeW / 2 - 4}
                y={18}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="8.8"
                fontWeight="500"
              >
                {badgeLabel}
              </text>
            </g>
          );
        })()}
      </svg>
    </div>
  );
};
