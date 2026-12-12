import type { CandlestickData, UTCTimestamp } from 'lightweight-charts';

export interface TerminalCandle extends CandlestickData<UTCTimestamp> {
  volume?: number;
}

export interface ZoneRange {
  type: 'Bullish' | 'Bearish';
  low: number;
  high: number;
  mitigated: boolean;
}

export interface OmyeEngineState {
  price: number;
  signal: 'STRONG BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG SELL';
  rsi1m: number;
  momentumPct: number;
  bullPressurePct: number;
  entry: number;
  tp: number;
  sl: number;
  streamStatus: 'LIVE 1m WS' | 'SYNCING';
}

export interface DetectedPatternInfo {
  name: string;
  bias: 'Bullish' | 'Bearish' | 'Breakout';
}

export interface CandlestickPatternInfo {
  name: 'Bullish Engulfing' | 'Bearish Engulfing' | 'Bullish Pin Bar' | 'Bearish Pin Bar';
  shortTag: string;
  bias: 'Bullish' | 'Bearish';
  time: UTCTimestamp;
  price: number;
  position: 'above' | 'below';
}

export interface DiagonalTrendline {
  kind: 'support' | 'resistance';
  points: Array<{ time: UTCTimestamp; price: number }>;
  color: string;
}

export interface LiquiditySweepItem {
  time: UTCTimestamp;
  wickPrice: number;
  sweptLevel: number;
  direction: 'bull' | 'bear';
  label: string;
  color: string;
}

export interface SmcAnalysisState {
  trend: 1 | -1;
  lastEvent: string;
  lastHighLabel: string;
  lastLowLabel: string;
  lastHighPrice: number | null;
  lastLowPrice: number | null;
  supportPrice: number | null;
  resistancePrice: number | null;
  pattern: DetectedPatternInfo | null;
  candlestickPattern: CandlestickPatternInfo | null;
  latestLiquiditySweep: LiquiditySweepItem | null;
  orderBlock: ZoneRange | null;
  fvg: ZoneRange | null;
  bosCount: number;
  chochCount: number;
  entry: number;
  tp: number;
  sl: number;
}

export interface SwingMarkerItem {
  time: UTCTimestamp;
  price: number;
  position: 'above' | 'below';
  label: 'HH' | 'HL' | 'LH' | 'LL';
  color: string;
}

export interface StructureBreakSegment {
  t1: UTCTimestamp;
  t2: UTCTimestamp;
  price: number;
  kind: 'BOS' | 'CHoCH';
  direction: 'bull' | 'bear';
  color: string;
}

export interface SupportResistanceLevel {
  label: 'S1' | 'S2' | 'R1' | 'R2';
  kind: 'support' | 'resistance';
  price: number;
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  touches: number;
  color: string;
}

export interface PatternGeometry {
  info: DetectedPatternInfo;
  lines: Array<{
    points: Array<{ time: UTCTimestamp; price: number }>;
    color: string;
    dashed?: boolean;
    width?: number;
  }>;
  badgePoint: { time: UTCTimestamp; price: number; position: 'above' | 'below' };
}

export interface OrderBlockOverlay {
  type: 'Bullish' | 'Bearish';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  low: number;
  high: number;
  mitigated: boolean;
}

export interface FvgOverlay {
  type: 'Bullish' | 'Bearish';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  low: number;
  high: number;
  mitigated: boolean;
}

export interface AutoChannelGeometry {
  kind: 'ascending' | 'descending' | 'horizontal';
  label: string;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  upperPoints: Array<{ time: UTCTimestamp; price: number }>;
  lowerPoints: Array<{ time: UTCTimestamp; price: number }>;
  midPoints: Array<{ time: UTCTimestamp; price: number }>;
  color: string;
}

export interface ChartStructureOverlayData {
  timeframe?: string;
  smc: SmcAnalysisState;
  swings: SwingMarkerItem[];
  breaks: StructureBreakSegment[];
  srLevels: SupportResistanceLevel[];
  diagonalTrendlines: DiagonalTrendline[];
  channels: AutoChannelGeometry[];
  liquiditySweeps: LiquiditySweepItem[];
  candlestickPattern: CandlestickPatternInfo | null;
  pattern: PatternGeometry | null;
  orderBlocks: OrderBlockOverlay[];
  fvgs: FvgOverlay[];
}

export interface VolumeProfileBucket {
  low: number;
  high: number;
  bullVol: number;
  bearVol: number;
  totalVol: number;
  isPoc: boolean;
}

export function sanitizeCandles(raw: TerminalCandle[], intervalSec?: number): TerminalCandle[] {
  const byTime = new Map<number, TerminalCandle>();
  for (const c of raw) {
    if (
      !Number.isFinite(c.time) ||
      c.time <= 0 ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close) ||
      c.open <= 0 ||
      c.high <= 0 ||
      c.low <= 0 ||
      c.close <= 0
    ) {
      continue;
    }
    const rawT = Number(c.time);
    const alignedT =
      intervalSec && intervalSec > 0 ? Math.floor(rawT / intervalSec) * intervalSec : rawT;
    const clampedHigh = Math.max(c.high, c.open, c.close);
    const clampedLow = Math.min(c.low, c.open, c.close);
    const existing = byTime.get(alignedT);

    if (!existing) {
      byTime.set(alignedT, {
        time: alignedT as UTCTimestamp,
        open: c.open,
        high: clampedHigh,
        low: clampedLow,
        close: c.close,
        ...(typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume >= 0
          ? { volume: c.volume }
          : {}),
      });
    } else {
      existing.high = Math.max(existing.high, clampedHigh);
      existing.low = Math.min(existing.low, clampedLow);
      existing.close = c.close;
      if (typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume >= 0) {
        existing.volume = (existing.volume ?? 0) + c.volume;
      }
    }
  }

  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  const gapStepLimit = intervalSec && intervalSec > 0 ? intervalSec * 2 : Number.POSITIVE_INFINITY;
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const diff = Math.abs(curr.open - prev.close);
    if (
      curr.open !== prev.close &&
      curr.time - prev.time <= gapStepLimit &&
      diff <= curr.close * 0.0025
    ) {
      curr.open = prev.close;
      curr.high = Math.max(curr.high, curr.open, curr.close);
      curr.low = Math.min(curr.low, curr.open, curr.close);
    }
  }
  return sorted;
}

/**
 * TradingView-calibrated EMA seeded with SMA over the first `period` bars
 * (or progressive SMA warmup if fewer than `period` bars are loaded).
 */
export function calcEmaSeries(
  candles: TerminalCandle[],
  period: number
): Array<{ time: UTCTimestamp; value: number }> {
  const n = candles.length;
  if (n === 0) return [];
  const k = 2 / (period + 1);
  const out: Array<{ time: UTCTimestamp; value: number }> = [];

  if (n < period) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      sum += candles[i].close;
      out.push({ time: candles[i].time, value: sum / (i + 1) });
    }
    return out;
  }

  let smaSum = 0;
  for (let i = 0; i < period; i += 1) {
    smaSum += candles[i].close;
  }
  let ema = smaSum / period;
  out.push({ time: candles[period - 1].time, value: ema });

  for (let i = period; i < n; i += 1) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time, value: ema });
  }
  return out;
}

/**
 * O(N) Sliding-Window Bollinger Bands (SMA20 +/- 2*stdev)
 */
export function calcBollingerSeries(candles: TerminalCandle[], period = 20, mult = 2) {
  const upper: Array<{ time: UTCTimestamp; value: number }> = [];
  const basis: Array<{ time: UTCTimestamp; value: number }> = [];
  const lower: Array<{ time: UTCTimestamp; value: number }> = [];
  if (candles.length === 0) return { upper, basis, lower };

  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < candles.length; i += 1) {
    const val = candles[i].close;
    sum += val;
    sumSq += val * val;
    if (i >= period) {
      const drop = candles[i - period].close;
      sum -= drop;
      sumSq -= drop * drop;
    }
    if (i >= period - 1) {
      const mean = sum / period;
      const variance = Math.max(0, sumSq / period - mean * mean);
      const std = Math.sqrt(variance);
      basis.push({ time: candles[i].time, value: mean });
      upper.push({ time: candles[i].time, value: mean + mult * std });
      lower.push({ time: candles[i].time, value: mean - mult * std });
    }
  }
  return { upper, basis, lower };
}

/**
 * Wilder's Smoothed RSI(14)
 */
export function calcRsiSeries(
  candles: TerminalCandle[],
  period = 14
): Array<{ time: UTCTimestamp; value: number }> {
  if (candles.length <= period) return [];
  const out: Array<{ time: UTCTimestamp; value: number }> = [];
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i < candles.length; i += 1) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
      if (i === period) {
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
        out.push({ time: candles[i].time, value: rsi });
      }
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
      out.push({ time: candles[i].time, value: rsi });
    }
  }
  return out;
}

export function computeVisibleVolumeProfile(
  visibleCandles: TerminalCandle[],
  bucketCount = 24
): {
  buckets: VolumeProfileBucket[];
  maxVol: number;
  pocPrice: number | null;
  vahPrice: number | null;
  valPrice: number | null;
} {
  if (visibleCandles.length === 0) {
    return { buckets: [], maxVol: 0, pocPrice: null, vahPrice: null, valPrice: null };
  }
  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const c of visibleCandles) {
    if (c.low < minLow) minLow = c.low;
    if (c.high > maxHigh) maxHigh = c.high;
  }
  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || maxHigh <= minLow) {
    return { buckets: [], maxVol: 0, pocPrice: null, vahPrice: null, valPrice: null };
  }

  const step = (maxHigh - minLow) / bucketCount;
  const buckets: VolumeProfileBucket[] = Array.from({ length: bucketCount }, (_, idx) => ({
    low: minLow + idx * step,
    high: minLow + (idx + 1) * step,
    bullVol: 0,
    bearVol: 0,
    totalVol: 0,
    isPoc: false,
  }));

  // Estimate consistent volume scale so live tick bars without feed volume align cleanly with historical bars
  const volPerRangeSamples: number[] = [];
  for (const c of visibleCandles) {
    if (c.volume && c.volume > 0) {
      const r = Math.max(step * 0.25, c.high - c.low);
      volPerRangeSamples.push(c.volume / r);
    }
  }
  volPerRangeSamples.sort((a, b) => a - b);
  const medianVolDensity =
    volPerRangeSamples.length > 0
      ? volPerRangeSamples[Math.floor(volPerRangeSamples.length / 2)]
      : 100;

  let totalProfileVol = 0;
  for (const c of visibleCandles) {
    const candleRange = Math.max(step * 0.25, c.high - c.low);
    const bodyLow = Math.min(c.open, c.close);
    const bodyHigh = Math.max(c.open, c.close);
    const rawVol =
      c.volume && c.volume > 0
        ? c.volume
        : Math.max(1, candleRange * medianVolDensity);
    const isBull = c.close >= c.open;

    const fullStart = Math.max(0, Math.min(bucketCount - 1, Math.floor((c.low - minLow) / step)));
    const fullEnd = Math.max(fullStart, Math.min(bucketCount - 1, Math.floor((c.high - minLow) / step)));
    const bodyStart = Math.max(fullStart, Math.min(fullEnd, Math.floor((bodyLow - minLow) / step)));
    const bodyEnd = Math.max(bodyStart, Math.min(fullEnd, Math.floor((bodyHigh - minLow) / step)));

    const fullSpan = fullEnd - fullStart + 1;
    const bodySpan = bodyEnd - bodyStart + 1;
    const wickVolPerBucket = (rawVol * 0.35) / fullSpan;
    const bodyVolPerBucket = (rawVol * 0.65) / bodySpan;

    for (let b = fullStart; b <= fullEnd; b += 1) {
      const addVol = wickVolPerBucket + (b >= bodyStart && b <= bodyEnd ? bodyVolPerBucket : 0);
      if (isBull) buckets[b].bullVol += addVol;
      else buckets[b].bearVol += addVol;
      buckets[b].totalVol += addVol;
      totalProfileVol += addVol;
    }
  }

  let maxVol = 0;
  let pocIdx = 0;
  buckets.forEach((b, idx) => {
    if (b.totalVol > maxVol) {
      maxVol = b.totalVol;
      pocIdx = idx;
    }
  });
  if (buckets[pocIdx]) buckets[pocIdx].isPoc = true;
  const pocPrice = buckets[pocIdx] ? (buckets[pocIdx].low + buckets[pocIdx].high) / 2 : null;

  // Compute 70% Value Area High / Low around POC
  let vaLowIdx = pocIdx;
  let vaHighIdx = pocIdx;
  let accumVol = buckets[pocIdx]?.totalVol ?? 0;
  const targetVol = totalProfileVol * 0.7;
  while (accumVol < targetVol && (vaLowIdx > 0 || vaHighIdx < bucketCount - 1)) {
    const downVol = vaLowIdx > 0 ? buckets[vaLowIdx - 1].totalVol : -1;
    const upVol = vaHighIdx < bucketCount - 1 ? buckets[vaHighIdx + 1].totalVol : -1;
    if (upVol >= downVol && vaHighIdx < bucketCount - 1) {
      vaHighIdx += 1;
      accumVol += buckets[vaHighIdx].totalVol;
    } else if (vaLowIdx > 0) {
      vaLowIdx -= 1;
      accumVol += buckets[vaLowIdx].totalVol;
    } else {
      break;
    }
  }

  return {
    buckets,
    maxVol,
    pocPrice,
    vahPrice: buckets[vaHighIdx]?.high ?? null,
    valPrice: buckets[vaLowIdx]?.low ?? null,
  };
}

export function computeOmyeSnapshot(
  candles: TerminalCandle[],
  streamStatus: 'LIVE 1m WS' | 'SYNCING'
): OmyeEngineState | null {
  if (candles.length < 16) return null;
  const recent = candles.slice(-30);
  const closes = recent.map((c) => c.close);
  const last = recent[recent.length - 1];
  const prevClose = recent[Math.max(0, recent.length - 6)].close;

  const calcLastEma = (vals: number[], period: number) => {
    const k = 2 / (period + 1);
    let ema = vals[0];
    for (let i = 1; i < vals.length; i += 1) {
      ema = vals[i] * k + ema * (1 - k);
    }
    return ema;
  };
  const ema9 = calcLastEma(closes, 9);
  const ema21 = calcLastEma(closes, 21);

  let gains = 0;
  let losses = 0;
  const rsiSlice = recent.slice(-15);
  for (let i = 1; i < rsiSlice.length; i += 1) {
    const diff = rsiSlice[i].close - rsiSlice[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / 14;
  const avgLoss = losses / 14;
  const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  const rsi1m = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);

  const pressureSlice = recent.slice(-10);
  let bullBody = 0;
  let totalBody = 0;
  for (const c of pressureSlice) {
    const body = Math.max(Math.abs(c.close - c.open), (c.high - c.low) * 0.25);
    totalBody += body;
    if (c.close >= c.open) bullBody += body;
  }
  const bullPressurePct = totalBody > 0 ? Math.round((bullBody / totalBody) * 100) : 50;
  const momentumPct = prevClose > 0 ? ((last.close - prevClose) / prevClose) * 100 : 0;

  let score = 0;
  if (ema9 > ema21) score += 1;
  else score -= 1;
  if (last.close > ema9) score += 1;
  else score -= 1;
  if (rsi1m > 55) score += 1;
  else if (rsi1m < 45) score -= 1;
  if (bullPressurePct >= 58) score += 1;
  else if (bullPressurePct <= 42) score -= 1;

  const signal: OmyeEngineState['signal'] =
    score >= 3
      ? 'STRONG BUY'
      : score >= 1
        ? 'BUY'
        : score <= -3
          ? 'STRONG SELL'
          : score <= -1
            ? 'SELL'
            : 'NEUTRAL';

  const atrBars = recent.slice(-14);
  const avgRange =
    atrBars.reduce((acc, c) => acc + Math.max(c.high - c.low, last.close * 0.0004), 0) /
    atrBars.length;
  const risk = Math.max(last.close * 0.0012, avgRange * 1.4);
  const isBear = score < 0;
  const entry = last.close;
  const sl = isBear ? entry + risk : Math.max(0.0001, entry - risk);
  const tp = isBear ? Math.max(0.0001, entry - risk * 2) : entry + risk * 2;

  return {
    price: last.close,
    signal,
    rsi1m,
    momentumPct,
    bullPressurePct,
    entry,
    tp,
    sl,
    streamStatus,
  };
}

interface PivotPoint {
  idx: number;
  time: UTCTimestamp;
  price: number;
}

interface TimeframeProfile {
  pivotLen: number;
  lookback: number;
  srWindow: number;
  obLookback: number;
  fvgLookback: number;
  channelWindow: number;
  atrTolMult: number;
  pctTolFloor: number;
}

function getTimeframeAnalysisProfile(timeframe = '15m'): TimeframeProfile {
  const tf = timeframe.toLowerCase();
  if (tf === '1m') {
    return { pivotLen: 3, lookback: 260, srWindow: 70, obLookback: 60, fvgLookback: 45, channelWindow: 48, atrTolMult: 0.55, pctTolFloor: 0.0014 };
  }
  if (tf === '5m') {
    return { pivotLen: 3, lookback: 320, srWindow: 85, obLookback: 70, fvgLookback: 50, channelWindow: 56, atrTolMult: 0.6, pctTolFloor: 0.0018 };
  }
  if (tf === '15m' || tf === '30m') {
    return { pivotLen: 4, lookback: 400, srWindow: 95, obLookback: 80, fvgLookback: 55, channelWindow: 64, atrTolMult: 0.65, pctTolFloor: 0.0024 };
  }
  if (tf === '1h' || tf === '4h') {
    return { pivotLen: 5, lookback: 450, srWindow: 110, obLookback: 95, fvgLookback: 65, channelWindow: 72, atrTolMult: 0.72, pctTolFloor: 0.0032 };
  }
  return { pivotLen: 6, lookback: 500, srWindow: 130, obLookback: 110, fvgLookback: 75, channelWindow: 80, atrTolMult: 0.85, pctTolFloor: 0.0045 };
}

/**
 * Computes institutional Market Structure (HH/HL/LH/LL, BOS/CHoCH),
 * cluster-based Support/Resistance, Parallel Channels, Trendlines,
 * Order Blocks, FVG, Liquidity Sweeps, and Chart Patterns
 * purely from actual OHLC candle data and calibrated by timeframe.
 */
export function analyzeChartStructure(
  rawCandles: TerminalCandle[],
  timeframe = '15m'
): ChartStructureOverlayData | null {
  if (rawCandles.length < 14) return null;

  const tfProfile = getTimeframeAnalysisProfile(timeframe);
  const candles =
    rawCandles.length > tfProfile.lookback ? rawCandles.slice(-tfProfile.lookback) : rawCandles;
  const latestIdx = candles.length - 1;
  const latestBar = candles[latestIdx];
  const lastClose = latestBar.close;

  const atrSample = candles.slice(-Math.min(20, candles.length));
  const atr =
    atrSample.reduce((sum, bar) => sum + Math.max(bar.high - bar.low, lastClose * 0.00025), 0) /
    Math.max(1, atrSample.length);

  const pivotLen = candles.length < 36 ? Math.min(3, tfProfile.pivotLen) : tfProfile.pivotLen;
  const swings: SwingMarkerItem[] = [];
  const breaks: StructureBreakSegment[] = [];
  const pivotHighs: PivotPoint[] = [];
  const pivotLows: PivotPoint[] = [];

  let prevSwingHigh: PivotPoint | null = null;
  let prevSwingLow: PivotPoint | null = null;
  let activeHigh: { time: UTCTimestamp; price: number; broken: boolean } | null = null;
  let activeLow: { time: UTCTimestamp; price: number; broken: boolean } | null = null;

  let lastHighLabel = 'HH';
  let lastLowLabel = 'HL';
  let trend: 1 | -1 = 1;
  let lastEvent = 'BOS (Bull)';
  let bosCount = 0;
  let chochCount = 0;

  for (let i = pivotLen; i < candles.length; i += 1) {
    const pivotIdx = i - pivotLen;
    if (pivotIdx >= pivotLen) {
      let isHigh = true;
      let isLow = true;
      for (let j = 1; j <= pivotLen; j += 1) {
        if (
          candles[pivotIdx].high <= candles[pivotIdx - j].high ||
          candles[pivotIdx].high < candles[pivotIdx + j].high
        ) {
          isHigh = false;
        }
        if (
          candles[pivotIdx].low >= candles[pivotIdx - j].low ||
          candles[pivotIdx].low > candles[pivotIdx + j].low
        ) {
          isLow = false;
        }
      }

      if (isHigh) {
        const label: 'HH' | 'LH' =
          prevSwingHigh === null
            ? 'HH'
            : candles[pivotIdx].high > prevSwingHigh.price
              ? 'HH'
              : 'LH';
        lastHighLabel = label;
        const pt: PivotPoint = {
          idx: pivotIdx,
          time: candles[pivotIdx].time,
          price: candles[pivotIdx].high,
        };
        pivotHighs.push(pt);
        prevSwingHigh = pt;
        activeHigh = { time: pt.time, price: pt.price, broken: false };

        swings.push({
          time: pt.time,
          price: pt.price,
          position: 'above',
          label,
          color: label === 'HH' ? '#089981' : '#F59E0B',
        });
      }

      if (isLow) {
        const label: 'HL' | 'LL' =
          prevSwingLow === null
            ? 'HL'
            : candles[pivotIdx].low < prevSwingLow.price
              ? 'LL'
              : 'HL';
        lastLowLabel = label;
        const pt: PivotPoint = {
          idx: pivotIdx,
          time: candles[pivotIdx].time,
          price: candles[pivotIdx].low,
        };
        pivotLows.push(pt);
        prevSwingLow = pt;
        activeLow = { time: pt.time, price: pt.price, broken: false };

        swings.push({
          time: pt.time,
          price: pt.price,
          position: 'below',
          label,
          color: label === 'LL' ? '#F23645' : '#089981',
        });
      }
    }

    const closePrice = candles[i].close;
    const barTime = candles[i].time;

    if (activeHigh && !activeHigh.broken && closePrice > activeHigh.price) {
      activeHigh.broken = true;
      const isChoch = trend === -1;
      trend = 1;
      if (isChoch) {
        chochCount += 1;
        lastEvent = 'CHoCH (Bull)';
      } else {
        bosCount += 1;
        lastEvent = 'BOS (Bull)';
      }
      breaks.push({
        t1: activeHigh.time,
        t2: barTime,
        price: activeHigh.price,
        kind: isChoch ? 'CHoCH' : 'BOS',
        direction: 'bull',
        color: '#089981',
      });
    }

    if (activeLow && !activeLow.broken && closePrice < activeLow.price) {
      activeLow.broken = true;
      const isChoch = trend === 1;
      trend = -1;
      if (isChoch) {
        chochCount += 1;
        lastEvent = 'CHoCH (Bear)';
      } else {
        bosCount += 1;
        lastEvent = 'BOS (Bear)';
      }
      breaks.push({
        t1: activeLow.time,
        t2: barTime,
        price: activeLow.price,
        kind: isChoch ? 'CHoCH' : 'BOS',
        direction: 'bear',
        color: '#F23645',
      });
    }
  }

  // Support & Resistance clustering from confirmed pivots (timeframe & ATR calibrated)
  const recentWindow = candles.slice(-Math.min(candles.length, tfProfile.srWindow));
  const minLowBar = recentWindow.reduce((a, b) => (b.low < a.low ? b : a), recentWindow[0]);
  const maxHighBar = recentWindow.reduce((a, b) => (b.high > a.high ? b : a), recentWindow[0]);

  const tol = Math.max(0.0001, lastClose * tfProfile.pctTolFloor, atr * tfProfile.atrTolMult);
  const clusterPivots = (pts: PivotPoint[]) => {
    const clusters: Array<{ price: number; startTime: UTCTimestamp; touches: number; latestIdx: number }> = [];
    for (const pt of pts) {
      const match = clusters.find((c) => Math.abs(c.price - pt.price) <= tol);
      if (match) {
        match.price = (match.price * match.touches + pt.price) / (match.touches + 1);
        match.touches += 1;
        if (pt.idx > match.latestIdx) match.latestIdx = pt.idx;
      } else {
        clusters.push({ price: pt.price, startTime: pt.time, touches: 1, latestIdx: pt.idx });
      }
    }
    return clusters;
  };

  const supportClusters = clusterPivots(pivotLows.filter((p) => p.price <= lastClose * 1.002))
    .sort((a, b) => b.touches * 1000 + b.latestIdx - (a.touches * 1000 + a.latestIdx));
  const resClusters = clusterPivots(pivotHighs.filter((p) => p.price >= lastClose * 0.998))
    .sort((a, b) => b.touches * 1000 + b.latestIdx - (a.touches * 1000 + a.latestIdx));

  const srLevels: SupportResistanceLevel[] = [];
  const s1 = supportClusters[0] ?? {
    price: minLowBar.low,
    startTime: minLowBar.time,
    touches: 1,
    latestIdx: Math.max(0, latestIdx - 25),
  };
  srLevels.push({
    label: 'S1',
    kind: 'support',
    price: s1.price,
    startTime: s1.startTime,
    endTime: latestBar.time,
    touches: s1.touches,
    color: '#00E5FF',
  });

  const s2 =
    supportClusters.find((c) => Math.abs(c.price - s1.price) > tol * 1.15) ??
    (Math.abs(minLowBar.low - s1.price) > tol * 1.15
      ? {
          price: minLowBar.low,
          startTime: minLowBar.time,
          touches: 1,
          latestIdx: Math.max(0, latestIdx - 25),
        }
      : undefined);
  if (s2) {
    srLevels.push({
      label: 'S2',
      kind: 'support',
      price: s2.price,
      startTime: s2.startTime,
      endTime: latestBar.time,
      touches: s2.touches,
      color: '#00E5FF',
    });
  }

  const r1 = resClusters[0] ?? {
    price: maxHighBar.high,
    startTime: maxHighBar.time,
    touches: 1,
    latestIdx: Math.max(0, latestIdx - 25),
  };
  srLevels.push({
    label: 'R1',
    kind: 'resistance',
    price: r1.price,
    startTime: r1.startTime,
    endTime: latestBar.time,
    touches: r1.touches,
    color: '#FF4D6D',
  });

  const r2 = resClusters.find((c) => Math.abs(c.price - r1.price) > tol * 1.3);
  if (r2) {
    srLevels.push({
      label: 'R2',
      kind: 'resistance',
      price: r2.price,
      startTime: r2.startTime,
      endTime: latestBar.time,
      touches: r2.touches,
      color: '#FF4D6D',
    });
  }

  // Chart Patterns: H&S, Double Top/Bottom, Triangles, Wedges, Channels
  let pattern: PatternGeometry | null = null;
  if (pivotHighs.length >= 3 && pivotLows.length >= 2) {
    const h1 = pivotHighs[pivotHighs.length - 3];
    const h2 = pivotHighs[pivotHighs.length - 2];
    const h3 = pivotHighs[pivotHighs.length - 1];
    const nl1 = pivotLows.find((l) => l.idx > h1.idx && l.idx < h2.idx);
    const nl2 = pivotLows.find((l) => l.idx > h2.idx && l.idx < h3.idx);
    const shoulderDiff = Math.abs(h1.price - h3.price) / Math.max(0.0001, h2.price);
    if (
      nl1 &&
      nl2 &&
      h2.price > h1.price * 1.0015 &&
      h2.price > h3.price * 1.0015 &&
      shoulderDiff <= 0.009 &&
      h3.idx >= latestIdx - 55
    ) {
      const necklineAvg = (nl1.price + nl2.price) / 2;
      pattern = {
        info: { name: 'Head & Shoulders', bias: 'Bearish' },
        lines: [
          {
            points: [
              { time: h1.time, price: h1.price },
              { time: nl1.time, price: nl1.price },
              { time: h2.time, price: h2.price },
              { time: nl2.time, price: nl2.price },
              { time: h3.time, price: h3.price },
            ],
            color: '#F59E0B',
            width: 2,
          },
          {
            points: [
              { time: nl1.time, price: nl1.price },
              { time: nl2.time, price: nl2.price },
              { time: latestBar.time, price: necklineAvg },
            ],
            color: '#F23645',
            dashed: true,
            width: 1.5,
          },
        ],
        badgePoint: { time: h2.time, price: h2.price, position: 'above' },
      };
    }
  }

  if (!pattern && pivotLows.length >= 3 && pivotHighs.length >= 2) {
    const l1 = pivotLows[pivotLows.length - 3];
    const l2 = pivotLows[pivotLows.length - 2];
    const l3 = pivotLows[pivotLows.length - 1];
    const nh1 = pivotHighs.find((h) => h.idx > l1.idx && h.idx < l2.idx);
    const nh2 = pivotHighs.find((h) => h.idx > l2.idx && h.idx < l3.idx);
    const shoulderDiff = Math.abs(l1.price - l3.price) / Math.max(0.0001, l2.price);
    if (
      nh1 &&
      nh2 &&
      l2.price < l1.price * 0.9985 &&
      l2.price < l3.price * 0.9985 &&
      shoulderDiff <= 0.009 &&
      l3.idx >= latestIdx - 55
    ) {
      const necklineAvg = (nh1.price + nh2.price) / 2;
      pattern = {
        info: { name: 'Inv. Head & Shoulders', bias: 'Bullish' },
        lines: [
          {
            points: [
              { time: l1.time, price: l1.price },
              { time: nh1.time, price: nh1.price },
              { time: l2.time, price: l2.price },
              { time: nh2.time, price: nh2.price },
              { time: l3.time, price: l3.price },
            ],
            color: '#F59E0B',
            width: 2,
          },
          {
            points: [
              { time: nh1.time, price: nh1.price },
              { time: nh2.time, price: nh2.price },
              { time: latestBar.time, price: necklineAvg },
            ],
            color: '#089981',
            dashed: true,
            width: 1.5,
          },
        ],
        badgePoint: { time: l2.time, price: l2.price, position: 'below' },
      };
    }
  }

  if (!pattern && pivotHighs.length >= 2 && pivotLows.length >= 2) {
    const h1 = pivotHighs[pivotHighs.length - 2];
    const h2 = pivotHighs[pivotHighs.length - 1];
    const l1 = pivotLows[pivotLows.length - 2];
    const l2 = pivotLows[pivotLows.length - 1];

    const highDiffPct = Math.abs(h2.price - h1.price) / Math.max(0.0001, h1.price);
    const lowDiffPct = Math.abs(l2.price - l1.price) / Math.max(0.0001, l1.price);
    const midLow = pivotLows.find((l) => l.idx > h1.idx && l.idx < h2.idx);
    const midHigh = pivotHighs.find((h) => h.idx > l1.idx && h.idx < l2.idx);

    if (highDiffPct <= 0.0055 && midLow && h2.idx >= latestIdx - 42) {
      pattern = {
        info: { name: 'Double Top (M)', bias: 'Bearish' },
        lines: [
          {
            points: [
              { time: h1.time, price: h1.price },
              { time: midLow.time, price: midLow.price },
              { time: h2.time, price: h2.price },
              { time: latestBar.time, price: lastClose },
            ],
            color: '#F59E0B',
            width: 2,
          },
          {
            points: [
              { time: midLow.time, price: midLow.price },
              { time: latestBar.time, price: midLow.price },
            ],
            color: '#F23645',
            dashed: true,
            width: 1.5,
          },
        ],
        badgePoint: { time: h2.time, price: h2.price, position: 'above' },
      };
    } else if (lowDiffPct <= 0.0055 && midHigh && l2.idx >= latestIdx - 42) {
      pattern = {
        info: { name: 'Double Bottom (W)', bias: 'Bullish' },
        lines: [
          {
            points: [
              { time: l1.time, price: l1.price },
              { time: midHigh.time, price: midHigh.price },
              { time: l2.time, price: l2.price },
              { time: latestBar.time, price: lastClose },
            ],
            color: '#F59E0B',
            width: 2,
          },
          {
            points: [
              { time: midHigh.time, price: midHigh.price },
              { time: latestBar.time, price: midHigh.price },
            ],
            color: '#089981',
            dashed: true,
            width: 1.5,
          },
        ],
        badgePoint: { time: l2.time, price: l2.price, position: 'below' },
      };
    }
  }

  // Bull / Bear Flag Detection (Strong impulse pole followed by tight counter-trend consolidation channel)
  if (!pattern && candles.length >= 28) {
    const flagLen = 10;
    const poleEndIdx = candles.length - flagLen;
    const poleStartIdx = Math.max(0, poleEndIdx - 12);
    const poleSlice = candles.slice(poleStartIdx, poleEndIdx + 1);
    const flagSlice = candles.slice(poleEndIdx);
    if (poleSlice.length >= 6 && flagSlice.length >= 6) {
      const poleLow = poleSlice.reduce((m, b) => Math.min(m, b.low), Infinity);
      const poleHigh = poleSlice.reduce((m, b) => Math.max(m, b.high), -Infinity);
      const poleRange = poleHigh - poleLow;
      const flagLow = flagSlice.reduce((m, b) => Math.min(m, b.low), Infinity);
      const flagHigh = flagSlice.reduce((m, b) => Math.max(m, b.high), -Infinity);
      const flagHeight = flagHigh - flagLow;
      const poleBull = poleSlice[poleSlice.length - 1].close > poleSlice[0].open;
      const poleBear = poleSlice[poleSlice.length - 1].close < poleSlice[0].open;
      const flagStart = flagSlice[0];
      const flagEnd = flagSlice[flagSlice.length - 1];
      const isTightChannel = poleRange > lastClose * 0.0022 && flagHeight > 0 && flagHeight <= poleRange * 0.48;

      if (isTightChannel && poleBull && flagLow >= poleLow + poleRange * 0.45 && flagEnd.close <= flagHigh) {
        pattern = {
          info: { name: 'Bull Flag', bias: 'Bullish' },
          lines: [
            {
              points: [
                { time: poleSlice[0].time, price: poleLow },
                { time: flagStart.time, price: poleHigh },
              ],
              color: '#089981',
              width: 2,
            },
            {
              points: [
                { time: flagStart.time, price: flagHigh },
                { time: flagEnd.time, price: flagHigh * 0.9992 },
              ],
              color: '#089981',
              dashed: true,
              width: 1.5,
            },
            {
              points: [
                { time: flagStart.time, price: flagLow },
                { time: flagEnd.time, price: flagLow * 0.9992 },
              ],
              color: '#089981',
              dashed: true,
              width: 1.5,
            },
          ],
          badgePoint: { time: flagStart.time, price: flagHigh, position: 'above' },
        };
      } else if (isTightChannel && poleBear && flagHigh <= poleHigh - poleRange * 0.45 && flagEnd.close >= flagLow) {
        pattern = {
          info: { name: 'Bear Flag', bias: 'Bearish' },
          lines: [
            {
              points: [
                { time: poleSlice[0].time, price: poleHigh },
                { time: flagStart.time, price: poleLow },
              ],
              color: '#F23645',
              width: 2,
            },
            {
              points: [
                { time: flagStart.time, price: flagHigh },
                { time: flagEnd.time, price: flagHigh * 1.0008 },
              ],
              color: '#F23645',
              dashed: true,
              width: 1.5,
            },
            {
              points: [
                { time: flagStart.time, price: flagLow },
                { time: flagEnd.time, price: flagLow * 1.0008 },
              ],
              color: '#F23645',
              dashed: true,
              width: 1.5,
            },
          ],
          badgePoint: { time: flagStart.time, price: flagLow, position: 'below' },
        };
      }
    }
  }

  if (!pattern && pivotHighs.length >= 2 && pivotLows.length >= 2) {
    const h1 = pivotHighs[pivotHighs.length - 2];
    const h2 = pivotHighs[pivotHighs.length - 1];
    const l1 = pivotLows[pivotLows.length - 2];
    const l2 = pivotLows[pivotLows.length - 1];
    const highDiffPct = Math.abs(h2.price - h1.price) / Math.max(0.0001, h1.price);
    const lowDiffPct = Math.abs(l2.price - l1.price) / Math.max(0.0001, l1.price);
    {
      const spanH = Math.max(1, h2.idx - h1.idx);
      const spanL = Math.max(1, l2.idx - l1.idx);
      const slopeH = (h2.price - h1.price) / spanH;
      const slopeL = (l2.price - l1.price) / spanL;
      const projHigh = h2.price + slopeH * (latestIdx - h2.idx);
      const projLow = l2.price + slopeL * (latestIdx - l2.idx);

      const flatH = highDiffPct <= 0.003;
      const flatL = lowDiffPct <= 0.003;
      let info: DetectedPatternInfo;

      if (flatH && slopeL > 0) info = { name: 'Ascending Triangle', bias: 'Bullish' };
      else if (flatL && slopeH < 0) info = { name: 'Descending Triangle', bias: 'Bearish' };
      else if (slopeH < 0 && slopeL > 0) info = { name: 'Symmetrical Triangle', bias: 'Breakout' };
      else if (slopeH < 0 && slopeL < 0 && slopeH < slopeL) info = { name: 'Falling Wedge', bias: 'Bullish' };
      else if (slopeH > 0 && slopeL > 0 && slopeL > slopeH) info = { name: 'Rising Wedge', bias: 'Bearish' };
      else if (slopeH > 0 && slopeL > 0) info = { name: 'Bullish Channel', bias: 'Bullish' };
      else info = { name: 'Bearish Channel', bias: 'Bearish' };

      const anchor = h2.idx >= l2.idx ? h2 : l2;
      pattern = {
        info,
        lines: [
          {
            points: [
              { time: h1.time, price: h1.price },
              { time: h2.time, price: h2.price },
              { time: latestBar.time, price: projHigh },
            ],
            color: '#F23645',
            dashed: true,
            width: 1.6,
          },
          {
            points: [
              { time: l1.time, price: l1.price },
              { time: l2.time, price: l2.price },
              { time: latestBar.time, price: projLow },
            ],
            color: '#089981',
            dashed: true,
            width: 1.6,
          },
        ],
        badgePoint: {
          time: anchor.time,
          price: anchor.price,
          position: h2.idx >= l2.idx ? 'above' : 'below',
        },
      };
    }
  }

  // Order Blocks & Fair Value Gaps (Supply / Demand Zones)
  const orderBlocks: OrderBlockOverlay[] = [];
  let activeOrderBlock: ZoneRange | null = null;
  const startObIdx = Math.max(1, candles.length - tfProfile.obLookback);
  for (let i = candles.length - 3; i >= startObIdx; i -= 1) {
    const c = candles[i];
    const next1 = candles[i + 1];
    const next2 = candles[i + 2];
    const cRange = Math.max(0.0001, c.high - c.low);
    const impulseUp = next1.close > c.high && next2.close - c.close > cRange * 1.35;
    const impulseDown = next1.close < c.low && c.close - next2.close > cRange * 1.35;

    if (c.close < c.open && impulseUp && !orderBlocks.some((o) => o.type === 'Bullish')) {
      const mitigated = candles.slice(i + 2).some((bar) => bar.low < c.low);
      orderBlocks.push({
        type: 'Bullish',
        startTime: c.time,
        endTime: latestBar.time,
        low: c.low,
        high: c.high,
        mitigated,
      });
      if (trend === 1 && !activeOrderBlock) {
        activeOrderBlock = { type: 'Bullish', low: c.low, high: c.high, mitigated };
      }
    }
    if (c.close > c.open && impulseDown && !orderBlocks.some((o) => o.type === 'Bearish')) {
      const mitigated = candles.slice(i + 2).some((bar) => bar.high > c.high);
      orderBlocks.push({
        type: 'Bearish',
        startTime: c.time,
        endTime: latestBar.time,
        low: c.low,
        high: c.high,
        mitigated,
      });
      if (trend === -1 && !activeOrderBlock) {
        activeOrderBlock = { type: 'Bearish', low: c.low, high: c.high, mitigated };
      }
    }
    if (orderBlocks.length >= 2) break;
  }
  if (!activeOrderBlock && orderBlocks[0]) {
    activeOrderBlock = {
      type: orderBlocks[0].type,
      low: orderBlocks[0].low,
      high: orderBlocks[0].high,
      mitigated: orderBlocks[0].mitigated,
    };
  }

  const fvgs: FvgOverlay[] = [];
  let activeFvg: ZoneRange | null = null;
  const startFvgIdx = Math.max(2, candles.length - tfProfile.fvgLookback);
  for (let i = candles.length - 1; i >= startFvgIdx; i -= 1) {
    const prev2 = candles[i - 2];
    const curr = candles[i];
    if (curr.low > prev2.high && !fvgs.some((f) => f.type === 'Bullish')) {
      const mitigated = candles.slice(i + 1).some((bar) => bar.low <= prev2.high);
      fvgs.push({
        type: 'Bullish',
        startTime: prev2.time,
        endTime: latestBar.time,
        low: prev2.high,
        high: curr.low,
        mitigated,
      });
      if (!activeFvg) activeFvg = { type: 'Bullish', low: prev2.high, high: curr.low, mitigated };
    }
    if (curr.high < prev2.low && !fvgs.some((f) => f.type === 'Bearish')) {
      const mitigated = candles.slice(i + 1).some((bar) => bar.high >= prev2.low);
      fvgs.push({
        type: 'Bearish',
        startTime: prev2.time,
        endTime: latestBar.time,
        low: curr.high,
        high: prev2.low,
        mitigated,
      });
      if (!activeFvg) activeFvg = { type: 'Bearish', low: curr.high, high: prev2.low, mitigated };
    }
    if (fvgs.length >= 2) break;
  }

  // Parallel Linear-Regression Price Channel Detection (Ascending / Descending / Range)
  const channels: AutoChannelGeometry[] = [];
  const chLen = Math.min(candles.length, tfProfile.channelWindow);
  if (chLen >= 20) {
    const chStartIdx = candles.length - chLen;
    const chSlice = candles.slice(chStartIdx);
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    for (let i = 0; i < chLen; i += 1) {
      const midY = (chSlice[i].high + chSlice[i].low + chSlice[i].close) / 3;
      sumX += i;
      sumY += midY;
      sumXX += i * i;
      sumXY += i * midY;
    }
    const denom = chLen * sumXX - sumX * sumX;
    if (Math.abs(denom) > 1e-9) {
      const slope = (chLen * sumXY - sumX * sumY) / denom;
      const intercept = (sumY - slope * sumX) / chLen;

      const upDevs: number[] = [];
      const lowDevs: number[] = [];
      for (let i = 0; i < chLen; i += 1) {
        const regY = slope * i + intercept;
        upDevs.push(chSlice[i].high - regY);
        lowDevs.push(regY - chSlice[i].low);
      }
      const sortedUp = [...upDevs].sort((a, b) => a - b);
      const sortedLow = [...lowDevs].sort((a, b) => a - b);
      const qIdx = Math.max(0, Math.min(chLen - 1, Math.floor(chLen * 0.92)));
      const upperOffset = Math.max(atr * 0.75, sortedUp[qIdx]);
      const lowerOffset = Math.max(atr * 0.75, sortedLow[qIdx]);

      const tStart = chSlice[0].time;
      const tEnd = chSlice[chLen - 1].time;
      const regStart = intercept;
      const regEnd = slope * (chLen - 1) + intercept;

      const totalSlopePct = Math.abs(regEnd - regStart) / Math.max(1e-6, lastClose);
      const kind: AutoChannelGeometry['kind'] =
        totalSlopePct < 0.0022
          ? 'horizontal'
          : slope > 0
            ? 'ascending'
            : 'descending';
      const channelWidth = upperOffset + lowerOffset;
      if (channelWidth > atr * 1.25 && channelWidth < lastClose * 0.12) {
        channels.push({
          kind,
          label:
            kind === 'ascending'
              ? 'Ascending Channel'
              : kind === 'descending'
                ? 'Descending Channel'
                : 'Range Channel',
          bias: kind === 'ascending' ? 'Bullish' : kind === 'descending' ? 'Bearish' : 'Neutral',
          upperPoints: [
            { time: tStart, price: regStart + upperOffset },
            { time: tEnd, price: regEnd + upperOffset },
          ],
          lowerPoints: [
            { time: tStart, price: Math.max(0.0001, regStart - lowerOffset) },
            { time: tEnd, price: Math.max(0.0001, regEnd - lowerOffset) },
          ],
          midPoints: [
            { time: tStart, price: regStart + (upperOffset - lowerOffset) * 0.5 },
            { time: tEnd, price: regEnd + (upperOffset - lowerOffset) * 0.5 },
          ],
          color: kind === 'ascending' ? '#10B981' : kind === 'descending' ? '#F43F5E' : '#0284C7',
        });
      }
    }
  }

  // Diagonal Auto-Trendlines from Confirmed Swings (validated across intermediate candle closes)
  const diagonalTrendlines: DiagonalTrendline[] = [];
  if (pivotHighs.length >= 2) {
    const recentHighs = pivotHighs.slice(-4);
    let bestH1 = recentHighs[recentHighs.length - 2];
    let bestH2 = recentHighs[recentHighs.length - 1];
    let minBreaks = Infinity;
    for (let a = 0; a < recentHighs.length - 1; a += 1) {
      for (let b = a + 1; b < recentHighs.length; b += 1) {
        const pA = recentHighs[a];
        const pB = recentHighs[b];
        const span = Math.max(1, pB.idx - pA.idx);
        if (span < 3) continue;
        const slp = (pB.price - pA.price) / span;
        let breaksCount = 0;
        for (let k = pA.idx + 1; k < candles.length; k += 1) {
          const lineP = pA.price + slp * (k - pA.idx);
          if (candles[k].close > lineP + tol * 0.25) breaksCount += 1;
        }
        if (breaksCount <= minBreaks) {
          minBreaks = breaksCount;
          bestH1 = pA;
          bestH2 = pB;
        }
      }
    }
    const span = Math.max(1, bestH2.idx - bestH1.idx);
    const slope = (bestH2.price - bestH1.price) / span;
    const proj = bestH2.price + slope * (latestIdx - bestH2.idx);
    if (Number.isFinite(proj) && proj > 0) {
      diagonalTrendlines.push({
        kind: 'resistance',
        points: [
          { time: bestH1.time, price: bestH1.price },
          { time: bestH2.time, price: bestH2.price },
          { time: latestBar.time, price: proj },
        ],
        color: '#F43F5E',
      });
    }
  }
  if (pivotLows.length >= 2) {
    const recentLows = pivotLows.slice(-4);
    let bestL1 = recentLows[recentLows.length - 2];
    let bestL2 = recentLows[recentLows.length - 1];
    let minBreaks = Infinity;
    for (let a = 0; a < recentLows.length - 1; a += 1) {
      for (let b = a + 1; b < recentLows.length; b += 1) {
        const pA = recentLows[a];
        const pB = recentLows[b];
        const span = Math.max(1, pB.idx - pA.idx);
        if (span < 3) continue;
        const slp = (pB.price - pA.price) / span;
        let breaksCount = 0;
        for (let k = pA.idx + 1; k < candles.length; k += 1) {
          const lineP = pA.price + slp * (k - pA.idx);
          if (candles[k].close < lineP - tol * 0.25) breaksCount += 1;
        }
        if (breaksCount <= minBreaks) {
          minBreaks = breaksCount;
          bestL1 = pA;
          bestL2 = pB;
        }
      }
    }
    const span = Math.max(1, bestL2.idx - bestL1.idx);
    const slope = (bestL2.price - bestL1.price) / span;
    const proj = bestL2.price + slope * (latestIdx - bestL2.idx);
    if (Number.isFinite(proj) && proj > 0) {
      diagonalTrendlines.push({
        kind: 'support',
        points: [
          { time: bestL1.time, price: bestL1.price },
          { time: bestL2.time, price: bestL2.price },
          { time: latestBar.time, price: proj },
        ],
        color: '#10B981',
      });
    }
  }

  // Stop-Hunt / Liquidity Sweep Detection (wick pierces prior swing high/low then closes back inside)
  const liquiditySweeps: LiquiditySweepItem[] = [];
  const sweepStart = Math.max(6, candles.length - 48);
  for (let i = sweepStart; i < candles.length; i += 1) {
    const bar = candles[i];
    const priorHigh = pivotHighs
      .filter((ph) => ph.idx < i - 1 && ph.idx >= i - 45)
      .sort((a, b) => b.idx - a.idx)[0];
    if (
      priorHigh &&
      bar.high > priorHigh.price * 1.00012 &&
      bar.close < priorHigh.price &&
      !liquiditySweeps.some((s) => Math.abs(s.time - bar.time) < 1)
    ) {
      liquiditySweeps.push({
        time: bar.time,
        wickPrice: bar.high,
        sweptLevel: priorHigh.price,
        direction: 'bear',
        label: '💧 LIQUIDITY SWEEP',
        color: '#F23645',
      });
    }

    const priorLow = pivotLows
      .filter((pl) => pl.idx < i - 1 && pl.idx >= i - 45)
      .sort((a, b) => b.idx - a.idx)[0];
    if (
      priorLow &&
      bar.low < priorLow.price * 0.99988 &&
      bar.close > priorLow.price &&
      !liquiditySweeps.some((s) => Math.abs(s.time - bar.time) < 1)
    ) {
      liquiditySweeps.push({
        time: bar.time,
        wickPrice: bar.low,
        sweptLevel: priorLow.price,
        direction: 'bull',
        label: '💧 LIQUIDITY SWEEP',
        color: '#089981',
      });
    }
  }
  const recentSweeps = liquiditySweeps.slice(-3);
  const latestLiquiditySweep = recentSweeps.length > 0 ? recentSweeps[recentSweeps.length - 1] : null;

  // Candlestick Price-Action Recognition (Engulfing & Pin Bar Rejection on latest bars)
  let candlestickPattern: CandlestickPatternInfo | null = null;
  if (candles.length >= 3) {
    const prevBar = candles[candles.length - 2];
    const currBar = candles[candles.length - 1];
    const prevBody = Math.abs(prevBar.close - prevBar.open);
    const currRange = Math.max(1e-6, currBar.high - currBar.low);
    const currBody = Math.abs(currBar.close - currBar.open);
    const upperWick = currBar.high - Math.max(currBar.open, currBar.close);
    const lowerWick = Math.min(currBar.open, currBar.close) - currBar.low;

    const isBullEngulfing =
      prevBar.close < prevBar.open &&
      currBar.close > currBar.open &&
      currBody >= Math.max(prevBody * 1.05, currRange * 0.45) &&
      currBar.open <= prevBar.close * 1.0005 &&
      currBar.close >= prevBar.open;

    const isBearEngulfing =
      prevBar.close > prevBar.open &&
      currBar.close < currBar.open &&
      currBody >= Math.max(prevBody * 1.05, currRange * 0.45) &&
      currBar.open >= prevBar.close * 0.9995 &&
      currBar.close <= prevBar.open;

    const isBullPinBar =
      lowerWick >= currRange * 0.56 &&
      lowerWick >= Math.max(1e-6, currBody) * 1.9 &&
      upperWick <= currRange * 0.22;

    const isBearPinBar =
      upperWick >= currRange * 0.56 &&
      upperWick >= Math.max(1e-6, currBody) * 1.9 &&
      lowerWick <= currRange * 0.22;

    if (isBullEngulfing) {
      candlestickPattern = {
        name: 'Bullish Engulfing',
        shortTag: 'Engulfing ↑',
        bias: 'Bullish',
        time: currBar.time,
        price: currBar.low,
        position: 'below',
      };
    } else if (isBearEngulfing) {
      candlestickPattern = {
        name: 'Bearish Engulfing',
        shortTag: 'Engulfing ↓',
        bias: 'Bearish',
        time: currBar.time,
        price: currBar.high,
        position: 'above',
      };
    } else if (isBullPinBar) {
      candlestickPattern = {
        name: 'Bullish Pin Bar',
        shortTag: 'Pin Bar ↑',
        bias: 'Bullish',
        time: currBar.time,
        price: currBar.low,
        position: 'below',
      };
    } else if (isBearPinBar) {
      candlestickPattern = {
        name: 'Bearish Pin Bar',
        shortTag: 'Pin Bar ↓',
        bias: 'Bearish',
        time: currBar.time,
        price: currBar.high,
        position: 'above',
      };
    }
  }

  const swingLowVal = prevSwingLow?.price ?? s1.price;
  const swingHighVal = prevSwingHigh?.price ?? r1.price;

  let entry = lastClose;
  let sl: number;
  let tp: number;
  if (trend === 1) {
    sl = swingLowVal < lastClose ? swingLowVal : lastClose * 0.992;
    const risk = Math.max(lastClose * 0.0025, lastClose - sl);
    tp = lastClose + risk * 2;
  } else {
    sl = swingHighVal > lastClose ? swingHighVal : lastClose * 1.008;
    const risk = Math.max(lastClose * 0.0025, sl - lastClose);
    tp = Math.max(0.0001, lastClose - risk * 2);
  }

  return {
    timeframe,
    smc: {
      trend,
      lastEvent,
      lastHighLabel,
      lastLowLabel,
      lastHighPrice: swingHighVal,
      lastLowPrice: swingLowVal,
      supportPrice: s1.price,
      resistancePrice: r1.price,
      pattern: pattern?.info ?? null,
      candlestickPattern,
      latestLiquiditySweep,
      orderBlock: activeOrderBlock,
      fvg: activeFvg,
      bosCount,
      chochCount,
      entry,
      tp,
      sl,
    },
    swings,
    breaks: breaks.slice(-10),
    srLevels,
    diagonalTrendlines,
    channels,
    liquiditySweeps: recentSweeps,
    candlestickPattern,
    pattern,
    orderBlocks,
    fvgs,
  };
}

export interface HtfTrendSummary {
  label: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  tf15mBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  tf1hBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  tf4hBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

function evalSingleTfBias(rawCandles: TerminalCandle[]): 'BULLISH' | 'BEARISH' | 'NEUTRAL' {
  if (rawCandles.length < 25) return 'NEUTRAL';
  const candles = rawCandles.length > 140 ? rawCandles.slice(-140) : rawCandles;
  const lastClose = candles[candles.length - 1].close;
  const ema20Arr = calcEmaSeries(candles, 20);
  const ema50Arr = calcEmaSeries(candles, 50);
  const e20 = ema20Arr[ema20Arr.length - 1]?.value ?? lastClose;
  const e50 = ema50Arr[ema50Arr.length - 1]?.value ?? lastClose;
  const spread = Math.abs(e20 - e50) / Math.max(1e-6, lastClose);
  const struct = analyzeChartStructure(candles);
  const structTrend = struct?.smc.trend ?? 0;

  if (spread >= 0.0001) {
    if (e20 > e50 && (lastClose >= e50 || structTrend === 1)) return 'BULLISH';
    if (e20 < e50 && (lastClose <= e50 || structTrend === -1)) return 'BEARISH';
  }
  if (structTrend === 1 && lastClose >= e20) return 'BULLISH';
  if (structTrend === -1 && lastClose <= e20) return 'BEARISH';
  return 'NEUTRAL';
}

export function computeMultiTimeframeTrend(
  candles15m: TerminalCandle[],
  candles1h: TerminalCandle[],
  activeTf: string,
  candles4h?: TerminalCandle[]
): HtfTrendSummary | null {
  const b15 = evalSingleTfBias(candles15m);
  const b1h = evalSingleTfBias(candles1h);
  const b4h = candles4h && candles4h.length >= 25 ? evalSingleTfBias(candles4h) : b1h;
  if (candles15m.length < 25 && candles1h.length < 25) return null;

  let bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  if (b1h === 'BULLISH' && b4h !== 'BEARISH') bias = 'BULLISH';
  else if (b1h === 'BEARISH' && b4h !== 'BULLISH') bias = 'BEARISH';
  else if (b4h !== 'NEUTRAL' && b1h === 'NEUTRAL') bias = b4h;
  else if (activeTf === '1m' || activeTf === '5m') {
    if (b15 === 'BULLISH' && b1h !== 'BEARISH') bias = 'BULLISH';
    else if (b15 === 'BEARISH' && b1h !== 'BULLISH') bias = 'BEARISH';
  }

  return {
    label: '1H / 4H',
    bias,
    tf15mBias: b15,
    tf1hBias: b1h,
    tf4hBias: b4h,
  };
}

export interface AiConfluenceRule {
  id:
    | 'htf'
    | 'liquidity_sweep'
    | 'structure'
    | 'smt_divergence'
    | 'pattern_fvg'
    | 'cvd_delta'
    | 'killzone_news'
    | 'rsi'
    | 'ema'
    | 'ob_fvg'
    | 'volume_liquidity'
    | 'smc'
    | 'candle';
  label: string;
  passed: boolean;
  detail: string;
  shortReason: string;
}

export interface TwoStageConfirmation {
  stage1Passed: boolean;
  stage2Passed: boolean;
  statusLabel: string;
  detail: string;
}

export interface BacktestSummary {
  candlesScanned: number;
  tradesTested: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number;
}

export interface AiScalpAnalysisState {
  timeframe: string;
  score: number;
  grade: 'A+ High Probability' | 'B Moderate' | 'WAIT — Low Probability';
  actionable: boolean;
  direction: 'BUY' | 'SELL' | 'WAIT';
  verdictLabel: string;
  confluenceCount: number;
  maxConfluence: number;
  atr14: number;
  swingAnchor: number | null;
  entry: number | null;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  rsi14: number;
  ema20: number;
  ema50: number;
  ema200: number;
  htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  htfLabel: string;
  twoStage: TwoStageConfirmation;
  reason: string;
  whySignals: Array<{ id: string; text: string; passed: boolean }>;
  rules: AiConfluenceRule[];
}

export interface AiUltraMaxContext {
  symbol?: string;
  smtCandles?: TerminalCandle[] | null;
  smtPeerLabel?: string;
  newsSafe?: boolean;
  newsReason?: string;
  nowMs?: number;
}

export function computeAiScalpAnalysis(
  rawCandles: TerminalCandle[],
  structure: ChartStructureOverlayData | null,
  timeframe: string,
  precision = 2,
  htfTrend?: HtfTrendSummary | null,
  context?: AiUltraMaxContext | null
): AiScalpAnalysisState | null {
  if (rawCandles.length < 25) return null;
  const candles = rawCandles.length > 260 ? rawCandles.slice(-260) : rawCandles;
  const last = candles[candles.length - 1];
  const lastClose = last.close;

  // Dynamic True Range ATR (14)
  let trSum = 0;
  const trCount = Math.min(14, candles.length - 1);
  for (let i = candles.length - trCount; i < candles.length; i += 1) {
    const c = candles[i];
    const p = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - p.close),
      Math.abs(c.low - p.close)
    );
    trSum += tr;
  }
  const atr14 = Math.max(
    lastClose * 0.0003,
    trCount > 0 ? trSum / trCount : lastClose * 0.0012
  );

  // =========================================================================
  // 1. HTF Bias (1H/4H) + Local EMA 20 / 50 / 200 Stack
  // =========================================================================
  const ema20Arr = calcEmaSeries(candles, 20);
  const ema50Arr = calcEmaSeries(candles, 50);
  const ema200Arr = calcEmaSeries(candles, 200);
  const ema20 = ema20Arr[ema20Arr.length - 1]?.value ?? lastClose;
  const ema20Prev = ema20Arr[Math.max(0, ema20Arr.length - 4)]?.value ?? ema20;
  const ema50 = ema50Arr[ema50Arr.length - 1]?.value ?? lastClose;
  const ema200 = ema200Arr[ema200Arr.length - 1]?.value ?? ema50;
  const emaSpreadPct = Math.abs(ema20 - ema50) / Math.max(1e-6, lastClose);

  let emaCrossCount = 0;
  const checkLen = Math.min(10, ema20Arr.length - 1, ema50Arr.length - 1);
  for (let i = 1; i <= checkLen; i += 1) {
    const e20Curr = ema20Arr[ema20Arr.length - i]?.value;
    const e50Curr = ema50Arr[ema50Arr.length - i]?.value;
    const e20Prev = ema20Arr[ema20Arr.length - i - 1]?.value;
    const e50Prev = ema50Arr[ema50Arr.length - i - 1]?.value;
    if (
      e20Curr !== undefined &&
      e50Curr !== undefined &&
      e20Prev !== undefined &&
      e50Prev !== undefined
    ) {
      if ((e20Curr > e50Curr && e20Prev <= e50Prev) || (e20Curr < e50Curr && e20Prev >= e50Prev)) {
        emaCrossCount += 1;
      }
    }
  }

  const fullBullStack = ema20 > ema50 && ema50 > ema200 && lastClose >= ema50;
  const fullBearStack = ema20 < ema50 && ema50 < ema200 && lastClose <= ema50;
  const bullEmaPass =
    emaCrossCount <= 1 &&
    emaSpreadPct >= 0.0001 &&
    ema20 > ema50 &&
    (ema50 > ema200 || lastClose > ema200) &&
    (lastClose >= ema20 * 0.9985 || ema20 >= ema20Prev);
  const bearEmaPass =
    emaCrossCount <= 1 &&
    emaSpreadPct >= 0.0001 &&
    ema20 < ema50 &&
    (ema50 < ema200 || lastClose < ema200) &&
    (lastClose <= ema20 * 1.0015 || ema20 <= ema20Prev);

  const htf1h = htfTrend?.tf1hBias ?? htfTrend?.bias ?? 'NEUTRAL';
  const htf4h = htfTrend?.tf4hBias ?? htf1h;
  const htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    htfTrend?.bias ?? (htf1h === htf4h ? htf1h : 'NEUTRAL');
  const htfLabel = htfTrend?.label ?? '1H / 4H';

  const bullHtfAligned = htfTrend
    ? (htfBias === 'BULLISH' || htf1h === 'BULLISH' || htf4h === 'BULLISH') && htf4h !== 'BEARISH'
    : true;
  const bearHtfAligned = htfTrend
    ? (htfBias === 'BEARISH' || htf1h === 'BEARISH' || htf4h === 'BEARISH') && htf4h !== 'BULLISH'
    : true;
  const bullHtfBiasPass = bullEmaPass && bullHtfAligned;
  const bearHtfBiasPass = bearEmaPass && bearHtfAligned;

  // =========================================================================
  // 2. Liquidity Sweep (BSL/SSL or Asia/London High-Low Stop Hunt)
  // Strictly mutually exclusive sweep resolution (determines whether sell-side or buy-side swept most recently)
  // =========================================================================
  const sweepWindowStart = candles[Math.max(0, candles.length - 18)].time;
  const recentSweeps = (structure?.liquiditySweeps ?? []).filter((s) => s.time >= sweepWindowStart);

  // Check Asia (00:00–05:00 UTC) and London Open (07:00–10:00 UTC) High/Low wick sweeps
  const priorSessionBars = candles.slice(-140, -2);
  const asiaBars = priorSessionBars.filter((b) => {
    const hr = new Date(Number(b.time) * 1000).getUTCHours();
    return hr >= 0 && hr < 5;
  });
  const londonBars = priorSessionBars.filter((b) => {
    const hr = new Date(Number(b.time) * 1000).getUTCHours();
    return hr >= 7 && hr < 10;
  });

  let lastBullSweepIdx = -1;
  let lastBearSweepIdx = -1;
  const sweepScanStart = Math.max(0, candles.length - 16);
  for (let i = sweepScanStart; i < candles.length; i += 1) {
    const b = candles[i];
    for (const sessionSet of [asiaBars, londonBars]) {
      if (sessionSet.length >= 3) {
        const sHigh = Math.max(...sessionSet.map((x) => x.high));
        const sLow = Math.min(...sessionSet.map((x) => x.low));
        if (b.low < sLow * 0.9999 && b.close > sLow) lastBullSweepIdx = Math.max(lastBullSweepIdx, i);
        if (b.high > sHigh * 1.0001 && b.close < sHigh) lastBearSweepIdx = Math.max(lastBearSweepIdx, i);
      }
    }
  }
  for (const s of recentSweeps) {
    const idx = candles.findIndex((c) => c.time === s.time);
    if (idx >= 0) {
      if (s.direction === 'bull') lastBullSweepIdx = Math.max(lastBullSweepIdx, idx);
      if (s.direction === 'bear') lastBearSweepIdx = Math.max(lastBearSweepIdx, idx);
    }
  }

  let bullSweep = false;
  let bearSweep = false;
  if (lastBullSweepIdx >= 0 && lastBearSweepIdx >= 0) {
    if (lastBullSweepIdx > lastBearSweepIdx) bullSweep = true;
    else if (lastBearSweepIdx > lastBullSweepIdx) bearSweep = true;
    else if (lastClose >= (candles[candles.length - 1]?.open ?? lastClose)) bullSweep = true;
    else bearSweep = true;
  } else if (lastBullSweepIdx >= 0) {
    bullSweep = true;
  } else if (lastBearSweepIdx >= 0) {
    bearSweep = true;
  }

  // =========================================================================
  // 3. MSS + Displacement (Impulsive BOS / CHoCH confirmation)
  // =========================================================================
  const breaks = structure?.breaks ?? [];
  const latestBreak = breaks[breaks.length - 1] ?? null;
  const recentWindowStartTs = candles[Math.max(0, candles.length - 12)].time;
  const recentBreaks = breaks.filter((b) => b.t2 >= recentWindowStartTs);
  const hasWhipsawBreaks =
    recentBreaks.some((b) => b.direction === 'bull') &&
    recentBreaks.some((b) => b.direction === 'bear') &&
    recentBreaks.length >= 3;

  const displacementWindow = candles.slice(-10);
  const hasBullDisplacement = displacementWindow.some((b) => {
    const rng = Math.max(1e-6, b.high - b.low);
    const body = b.close - b.open;
    return body >= atr14 * 0.58 && body / rng >= 0.52;
  });
  const hasBearDisplacement = displacementWindow.some((b) => {
    const rng = Math.max(1e-6, b.high - b.low);
    const body = b.open - b.close;
    return body >= atr14 * 0.58 && body / rng >= 0.52;
  });

  const bullStructBase =
    !hasWhipsawBreaks &&
    Boolean(structure) &&
    (latestBreak?.direction === 'bull' ||
      (structure!.smc.trend === 1 &&
        (structure!.smc.lastLowLabel === 'HL' || structure!.smc.lastHighLabel === 'HH')));
  const bearStructBase =
    !hasWhipsawBreaks &&
    Boolean(structure) &&
    (latestBreak?.direction === 'bear' ||
      (structure!.smc.trend === -1 &&
        (structure!.smc.lastHighLabel === 'LH' || structure!.smc.lastLowLabel === 'LL')));

  let bullMssDispPass = false;
  let bearMssDispPass = false;
  if (latestBreak?.direction === 'bull' && hasBullDisplacement && !hasBearDisplacement) {
    bullMssDispPass = true;
  } else if (latestBreak?.direction === 'bear' && hasBearDisplacement && !hasBullDisplacement) {
    bearMssDispPass = true;
  } else if (bullStructBase && hasBullDisplacement && !hasBearDisplacement) {
    bullMssDispPass = true;
  } else if (bearStructBase && hasBearDisplacement && !hasBullDisplacement) {
    bearMssDispPass = true;
  }

  // =========================================================================
  // 4. SMT Divergence (Cross-Pair Correlation + RSI Fallback)
  // =========================================================================
  const rsiArr = calcRsiSeries(candles, 14);
  const rsiByTime = new Map(rsiArr.map((r) => [r.time, r.value]));
  const rsi14 = rsiArr[rsiArr.length - 1]?.value ?? 50;
  const rsiPrev = rsiArr[Math.max(0, rsiArr.length - 4)]?.value ?? rsi14;

  let bullishRsiDiv = false;
  let bearishRsiDiv = false;
  const divStart = Math.max(2, candles.length - 40);
  const localLows: Array<{ idx: number; price: number; rsi: number }> = [];
  const localHighs: Array<{ idx: number; price: number; rsi: number }> = [];
  for (let i = divStart; i < candles.length - 1; i += 1) {
    const r = rsiByTime.get(candles[i].time);
    if (r === undefined) continue;
    if (candles[i].low <= candles[i - 1].low && candles[i].low <= candles[i + 1].low) {
      localLows.push({ idx: i, price: candles[i].low, rsi: r });
    }
    if (candles[i].high >= candles[i - 1].high && candles[i].high >= candles[i + 1].high) {
      localHighs.push({ idx: i, price: candles[i].high, rsi: r });
    }
  }
  if (localLows.length >= 2) {
    const l2 = localLows[localLows.length - 1];
    const l1 = localLows[localLows.length - 2];
    if (
      l2.idx >= candles.length - 14 &&
      l2.idx - l1.idx >= 4 &&
      l2.price <= l1.price + atr14 * 0.15 &&
      l2.rsi > l1.rsi + 2.0 &&
      l1.rsi <= 48 &&
      rsi14 < 68
    ) {
      bullishRsiDiv = true;
    }
  }
  if (localHighs.length >= 2) {
    const h2 = localHighs[localHighs.length - 1];
    const h1 = localHighs[localHighs.length - 2];
    if (
      h2.idx >= candles.length - 14 &&
      h2.idx - h1.idx >= 4 &&
      h2.price >= h1.price - atr14 * 0.15 &&
      h2.rsi < h1.rsi - 2.0 &&
      h1.rsi >= 52 &&
      rsi14 > 32
    ) {
      bearishRsiDiv = true;
    }
  }

  let bullCrossSmt = false;
  let bearCrossSmt = false;
  const smtPeerBars = context?.smtCandles ?? null;
  const peerLabel = context?.smtPeerLabel ?? 'Correlated Peer';
  if (smtPeerBars && smtPeerBars.length >= 24 && candles.length >= 24) {
    const pWin = candles.slice(-28);
    const qWin = smtPeerBars.slice(-28);
    const pSplit = Math.floor(pWin.length * 0.55);
    const qSplit = Math.floor(qWin.length * 0.55);
    if (pSplit >= 6 && qSplit >= 6) {
      const pPriorLow = Math.min(...pWin.slice(0, pSplit).map((b) => b.low));
      const pRecentLow = Math.min(...pWin.slice(pSplit).map((b) => b.low));
      const qPriorLow = Math.min(...qWin.slice(0, qSplit).map((b) => b.low));
      const qRecentLow = Math.min(...qWin.slice(qSplit).map((b) => b.low));

      const pPriorHigh = Math.max(...pWin.slice(0, pSplit).map((b) => b.high));
      const pRecentHigh = Math.max(...pWin.slice(pSplit).map((b) => b.high));
      const qPriorHigh = Math.max(...qWin.slice(0, qSplit).map((b) => b.high));
      const qRecentHigh = Math.max(...qWin.slice(qSplit).map((b) => b.high));

      const pPctMove = (pWin[pWin.length - 1].close - pWin[pSplit].open) / Math.max(1e-6, pWin[pSplit].open);
      const qPctMove = (qWin[qWin.length - 1].close - qWin[qSplit].open) / Math.max(1e-6, qWin[qSplit].open);

      // Classic SMT crack in correlation
      if ((pRecentLow <= pPriorLow && qRecentLow > qPriorLow) || (pRecentLow > pPriorLow && qRecentLow <= qPriorLow)) {
        if (rsi14 >= 42 || pPctMove > -0.001) bullCrossSmt = true;
      }
      if (pPctMove - qPctMove > 0.0018 && bullEmaPass) {
        bullCrossSmt = true;
      }

      if ((pRecentHigh >= pPriorHigh && qRecentHigh < qPriorHigh) || (pRecentHigh < pPriorHigh && qRecentHigh >= qPriorHigh)) {
        if (rsi14 <= 58 || pPctMove < 0.001) bearCrossSmt = true;
      }
      if (qPctMove - pPctMove > 0.0018 && bearEmaPass) {
        bearCrossSmt = true;
      }
    }
  }

  let bullSmtPass = bullCrossSmt || bullishRsiDiv || (rsi14 <= 42 && rsi14 > rsiPrev + 1.2);
  let bearSmtPass = bearCrossSmt || bearishRsiDiv || (rsi14 >= 58 && rsi14 < rsiPrev - 1.2);
  if (bullSmtPass && bearSmtPass) {
    if (rsi14 >= 50 || bullCrossSmt) {
      bearSmtPass = false;
    } else {
      bullSmtPass = false;
    }
  }

  // =========================================================================
  // 5. OTE / FVG Zone (62%–79% Fib Optimal Trade Entry + OB/FVG Tap)
  // =========================================================================
  const recentBars = candles.slice(-6);
  const zonePad = Math.max(atr14 * 0.9, lastClose * 0.0025);

  const bullOb = structure?.orderBlocks.find((ob) => ob.type === 'Bullish' && !ob.mitigated);
  const bearOb = structure?.orderBlocks.find((ob) => ob.type === 'Bearish' && !ob.mitigated);
  const bullFvg = structure?.fvgs.find((f) => f.type === 'Bullish' && !f.mitigated);
  const bearFvg = structure?.fvgs.find((f) => f.type === 'Bearish' && !f.mitigated);

  const isNearBullZone = (z: { low: number; high: number } | undefined) =>
    Boolean(
      z &&
        recentBars.some((b) => b.low <= z.high + zonePad && b.high >= z.low - zonePad * 0.45) &&
        lastClose >= z.low - zonePad * 0.55 &&
        lastClose <= z.high + zonePad * 1.6
    );
  const isNearBearZone = (z: { low: number; high: number } | undefined) =>
    Boolean(
      z &&
        recentBars.some((b) => b.high >= z.low - zonePad && b.low <= z.high + zonePad * 0.45) &&
        lastClose <= z.high + zonePad * 0.55 &&
        lastClose >= z.low - zonePad * 1.6
    );

  const bullObTap = isNearBullZone(bullOb);
  const bullFvgTap = isNearBullZone(bullFvg);
  const bearObTap = isNearBearZone(bearOb);
  const bearFvgTap = isNearBearZone(bearFvg);

  // 62%–79% Fibonacci Optimal Trade Entry (OTE) Check
  const fibWin = candles.slice(-Math.min(candles.length, 54));
  let fibHi = -Infinity;
  let fibLo = Infinity;
  let fibHiIdx = 0;
  let fibLoIdx = 0;
  fibWin.forEach((c, i) => {
    if (c.high > fibHi) {
      fibHi = c.high;
      fibHiIdx = i;
    }
    if (c.low < fibLo) {
      fibLo = c.low;
      fibLoIdx = i;
    }
  });
  const fibRange = fibHi - fibLo;
  let inBullOte = false;
  let inBearOte = false;
  if (fibRange > atr14 * 1.2) {
    if (fibLoIdx < fibHiIdx) {
      const oteHigh = fibHi - fibRange * 0.618;
      const oteLow = fibHi - fibRange * 0.79;
      inBullOte = recentBars.some(
        (b) => b.low <= oteHigh + atr14 * 0.3 && b.high >= oteLow - atr14 * 0.3
      );
    } else if (fibHiIdx < fibLoIdx) {
      const oteLow = fibLo + fibRange * 0.618;
      const oteHigh = fibLo + fibRange * 0.79;
      inBearOte = recentBars.some(
        (b) => b.high >= oteLow - atr14 * 0.3 && b.low <= oteHigh + atr14 * 0.3
      );
    }
  }

  const supportPrice = structure?.smc.supportPrice ?? null;
  const resistancePrice = structure?.smc.resistancePrice ?? null;
  const nearSupport =
    supportPrice !== null &&
    Math.abs(lastClose - supportPrice) <= zonePad * 1.1 &&
    lastClose >= supportPrice - zonePad * 0.5;
  const nearResistance =
    resistancePrice !== null &&
    Math.abs(lastClose - resistancePrice) <= zonePad * 1.1 &&
    lastClose <= resistancePrice + zonePad * 0.5;

  let bullOteFvgPass =
    bullObTap ||
    bullFvgTap ||
    inBullOte ||
    nearSupport ||
    Boolean(structure?.pattern && structure.pattern.info.bias === 'Bullish');
  let bearOteFvgPass =
    bearObTap ||
    bearFvgTap ||
    inBearOte ||
    nearResistance ||
    Boolean(structure?.pattern && structure.pattern.info.bias === 'Bearish');

  if (bullOteFvgPass && bearOteFvgPass) {
    const distSupp = supportPrice !== null ? Math.abs(lastClose - supportPrice) : Infinity;
    const distRes = resistancePrice !== null ? Math.abs(lastClose - resistancePrice) : Infinity;
    if (distSupp < distRes || (bullObTap && !bearObTap) || (bullFvgTap && !bearFvgTap)) {
      bearOteFvgPass = false;
    } else if (distRes < distSupp || (bearObTap && !bullObTap) || (bearFvgTap && !bullFvgTap)) {
      bullOteFvgPass = false;
    } else if (lastClose >= (candles[candles.length - 1]?.open ?? lastClose)) {
      bearOteFvgPass = false;
    } else {
      bullOteFvgPass = false;
    }
  }

  const bullZoneReason = bullFvgTap
    ? 'Demand FVG Tap'
    : inBullOte
      ? '62%–79% OTE Demand Zone'
      : bullObTap
        ? 'Bullish Order Block Tap'
        : 'Support Confluence';
  const bearZoneReason = bearFvgTap
    ? 'Supply FVG Tap'
    : inBearOte
      ? '62%–79% OTE Supply Zone'
      : bearObTap
        ? 'Bearish Order Block Tap'
        : 'Resistance Confluence';

  // =========================================================================
  // 6. CVD + Vol Spike (Institutional Order Flow Imbalance >= 70% + Volume Spike)
  // =========================================================================
  let bullVolSum = 0;
  let bearVolSum = 0;
  for (let i = Math.max(0, candles.length - 14); i < candles.length; i += 1) {
    const c = candles[i];
    const v = c.volume ?? 100;
    if (c.close >= c.open) {
      bullVolSum += v * (1 + Math.abs(c.close - c.open) / Math.max(1e-6, c.high - c.low || 1));
    } else {
      bearVolSum += v * (1 + Math.abs(c.close - c.open) / Math.max(1e-6, c.high - c.low || 1));
    }
  }
  const totalFlow = bullVolSum + bearVolSum || 1;
  const bullCvdPct = Math.round((bullVolSum / totalFlow) * 100);
  const bearCvdPct = Math.round((bearVolSum / totalFlow) * 100);

  const volBaselineBars = candles.slice(-24, -4);
  const avgVol20 =
    volBaselineBars.length > 0
      ? volBaselineBars.reduce((acc, b) => acc + (b.volume ?? 100), 0) / volBaselineBars.length
      : 100;
  const recentVolBars = candles.slice(-5);
  const maxRecentVol = Math.max(...recentVolBars.map((b) => b.volume ?? 100));
  const maxRecentRange = Math.max(...recentVolBars.map((b) => b.high - b.low));
  const hasVolSpike = maxRecentVol >= avgVol20 * 1.15 || maxRecentRange >= atr14 * 1.15;

  const bullCvdVolPass = bullCvdPct >= 70 && hasVolSpike;
  const bearCvdVolPass = bearCvdPct >= 70 && hasVolSpike;

  // =========================================================================
  // 7. Killzone + News Guard (Active Session & Safe From Red-Impact Spikes)
  // =========================================================================
  const nowMs = context?.nowMs ?? Date.now();
  const kz = getInstitutionalKillzone(nowMs);
  const symUpper = (context?.symbol ?? '').toUpperCase();
  const isCryptoPair =
    symUpper.includes('BTC') ||
    symUpper.includes('ETH') ||
    symUpper.includes('SOL') ||
    symUpper.includes('BNB') ||
    symUpper.includes('XRP');
  const utcHr = new Date(nowMs).getUTCHours();
  const inLiquidCryptoWindow = isCryptoPair && (kz.isActiveKillzone || (utcHr >= 0 && utcHr < 5) || hasVolSpike);
  const inSession = kz.isActiveKillzone || inLiquidCryptoWindow;
  const newsSafe = context?.newsSafe ?? true;
  const killzoneNewsPass = inSession && newsSafe;

  // =========================================================================
  // STRICT DIRECTIONAL SCORING:
  // Count Bullish vs Bearish checks separately.
  // Clean BUY: at least 4/7 Bullish AND bullCount - bearCount >= 2.
  // Clean SELL: at least 4/7 Bearish AND bearCount - bullCount >= 2.
  // =========================================================================
  const buyFactors = [
    bullHtfBiasPass,  // 1. HTF Bias (1H/4H)
    bullSweep,        // 2. Liquidity Sweep
    bullMssDispPass,  // 3. MSS + Displacement
    bullSmtPass,      // 4. SMT Divergence
    bullOteFvgPass,   // 5. OTE / FVG Zone
    bullCvdVolPass,   // 6. CVD + Vol Spike
    killzoneNewsPass, // 7. Killzone + News Guard
  ];
  const sellFactors = [
    bearHtfBiasPass,
    bearSweep,
    bearMssDispPass,
    bearSmtPass,
    bearOteFvgPass,
    bearCvdVolPass,
    killzoneNewsPass,
  ];

  const bullCount = buyFactors.filter(Boolean).length;
  const bearCount = sellFactors.filter(Boolean).length;

  const isBuyClean = bullCount >= 4 && bullCount - bearCount >= 2;
  const isSellClean = bearCount >= 4 && bearCount - bullCount >= 2;
  const actionable = isBuyClean || isSellClean;

  const dominantSide: 'BUY' | 'SELL' = isBuyClean
    ? 'BUY'
    : isSellClean
      ? 'SELL'
      : bullCount >= bearCount
        ? 'BUY'
        : 'SELL';

  const matchedCount = dominantSide === 'BUY' ? bullCount : bearCount;
  const opposingCount = dominantSide === 'BUY' ? bearCount : bullCount;
  const direction: 'BUY' | 'SELL' | 'WAIT' = actionable ? dominantSide : 'WAIT';

  const confidenceByCount: Record<number, number> = {
    7: 97,
    6: 91,
    5: 84,
    4: 75,
    3: 52,
    2: 34,
    1: 18,
    0: 10,
  };
  const totalScore = actionable
    ? confidenceByCount[matchedCount] ?? 75
    : Math.min(52, confidenceByCount[matchedCount] ?? 18);

  const grade: AiScalpAnalysisState['grade'] =
    matchedCount >= 6 && actionable
      ? 'A+ High Probability'
      : matchedCount >= 4 && actionable
        ? 'B Moderate'
        : 'WAIT — Low Probability';

  let verdictLabel: string;
  if (actionable) {
    if (dominantSide === 'BUY') {
      verdictLabel =
        matchedCount >= 7
          ? 'ULTRA-MAX BUY (7/7)'
          : matchedCount >= 6
            ? 'SNIPER BUY (6/7)'
            : `INSTITUTIONAL BUY (${matchedCount}/7)`;
    } else {
      verdictLabel =
        matchedCount >= 7
          ? 'ULTRA-MAX SELL (7/7)'
          : matchedCount >= 6
            ? 'SNIPER SELL (6/7)'
            : `INSTITUTIONAL SELL (${matchedCount}/7)`;
    }
  } else if (bullCount >= 4 || bearCount >= 4) {
    verdictLabel = `CONFLICTING SIGNALS (${bullCount}B vs ${bearCount}S)`;
  } else {
    verdictLabel = 'WAITING FOR 4/7 CONFLUENCE';
  }

  const isBuyTarget = dominantSide === 'BUY';
  const bullMssReason =
    latestBreak?.direction === 'bull'
      ? `Bullish ${latestBreak.kind} + Displacement`
      : 'Bullish Structure + Impulse';
  const bearMssReason =
    latestBreak?.direction === 'bear'
      ? `Bearish ${latestBreak.kind} + Displacement`
      : 'Bearish Structure + Impulse';

  const rules: AiConfluenceRule[] = [
    {
      id: 'htf',
      label: 'HTF Bias (1H/4H)',
      passed: isBuyTarget ? bullHtfBiasPass : bearHtfBiasPass,
      detail: isBuyTarget
        ? bullHtfBiasPass
          ? fullBullStack
            ? `1H/4H Bullish Stack aligned`
            : `1H/4H Bullish Bias confirmed`
          : `No 1H/4H Bullish Alignment`
        : bearHtfBiasPass
          ? fullBearStack
            ? `1H/4H Bearish Stack aligned`
            : `1H/4H Bearish Bias confirmed`
          : `No 1H/4H Bearish Alignment`,
      shortReason: 'HTF Bias (1H/4H)',
    },
    {
      id: 'liquidity_sweep',
      label: 'Liquidity Sweep',
      passed: isBuyTarget ? bullSweep : bearSweep,
      detail: isBuyTarget
        ? bullSweep ? 'SSL / Asia-London Low Swept' : 'No Sell-Side Sweep'
        : bearSweep ? 'BSL / Asia-London High Swept' : 'No Buy-Side Sweep',
      shortReason: 'Liquidity Sweep',
    },
    {
      id: 'structure',
      label: 'MSS + Displacement',
      passed: isBuyTarget ? bullMssDispPass : bearMssDispPass,
      detail: isBuyTarget
        ? bullMssDispPass ? bullMssReason : 'No Bullish MSS + Displacement'
        : bearMssDispPass ? bearMssReason : 'No Bearish MSS + Displacement',
      shortReason: 'MSS + Displacement',
    },
    {
      id: 'smt_divergence',
      label: 'SMT Divergence',
      passed: isBuyTarget ? bullSmtPass : bearSmtPass,
      detail: isBuyTarget
        ? bullCrossSmt
          ? `Bullish SMT vs ${peerLabel}`
          : bullishRsiDiv
            ? 'Bullish Momentum SMT'
            : 'No Bullish SMT Divergence'
        : bearCrossSmt
          ? `Bearish SMT vs ${peerLabel}`
          : bearishRsiDiv
            ? 'Bearish Momentum SMT'
            : 'No Bearish SMT Divergence',
      shortReason: 'SMT Divergence',
    },
    {
      id: 'pattern_fvg',
      label: 'OTE / FVG Zone',
      passed: isBuyTarget ? bullOteFvgPass : bearOteFvgPass,
      detail: isBuyTarget
        ? bullOteFvgPass ? bullZoneReason : 'Not in 62–79% OTE / Demand FVG'
        : bearOteFvgPass ? bearZoneReason : 'Not in 62–79% OTE / Supply FVG',
      shortReason: 'OTE / FVG Zone',
    },
    {
      id: 'cvd_delta',
      label: 'CVD + Vol Spike',
      passed: isBuyTarget ? bullCvdVolPass : bearCvdVolPass,
      detail: isBuyTarget
        ? `CVD Buy ${bullCvdPct}%${hasVolSpike ? ' + Vol Spike' : ' (Low Vol)'}`
        : `CVD Sell ${bearCvdPct}%${hasVolSpike ? ' + Vol Spike' : ' (Low Vol)'}`,
      shortReason: 'CVD + Vol Spike',
    },
    {
      id: 'killzone_news',
      label: 'Killzone + News Guard',
      passed: killzoneNewsPass,
      detail: !newsSafe
        ? context?.newsReason ?? 'Blocked: Red-Impact News Spike'
        : inSession
          ? `${kz.name} · News Safe`
          : `Outside Active Killzone (${kz.countdownText})`,
      shortReason: 'Killzone + News Guard',
    },
  ];

  // Crisp, exact 7-item checklist with zero truncation
  const whySignals = rules.map((r) => ({
    id: r.id,
    text: r.shortReason,
    passed: r.passed,
  }));

  // =========================================================================
  // DYNAMIC SL / TP1 / TP2 CALCULATION
  // =========================================================================
  let swingAnchor: number | null = null;
  let entry: number | null = null;
  let sl: number | null = null;
  let tp1: number | null = null;
  let tp2: number | null = null;

  if (actionable) {
    entry = Number(lastClose.toFixed(precision));
    if (dominantSide === 'BUY') {
      const swingLowsBelow = (structure?.swings ?? [])
        .filter((s) => (s.label === 'HL' || s.label === 'LL') && s.price <= lastClose)
        .map((s) => s.price);
      const fallbackLow = Math.min(...candles.slice(-18).map((b) => b.low));
      const nearestSwingLow =
        swingLowsBelow.length > 0 ? swingLowsBelow[swingLowsBelow.length - 1] : fallbackLow;
      const clampedSwing = Math.max(
        lastClose - atr14 * 2.5,
        Math.min(lastClose - atr14 * 0.15, nearestSwingLow)
      );
      swingAnchor = Number(clampedSwing.toFixed(precision));
      const rawSl = clampedSwing - atr14 * 1.4;
      sl = Number(Math.max(1e-4, rawSl).toFixed(precision));
      const risk = Math.max(atr14 * 1.4, entry - sl);
      tp1 = Number((entry + risk * 1.5).toFixed(precision));
      tp2 = Number((entry + risk * 2.8).toFixed(precision));
    } else {
      const swingHighsAbove = (structure?.swings ?? [])
        .filter((s) => (s.label === 'LH' || s.label === 'HH') && s.price >= lastClose)
        .map((s) => s.price);
      const fallbackHigh = Math.max(...candles.slice(-18).map((b) => b.high));
      const nearestSwingHigh =
        swingHighsAbove.length > 0 ? swingHighsAbove[swingHighsAbove.length - 1] : fallbackHigh;
      const clampedSwing = Math.min(
        lastClose + atr14 * 2.5,
        Math.max(lastClose + atr14 * 0.15, nearestSwingHigh)
      );
      swingAnchor = Number(clampedSwing.toFixed(precision));
      const rawSl = clampedSwing + atr14 * 1.4;
      sl = Number(rawSl.toFixed(precision));
      const risk = Math.max(atr14 * 1.4, sl - entry);
      tp1 = Number(Math.max(1e-4, entry - risk * 1.5).toFixed(precision));
      tp2 = Number(Math.max(1e-4, entry - risk * 2.8).toFixed(precision));
    }
  }

  const cvdDomPct = isBuyTarget ? bullCvdPct : bearCvdPct;
  const missingLabels = rules.filter((r) => !r.passed).map((r) => r.label);
  const drivers: string[] = [];
  if (isBuyTarget ? bullHtfBiasPass : bearHtfBiasPass) {
    drivers.push(`higher-timeframe 1H/4H trend aligns ${isBuyTarget ? 'bullish' : 'bearish'}`);
  }
  if (isBuyTarget ? bullSweep : bearSweep) {
    drivers.push(
      isBuyTarget ? 'price just swept sell-side stops below key support' : 'price just swept buy-side liquidity above resistance'
    );
  }
  if (isBuyTarget ? bullMssDispPass : bearMssDispPass) {
    drivers.push(
      isBuyTarget ? 'buyers displaced higher with a bullish structure break' : 'sellers displaced lower with a bearish structure break'
    );
  }
  if (isBuyTarget ? bullOteFvgPass : bearOteFvgPass) {
    drivers.push(
      isBuyTarget ? 'candles tapped a discounted FVG / OTE demand pocket' : 'candles rejected off an OTE / FVG supply zone'
    );
  }
  if (isBuyTarget ? bullCvdVolPass : bearCvdVolPass) {
    drivers.push(`order-flow volume confirms ${cvdDomPct}% ${isBuyTarget ? 'buyer' : 'seller'} control`);
  }
  if (isBuyTarget ? bullSmtPass : bearSmtPass) {
    drivers.push(`correlated ${peerLabel} shows clear SMT divergence`);
  }

  const leadDriver = drivers[0] ?? `${matchedCount}/7 confluence checks align ${isBuyTarget ? 'bullish' : 'bearish'}`;
  const secondDriver = drivers[1] ? ` while ${drivers[1]}` : '';
  const rsiContext = `RSI(14) at ${rsi14.toFixed(0)}`;
  const slText = sl !== null ? sl.toFixed(precision) : lastClose.toFixed(precision);
  const tp1Text = tp1 !== null ? tp1.toFixed(precision) : lastClose.toFixed(precision);
  const tp2Text = tp2 !== null ? tp2.toFixed(precision) : lastClose.toFixed(precision);

  const capFirst = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const reason = actionable
    ? `${capFirst(leadDriver)}${secondDriver} (${rsiContext}). Setup targets TP1 at ${tp1Text} and TP2 at ${tp2Text}, protected by SL invalidation at ${slText}.`
    : (bullCount >= 4 || bearCount >= 4)
      ? `Two-sided market flow (${bullCount} bullish vs ${bearCount} bearish checks). Institutional engine holds execution locked until a clear 2-point directional lead is established.`
      : `Early ${dominantSide === 'BUY' ? 'bullish' : 'bearish'} lean (${matchedCount}/7, ${rsiContext}), but ${
          missingLabels.slice(0, 2).join(' and ') || 'additional confluence'
        } remain unconfirmed. Execution stays locked until at least 4/7 directional filters align.`;

  const stage1Passed = isBuyTarget ? bullOteFvgPass || bullSweep : bearOteFvgPass || bearSweep;
  const stage2Passed = actionable;
  const twoStage: TwoStageConfirmation = {
    stage1Passed,
    stage2Passed,
    statusLabel: actionable
      ? `${matchedCount}/7 Institutional Confluence Ready`
      : (bullCount >= 4 || bearCount >= 4)
        ? `Conflicting Flow (${bullCount}B vs ${bearCount}S) — Waiting 2pt Lead`
        : stage1Passed
          ? 'Stage 1: Liquidity/Zone Active (Awaiting 4/7)'
          : 'Scanning 7 Institutional Confluence Layers',
    detail: reason,
  };

  return {
    timeframe,
    score: totalScore,
    grade,
    actionable,
    direction,
    verdictLabel,
    confluenceCount: matchedCount,
    maxConfluence: 7,
    atr14,
    swingAnchor,
    entry,
    sl,
    tp1,
    tp2,
    rsi14,
    ema20,
    ema50,
    ema200,
    htfBias,
    htfLabel,
    twoStage,
    reason,
    whySignals,
    rules,
  };
}

/**
 * Causal 100-candle historical backtest simulating AI Sniper setups (TP1 1.5R vs SL 1.0R)
 * purely on real historical OHLC bars with zero look-ahead bias.
 */
export function run100CandleBacktest(rawCandles: TerminalCandle[]): BacktestSummary {
  const windowCandles = rawCandles.length > 145 ? rawCandles.slice(-145) : rawCandles;
  const scanned = Math.min(100, Math.max(0, windowCandles.length - 30));
  if (windowCandles.length < 40) {
    return { candlesScanned: windowCandles.length, tradesTested: 0, wins: 0, losses: 0, winRatePct: 0, profitFactor: 0 };
  }

  const ema20Arr = calcEmaSeries(windowCandles, 20);
  const ema50Arr = calcEmaSeries(windowCandles, 50);
  const rsiArr = calcRsiSeries(windowCandles, 14);

  const ema20ByTime = new Map(ema20Arr.map((p) => [p.time, p.value]));
  const ema50ByTime = new Map(ema50Arr.map((p) => [p.time, p.value]));
  const rsiByTime = new Map(rsiArr.map((p) => [p.time, p.value]));

  let wins = 0;
  let losses = 0;
  let cooldownUntil = -1;
  const startIdx = Math.max(25, windowCandles.length - 105);

  for (let i = startIdx; i < windowCandles.length - 6; i += 1) {
    if (i < cooldownUntil) continue;
    const bar = windowCandles[i];
    const e20 = ema20ByTime.get(bar.time);
    const e50 = ema50ByTime.get(bar.time) ?? e20;
    const rsi = rsiByTime.get(bar.time) ?? 50;
    if (e20 === undefined || e50 === undefined) continue;

    const range = Math.max(1e-6, bar.high - bar.low);
    const body = Math.abs(bar.close - bar.open);
    const bodyRatio = body / range;

    let side: 'BUY' | 'SELL' | null = null;
    if (e20 > e50 && bar.close > bar.open && bodyRatio >= 0.42 && rsi >= 46 && rsi <= 72) {
      side = 'BUY';
    } else if (e20 < e50 && bar.close < bar.open && bodyRatio >= 0.42 && rsi <= 54 && rsi >= 28) {
      side = 'SELL';
    }
    if (!side) continue;

    // Causal 14-bar ATR
    let atrSum = 0;
    for (let k = Math.max(0, i - 13); k <= i; k += 1) {
      atrSum += Math.max(windowCandles[k].high - windowCandles[k].low, bar.close * 0.0003);
    }
    const atr = atrSum / 14;
    const slDist = Math.max(bar.close * 0.0008, atr * 1.2);
    const entry = bar.close;
    const sl = side === 'BUY' ? entry - slDist : entry + slDist;
    const tp = side === 'BUY' ? entry + slDist * 1.5 : entry - slDist * 1.5;

    let outcome: 'win' | 'loss' | null = null;
    for (let f = i + 1; f <= Math.min(windowCandles.length - 1, i + 18); f += 1) {
      const fwd = windowCandles[f];
      if (side === 'BUY') {
        if (fwd.low <= sl) {
          outcome = 'loss';
          break;
        }
        if (fwd.high >= tp) {
          outcome = 'win';
          break;
        }
      } else {
        if (fwd.high >= sl) {
          outcome = 'loss';
          break;
        }
        if (fwd.low <= tp) {
          outcome = 'win';
          break;
        }
      }
    }

    if (outcome === 'win') {
      wins += 1;
      cooldownUntil = i + 4;
    } else if (outcome === 'loss') {
      losses += 1;
      cooldownUntil = i + 4;
    }
  }

  const tradesTested = wins + losses;
  const winRatePct = tradesTested > 0 ? Number(((wins / tradesTested) * 100).toFixed(1)) : 0;
  const grossWin = wins * 1.5;
  const grossLoss = Math.max(0.5, losses * 1.0);
  const profitFactor = tradesTested > 0 ? Number((grossWin / grossLoss).toFixed(2)) : 0;

  return {
    candlesScanned: scanned,
    tradesTested,
    wins,
    losses,
    winRatePct,
    profitFactor,
  };
}

export interface InstitutionalKillzoneState {
  name: 'London Killzone' | 'NY Open Killzone' | 'London Close' | 'Asian Range' | 'Pre-Killzone';
  isActiveKillzone: boolean;
  statusText: string;
  countdownText: string;
  volatilityLabel: 'High Institutional Flow' | 'Moderate Flow' | 'Low / Range Flow';
}

export function getInstitutionalKillzone(nowMs = Date.now()): InstitutionalKillzoneState {
  const d = new Date(nowMs);
  const secOfDay = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();

  const fmtRem = (secs: number) => {
    const s = Math.max(0, secs);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  // London Killzone: 07:00 - 10:00 UTC
  if (secOfDay >= 7 * 3600 && secOfDay < 10 * 3600) {
    return {
      name: 'London Killzone',
      isActiveKillzone: true,
      statusText: 'ACTIVE NOW (07:00–10:00 UTC)',
      countdownText: `Ends in ${fmtRem(10 * 3600 - secOfDay)}`,
      volatilityLabel: 'High Institutional Flow',
    };
  }
  // NY Open Killzone: 12:00 - 15:00 UTC
  if (secOfDay >= 12 * 3600 && secOfDay < 15 * 3600) {
    return {
      name: 'NY Open Killzone',
      isActiveKillzone: true,
      statusText: 'ACTIVE NOW (12:00–15:00 UTC)',
      countdownText: `Ends in ${fmtRem(15 * 3600 - secOfDay)}`,
      volatilityLabel: 'High Institutional Flow',
    };
  }
  // London Close Killzone: 15:00 - 17:00 UTC
  if (secOfDay >= 15 * 3600 && secOfDay < 17 * 3600) {
    return {
      name: 'London Close',
      isActiveKillzone: true,
      statusText: 'ACTIVE NOW (15:00–17:00 UTC)',
      countdownText: `Ends in ${fmtRem(17 * 3600 - secOfDay)}`,
      volatilityLabel: 'Moderate Flow',
    };
  }
  // Asian Accumulation: 00:00 - 05:00 UTC
  if (secOfDay >= 0 && secOfDay < 5 * 3600) {
    return {
      name: 'Asian Range',
      isActiveKillzone: false,
      statusText: 'Asian Accumulation (00:00–05:00 UTC)',
      countdownText: `London in ${fmtRem(7 * 3600 - secOfDay)}`,
      volatilityLabel: 'Low / Range Flow',
    };
  }

  // Between sessions: compute next killzone (07:00, 12:00, or next day 07:00 UTC)
  let nextSec = 7 * 3600;
  let nextName = 'London';
  if (secOfDay < 7 * 3600) {
    nextSec = 7 * 3600;
    nextName = 'London';
  } else if (secOfDay < 12 * 3600) {
    nextSec = 12 * 3600;
    nextName = 'NY Open';
  } else {
    nextSec = 24 * 3600 + 7 * 3600;
    nextName = 'London';
  }

  return {
    name: 'Pre-Killzone',
    isActiveKillzone: false,
    statusText: 'Waiting for Next Killzone',
    countdownText: `${nextName} in ${fmtRem(nextSec - secOfDay)}`,
    volatilityLabel: 'Moderate Flow',
  };
}

export function calcRiskBasedLotSize(params: {
  equity: number;
  riskPct: number;
  entryPrice: number;
  slPrice: number | null;
  contractSize: number;
  fallbackSlPct?: number;
}): { lots: number; riskUsd: number; slDistance: number } {
  const safeEquity = Math.max(0, params.equity);
  const riskUsd = Number(((safeEquity * params.riskPct) / 100).toFixed(2));
  const slDist =
    params.slPrice !== null && Number.isFinite(params.slPrice) && Math.abs(params.entryPrice - params.slPrice) > 0
      ? Math.abs(params.entryPrice - params.slPrice)
      : Math.max(1e-4, params.entryPrice * (params.fallbackSlPct ?? 0.0025));
  const dollarPerLot = Math.max(1e-4, slDist * params.contractSize);
  const rawLots = riskUsd / dollarPerLot;
  const clampedLots = Math.max(0.01, Number(rawLots.toFixed(2)));
  return {
    lots: Number.isFinite(clampedLots) ? clampedLots : 0.01,
    riskUsd,
    slDistance: slDist,
  };
}

export interface AiTradeCoachReport {
  totalTrades: number;
  winRatePct: number;
  netPnl: number;
  avgWin: number;
  avgLoss: number;
  tips: [string, string];
}

export function analyzeDemoTradeHistory(
  history: Array<{ symbol: string; side: 'BUY' | 'SELL'; lots: number; pnl: number }>,
  openPositionsCount: number,
  equity: number
): AiTradeCoachReport {
  const totalTrades = history.length;
  if (totalTrades === 0) {
    return {
      totalTrades: 0,
      winRatePct: 0,
      netPnl: 0,
      avgWin: 0,
      avgLoss: 0,
      tips: [
        'Use the 1% Risk Lot Calculator and wait for 2-Stage S/R confirmation before opening your first position.',
        'Always attach Tight SL and TP1/TP2 via drag handles or "Apply Setup to Chart" to preserve your $1,000 capital.',
      ],
    };
  }

  const wins = history.filter((t) => t.pnl > 0);
  const losses = history.filter((t) => t.pnl < 0);
  const netPnl = Number(history.reduce((s, t) => s + t.pnl, 0).toFixed(2));
  const winRatePct = Number(((wins.length / totalTrades) * 100).toFixed(1));
  const avgWin = wins.length > 0 ? Number((wins.reduce((s, t) => s + t.pnl, 0) / wins.length).toFixed(2)) : 0;
  const avgLoss = losses.length > 0 ? Number((Math.abs(losses.reduce((s, t) => s + t.pnl, 0)) / losses.length).toFixed(2)) : 0;
  const maxLotUsed = Math.max(...history.map((t) => t.lots));

  const tip1 =
    avgLoss > avgWin && losses.length > 0
      ? `Your average loss ($${avgLoss.toFixed(2)}) exceeds your average win ($${avgWin.toFixed(2)}) — use BE at +1R and 50% Partial Close at TP1.`
      : winRatePct >= 55
        ? `Strong ${winRatePct}% win rate across ${totalTrades} trades — keep trailing Stop Loss (TS) active to maximize 2.5R runners.`
        : `Win rate is ${winRatePct}% (${wins.length}W/${losses.length}L) — filter trades through 15m/1H HTF alignment and avoid entries within 15m of High-Impact News.`;

  const tip2 =
    maxLotUsed >= 0.5 && equity <= 1500
      ? `Detected ${maxLotUsed.toFixed(2)} lot sizing on ~$${equity.toFixed(0)} equity — cap risk at 1%–2% per trade to avoid steep drawdowns.`
      : openPositionsCount > 2
        ? `You currently have ${openPositionsCount} open positions — avoid stacking correlated USD/Gold risk simultaneously.`
        : netPnl >= 0
          ? `Net profit is +$${netPnl.toFixed(2)} — focus execution during London (07:00 UTC) and NY Open (12:00 UTC) Killzones for cleanest liquidity.`
          : `Focus only on Grade A+ setups (≥75% confluence) during active Killzones until equity recovers above $1,000.`;

  return {
    totalTrades,
    winRatePct,
    netPnl,
    avgWin,
    avgLoss,
    tips: [tip1, tip2],
  };
}

export interface SupertrendPoint {
  time: UTCTimestamp;
  value: number;
  trend: 1 | -1;
  signal?: 'BUY' | 'SELL';
}

export function calcSupertrendSeries(
  candles: TerminalCandle[],
  period = 10,
  multiplier = 3
): SupertrendPoint[] {
  const n = candles.length;
  if (n < period + 2) return [];

  const tr: number[] = new Array(n).fill(0);
  tr[0] = Math.max(0, candles[0].high - candles[0].low);
  for (let i = 1; i < n; i += 1) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }

  // Wilder ATR
  const atr: number[] = new Array(n).fill(0);
  let initSum = 0;
  for (let i = 0; i < period; i += 1) initSum += tr[i];
  atr[period - 1] = initSum / period;
  for (let i = period; i < n; i += 1) {
    atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
  }

  const out: SupertrendPoint[] = [];
  let finalUpper = 0;
  let finalLower = 0;
  let trend: 1 | -1 = 1;

  for (let i = period - 1; i < n; i += 1) {
    const c = candles[i];
    const hl2 = (c.high + c.low) * 0.5;
    const basicUpper = hl2 + multiplier * atr[i];
    const basicLower = hl2 - multiplier * atr[i];

    if (i === period - 1) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trend = c.close >= hl2 ? 1 : -1;
      out.push({
        time: c.time,
        value: trend === 1 ? finalLower : finalUpper,
        trend,
      });
      continue;
    }

    const prevClose = candles[i - 1].close;
    finalUpper = basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
    finalLower = basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;

    const prevTrend = trend;
    if (prevTrend === 1) {
      trend = c.close < finalLower ? -1 : 1;
    } else {
      trend = c.close > finalUpper ? 1 : -1;
    }

    const signal: 'BUY' | 'SELL' | undefined =
      trend !== prevTrend ? (trend === 1 ? 'BUY' : 'SELL') : undefined;

    out.push({
      time: c.time,
      value: trend === 1 ? finalLower : finalUpper,
      trend,
      signal,
    });
  }

  return out;
}

export interface IchimokuPoint {
  time: UTCTimestamp;
  tenkan: number | null;
  kijun: number | null;
  spanA: number | null;
  spanB: number | null;
  chikou: number | null;
}

export function calcIchimokuSeries(
  candles: TerminalCandle[],
  tenkanPeriod = 9,
  kijunPeriod = 26,
  spanBPeriod = 52
): IchimokuPoint[] {
  const n = candles.length;
  if (n < 10) return [];

  const donchianMid = (endIdx: number, len: number): number | null => {
    if (endIdx < len - 1) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = endIdx - len + 1; k <= endIdx; k += 1) {
      if (candles[k].high > hi) hi = candles[k].high;
      if (candles[k].low < lo) lo = candles[k].low;
    }
    return Number.isFinite(hi) && Number.isFinite(lo) ? (hi + lo) * 0.5 : null;
  };

  const rawTenkan: Array<number | null> = new Array(n).fill(null);
  const rawKijun: Array<number | null> = new Array(n).fill(null);
  const rawSpanB: Array<number | null> = new Array(n).fill(null);

  for (let i = 0; i < n; i += 1) {
    rawTenkan[i] = donchianMid(i, tenkanPeriod);
    rawKijun[i] = donchianMid(i, kijunPeriod);
    rawSpanB[i] = donchianMid(i, spanBPeriod);
  }

  // Standard +26 bar displacement for Senkou Span A & B and -26 for Chikou
  const displacement = kijunPeriod;
  const out: IchimokuPoint[] = [];

  for (let i = 0; i < n; i += 1) {
    const srcIdx = i - displacement;
    const srcT = srcIdx >= 0 ? rawTenkan[srcIdx] : null;
    const srcK = srcIdx >= 0 ? rawKijun[srcIdx] : null;
    const spanA = srcT !== null && srcK !== null ? (srcT + srcK) * 0.5 : null;
    const spanB = srcIdx >= 0 ? rawSpanB[srcIdx] : null;
    const chikou = i + displacement < n ? candles[i + displacement].close : null;

    out.push({
      time: candles[i].time,
      tenkan: rawTenkan[i],
      kijun: rawKijun[i],
      spanA,
      spanB,
      chikou,
    });
  }

  return out;
}

export function calcBollingerSqueezeTimes(
  candles: TerminalCandle[],
  period = 20,
  bbMult = 2,
  kcMult = 1.5
): Map<number, boolean> {
  const squeezeMap = new Map<number, boolean>();
  const n = candles.length;
  if (n < period) return squeezeMap;

  const tr: number[] = new Array(n).fill(0);
  tr[0] = Math.max(0, candles[0].high - candles[0].low);
  for (let i = 1; i < n; i += 1) {
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }

  let sumClose = 0;
  let sumCloseSq = 0;
  let sumTr = 0;
  for (let i = 0; i < n; i += 1) {
    const c = candles[i].close;
    sumClose += c;
    sumCloseSq += c * c;
    sumTr += tr[i];
    if (i >= period) {
      const dropC = candles[i - period].close;
      sumClose -= dropC;
      sumCloseSq -= dropC * dropC;
      sumTr -= tr[i - period];
    }
    if (i >= period - 1) {
      const mean = sumClose / period;
      const variance = Math.max(0, sumCloseSq / period - mean * mean);
      const std = Math.sqrt(variance);
      const atr = sumTr / period;
      const bbHalf = bbMult * std;
      const kcHalf = kcMult * atr;
      // Bollinger Squeeze: BB bands compressed inside Keltner Channels
      squeezeMap.set(Number(candles[i].time), bbHalf > 0 && bbHalf <= kcHalf);
    }
  }
  return squeezeMap;
}

export interface VwapBandPoint {
  time: UTCTimestamp;
  vwap: number;
  sd1Upper: number;
  sd1Lower: number;
  sd2Upper: number;
  sd2Lower: number;
}

export function calcVwapBandsSeries(candles: TerminalCandle[]): VwapBandPoint[] {
  const n = candles.length;
  if (n < 2) return [];

  const out: VwapBandPoint[] = [];
  let currentDay = '';
  let cumPV = 0;
  let cumV = 0;
  let cumPV2 = 0;

  // Detect if candles span <= 1 bar per day (daily/weekly); if so use rolling 30-bar anchor
  const avgStep = n >= 3 ? (Number(candles[n - 1].time) - Number(candles[0].time)) / (n - 1) : 900;
  const useSessionReset = avgStep < 43_200;

  for (let i = 0; i < n; i += 1) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume && Number.isFinite(c.volume) && c.volume > 0 ? c.volume : Math.abs(c.high - c.low) * 100 + 1);
    const dayKey = new Date(Number(c.time) * 1000).toISOString().slice(0, 10);

    if (useSessionReset && dayKey !== currentDay) {
      currentDay = dayKey;
      cumPV = 0;
      cumV = 0;
      cumPV2 = 0;
    }

    cumPV += tp * vol;
    cumV += vol;
    cumPV2 += tp * tp * vol;

    const vwap = cumPV / Math.max(1e-9, cumV);
    const variance = Math.max(0, cumPV2 / Math.max(1e-9, cumV) - vwap * vwap);
    const sd = Math.sqrt(variance);

    out.push({
      time: c.time,
      vwap,
      sd1Upper: vwap + sd,
      sd1Lower: vwap - sd,
      sd2Upper: vwap + sd * 2,
      sd2Lower: vwap - sd * 2,
    });
  }

  return out;
}

export interface MacdDataPoint {
  time: UTCTimestamp;
  macd: number;
  signal: number;
  histogram: number;
}

export function calcMacdSeries(
  candles: TerminalCandle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MacdDataPoint[] {
  if (candles.length < slowPeriod + 2) return [];
  const emaFast = calcEmaSeries(candles, fastPeriod);
  const emaSlow = calcEmaSeries(candles, slowPeriod);
  const fastMap = new Map<number, number>(emaFast.map((p) => [Number(p.time), p.value]));

  const macdLine: Array<{ time: UTCTimestamp; value: number }> = [];
  for (const sPt of emaSlow) {
    const fVal = fastMap.get(Number(sPt.time));
    if (fVal !== undefined) {
      macdLine.push({ time: sPt.time, value: fVal - sPt.value });
    }
  }
  if (macdLine.length < signalPeriod) return [];

  const kSig = 2 / (signalPeriod + 1);
  let sigSum = 0;
  for (let i = 0; i < signalPeriod; i += 1) sigSum += macdLine[i].value;
  let sig = sigSum / signalPeriod;

  const out: MacdDataPoint[] = [
    {
      time: macdLine[signalPeriod - 1].time,
      macd: macdLine[signalPeriod - 1].value,
      signal: sig,
      histogram: macdLine[signalPeriod - 1].value - sig,
    },
  ];

  for (let i = signalPeriod; i < macdLine.length; i += 1) {
    const m = macdLine[i].value;
    sig = m * kSig + sig * (1 - kSig);
    out.push({
      time: macdLine[i].time,
      macd: m,
      signal: sig,
      histogram: m - sig,
    });
  }
  return out;
}

export interface StochRsiPoint {
  time: UTCTimestamp;
  k: number;
  d: number;
}

export function calcStochRsiSeries(
  candles: TerminalCandle[],
  rsiPeriod = 14,
  stochPeriod = 14,
  kSmooth = 3,
  dSmooth = 3
): StochRsiPoint[] {
  const rsi = calcRsiSeries(candles, rsiPeriod);
  if (rsi.length < stochPeriod + kSmooth + dSmooth) return [];

  const rawK: Array<{ time: UTCTimestamp; val: number }> = [];
  for (let i = stochPeriod - 1; i < rsi.length; i += 1) {
    let minR = Infinity;
    let maxR = -Infinity;
    for (let j = i - stochPeriod + 1; j <= i; j += 1) {
      if (rsi[j].value < minR) minR = rsi[j].value;
      if (rsi[j].value > maxR) maxR = rsi[j].value;
    }
    const span = maxR - minR;
    const pctK = span > 1e-6 ? ((rsi[i].value - minR) / span) * 100 : 50;
    rawK.push({ time: rsi[i].time, val: Math.max(0, Math.min(100, pctK)) });
  }

  const smoothK: Array<{ time: UTCTimestamp; val: number }> = [];
  for (let i = kSmooth - 1; i < rawK.length; i += 1) {
    let sum = 0;
    for (let j = i - kSmooth + 1; j <= i; j += 1) sum += rawK[j].val;
    smoothK.push({ time: rawK[i].time, val: sum / kSmooth });
  }

  const out: StochRsiPoint[] = [];
  for (let i = dSmooth - 1; i < smoothK.length; i += 1) {
    let sum = 0;
    for (let j = i - dSmooth + 1; j <= i; j += 1) sum += smoothK[j].val;
    out.push({
      time: smoothK[i].time,
      k: smoothK[i].val,
      d: sum / dSmooth,
    });
  }
  return out;
}

// ============================================================================
// 1. LuxAlgo-Style Smart Signal & Dynamic Volatility Cloud Engine
// ============================================================================

export interface LuxAlgoCloudPoint {
  time: UTCTimestamp;
  fast: number;
  slow: number;
  upper: number;
  lower: number;
  trend: 1 | -1;
}

export interface LuxAlgoSignalMarker {
  time: UTCTimestamp;
  price: number;
  side: 'BUY' | 'SELL';
  confidence: number;
}

export interface LuxAlgoTradeLevels {
  side: 'BUY' | 'SELL';
  signalTime: UTCTimestamp;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
}

export interface LuxAlgoEngineOutput {
  cloud: LuxAlgoCloudPoint[];
  signals: LuxAlgoSignalMarker[];
  activeLevels: LuxAlgoTradeLevels | null;
}

export function calcLuxAlgoEngine(
  candles: TerminalCandle[],
  precision = 2
): LuxAlgoEngineOutput {
  const n = candles.length;
  if (n < 28) {
    return { cloud: [], signals: [], activeLevels: null };
  }

  const tr: number[] = new Array(n).fill(0);
  tr[0] = Math.max(0, candles[0].high - candles[0].low);
  for (let i = 1; i < n; i += 1) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }

  const atrLen = 14;
  const atr: number[] = new Array(n).fill(0);
  let trSum = 0;
  for (let i = 0; i < atrLen; i += 1) trSum += tr[i];
  atr[atrLen - 1] = trSum / atrLen;
  for (let i = 0; i < atrLen - 1; i += 1) atr[i] = atr[atrLen - 1];
  for (let i = atrLen; i < n; i += 1) {
    atr[i] = (atr[i - 1] * (atrLen - 1) + tr[i]) / atrLen;
  }

  const kFast = 2 / (10 + 1);
  const kSlow = 2 / (26 + 1);
  const emaFast: number[] = new Array(n).fill(candles[0].close);
  const emaSlow: number[] = new Array(n).fill(candles[0].close);
  for (let i = 1; i < n; i += 1) {
    const c = candles[i].close;
    emaFast[i] = c * kFast + emaFast[i - 1] * (1 - kFast);
    emaSlow[i] = c * kSlow + emaSlow[i - 1] * (1 - kSlow);
  }

  // Momentum filter (EMA-smoothed ROC + WaveTrend direction)
  const cipher = calcMarketCipherEngine(candles);
  const wtMap = new Map<number, { wt1: number; wt2: number }>();
  for (const pt of cipher.points) {
    wtMap.set(Number(pt.time), { wt1: pt.wt1, wt2: pt.wt2 });
  }

  const rsiList = calcRsiSeries(candles, 14);
  const rsiMap = new Map<number, number>(rsiList.map((r) => [Number(r.time), r.value]));

  const vols = candles.map((c) =>
    typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0
  );
  const hasRealVolume = vols.some((v) => v > 0);

  const cloud: LuxAlgoCloudPoint[] = [];
  const signals: LuxAlgoSignalMarker[] = [];
  let trend: 1 | -1 = candles[14].close >= emaSlow[14] ? 1 : -1;
  let lastSignalIdx = -99;

  for (let i = 14; i < n; i += 1) {
    const c = candles[i];
    const fast = emaFast[i];
    const slow = emaSlow[i];
    const curAtr = Math.max(atr[i], c.close * 0.0004);
    const bandHalf = curAtr * 0.52;
    const upper = Math.max(fast, slow) + bandHalf;
    const lower = Math.min(fast, slow) - bandHalf;
    const mid = (fast + slow) * 0.5;

    const prevTrend = trend;
    const hyster = curAtr * 0.22;
    if (prevTrend === 1) {
      if (c.close < slow - hyster && fast <= slow) {
        trend = -1;
      }
    } else if (c.close > slow + hyster && fast >= slow) {
      trend = 1;
    }

    cloud.push({
      time: c.time,
      fast,
      slow,
      upper,
      lower,
      trend,
    });

    if (i < 26 || i - lastSignalIdx < 6) continue;

    // 3-Pillar Institutional Confirmation: Trend Flip + Momentum + Volume/Expansion
    const wt = wtMap.get(Number(c.time));
    const rsi = rsiMap.get(Number(c.time)) ?? 50;
    const range = Math.max(1e-9, c.high - c.low);
    const body = Math.abs(c.close - c.open);
    const bodyRatio = body / range;

    let volOk = true;
    if (hasRealVolume && i >= 20) {
      let vSum = 0;
      for (let j = i - 20; j < i; j += 1) vSum += vols[j];
      const avgV = vSum / 20;
      volOk = avgV <= 0 || vols[i] >= avgV * 0.92;
    } else {
      volOk = range >= curAtr * 0.58;
    }

    const bullCross =
      (prevTrend === -1 && trend === 1) ||
      (trend === 1 && candles[i - 1].close <= mid && c.close > mid && fast > emaFast[i - 1]);
    const bearCross =
      (prevTrend === 1 && trend === -1) ||
      (trend === -1 && candles[i - 1].close >= mid && c.close < mid && fast < emaFast[i - 1]);

    const bullMomentum = (wt ? wt.wt1 >= wt.wt2 - 1.5 : true) && rsi >= 47;
    const bearMomentum = (wt ? wt.wt1 <= wt.wt2 + 1.5 : true) && rsi <= 53;

    if (bullCross && bullMomentum && volOk && c.close > c.open && bodyRatio >= 0.28) {
      lastSignalIdx = i;
      const conf = Math.min(96, Math.round(74 + Math.min(14, (rsi - 47) * 0.8) + bodyRatio * 8));
      signals.push({
        time: c.time,
        price: c.low,
        side: 'BUY',
        confidence: conf,
      });
    } else if (bearCross && bearMomentum && volOk && c.close < c.open && bodyRatio >= 0.28) {
      lastSignalIdx = i;
      const conf = Math.min(96, Math.round(74 + Math.min(14, (53 - rsi) * 0.8) + bodyRatio * 8));
      signals.push({
        time: c.time,
        price: c.high,
        side: 'SELL',
        confidence: conf,
      });
    }
  }

  let activeLevels: LuxAlgoTradeLevels | null = null;
  const lastSig = signals[signals.length - 1];
  if (lastSig) {
    const sigIdx = candles.findIndex((c) => c.time === lastSig.time);
    const curCandle = candles[n - 1];
    const sigCandle = sigIdx >= 0 ? candles[sigIdx] : curCandle;
    const refAtr = Math.max(atr[sigIdx >= 0 ? sigIdx : n - 1], curCandle.close * 0.0008);
    const entry = Number(sigCandle.close.toFixed(precision));
    const cloudAtSig = cloud.find((cl) => cl.time === lastSig.time);

    if (lastSig.side === 'BUY') {
      const rawSl = Math.min(sigCandle.low - refAtr * 0.35, cloudAtSig?.lower ?? entry - refAtr * 1.4);
      const minRisk = Math.max(refAtr * 1.0, entry * 0.0012);
      const risk = Math.max(minRisk, Math.min(refAtr * 2.6, entry - rawSl));
      activeLevels = {
        side: 'BUY',
        signalTime: lastSig.time,
        entry,
        sl: Number((entry - risk).toFixed(precision)),
        tp1: Number((entry + risk * 1.5).toFixed(precision)),
        tp2: Number((entry + risk * 2.8).toFixed(precision)),
      };
    } else {
      const rawSl = Math.max(sigCandle.high + refAtr * 0.35, cloudAtSig?.upper ?? entry + refAtr * 1.4);
      const minRisk = Math.max(refAtr * 1.0, entry * 0.0012);
      const risk = Math.max(minRisk, Math.min(refAtr * 2.6, rawSl - entry));
      activeLevels = {
        side: 'SELL',
        signalTime: lastSig.time,
        entry,
        sl: Number((entry + risk).toFixed(precision)),
        tp1: Number((entry - risk * 1.5).toFixed(precision)),
        tp2: Number((entry - risk * 2.8).toFixed(precision)),
      };
    }
  }

  return { cloud, signals, activeLevels };
}

// ============================================================================
// 2. Market Cipher-Style Money Flow & WaveTrend Momentum Engine
// ============================================================================

export interface MarketCipherPoint {
  time: UTCTimestamp;
  wt1: number;
  wt2: number;
  moneyFlow: number;
  dot: 'GREEN' | 'RED' | null;
}

export interface MarketCipherOutput {
  points: MarketCipherPoint[];
  latestWt1: number;
  latestWt2: number;
  latestMoneyFlow: number;
}

export function calcMarketCipherEngine(
  candles: TerminalCandle[],
  n1 = 9,
  n2 = 12
): MarketCipherOutput {
  const n = candles.length;
  if (n < 12) {
    return { points: [], latestWt1: 0, latestWt2: 0, latestMoneyFlow: 0 };
  }

  const hlc3: number[] = candles.map((c) => (c.high + c.low + c.close) / 3);
  const k1 = 2 / (n1 + 1);
  const k2 = 2 / (n2 + 1);
  const kMf = 2 / (22 + 1);

  const esa: number[] = new Array(n).fill(hlc3[0]);
  for (let i = 1; i < n; i += 1) {
    esa[i] = hlc3[i] * k1 + esa[i - 1] * (1 - k1);
  }

  const absDiff: number[] = hlc3.map((v, i) => Math.abs(v - esa[i]));
  const de: number[] = new Array(n).fill(absDiff[0]);
  for (let i = 1; i < n; i += 1) {
    de[i] = absDiff[i] * k1 + de[i - 1] * (1 - k1);
  }

  const ci: number[] = hlc3.map((v, i) => {
    const denom = 0.015 * de[i];
    if (denom <= 1e-9) return 0;
    return Math.max(-110, Math.min(110, (v - esa[i]) / denom));
  });

  const wt1Arr: number[] = new Array(n).fill(ci[0]);
  const mfArr: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i += 1) {
    wt1Arr[i] = ci[i] * k2 + wt1Arr[i - 1] * (1 - k2);
    const c = candles[i];
    const span = Math.max(1e-9, c.high - c.low);
    const rawMf = ((c.close - c.open) / span) * 115;
    mfArr[i] = Math.max(-65, Math.min(65, rawMf * kMf + mfArr[i - 1] * (1 - kMf)));
  }

  const points: MarketCipherPoint[] = [];
  for (let i = 3; i < n; i += 1) {
    const wt2 = (wt1Arr[i] + wt1Arr[i - 1] + wt1Arr[i - 2]) / 3;
    const prevWt2 = (wt1Arr[i - 1] + wt1Arr[i - 2] + wt1Arr[i - 3]) / 3;
    const wt1 = wt1Arr[i];
    const prevWt1 = wt1Arr[i - 1];

    const crossUp = prevWt1 <= prevWt2 && wt1 > wt2;
    const crossDown = prevWt1 >= prevWt2 && wt1 < wt2;

    let dot: 'GREEN' | 'RED' | null = null;
    if (crossUp && wt2 <= -26) {
      dot = 'GREEN';
    } else if (crossDown && wt2 >= 26) {
      dot = 'RED';
    }

    points.push({
      time: candles[i].time,
      wt1: Number(wt1.toFixed(2)),
      wt2: Number(wt2.toFixed(2)),
      moneyFlow: Number(mfArr[i].toFixed(2)),
      dot,
    });
  }

  const lastPt = points[points.length - 1];
  return {
    points,
    latestWt1: lastPt?.wt1 ?? 0,
    latestWt2: lastPt?.wt2 ?? 0,
    latestMoneyFlow: lastPt?.moneyFlow ?? 0,
  };
}

// ============================================================================
// 3. Cumulative Volume Delta (CVD) & Institutional Footprint Imbalance Engine
// ============================================================================

export interface LiveTickDeltaEntry {
  buyVol: number;
  sellVol: number;
  trades: number;
}

export interface CvdFootprintBarPoint {
  time: UTCTimestamp;
  buyVol: number;
  sellVol: number;
  delta: number;
  cvd: number;
  imbalance: 'BUY' | 'SELL' | null;
  imbalancePct: number;
}

export interface CvdFootprintSummary {
  points: CvdFootprintBarPoint[];
  imbalanceByTime: Map<number, 'BUY' | 'SELL'>;
  netCvd: number;
  latestDelta: number;
  buyPressurePct: number;
  sellPressurePct: number;
  statusLabel: string;
  liveTickCount: number;
}

export function calcCvdFootprintEngine(
  candles: TerminalCandle[],
  liveDeltaMap?: Map<number, LiveTickDeltaEntry>
): CvdFootprintSummary {
  const n = candles.length;
  const imbalanceByTime = new Map<number, 'BUY' | 'SELL'>();
  if (n === 0) {
    return {
      points: [],
      imbalanceByTime,
      netCvd: 0,
      latestDelta: 0,
      buyPressurePct: 50,
      sellPressurePct: 50,
      statusLabel: 'Balanced Flow',
      liveTickCount: 0,
    };
  }

  const vols = candles.map((c) => {
    const live = liveDeltaMap?.get(Number(c.time));
    const baseVol =
      typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 0
        ? c.volume
        : Math.max(1, (c.high - c.low) * 100);
    return live ? Math.max(baseVol, live.buyVol + live.sellVol) : baseVol;
  });

  const avgVol = vols.slice(-40).reduce((s, v) => s + v, 0) / Math.max(1, Math.min(40, vols.length));

  const points: CvdFootprintBarPoint[] = [];
  let runningCvd = 0;
  let totalTickCount = 0;

  for (let i = 0; i < n; i += 1) {
    const c = candles[i];
    const tKey = Number(c.time);
    const live = liveDeltaMap?.get(tKey);

    let buyVol: number;
    let sellVol: number;

    if (live && live.buyVol + live.sellVol > 0) {
      totalTickCount += live.trades;
      const liveSum = live.buyVol + live.sellVol;
      // Blend live WebSocket tick delta cleanly with bar volume scale
      const barBase =
        typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > liveSum
          ? c.volume - liveSum
          : 0;
      const span = Math.max(1e-9, c.high - c.low);
      const barBuyBias = Math.max(0.1, Math.min(0.9, (c.close - c.low) / span));
      buyVol = live.buyVol + barBase * barBuyBias;
      sellVol = live.sellVol + barBase * (1 - barBuyBias);
    } else {
      const span = Math.max(1e-9, c.high - c.low);
      const closePos = (c.close - c.low) / span; // 0..1
      const bodyBias = (c.close - c.open) / span; // -1..1
      const buyRatio = Math.max(0.08, Math.min(0.92, closePos * 0.65 + (bodyBias * 0.5 + 0.5) * 0.35));
      const v = vols[i];
      buyVol = v * buyRatio;
      sellVol = v * (1 - buyRatio);
    }

    const total = Math.max(1e-9, buyVol + sellVol);
    const delta = buyVol - sellVol;
    runningCvd += delta;
    const imbalancePct = Math.abs(delta) / total;

    let imbalance: 'BUY' | 'SELL' | null = null;
    if (imbalancePct >= 0.36 && total >= avgVol * 1.15) {
      imbalance = delta >= 0 ? 'BUY' : 'SELL';
      imbalanceByTime.set(tKey, imbalance);
    }

    points.push({
      time: c.time,
      buyVol,
      sellVol,
      delta,
      cvd: runningCvd,
      imbalance,
      imbalancePct: Number((imbalancePct * 100).toFixed(1)),
    });
  }

  // Recent 12-bar institutional aggression balance
  const recent = points.slice(-12);
  const sumBuy = recent.reduce((s, p) => s + p.buyVol, 0);
  const sumSell = recent.reduce((s, p) => s + p.sellVol, 0);
  const sumAll = Math.max(1e-9, sumBuy + sumSell);
  const buyPressurePct = Math.round((sumBuy / sumAll) * 100);
  const sellPressurePct = 100 - buyPressurePct;
  const lastPt = points[points.length - 1];

  const statusLabel =
    lastPt?.imbalance === 'BUY'
      ? 'Buy Imbalance'
      : lastPt?.imbalance === 'SELL'
        ? 'Sell Imbalance'
        : buyPressurePct >= 58
          ? 'Buy Absorption'
          : sellPressurePct >= 58
            ? 'Sell Pressure'
            : 'Balanced Flow';

  return {
    points,
    imbalanceByTime,
    netCvd: runningCvd,
    latestDelta: lastPt?.delta ?? 0,
    buyPressurePct,
    sellPressurePct,
    statusLabel,
    liveTickCount: totalTickCount,
  };
}

// ============================================================================
// 4. Predictive Institutional Engines (Bias, Liquidity Magnet, HTF Zones, ORB)
// ============================================================================

export type PredictiveBiasDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface PredictiveBiasSummary {
  shortTermBias: PredictiveBiasDirection;
  shortTermDetail: string;
  longTermBias: PredictiveBiasDirection;
  longTermDetail: string;
  nextLiquiditySide: 'BSL' | 'SSL';
  nextLiquidityPrice: number | null;
  confluenceTag: string;
}

export interface LiquidityMagnetPool {
  kind: 'BSL' | 'SSL';
  price: number;
  trapLow: number;
  trapHigh: number;
  startTime: UTCTimestamp;
  strength: 'STRONG' | 'HIGH';
  touches: number;
  label: string;
}

export interface HtfKeyZoneItem {
  tfTag: '1H' | '4H' | '1D';
  kind: 'SUPPLY' | 'DEMAND' | 'EQ';
  high: number;
  low: number;
  mid: number;
  startTime: UTCTimestamp;
  label: string;
}

export interface OrbExhaustionOutput {
  sessionName: 'ASIAN' | 'LONDON' | 'NEW YORK';
  sessionStartTime: UTCTimestamp | null;
  orbHigh: number | null;
  orbLow: number | null;
  orbMid: number | null;
  breakoutState: 'BREAKOUT UP' | 'BREAKOUT DOWN' | 'INSIDE ORB';
  exhaustion: {
    active: boolean;
    kind: 'BULLISH EXHAUSTION' | 'BEARISH EXHAUSTION' | 'NONE';
    label: string;
    candleTime: UTCTimestamp | null;
    price: number | null;
    rsi14: number;
    strengthPct: number;
  };
}

function calcEmaSeriesSimple(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = new Array(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i += 1) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function calcRsi14Last(closes: number[]): number {
  const n = closes.length;
  if (n < 15) return 50;
  let gain = 0;
  let loss = 0;
  const start = Math.max(1, n - 45);
  for (let i = start; i < Math.min(n, start + 14); i += 1) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / 14;
  let avgLoss = loss / 14;
  for (let i = start + 14; i < n; i += 1) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * 13 + (d > 0 ? d : 0)) / 14;
    avgLoss = (avgLoss * 13 + (d < 0 ? -d : 0)) / 14;
  }
  if (avgLoss <= 1e-9) return 75;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcAtr14Value(candles: TerminalCandle[]): number {
  const n = candles.length;
  if (n < 2) return 0;
  const slice = candles.slice(-30);
  let sum = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const cur = slice[i];
    const prev = slice[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    sum += tr;
  }
  return sum / Math.max(1, slice.length - 1);
}

function aggregateBarsBySeconds(candles: TerminalCandle[], bucketSec: number): TerminalCandle[] {
  if (candles.length === 0) return [];
  const out: TerminalCandle[] = [];
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const bTime = (Math.floor(Number(c.time) / bucketSec) * bucketSec) as UTCTimestamp;
    const prev = out[out.length - 1];
    if (!prev || prev.time !== bTime) {
      out.push({
        time: bTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume ?? 100,
      });
    } else {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      prev.volume = (prev.volume ?? 0) + (c.volume ?? 100);
    }
  }
  return out;
}

export function calcLiquidityMagnetZones(
  candles: TerminalCandle[],
  precision: number
): LiquidityMagnetPool[] {
  const n = candles.length;
  if (n < 24) return [];
  const atr = Math.max(1e-6, calcAtr14Value(candles));
  const currentClose = candles[n - 1].close;
  const lookbackStart = Math.max(2, n - 180);
  const swingHighs: Array<{ price: number; time: UTCTimestamp; idx: number }> = [];
  const swingLows: Array<{ price: number; time: UTCTimestamp; idx: number }> = [];

  for (let i = lookbackStart; i < n - 2; i += 1) {
    const h = candles[i].high;
    const l = candles[i].low;
    if (
      h >= candles[i - 1].high &&
      h >= candles[i - 2].high &&
      h > candles[i + 1].high &&
      h >= candles[i + 2].high
    ) {
      swingHighs.push({ price: h, time: candles[i].time, idx: i });
    }
    if (
      l <= candles[i - 1].low &&
      l <= candles[i - 2].low &&
      l < candles[i + 1].low &&
      l <= candles[i + 2].low
    ) {
      swingLows.push({ price: l, time: candles[i].time, idx: i });
    }
  }

  // Keep only un-swept highs above currentClose and un-swept lows below currentClose
  const unsweptHighs = swingHighs.filter((sh) => {
    if (sh.price <= currentClose) return false;
    for (let k = sh.idx + 1; k < n; k += 1) {
      if (candles[k].high > sh.price + atr * 0.12) return false;
    }
    return true;
  });

  const unsweptLows = swingLows.filter((sl) => {
    if (sl.price >= currentClose) return false;
    for (let k = sl.idx + 1; k < n; k += 1) {
      if (candles[k].low < sl.price - atr * 0.12) return false;
    }
    return true;
  });

  const tol = atr * 0.35;
  const result: LiquidityMagnetPool[] = [];

  const clusterHighs: Array<{ price: number; touches: number; startTime: UTCTimestamp }> = [];
  for (const sh of unsweptHighs) {
    const match = clusterHighs.find((c) => Math.abs(c.price - sh.price) <= tol);
    if (match) {
      match.touches += 1;
      match.price = Math.max(match.price, sh.price);
    } else {
      clusterHighs.push({ price: sh.price, touches: 1, startTime: sh.time });
    }
  }
  clusterHighs.sort((a, b) => a.price - b.price);
  for (const c of clusterHighs.slice(0, 2)) {
    const trapH = Number((c.price + atr * 0.45).toFixed(precision));
    result.push({
      kind: 'BSL',
      price: Number(c.price.toFixed(precision)),
      trapLow: Number(c.price.toFixed(precision)),
      trapHigh: trapH,
      startTime: c.startTime,
      strength: c.touches >= 2 ? 'STRONG' : 'HIGH',
      touches: c.touches,
      label: c.touches >= 2 ? `BSL EQH (${c.touches}x) Magnet` : 'BSL Magnet • Trap',
    });
  }

  const clusterLows: Array<{ price: number; touches: number; startTime: UTCTimestamp }> = [];
  for (const sl of unsweptLows) {
    const match = clusterLows.find((c) => Math.abs(c.price - sl.price) <= tol);
    if (match) {
      match.touches += 1;
      match.price = Math.min(match.price, sl.price);
    } else {
      clusterLows.push({ price: sl.price, touches: 1, startTime: sl.time });
    }
  }
  clusterLows.sort((a, b) => b.price - a.price);
  for (const c of clusterLows.slice(0, 2)) {
    const trapL = Number(Math.max(1e-6, c.price - atr * 0.45).toFixed(precision));
    result.push({
      kind: 'SSL',
      price: Number(c.price.toFixed(precision)),
      trapLow: trapL,
      trapHigh: Number(c.price.toFixed(precision)),
      startTime: c.startTime,
      strength: c.touches >= 2 ? 'STRONG' : 'HIGH',
      touches: c.touches,
      label: c.touches >= 2 ? `SSL EQL (${c.touches}x) Magnet` : 'SSL Magnet • Trap',
    });
  }

  return result;
}

export function calcHtfKeyZones(
  candles: TerminalCandle[],
  timeframe: string,
  precision: number
): HtfKeyZoneItem[] {
  if (candles.length < 24) return [];
  const currentPrice = candles[candles.length - 1].close;
  const isAlreadyHtf = timeframe === '1h' || timeframe === '4h' || timeframe === '1d';
  const primarySec = timeframe === '4h' || timeframe === '1d' ? 86400 : isAlreadyHtf ? 14400 : 14400;
  const secondarySec = timeframe === '4h' || timeframe === '1d' ? 14400 : 3600;
  const primaryTag: '1H' | '4H' | '1D' = timeframe === '4h' || timeframe === '1d' ? '1D' : '4H';
  const secondaryTag: '1H' | '4H' | '1D' = timeframe === '4h' || timeframe === '1d' ? '4H' : '1H';

  const extractZones = (
    bars: TerminalCandle[],
    tfTag: '1H' | '4H' | '1D',
    maxDistFactor: number
  ): HtfKeyZoneItem[] => {
    if (bars.length < 6) return [];
    const slice = bars.slice(-48);
    const atr = Math.max(1e-6, calcAtr14Value(slice));
    const zones: HtfKeyZoneItem[] = [];

    let bestSupply: HtfKeyZoneItem | null = null;
    let bestDemand: HtfKeyZoneItem | null = null;
    let maxH = -Infinity;
    let minL = Infinity;
    let eqStart = slice[0].time;

    for (let i = 1; i < slice.length - 1; i += 1) {
      const bar = slice[i];
      const next = slice[i + 1];
      if (bar.high > maxH) {
        maxH = bar.high;
        eqStart = slice[Math.max(0, i - 2)].time;
      }
      if (bar.low < minL) {
        minL = bar.low;
      }
      const range = Math.max(1e-6, bar.high - bar.low);
      // Bearish supply pivot before strong down impulse
      if (bar.high > currentPrice && next.close < bar.low && range <= atr * 2.4) {
        const zLow = Number(Math.max(bar.open, bar.close, bar.high - range * 0.48).toFixed(precision));
        const zHigh = Number(bar.high.toFixed(precision));
        if (!bestSupply || zLow < bestSupply.low) {
          bestSupply = {
            tfTag,
            kind: 'SUPPLY',
            high: zHigh,
            low: zLow,
            mid: Number(((zHigh + zLow) * 0.5).toFixed(precision)),
            startTime: bar.time,
            label: `${tfTag} Supply`,
          };
        }
      }
      // Bullish demand pivot before strong up impulse
      if (bar.low < currentPrice && next.close > bar.high && range <= atr * 2.4) {
        const zLow = Number(bar.low.toFixed(precision));
        const zHigh = Number(Math.min(bar.open, bar.close, bar.low + range * 0.48).toFixed(precision));
        if (!bestDemand || zHigh > bestDemand.high) {
          bestDemand = {
            tfTag,
            kind: 'DEMAND',
            high: zHigh,
            low: zLow,
            mid: Number(((zHigh + zLow) * 0.5).toFixed(precision)),
            startTime: bar.time,
            label: `${tfTag} Demand`,
          };
        }
      }
    }

    if (bestSupply && Math.abs(bestSupply.low - currentPrice) <= atr * maxDistFactor) {
      zones.push(bestSupply);
    }
    if (bestDemand && Math.abs(currentPrice - bestDemand.high) <= atr * maxDistFactor) {
      zones.push(bestDemand);
    }
    if (Number.isFinite(maxH) && Number.isFinite(minL) && maxH > minL && tfTag === primaryTag) {
      const eq = Number(((maxH + minL) * 0.5).toFixed(precision));
      zones.push({
        tfTag,
        kind: 'EQ',
        high: eq,
        low: eq,
        mid: eq,
        startTime: eqStart,
        label: `${tfTag} EQ`,
      });
    }
    return zones;
  };

  const pBars = aggregateBarsBySeconds(candles, primarySec);
  const sBars = aggregateBarsBySeconds(candles, secondarySec);
  const primaryZones = extractZones(pBars, primaryTag, 6);
  const secondaryZones = extractZones(sBars, secondaryTag, 5);
  return [...primaryZones, ...secondaryZones].slice(0, 5);
}

export function calcPredictiveBiasSummary(
  candles: TerminalCandle[],
  htfSummary: HtfTrendSummary | null,
  precision: number
): PredictiveBiasSummary {
  if (candles.length < 20) {
    return {
      shortTermBias: 'NEUTRAL',
      shortTermDetail: 'Scanning flow',
      longTermBias: htfSummary?.bias ?? 'NEUTRAL',
      longTermDetail: htfSummary?.label ?? '4H / 1D',
      nextLiquiditySide: 'BSL',
      nextLiquidityPrice: null,
      confluenceTag: 'WAIT',
    };
  }

  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const ema9 = calcEmaSeriesSimple(closes, 9);
  const ema21 = calcEmaSeriesSimple(closes, 21);
  const ema50 = calcEmaSeriesSimple(closes, 50);
  const ema200 = calcEmaSeriesSimple(closes, Math.min(200, closes.length));
  const rsi = calcRsi14Last(closes);

  const e9 = ema9[ema9.length - 1];
  const e21 = ema21[ema21.length - 1];
  const e50 = ema50[ema50.length - 1];
  const e200 = ema200[ema200.length - 1];
  const prevE9 = ema9[Math.max(0, ema9.length - 4)];

  let stScore = 0;
  if (last.close > e9 && e9 > e21) stScore += 2;
  else if (last.close < e9 && e9 < e21) stScore -= 2;
  if (e9 > prevE9) stScore += 1;
  else if (e9 < prevE9) stScore -= 1;
  if (rsi >= 54) stScore += 1;
  else if (rsi <= 46) stScore -= 1;

  const shortTermBias: PredictiveBiasDirection =
    stScore >= 2 ? 'BULLISH' : stScore <= -2 ? 'BEARISH' : 'NEUTRAL';

  let longTermBias: PredictiveBiasDirection = htfSummary?.bias ?? 'NEUTRAL';
  if (longTermBias === 'NEUTRAL') {
    if (last.close > e50 && e50 >= e200) longTermBias = 'BULLISH';
    else if (last.close < e50 && e50 <= e200) longTermBias = 'BEARISH';
  }

  const magnets = calcLiquidityMagnetZones(candles, precision);
  const bslTarget = magnets.find((m) => m.kind === 'BSL')?.price ?? null;
  const sslTarget = magnets.find((m) => m.kind === 'SSL')?.price ?? null;

  let nextLiquiditySide: 'BSL' | 'SSL' = 'BSL';
  let nextLiquidityPrice: number | null = null;
  if (shortTermBias === 'BEARISH') {
    nextLiquiditySide = sslTarget !== null ? 'SSL' : 'BSL';
    nextLiquidityPrice = sslTarget ?? bslTarget;
  } else if (shortTermBias === 'BULLISH') {
    nextLiquiditySide = bslTarget !== null ? 'BSL' : 'SSL';
    nextLiquidityPrice = bslTarget ?? sslTarget;
  } else {
    const distBsl = bslTarget !== null ? Math.abs(bslTarget - last.close) : Infinity;
    const distSsl = sslTarget !== null ? Math.abs(last.close - sslTarget) : Infinity;
    if (distSsl < distBsl) {
      nextLiquiditySide = 'SSL';
      nextLiquidityPrice = sslTarget;
    } else {
      nextLiquiditySide = 'BSL';
      nextLiquidityPrice = bslTarget;
    }
  }

  const aligned = shortTermBias !== 'NEUTRAL' && shortTermBias === longTermBias;
  return {
    shortTermBias,
    shortTermDetail: `EMA9/21 · RSI ${Math.round(rsi)}`,
    longTermBias,
    longTermDetail: htfSummary?.label ?? '4H-1D Trend',
    nextLiquiditySide,
    nextLiquidityPrice,
    confluenceTag: aligned ? `${shortTermBias} SYNC` : 'MTF MIXED',
  };
}

export function calcOrbAndExhaustion(candles: TerminalCandle[]): OrbExhaustionOutput {
  const n = candles.length;
  if (n < 20) {
    return {
      sessionName: 'LONDON',
      sessionStartTime: null,
      orbHigh: null,
      orbLow: null,
      orbMid: null,
      breakoutState: 'INSIDE ORB',
      exhaustion: {
        active: false,
        kind: 'NONE',
        label: 'Normal',
        candleTime: null,
        price: null,
        rsi14: 50,
        strengthPct: 0,
      },
    };
  }

  const last = candles[n - 1];
  const lastDate = new Date(Number(last.time) * 1000);
  const utcHour = lastDate.getUTCHours();
  const sessionName: 'ASIAN' | 'LONDON' | 'NEW YORK' =
    utcHour < 7 ? 'ASIAN' : utcHour < 13 ? 'LONDON' : 'NEW YORK';
  const sessionStartHour = sessionName === 'ASIAN' ? 0 : sessionName === 'LONDON' ? 7 : 13;

  const sessionStartMs = Date.UTC(
    lastDate.getUTCFullYear(),
    lastDate.getUTCMonth(),
    lastDate.getUTCDate(),
    sessionStartHour,
    0,
    0
  );
  const sessionStartSec = Math.floor(sessionStartMs / 1000);
  const sessionBars = candles.filter((c) => Number(c.time) >= sessionStartSec);

  let orbHigh: number | null = null;
  let orbLow: number | null = null;
  let orbMid: number | null = null;
  let sessionStartTime: UTCTimestamp | null = null;
  let breakoutState: 'BREAKOUT UP' | 'BREAKOUT DOWN' | 'INSIDE ORB' = 'INSIDE ORB';

  const orbSeedBars = sessionBars.length >= 2 ? sessionBars.slice(0, Math.min(4, sessionBars.length)) : candles.slice(-16, -12);
  if (orbSeedBars.length >= 2) {
    sessionStartTime = orbSeedBars[0].time;
    orbHigh = Math.max(...orbSeedBars.map((b) => b.high));
    orbLow = Math.min(...orbSeedBars.map((b) => b.low));
    orbMid = (orbHigh + orbLow) * 0.5;
    if (last.close > orbHigh) breakoutState = 'BREAKOUT UP';
    else if (last.close < orbLow) breakoutState = 'BREAKOUT DOWN';
  }

  // Momentum Exhaustion Detection (RSI extreme + ATR stretch + rejection wick / divergence)
  const closes = candles.map((c) => c.close);
  const ema20 = calcEmaSeriesSimple(closes, 20);
  const rsi14 = calcRsi14Last(closes);
  const atr14 = Math.max(1e-6, calcAtr14Value(candles));
  const stretch = (last.close - ema20[ema20.length - 1]) / atr14;
  const upperWick = last.high - Math.max(last.open, last.close);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const body = Math.max(1e-6, Math.abs(last.close - last.open));

  let kind: 'BULLISH EXHAUSTION' | 'BEARISH EXHAUSTION' | 'NONE' = 'NONE';
  let strengthPct = 0;
  let exhaustBar = last;

  // Check last 3 candles for top/bottom momentum exhaustion
  for (let idx = Math.max(15, n - 3); idx < n; idx += 1) {
    const bar = candles[idx];
    const barRsi = calcRsi14Last(closes.slice(0, idx + 1));
    const barStretch = (bar.close - ema20[idx]) / atr14;
    const barUpper = bar.high - Math.max(bar.open, bar.close);
    const barLower = Math.min(bar.open, bar.close) - bar.low;
    const barBody = Math.max(1e-6, Math.abs(bar.close - bar.open));

    if ((barRsi >= 70 && barStretch >= 1.55) || (barRsi >= 66 && barUpper > barBody * 1.25 && barStretch >= 1.2)) {
      kind = 'BULLISH EXHAUSTION';
      exhaustBar = bar;
      strengthPct = Math.min(98, Math.round(62 + (barRsi - 64) * 1.4 + Math.max(0, barStretch) * 8));
    } else if ((barRsi <= 30 && barStretch <= -1.55) || (barRsi <= 34 && barLower > barBody * 1.25 && barStretch <= -1.2)) {
      kind = 'BEARISH EXHAUSTION';
      exhaustBar = bar;
      strengthPct = Math.min(98, Math.round(62 + (36 - barRsi) * 1.4 + Math.max(0, -barStretch) * 8));
    }
  }

  // Fallback check on latest bar extreme RSI alone
  if (kind === 'NONE' && (rsi14 >= 75 || (rsi14 >= 69 && upperWick > body * 1.5 && stretch > 1))) {
    kind = 'BULLISH EXHAUSTION';
    strengthPct = Math.min(95, Math.round(68 + (rsi14 - 68) * 1.5));
  } else if (kind === 'NONE' && (rsi14 <= 25 || (rsi14 <= 31 && lowerWick > body * 1.5 && stretch < -1))) {
    kind = 'BEARISH EXHAUSTION';
    strengthPct = Math.min(95, Math.round(68 + (32 - rsi14) * 1.5));
  }

  return {
    sessionName,
    sessionStartTime,
    orbHigh,
    orbLow,
    orbMid,
    breakoutState,
    exhaustion: {
      active: kind !== 'NONE',
      kind,
      label:
        kind === 'BULLISH EXHAUSTION'
          ? `⚠ EXHAUSTION TOP (${strengthPct}%)`
          : kind === 'BEARISH EXHAUSTION'
            ? `⚠ EXHAUSTION BOT (${strengthPct}%)`
            : 'Normal',
      candleTime: kind !== 'NONE' ? exhaustBar.time : null,
      price:
        kind === 'BULLISH EXHAUSTION'
          ? exhaustBar.high
          : kind === 'BEARISH EXHAUSTION'
            ? exhaustBar.low
            : null,
      rsi14: Math.round(rsi14),
      strengthPct,
    },
  };
}

export interface RsiDivergenceItem {
  kind: 'BULLISH' | 'BEARISH';
  t1: UTCTimestamp;
  p1: number;
  rsi1: number;
  t2: UTCTimestamp;
  p2: number;
  rsi2: number;
  label: string;
}

export function calcRsiDivergenceEngine(
  candles: TerminalCandle[],
  rsiPeriod = 14,
  pivotLen = 4
): RsiDivergenceItem[] {
  const n = candles.length;
  if (n < rsiPeriod + pivotLen * 2 + 6) return [];

  const rsiSeries = calcRsiSeries(candles, rsiPeriod);
  if (rsiSeries.length === 0) return [];
  const rsiByTime = new Map<number, number>();
  for (let i = 0; i < rsiSeries.length; i += 1) {
    rsiByTime.set(Number(rsiSeries[i].time), rsiSeries[i].value);
  }

  const effPivot = n < 45 ? Math.min(3, pivotLen) : pivotLen;

  interface SwingPivot {
    idx: number;
    time: UTCTimestamp;
    price: number;
    rsi: number;
  }

  const swingHighs: SwingPivot[] = [];
  const swingLows: SwingPivot[] = [];

  for (let i = rsiPeriod + effPivot; i <= n - 1 - effPivot; i += 1) {
    const bar = candles[i];
    const rsiVal = rsiByTime.get(Number(bar.time));
    if (rsiVal === undefined) continue;

    let isHigh = true;
    let isLow = true;
    let strictHigh = false;
    let strictLow = false;

    for (let k = i - effPivot; k <= i + effPivot; k += 1) {
      if (k === i) continue;
      if (candles[k].high > bar.high) isHigh = false;
      else if (candles[k].high < bar.high) strictHigh = true;
      if (candles[k].low < bar.low) isLow = false;
      else if (candles[k].low > bar.low) strictLow = true;
      if (!isHigh && !isLow) break;
    }

    if (isHigh && strictHigh) {
      const prev = swingHighs[swingHighs.length - 1];
      if (!prev || i - prev.idx >= 3) {
        swingHighs.push({ idx: i, time: bar.time, price: bar.high, rsi: rsiVal });
      } else if (bar.high >= prev.price) {
        swingHighs[swingHighs.length - 1] = { idx: i, time: bar.time, price: bar.high, rsi: rsiVal };
      }
    }

    if (isLow && strictLow) {
      const prev = swingLows[swingLows.length - 1];
      if (!prev || i - prev.idx >= 3) {
        swingLows.push({ idx: i, time: bar.time, price: bar.low, rsi: rsiVal });
      } else if (bar.low <= prev.price) {
        swingLows[swingLows.length - 1] = { idx: i, time: bar.time, price: bar.low, rsi: rsiVal };
      }
    }
  }

  const results: Array<RsiDivergenceItem & { sortIdx: number }> = [];

  // Bearish Divergence: Price Higher High + RSI Lower High
  for (let b = 1; b < swingHighs.length; b += 1) {
    const p2 = swingHighs[b];
    for (let a = b - 1; a >= 0; a -= 1) {
      const p1 = swingHighs[a];
      const barDist = p2.idx - p1.idx;
      if (barDist < 5) continue;
      if (barDist > 55) break;

      if (p2.price > p1.price && p2.rsi < p1.rsi - 1.5 && p1.rsi >= 54) {
        let lineClean = true;
        for (let m = p1.idx + 1; m < p2.idx; m += 1) {
          const frac = (m - p1.idx) / barDist;
          const lineY = p1.price + (p2.price - p1.price) * frac;
          if (candles[m].close > Math.max(p1.price, p2.price) || candles[m].high > lineY * 1.0025) {
            lineClean = false;
            break;
          }
        }
        if (lineClean) {
          results.push({
            kind: 'BEARISH',
            t1: p1.time,
            p1: p1.price,
            rsi1: p1.rsi,
            t2: p2.time,
            p2: p2.price,
            rsi2: p2.rsi,
            label: `Bear Div (${Math.round(p1.rsi)}→${Math.round(p2.rsi)})`,
            sortIdx: p2.idx,
          });
          break;
        }
      }
    }
  }

  // Bullish Divergence: Price Lower Low + RSI Higher Low
  for (let b = 1; b < swingLows.length; b += 1) {
    const p2 = swingLows[b];
    for (let a = b - 1; a >= 0; a -= 1) {
      const p1 = swingLows[a];
      const barDist = p2.idx - p1.idx;
      if (barDist < 5) continue;
      if (barDist > 55) break;

      if (p2.price < p1.price && p2.rsi > p1.rsi + 1.5 && p1.rsi <= 46) {
        let lineClean = true;
        for (let m = p1.idx + 1; m < p2.idx; m += 1) {
          const frac = (m - p1.idx) / barDist;
          const lineY = p1.price + (p2.price - p1.price) * frac;
          if (candles[m].close < Math.min(p1.price, p2.price) || candles[m].low < lineY * 0.9975) {
            lineClean = false;
            break;
          }
        }
        if (lineClean) {
          results.push({
            kind: 'BULLISH',
            t1: p1.time,
            p1: p1.price,
            rsi1: p1.rsi,
            t2: p2.time,
            p2: p2.price,
            rsi2: p2.rsi,
            label: `Bull Div (${Math.round(p1.rsi)}→${Math.round(p2.rsi)})`,
            sortIdx: p2.idx,
          });
          break;
        }
      }
    }
  }

  results.sort((a, b) => a.sortIdx - b.sortIdx);
  return results.slice(-6).map(({ sortIdx: _sortIdx, ...rest }) => rest);
}






