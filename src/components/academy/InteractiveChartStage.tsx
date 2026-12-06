import React, { useMemo, useState } from 'react';
import type {
  AcademyCandle,
  AcademyDirection,
  AcademyLabLayers,
  AcademyLearningMode,
  AcademyPatternType,
  AcademyUserTrendline,
} from '../../types/academy';
import type { ThemeMode } from '../../types/news';

interface InteractiveChartStageProps {
  symbol: string;
  decimals: number;
  initialCount: number;
  visibleCandles: AcademyCandle[];
  decisionSubmitted: boolean;
  chosenDirection?: AcademyDirection | null;
  entry: number;
  tp: number;
  sl: number;
  outcomeStatus: 'idle' | 'replaying' | 'tp' | 'sl';
  themeMode?: ThemeMode;
  learningMode: AcademyLearningMode;
  layers: AcademyLabLayers;
  correctPattern?: AcademyPatternType;
  correctDirection?: AcademyDirection;
  drawToolActive?: boolean;
  userTrendline?: AcademyUserTrendline | null;
  pendingTrendStartIdx?: number | null;
  onCandleClick?: (candleIdx: number) => void;
}

const VIEW_W = 720;
const VIEW_H_SINGLE = 420;
const VIEW_H_WITH_RSI = 490;
const PAD_L = 14;
const PAD_R = 76;
const PAD_T = 14;
const PLOT_W = VIEW_W - PAD_L - PAD_R;

function formatPrice(val: number, decimals: number): string {
  return val.toFixed(decimals);
}

function calcEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function calcRsiSeries(candles: AcademyCandle[], period = 7): number[] {
  if (candles.length === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      out.push(50);
      continue;
    }
    const lookback = Math.min(i, period);
    let gains = 0;
    let losses = 0;
    for (let j = i - lookback + 1; j <= i; j++) {
      const diff = candles[j].close - candles[j - 1].close;
      if (diff >= 0) gains += diff;
      else losses += Math.abs(diff);
    }
    const avgG = gains / lookback;
    const avgL = losses / lookback;
    if (avgL <= 1e-9 && avgG <= 1e-9) {
      out.push(50);
    } else if (avgL <= 1e-9) {
      out.push(82);
    } else {
      const rs = avgG / avgL;
      const rsi = 100 - 100 / (1 + rs);
      out.push(Math.max(12, Math.min(88, rsi)));
    }
  }
  return out;
}

export const InteractiveChartStage: React.FC<InteractiveChartStageProps> = ({
  symbol,
  decimals,
  initialCount,
  visibleCandles,
  decisionSubmitted,
  chosenDirection = null,
  entry,
  tp,
  sl,
  outcomeStatus,
  themeMode = 'light',
  learningMode,
  layers,
  correctPattern = 'OB',
  correctDirection = 'BUY',
  drawToolActive = false,
  userTrendline = null,
  pendingTrendStartIdx = null,
  onCandleClick,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const isDark = themeMode === 'dark';
  const canvasBg = isDark ? '#060911' : '#FFFFFF';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9';
  const axisTextColor = isDark ? '#CBD5E1' : '#475569';
  const dividerColor = isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0';
  const bullColor = '#089981';
  const bearColor = '#F23645';
  const goldColor = '#F59E0B';
  const skyColor = '#0284C7';
  const indigoColor = '#6366F1';
  const badgeDark = isDark ? '#0F1626' : '#0F172A';

  const showRsiSubPane = learningMode === 'Intermediate' && layers.showRsiPane;
  const VIEW_H = showRsiSubPane ? VIEW_H_WITH_RSI : VIEW_H_SINGLE;
  const RSI_H = showRsiSubPane ? 76 : 0;
  const PAD_B = showRsiSubPane ? RSI_H + 16 : 16;
  const PLOT_H = VIEW_H - PAD_T - PAD_B;
  const RSI_TOP = PAD_T + PLOT_H + 14;
  const RSI_PLOT_H = showRsiSubPane ? VIEW_H - RSI_TOP - 12 : 0;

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
    ? Math.max(initialCount + 8, visibleCandles.length)
    : Math.max(initialCount + 3, visibleCandles.length);
  const colW = PLOT_W / totalSlots;
  const indexToX = (idx: number) => PAD_L + (idx + 0.5) * colW;
  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map((f) => minPrice + f * (maxPrice - minPrice));

  const decisionX = indexToX(decisionIdx);
  const entryY = priceToY(entry);
  const tpY = priceToY(tp);
  const slY = priceToY(sl);

  // Precompute deterministic technical analytics from initial + visible candles
  const analytics = useMemo(() => {
    const preCandles = visibleCandles.slice(0, Math.max(1, Math.min(initialCount, visibleCandles.length)));
    const closes = visibleCandles.map((c) => c.close);

    // Moving Averages
    const ema9 = calcEma(closes, 4);
    const ema21 = calcEma(closes, 8);
    const ema20 = calcEma(closes, 5);
    const ema50 = calcEma(closes, 10);

    // Swing extremes from pre-decision window
    let lowIdx = 0;
    let highIdx = 0;
    for (let i = 1; i < preCandles.length; i++) {
      if (preCandles[i].low < preCandles[lowIdx].low) lowIdx = i;
      if (preCandles[i].high > preCandles[highIdx].high) highIdx = i;
    }

    const lowBar = preCandles[lowIdx] ?? preCandles[0];
    const highBar = preCandles[highIdx] ?? preCandles[0];
    const lastPreBar = preCandles[preCandles.length - 1] ?? preCandles[0];

    // Guided S/R Zones
    const supLow = lowBar.low;
    const supHigh = Math.min(lowBar.high, lowBar.low + (highBar.high - lowBar.low) * 0.22);
    const resHigh = highBar.high;
    const resLow = Math.max(highBar.low, highBar.high - (highBar.high - lowBar.low) * 0.22);

    // Guided Trendline pivots
    const isBuyBias = correctDirection === 'BUY';
    const tlStartIdx = isBuyBias ? lowIdx : highIdx;
    const tlEndIdx = Math.max(0, preCandles.length - 1);
    const tlStartPrice = isBuyBias ? lowBar.low : highBar.high;
    const tlEndPrice = isBuyBias
      ? Math.min(lastPreBar.low, entry)
      : Math.max(lastPreBar.high, entry);

    // Candlestick Pattern Cue index & label
    let cueIdx = preCandles.length - 1;
    let cueLabel = isBuyBias ? 'Bullish Rejection' : 'Bearish Rejection';
    for (let i = 1; i < preCandles.length; i++) {
      const prev = preCandles[i - 1];
      const cur = preCandles[i];
      if (isBuyBias && cur.close > cur.open && cur.close > prev.high && cur.close - cur.open > (cur.high - cur.low) * 0.52) {
        cueIdx = i;
        cueLabel = 'Bullish Engulfing';
      } else if (!isBuyBias && cur.close < cur.open && cur.close < prev.low && cur.open - cur.close > (cur.high - cur.low) * 0.52) {
        cueIdx = i;
        cueLabel = 'Bearish Engulfing';
      }
    }

    // Intermediate: EMA Cross Marker, Fib Levels, Relative Volume & RSI
    let crossIdx: number | null = null;
    for (let i = 2; i < ema9.length; i++) {
      const prevDiff = ema9[i - 1] - ema21[i - 1];
      const curDiff = ema9[i] - ema21[i];
      if ((prevDiff <= 0 && curDiff > 0) || (prevDiff >= 0 && curDiff < 0)) {
        crossIdx = i;
      }
    }

    const swingRange = Math.max(1e-6, highBar.high - lowBar.low);
    const fibLevels = [0.382, 0.5, 0.618, 0.786].map((ratio) => ({
      ratio,
      price: isBuyBias ? highBar.high - swingRange * ratio : lowBar.low + swingRange * ratio,
    }));

    const breakoutPrice = isBuyBias
      ? Math.max(...preCandles.slice(Math.max(0, preCandles.length - 4)).map((c) => c.high))
      : Math.min(...preCandles.slice(Math.max(0, preCandles.length - 4)).map((c) => c.low));

    const volumes = visibleCandles.map((c) => {
      const range = Math.max(1e-6, c.high - c.low);
      const body = Math.abs(c.close - c.open);
      return range * 0.65 + body * 0.9;
    });
    const maxVol = Math.max(1e-6, ...volumes);
    const rsiValues = calcRsiSeries(visibleCandles, 5);

    // RSI divergence anchor indices inside visible pre-candles
    const rsiStartIdx = Math.min(preCandles.length - 1, Math.max(1, isBuyBias ? lowIdx : highIdx));
    const rsiEndIdx = preCandles.length - 1;

    // Advanced SMC: Order Block box, FVG box, Liquidity Pool (BSL/SSL), BOS/CHoCH line
    const obIdx = isBuyBias ? lowIdx : highIdx;
    const obBar = preCandles[obIdx] ?? lowBar;

    // Locate genuine 3-candle FVG if present, else synthesize educational imbalance from largest displacement candle
    let fvgStartIdx = Math.max(0, Math.min(preCandles.length - 3, isBuyBias ? lowIdx + 1 : highIdx + 1));
    let fvgTop = isBuyBias ? entry + swingRange * 0.14 : entry + swingRange * 0.18;
    let fvgBottom = isBuyBias ? entry - swingRange * 0.04 : entry + swingRange * 0.02;
    for (let i = 2; i < preCandles.length; i++) {
      const c1 = preCandles[i - 2];
      const c3 = preCandles[i];
      if (isBuyBias && c3.low > c1.high) {
        fvgStartIdx = i - 2;
        fvgTop = c3.low;
        fvgBottom = c1.high;
      } else if (!isBuyBias && c3.high < c1.low) {
        fvgStartIdx = i - 2;
        fvgTop = c1.low;
        fvgBottom = c3.high;
      }
    }

    const liqIdx = isBuyBias ? lowIdx : highIdx;
    const liqPrice = isBuyBias ? lowBar.low : highBar.high;
    const bosAnchorIdx = Math.max(0, Math.min(preCandles.length - 2, isBuyBias ? lowIdx + 1 : highIdx + 1));
    const bosPrice = isBuyBias
      ? preCandles[Math.max(0, bosAnchorIdx)]?.high ?? entry
      : preCandles[Math.max(0, bosAnchorIdx)]?.low ?? entry;

    return {
      ema9,
      ema21,
      ema20,
      ema50,
      supLow,
      supHigh,
      resLow,
      resHigh,
      tlStartIdx,
      tlEndIdx,
      tlStartPrice,
      tlEndPrice,
      cueIdx,
      cueLabel,
      crossIdx,
      fibLevels,
      breakoutPrice,
      volumes,
      maxVol,
      rsiValues,
      rsiStartIdx,
      rsiEndIdx,
      obIdx,
      obBar,
      fvgStartIdx,
      fvgTop,
      fvgBottom,
      liqIdx,
      liqPrice,
      bosAnchorIdx,
      bosPrice,
      isBuyBias,
    };
  }, [visibleCandles, initialCount, correctDirection, entry]);

  const toPolyline = (vals: number[]) =>
    vals
      .map((v, i) => `${indexToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`)
      .join(' ');

  const rsiToY = (rsi: number) => {
    const ratio = (rsi - 10) / 80;
    return RSI_TOP + RSI_PLOT_H * (1 - Math.max(0, Math.min(1, ratio)));
  };

  const latestRsi = analytics.rsiValues[analytics.rsiValues.length - 1] ?? 50;

  return (
    <div
      style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}
      className="w-full max-h-[470px] rounded-2xl border border-[var(--vp-border)] bg-[var(--vp-canvas)] p-1 sm:p-1.5 shadow-[var(--vp-card-shadow)] flex flex-col overflow-hidden relative"
    >
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className={`w-full h-full select-none rounded-xl ${drawToolActive ? 'cursor-crosshair' : ''}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`${symbol} ${learningMode} Learning Chart`}
      >
        <rect x={0} y={0} width={VIEW_W} height={VIEW_H} fill={canvasBg} rx={10} />

        {/* Horizontal Gridlines & Right Price Axis */}
        {gridPrices.map((gp, i) => {
          const y = priceToY(gp);
          return (
            <g key={i}>
              <line x1={PAD_L} y1={y} x2={PAD_L + PLOT_W} y2={y} stroke={gridColor} strokeWidth={1} />
              <text
                x={PAD_L + PLOT_W + 7}
                y={y + 3.5}
                fill={axisTextColor}
                fontSize="10"
                fontWeight="600"
                className="font-mono-tabular"
              >
                {formatPrice(gp, decimals)}
              </text>
            </g>
          );
        })}

        {/* ================= BEGINNER MODE: Trendline & S/R Builder ================= */}
        {learningMode === 'Beginner' && (
          <g>
            {/* Support & Resistance Horizontal Zones */}
            {layers.showSRZones && (
              <g>
                {/* Support Zone */}
                <rect
                  x={PAD_L}
                  y={Math.min(priceToY(analytics.supHigh), priceToY(analytics.supLow))}
                  width={PLOT_W}
                  height={Math.max(10, Math.abs(priceToY(analytics.supLow) - priceToY(analytics.supHigh)))}
                  fill="rgba(16, 185, 129, 0.12)"
                  stroke="rgba(16, 185, 129, 0.45)"
                  strokeWidth={0.9}
                  strokeDasharray="4 3"
                />
                <rect
                  x={PAD_L + 4}
                  y={Math.min(priceToY(analytics.supHigh), priceToY(analytics.supLow)) + 2}
                  width={84}
                  height={15}
                  rx={4}
                  fill="rgba(16, 185, 129, 0.9)"
                />
                <text
                  x={PAD_L + 46}
                  y={Math.min(priceToY(analytics.supHigh), priceToY(analytics.supLow)) + 12.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="8.5"
                  fontWeight="800"
                >
                  SUPPORT ZONE
                </text>

                {/* Resistance Zone */}
                <rect
                  x={PAD_L}
                  y={Math.min(priceToY(analytics.resHigh), priceToY(analytics.resLow))}
                  width={PLOT_W}
                  height={Math.max(10, Math.abs(priceToY(analytics.resLow) - priceToY(analytics.resHigh)))}
                  fill="rgba(244, 63, 94, 0.11)"
                  stroke="rgba(244, 63, 94, 0.45)"
                  strokeWidth={0.9}
                  strokeDasharray="4 3"
                />
                <rect
                  x={PAD_L + 4}
                  y={Math.min(priceToY(analytics.resHigh), priceToY(analytics.resLow)) + 2}
                  width={98}
                  height={15}
                  rx={4}
                  fill="rgba(244, 63, 94, 0.9)"
                />
                <text
                  x={PAD_L + 53}
                  y={Math.min(priceToY(analytics.resHigh), priceToY(analytics.resLow)) + 12.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="8.5"
                  fontWeight="800"
                >
                  RESISTANCE ZONE
                </text>
              </g>
            )}

            {/* Moving Averages EMA 20 / EMA 50 */}
            {layers.showBeginnerMAs && analytics.ema20.length > 1 && (
              <g>
                <polyline
                  fill="none"
                  stroke={skyColor}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={toPolyline(analytics.ema20)}
                />
                <polyline
                  fill="none"
                  stroke={goldColor}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="5 3"
                  points={toPolyline(analytics.ema50)}
                />
              </g>
            )}

            {/* Guided Swing Trendline */}
            {layers.showGuidedTrendline && (
              <g>
                <line
                  x1={indexToX(analytics.tlStartIdx)}
                  y1={priceToY(analytics.tlStartPrice)}
                  x2={indexToX(Math.min(visibleCandles.length - 1, analytics.tlEndIdx + (decisionSubmitted ? 3 : 0)))}
                  y2={priceToY(
                    analytics.tlStartPrice +
                      ((analytics.tlEndPrice - analytics.tlStartPrice) /
                        Math.max(1, analytics.tlEndIdx - analytics.tlStartIdx)) *
                        (Math.min(visibleCandles.length - 1, analytics.tlEndIdx + (decisionSubmitted ? 3 : 0)) -
                          analytics.tlStartIdx)
                  )}
                  stroke={analytics.isBuyBias ? bullColor : bearColor}
                  strokeWidth={2.1}
                />
                <circle
                  cx={indexToX(analytics.tlStartIdx)}
                  cy={priceToY(analytics.tlStartPrice)}
                  r={4}
                  fill={analytics.isBuyBias ? bullColor : bearColor}
                  stroke={canvasBg}
                  strokeWidth={1.5}
                />
                <circle
                  cx={indexToX(analytics.tlEndIdx)}
                  cy={priceToY(analytics.tlEndPrice)}
                  r={4}
                  fill={analytics.isBuyBias ? bullColor : bearColor}
                  stroke={canvasBg}
                  strokeWidth={1.5}
                />
              </g>
            )}

            {/* User-Drawn Interactive Trendline */}
            {userTrendline &&
              visibleCandles[userTrendline.startIdx] &&
              visibleCandles[userTrendline.endIdx] && (() => {
                const c1 = visibleCandles[userTrendline.startIdx];
                const c2 = visibleCandles[userTrendline.endIdx];
                const x1 = indexToX(userTrendline.startIdx);
                const x2 = indexToX(userTrendline.endIdx);
                const y1 = priceToY(c1.close);
                const y2 = priceToY(c2.close);
                const isUp = c2.close >= c1.close;
                return (
                  <g>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#6366F1"
                      strokeWidth={2.6}
                      strokeLinecap="round"
                    />
                    <circle cx={x1} cy={y1} r={4.5} fill="#6366F1" stroke="#FFFFFF" strokeWidth={1.5} />
                    <circle cx={x2} cy={y2} r={4.5} fill="#6366F1" stroke="#FFFFFF" strokeWidth={1.5} />
                    <rect
                      x={(x1 + x2) / 2 - 52}
                      y={(y1 + y2) / 2 - 20}
                      width={104}
                      height={16}
                      rx={4}
                      fill="#6366F1"
                    />
                    <text
                      x={(x1 + x2) / 2}
                      y={(y1 + y2) / 2 - 9.5}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="8.5"
                      fontWeight="800"
                    >
                      {isUp ? 'MY UP-TRENDLINE' : 'MY DOWN-TRENDLINE'}
                    </text>
                  </g>
                );
              })()}
          </g>
        )}

        {/* ================= INTERMEDIATE MODE: Indicator & Breakout Lab ================= */}
        {learningMode === 'Intermediate' && (
          <g>
            {/* Fibonacci Retracement Levels */}
            {layers.showFibonacci && (
              <g>
                {/* Golden OTE Pocket Shade (0.618 - 0.786) */}
                {(() => {
                  const y618 = priceToY(analytics.fibLevels[2].price);
                  const y786 = priceToY(analytics.fibLevels[3].price);
                  return (
                    <rect
                      x={PAD_L}
                      y={Math.min(y618, y786)}
                      width={PLOT_W}
                      height={Math.max(4, Math.abs(y786 - y618))}
                      fill="rgba(245, 158, 11, 0.1)"
                    />
                  );
                })()}
                {analytics.fibLevels.map((fib) => {
                  const fy = priceToY(fib.price);
                  const isGolden = fib.ratio === 0.618;
                  return (
                    <g key={fib.ratio}>
                      <line
                        x1={PAD_L}
                        y1={fy}
                        x2={PAD_L + PLOT_W}
                        y2={fy}
                        stroke={isGolden ? goldColor : indigoColor}
                        strokeOpacity={isGolden ? 0.85 : 0.45}
                        strokeWidth={isGolden ? 1.3 : 1}
                        strokeDasharray="4 4"
                      />
                      <rect
                        x={PAD_L + 4}
                        y={fy - 7}
                        width={42}
                        height={13}
                        rx={3}
                        fill={isGolden ? 'rgba(245, 158, 11, 0.18)' : 'rgba(99, 102, 241, 0.12)'}
                      />
                      <text
                        x={PAD_L + 25}
                        y={fy + 2.5}
                        textAnchor="middle"
                        fill={isGolden ? '#B45309' : indigoColor}
                        fontSize="8"
                        fontWeight="800"
                        className="font-mono-tabular"
                      >
                        Fib {fib.ratio}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Volume Breakout Histogram & Trigger Level */}
            {layers.showVolumeBreakout && (
              <g>
                {visibleCandles.map((c, idx) => {
                  const vol = analytics.volumes[idx] ?? 0;
                  const barH = Math.max(4, (vol / analytics.maxVol) * 44);
                  const bx = indexToX(idx);
                  const bw = Math.max(5, Math.min(14, colW * 0.56));
                  const isBull = c.close >= c.open;
                  return (
                    <rect
                      key={`vol-${idx}`}
                      x={bx - bw / 2}
                      y={PAD_T + PLOT_H - barH}
                      width={bw}
                      height={barH}
                      rx={1.5}
                      fill={isBull ? 'rgba(8, 153, 129, 0.24)' : 'rgba(242, 54, 69, 0.22)'}
                    />
                  );
                })}
                <line
                  x1={PAD_L}
                  y1={priceToY(analytics.breakoutPrice)}
                  x2={PAD_L + PLOT_W}
                  y2={priceToY(analytics.breakoutPrice)}
                  stroke={skyColor}
                  strokeWidth={1.3}
                  strokeDasharray="6 3"
                />
                <rect
                  x={PAD_L + PLOT_W - 104}
                  y={priceToY(analytics.breakoutPrice) - 16}
                  width={100}
                  height={14}
                  rx={3.5}
                  fill={skyColor}
                />
                <text
                  x={PAD_L + PLOT_W - 54}
                  y={priceToY(analytics.breakoutPrice) - 6.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="8"
                  fontWeight="800"
                >
                  BREAKOUT TRIGGER
                </text>
              </g>
            )}

            {/* EMA 9 / EMA 21 Crossover */}
            {layers.showEmaCross && analytics.ema9.length > 1 && (
              <g>
                <polyline
                  fill="none"
                  stroke={bullColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={toPolyline(analytics.ema9)}
                />
                <polyline
                  fill="none"
                  stroke={indigoColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={toPolyline(analytics.ema21)}
                />
                {analytics.crossIdx !== null && visibleCandles[analytics.crossIdx] && (
                  <g>
                    <circle
                      cx={indexToX(analytics.crossIdx)}
                      cy={priceToY(analytics.ema9[analytics.crossIdx])}
                      r={5.5}
                      fill={goldColor}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                    <rect
                      x={indexToX(analytics.crossIdx) - 28}
                      y={priceToY(analytics.ema9[analytics.crossIdx]) - 22}
                      width={56}
                      height={14}
                      rx={3.5}
                      fill={badgeDark}
                    />
                    <text
                      x={indexToX(analytics.crossIdx)}
                      y={priceToY(analytics.ema9[analytics.crossIdx]) - 12}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="7.8"
                      fontWeight="800"
                    >
                      EMA CROSS
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        )}

        {/* ================= ADVANCED MODE: Institutional SMC / ICT Simulator ================= */}
        {learningMode === 'Advanced' && (
          <g>
            {/* Bullish / Bearish Order Block */}
            {layers.showOrderBlocks && (
              <g>
                <rect
                  x={indexToX(analytics.obIdx) - colW * 0.45}
                  y={priceToY(analytics.obBar.high)}
                  width={Math.max(80, PAD_L + PLOT_W - (indexToX(analytics.obIdx) - colW * 0.45))}
                  height={Math.max(12, priceToY(analytics.obBar.low) - priceToY(analytics.obBar.high))}
                  rx={3}
                  fill={analytics.isBuyBias ? 'rgba(8, 153, 129, 0.14)' : 'rgba(242, 54, 69, 0.13)'}
                  stroke={analytics.isBuyBias ? bullColor : bearColor}
                  strokeWidth={1}
                />
                <rect
                  x={indexToX(analytics.obIdx) - colW * 0.4}
                  y={priceToY(analytics.obBar.high) + 2}
                  width={76}
                  height={14}
                  rx={3}
                  fill={analytics.isBuyBias ? bullColor : bearColor}
                />
                <text
                  x={indexToX(analytics.obIdx) - colW * 0.4 + 38}
                  y={priceToY(analytics.obBar.high) + 11.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="8"
                  fontWeight="800"
                >
                  {analytics.isBuyBias ? '+OB DEMAND' : '-OB SUPPLY'}
                </text>
              </g>
            )}

            {/* Fair Value Gap (FVG) Imbalance */}
            {layers.showFvgZones && (
              <g>
                <rect
                  x={indexToX(analytics.fvgStartIdx)}
                  y={Math.min(priceToY(analytics.fvgTop), priceToY(analytics.fvgBottom))}
                  width={Math.max(70, PAD_L + PLOT_W - indexToX(analytics.fvgStartIdx))}
                  height={Math.max(10, Math.abs(priceToY(analytics.fvgBottom) - priceToY(analytics.fvgTop)))}
                  fill="rgba(2, 132, 199, 0.13)"
                  stroke={skyColor}
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
                <rect
                  x={PAD_L + PLOT_W - 72}
                  y={Math.min(priceToY(analytics.fvgTop), priceToY(analytics.fvgBottom)) + 2}
                  width={68}
                  height={14}
                  rx={3}
                  fill={skyColor}
                />
                <text
                  x={PAD_L + PLOT_W - 38}
                  y={Math.min(priceToY(analytics.fvgTop), priceToY(analytics.fvgBottom)) + 11.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="8"
                  fontWeight="800"
                >
                  FVG ZONE
                </text>
              </g>
            )}

            {/* Liquidity Sweeps (BSL / SSL) */}
            {layers.showLiquiditySweeps && (
              <g>
                <line
                  x1={Math.max(PAD_L, indexToX(analytics.liqIdx) - colW * 1.5)}
                  y1={priceToY(analytics.liqPrice)}
                  x2={PAD_L + PLOT_W}
                  y2={priceToY(analytics.liqPrice)}
                  stroke={goldColor}
                  strokeWidth={1.35}
                  strokeDasharray="5 3"
                />
                <circle
                  cx={indexToX(analytics.liqIdx)}
                  cy={priceToY(analytics.liqPrice)}
                  r={5}
                  fill="rgba(245, 158, 11, 0.25)"
                  stroke={goldColor}
                  strokeWidth={1.5}
                />
                <rect
                  x={indexToX(analytics.liqIdx) - 34}
                  y={
                    analytics.isBuyBias
                      ? Math.min(PAD_T + PLOT_H - 16, priceToY(analytics.liqPrice) + 5)
                      : Math.max(PAD_T + 2, priceToY(analytics.liqPrice) - 19)
                  }
                  width={68}
                  height={14}
                  rx={3.5}
                  fill={goldColor}
                />
                <text
                  x={indexToX(analytics.liqIdx)}
                  y={
                    analytics.isBuyBias
                      ? Math.min(PAD_T + PLOT_H - 16, priceToY(analytics.liqPrice) + 5) + 10
                      : Math.max(PAD_T + 2, priceToY(analytics.liqPrice) - 19) + 10
                  }
                  textAnchor="middle"
                  fill="#0B0E14"
                  fontSize="8"
                  fontWeight="800"
                >
                  {analytics.isBuyBias ? 'SSL SWEEP $$$' : 'BSL SWEEP $$$'}
                </text>
              </g>
            )}

            {/* BOS / CHoCH Structure Line */}
            {layers.showBosChoch && (
              <g>
                <line
                  x1={indexToX(analytics.bosAnchorIdx)}
                  y1={priceToY(analytics.bosPrice)}
                  x2={decisionX + colW * 0.4}
                  y2={priceToY(analytics.bosPrice)}
                  stroke={indigoColor}
                  strokeWidth={1.5}
                />
                <rect
                  x={(indexToX(analytics.bosAnchorIdx) + decisionX) / 2 - 28}
                  y={priceToY(analytics.bosPrice) - 16}
                  width={56}
                  height={14}
                  rx={3.5}
                  fill={indigoColor}
                />
                <text
                  x={(indexToX(analytics.bosAnchorIdx) + decisionX) / 2}
                  y={priceToY(analytics.bosPrice) - 6.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="8"
                  fontWeight="800"
                >
                  {correctPattern === 'BOS' ? 'BOS' : 'CHoCH'}
                </text>
              </g>
            )}
          </g>
        )}

        {/* Vertical Decision Cutoff Line */}
        <line
          x1={decisionX + colW * 0.52}
          y1={PAD_T}
          x2={decisionX + colW * 0.52}
          y2={PAD_T + PLOT_H}
          stroke={goldColor}
          strokeWidth={1.3}
          strokeDasharray="4 4"
        />

        {!decisionSubmitted && (
          <g>
            <rect
              x={decisionX + colW * 0.62}
              y={PAD_T + 4}
              width={106}
              height={18}
              rx={5}
              fill="rgba(245, 158, 11, 0.14)"
              stroke={goldColor}
              strokeWidth={0.9}
            />
            <text
              x={decisionX + colW * 0.62 + 53}
              y={PAD_T + 16}
              textAnchor="middle"
              fill={goldColor}
              fontSize="8.8"
              fontWeight="800"
            >
              FUTURE HIDDEN
            </text>
          </g>
        )}

        {/* Entry / TP / SL Horizontal Lines ONLY after decision submitted */}
        {decisionSubmitted && (
          <g>
            <line
              x1={decisionX + colW * 0.52}
              y1={tpY}
              x2={PAD_L + PLOT_W}
              y2={tpY}
              stroke={bullColor}
              strokeWidth={1.45}
              strokeDasharray="5 3"
            />
            <rect x={PAD_L + PLOT_W + 3} y={tpY - 8.5} width={68} height={17} rx={4} fill={bullColor} />
            <text
              x={PAD_L + PLOT_W + 37}
              y={tpY + 3.5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9"
              fontWeight="800"
              className="font-mono-tabular"
            >
              TP {formatPrice(tp, decimals)}
            </text>

            <line
              x1={decisionX + colW * 0.52}
              y1={entryY}
              x2={PAD_L + PLOT_W}
              y2={entryY}
              stroke="#B45309"
              strokeWidth={1.25}
              strokeDasharray="3 2"
            />
            <rect
              x={PAD_L + PLOT_W + 3}
              y={entryY - 8.5}
              width={68}
              height={17}
              rx={4}
              fill={isDark ? '#1E2433' : '#FEF3C7'}
              stroke="#F59E0B"
              strokeWidth={0.9}
            />
            <text
              x={PAD_L + PLOT_W + 37}
              y={entryY + 3.5}
              textAnchor="middle"
              fill={isDark ? '#F59E0B' : '#92400E'}
              fontSize="8.8"
              fontWeight="800"
              className="font-mono-tabular"
            >
              {chosenDirection ?? 'IN'} {formatPrice(entry, decimals)}
            </text>

            <line
              x1={decisionX + colW * 0.52}
              y1={slY}
              x2={PAD_L + PLOT_W}
              y2={slY}
              stroke={bearColor}
              strokeWidth={1.45}
              strokeDasharray="5 3"
            />
            <rect x={PAD_L + PLOT_W + 3} y={slY - 8.5} width={68} height={17} rx={4} fill={bearColor} />
            <text
              x={PAD_L + PLOT_W + 37}
              y={slY + 3.5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9"
              fontWeight="800"
              className="font-mono-tabular"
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
          const bodyW = Math.max(9, Math.min(22, colW * 0.62));
          const isLatestReplayed =
            decisionSubmitted && idx >= initialCount && idx === visibleCandles.length - 1;
          const isDecisionCandle = idx === decisionIdx;
          const isPendingTrendAnchor = pendingTrendStartIdx === idx;
          const isHovered = drawToolActive && hoverIdx === idx;

          return (
            <g
              key={`${c.timeLabel}-${idx}`}
              onMouseEnter={() => drawToolActive && setHoverIdx(idx)}
              onMouseLeave={() => drawToolActive && setHoverIdx(null)}
              onClick={() => drawToolActive && onCandleClick?.(idx)}
              className={drawToolActive ? 'cursor-crosshair' : ''}
            >
              {/* Invisible wide touch hit-box when Trendline Builder tool is active */}
              {drawToolActive && (
                <rect
                  x={cx - colW / 2}
                  y={PAD_T}
                  width={colW}
                  height={PLOT_H}
                  fill={isHovered ? 'rgba(99, 102, 241, 0.08)' : 'transparent'}
                />
              )}

              <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.85} />
              <rect
                x={cx - bodyW / 2}
                y={bodyTop}
                width={bodyW}
                height={bodyH}
                fill={color}
                stroke={
                  isPendingTrendAnchor
                    ? indigoColor
                    : isLatestReplayed
                      ? goldColor
                      : isDecisionCandle
                        ? isDark
                          ? '#F8FAFC'
                          : '#0F172A'
                        : color
                }
                strokeWidth={isPendingTrendAnchor ? 2.2 : isLatestReplayed ? 1.8 : isDecisionCandle ? 1.4 : 0.6}
                rx={1.5}
              />

              {isPendingTrendAnchor && (
                <circle
                  cx={cx}
                  cy={priceToY(c.close)}
                  r={6}
                  fill="none"
                  stroke={indigoColor}
                  strokeWidth={2}
                />
              )}

              {/* Beginner Candlestick Pattern Callout */}
              {learningMode === 'Beginner' && layers.showCandleCues && idx === analytics.cueIdx && (
                <g>
                  <rect
                    x={cx - bodyW / 2 - 4}
                    y={yHigh - 4}
                    width={bodyW + 8}
                    height={Math.max(12, yLow - yHigh + 8)}
                    rx={4}
                    fill="none"
                    stroke={skyColor}
                    strokeWidth={1.2}
                    strokeDasharray="3 2"
                  />
                  <rect x={cx - 46} y={Math.min(PAD_T + PLOT_H - 18, yLow + 6)} width={92} height={15} rx={3.5} fill={skyColor} />
                  <text
                    x={cx}
                    y={Math.min(PAD_T + PLOT_H - 18, yLow + 6) + 10.5}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="8"
                    fontWeight="800"
                  >
                    {analytics.cueLabel}
                  </text>
                </g>
              )}

              {(idx === 0 || idx === decisionIdx || idx === visibleCandles.length - 1 || idx % 4 === 0) && (
                <text
                  x={cx}
                  y={(showRsiSubPane ? RSI_TOP - 6 : VIEW_H - 6)}
                  textAnchor="middle"
                  fill={axisTextColor}
                  fontSize="9"
                  fontWeight="600"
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
          const badgeY = Math.max(PAD_T + 10, yHigh - 15);
          return (
            <g>
              <rect
                x={decisionX - 31}
                y={badgeY - 8}
                width={62}
                height={16}
                rx={4}
                fill={decisionSubmitted ? badgeDark : goldColor}
              />
              <text
                x={decisionX}
                y={badgeY + 3}
                textAnchor="middle"
                fill={decisionSubmitted ? '#FFFFFF' : '#0B0E14'}
                fontSize="8.5"
                fontWeight="800"
              >
                {decisionSubmitted ? 'ENTRY' : 'DECIDE ?'}
              </text>
            </g>
          );
        })()}

        {/* Top-Left Mode / Indicator Live Legend */}
        <g>
          {learningMode === 'Beginner' && layers.showBeginnerMAs && (
            <text x={PAD_L + 6} y={16} fill={axisTextColor} fontSize="9.5" fontWeight="700" className="font-mono-tabular">
              <tspan fill={skyColor}>EMA20</tspan> · <tspan fill={goldColor}>EMA50</tspan> · Tap candles to snap Trendline
            </text>
          )}
          {learningMode === 'Intermediate' && (
            <text x={PAD_L + 6} y={16} fill={axisTextColor} fontSize="9.5" fontWeight="700" className="font-mono-tabular">
              <tspan fill={bullColor}>EMA9</tspan> / <tspan fill={indigoColor}>EMA21</tspan> · <tspan fill="#B45309">Fib 0.618 OTE</tspan> · <tspan fill={skyColor}>Breakout Vol</tspan>
            </text>
          )}
          {learningMode === 'Advanced' && (
            <text x={PAD_L + 6} y={16} fill={axisTextColor} fontSize="9.5" fontWeight="700" className="font-mono-tabular">
              <tspan fill={bullColor}>OB</tspan> · <tspan fill={skyColor}>FVG</tspan> · <tspan fill={goldColor}>Liquidity Sweep</tspan> · <tspan fill={indigoColor}>BOS/CHoCH</tspan>
            </text>
          )}
        </g>

        {/* Outcome Top-Right Status Badge */}
        {outcomeStatus !== 'idle' && (
          <g>
            <rect
              x={PAD_L + PLOT_W - (outcomeStatus === 'replaying' ? 102 : 78)}
              y={5}
              width={outcomeStatus === 'replaying' ? 100 : 76}
              height={18}
              rx={4}
              fill={
                outcomeStatus === 'tp'
                  ? bullColor
                  : outcomeStatus === 'sl'
                    ? bearColor
                    : badgeDark
              }
            />
            <text
              x={PAD_L + PLOT_W - (outcomeStatus === 'replaying' ? 52 : 40)}
              y={17}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="8.8"
              fontWeight="800"
            >
              {outcomeStatus === 'replaying'
                ? 'REPLAYING...'
                : outcomeStatus === 'tp'
                  ? '✓ TP HIT'
                  : '✕ SL HIT'}
            </text>
          </g>
        )}

        {/* ================= INTERMEDIATE RSI(14) OSCILLATOR SUB-PANE ================= */}
        {showRsiSubPane && (
          <g>
            <line x1={PAD_L} y1={RSI_TOP - 2} x2={PAD_L + PLOT_W} y2={RSI_TOP - 2} stroke={dividerColor} strokeWidth={1.2} />
            <rect
              x={PAD_L}
              y={rsiToY(70)}
              width={PLOT_W}
              height={Math.max(6, rsiToY(30) - rsiToY(70))}
              fill="rgba(124, 58, 237, 0.06)"
            />
            <line x1={PAD_L} y1={rsiToY(70)} x2={PAD_L + PLOT_W} y2={rsiToY(70)} stroke={bearColor} strokeOpacity={0.45} strokeWidth={0.9} strokeDasharray="3 3" />
            <line x1={PAD_L} y1={rsiToY(30)} x2={PAD_L + PLOT_W} y2={rsiToY(30)} stroke={bullColor} strokeOpacity={0.45} strokeWidth={0.9} strokeDasharray="3 3" />

            <text x={PAD_L + PLOT_W + 7} y={rsiToY(70) + 3} fill={bearColor} fontSize="8.5" fontWeight="700" className="font-mono-tabular">
              70 OB
            </text>
            <text x={PAD_L + PLOT_W + 7} y={rsiToY(30) + 3} fill={bullColor} fontSize="8.5" fontWeight="700" className="font-mono-tabular">
              30 OS
            </text>

            {/* RSI Curve */}
            {analytics.rsiValues.length > 1 && (
              <polyline
                fill="none"
                stroke="#7C3AED"
                strokeWidth={1.9}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={analytics.rsiValues
                  .map((val, i) => `${indexToX(i).toFixed(1)},${rsiToY(val).toFixed(1)}`)
                  .join(' ')}
              />
            )}

            {/* Divergence Slope Line */}
            {analytics.rsiEndIdx > analytics.rsiStartIdx && (
              <g>
                <line
                  x1={indexToX(analytics.rsiStartIdx)}
                  y1={rsiToY(analytics.rsiValues[analytics.rsiStartIdx] ?? 50)}
                  x2={indexToX(analytics.rsiEndIdx)}
                  y2={rsiToY(analytics.rsiValues[analytics.rsiEndIdx] ?? 50)}
                  stroke={analytics.isBuyBias ? bullColor : bearColor}
                  strokeWidth={1.6}
                  strokeDasharray="3 2"
                />
                <circle
                  cx={indexToX(analytics.rsiEndIdx)}
                  cy={rsiToY(analytics.rsiValues[analytics.rsiEndIdx] ?? 50)}
                  r={3.5}
                  fill={analytics.isBuyBias ? bullColor : bearColor}
                />
              </g>
            )}

            <text x={PAD_L + 4} y={RSI_TOP + 11} fill="#7C3AED" fontSize="8.8" fontWeight="800" className="font-mono-tabular">
              RSI(14) {latestRsi.toFixed(1)} · {analytics.isBuyBias ? 'Bullish Momentum / Divergence' : 'Bearish Exhaustion'}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};
