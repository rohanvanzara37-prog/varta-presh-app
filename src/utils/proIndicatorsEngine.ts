import type { UTCTimestamp } from 'lightweight-charts';
import { filterValidCandles, type TerminalCandle } from './chartAnalysis';

export interface SwingPivot {
  idx: number;
  time: UTCTimestamp;
  price: number;
}

export interface ProPatternLine {
  points: Array<{ time: UTCTimestamp; price: number }>;
  color: string;
  dashed?: boolean;
}

export interface ProChartPattern {
  id: string;
  name:
    | 'Double Top'
    | 'Double Bottom'
    | 'Head & Shoulders'
    | 'Inv. Head & Shoulders'
    | 'Bull Flag'
    | 'Bear Flag'
    | 'Rising Wedge'
    | 'Falling Wedge';
  bias: 'Bullish' | 'Bearish';
  startIdx: number;
  endIdx: number;
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  lines: ProPatternLine[];
  badgePoint: { time: UTCTimestamp; price: number; position: 'above' | 'below' };
  confidence: number;
}

export interface AnchoredVwapLine {
  kind: 'high' | 'low';
  label: string;
  anchorIdx: number;
  anchorTime: UTCTimestamp;
  anchorPrice: number;
  color: string;
  points: Array<{ time: UTCTimestamp; value: number }>;
}

export interface AnchoredVwapOutput {
  highAnchor: AnchoredVwapLine | null;
  lowAnchor: AnchoredVwapLine | null;
}

export interface MtfSmcBreak {
  t1: UTCTimestamp;
  t2: UTCTimestamp;
  price: number;
  kind: 'BOS' | 'CHoCH';
  direction: 'bull' | 'bear';
  timeframeLabel: string;
  isHtf: boolean;
}

export interface MtfSmcZone {
  id: string;
  category: 'OB' | 'FVG' | 'IFVG';
  direction: 'Bullish' | 'Bearish';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  low: number;
  high: number;
  mitigated: boolean;
  isHtf: boolean;
  label: string;
}

export interface MtfSmcOutput {
  breaks: MtfSmcBreak[];
  zones: MtfSmcZone[];
}

export interface SweepMarkerItem {
  direction: 'bull' | 'bear';
  swingTime: UTCTimestamp;
  sweepTime: UTCTimestamp;
  sweptPrice: number;
  wickPrice: number;
  label: string;
}

export interface GoldenPocketZone {
  direction: 'Bullish' | 'Bearish';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  swingHigh: number;
  swingLow: number;
  fib618: number;
  fib705: number;
  fib786: number;
}

export interface SweepAndFibOutput {
  sweeps: SweepMarkerItem[];
  goldenPocket: GoldenPocketZone | null;
}

export interface VolumeClusterBand {
  id: string;
  kind: 'support' | 'resistance' | 'cluster';
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  low: number;
  high: number;
  midPrice: number;
  volRatio: number;
  touches: number;
  label: string;
}

export interface MidnightOpenLevel {
  kind: 'ny' | 'utc';
  label: string;
  startTime: UTCTimestamp;
  endTime: UTCTimestamp;
  price: number;
  color: string;
}

export interface SmtDivergenceItem {
  direction: 'bull' | 'bear';
  t1: UTCTimestamp;
  p1: number;
  t2: UTCTimestamp;
  p2: number;
  label: string;
  corrSymbol: string;
}

export interface SmtAndMidnightOutput {
  midnightLevels: MidnightOpenLevel[];
  divergences: SmtDivergenceItem[];
}

function calcAtr(rawCandles: TerminalCandle[], period = 14): number {
  const candles = filterValidCandles(rawCandles);
  if (candles.length === 0) return 0;
  const start = Math.max(1, candles.length - period);
  let sum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i += 1) {
    const c = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prev.close),
      Math.abs(c.low - prev.close)
    );
    sum += tr;
    count += 1;
  }
  if (count === 0) {
    return Math.max(1e-6, candles[0].high - candles[0].low);
  }
  return Math.max(1e-6, sum / count);
}

/**
 * Strict Pivot High / Low Finder (default left=5, right=5).
 * Only depends on confirmed OHLC bars — zero future leak, zero random noise.
 */
export function findStrictSwings(
  rawCandles: TerminalCandle[],
  leftBars = 5,
  rightBars = 5
): { highs: SwingPivot[]; lows: SwingPivot[] } {
  const highs: SwingPivot[] = [];
  const lows: SwingPivot[] = [];
  const candles = filterValidCandles(rawCandles);
  if (candles.length < Math.max(20, leftBars + rightBars + 3)) {
    return { highs, lows };
  }

  for (let i = leftBars; i < candles.length - rightBars; i += 1) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;

    for (let j = 1; j <= leftBars; j += 1) {
      if (candles[i - j].high >= cur.high) isHigh = false;
      if (candles[i - j].low <= cur.low) isLow = false;
    }
    for (let j = 1; j <= rightBars; j += 1) {
      if (candles[i + j].high > cur.high) isHigh = false;
      if (candles[i + j].low < cur.low) isLow = false;
    }

    if (isHigh) {
      const prev = highs[highs.length - 1];
      if (!prev || i - prev.idx >= 3) {
        highs.push({ idx: i, time: cur.time, price: cur.high });
      } else if (cur.high > prev.price) {
        highs[highs.length - 1] = { idx: i, time: cur.time, price: cur.high };
      }
    }
    if (isLow) {
      const prev = lows[lows.length - 1];
      if (!prev || i - prev.idx >= 3) {
        lows.push({ idx: i, time: cur.time, price: cur.low });
      } else if (cur.low < prev.price) {
        lows[lows.length - 1] = { idx: i, time: cur.time, price: cur.low };
      }
    }
  }

  return { highs, lows };
}

/**
 * Pro Historical Chart Pattern Detector (Strict 5-bar Pivot Geometry).
 * Scans the loaded history (up to 300 candles) and returns bounded patterns
 * strictly between their exact start candle and breakout/completion candle.
 * Zero infinite future projection lines.
 */
export function detectProChartPatterns(rawCandlesInput: TerminalCandle[]): ProChartPattern[] {
  const rawCandles = filterValidCandles(rawCandlesInput);
  if (rawCandles.length < 24) return [];
  const candles = rawCandles.length > 300 ? rawCandles.slice(-300) : rawCandles;
  const n = candles.length;
  const atr = calcAtr(candles, 14);
  const pivotLen = n < 34 ? 3 : 5;
  const { highs, lows } = findStrictSwings(candles, pivotLen, pivotLen);

  const candidates: ProChartPattern[] = [];

  // 1. Head & Shoulders (Bearish)
  for (let i = 0; i <= highs.length - 3; i += 1) {
    const h1 = highs[i];
    const h2 = highs[i + 1];
    const h3 = highs[i + 2];
    if (h3.idx - h1.idx < 12 || h3.idx - h1.idx > 95) continue;

    const nl1 = lows.find((l) => l.idx > h1.idx && l.idx < h2.idx);
    const nl2 = lows.find((l) => l.idx > h2.idx && l.idx < h3.idx);
    if (!nl1 || !nl2) continue;

    const headLead = Math.min(h2.price - h1.price, h2.price - h3.price);
    const shoulderDiff = Math.abs(h1.price - h3.price);
    const shoulderSymPct = shoulderDiff / Math.max(1e-6, h2.price);
    const neckSlope = (nl2.price - nl1.price) / Math.max(1, nl2.idx - nl1.idx);

    if (headLead < atr * 0.45) continue;
    if (shoulderDiff > atr * 1.6 && shoulderSymPct > 0.012) continue;

    // Locate exact bounded breakout candle or near completion bar
    let endIdx = Math.min(n - 1, h3.idx + 14);
    let broke = false;
    for (let k = h3.idx + 1; k <= Math.min(n - 1, h3.idx + 28); k += 1) {
      const neckAtK = nl1.price + neckSlope * (k - nl1.idx);
      if (candles[k].close < neckAtK) {
        endIdx = k;
        broke = true;
        break;
      }
      if (candles[k].high > h2.price) {
        endIdx = -1;
        break;
      }
    }
    if (endIdx < 0) continue;
    const endNeckPrice = nl1.price + neckSlope * (endIdx - nl1.idx);

    candidates.push({
      id: `hs-${h1.time}-${h3.time}`,
      name: 'Head & Shoulders',
      bias: 'Bearish',
      startIdx: h1.idx,
      endIdx,
      startTime: h1.time,
      endTime: candles[endIdx].time,
      lines: [
        {
          points: [
            { time: h1.time, price: h1.price },
            { time: nl1.time, price: nl1.price },
            { time: h2.time, price: h2.price },
            { time: nl2.time, price: nl2.price },
            { time: h3.time, price: h3.price },
          ],
          color: '#D97706',
        },
        {
          points: [
            { time: nl1.time, price: nl1.price },
            { time: candles[endIdx].time, price: endNeckPrice },
          ],
          color: '#DC2626',
          dashed: true,
        },
      ],
      badgePoint: { time: h2.time, price: h2.price, position: 'above' },
      confidence: (broke ? 92 : 76) - shoulderSymPct * 600,
    });
  }

  // 2. Inverse Head & Shoulders (Bullish)
  for (let i = 0; i <= lows.length - 3; i += 1) {
    const l1 = lows[i];
    const l2 = lows[i + 1];
    const l3 = lows[i + 2];
    if (l3.idx - l1.idx < 12 || l3.idx - l1.idx > 95) continue;

    const nh1 = highs.find((h) => h.idx > l1.idx && h.idx < l2.idx);
    const nh2 = highs.find((h) => h.idx > l2.idx && h.idx < l3.idx);
    if (!nh1 || !nh2) continue;

    const headDrop = Math.min(l1.price - l2.price, l3.price - l2.price);
    const shoulderDiff = Math.abs(l1.price - l3.price);
    const shoulderSymPct = shoulderDiff / Math.max(1e-6, l2.price);
    const neckSlope = (nh2.price - nh1.price) / Math.max(1, nh2.idx - nh1.idx);

    if (headDrop < atr * 0.45) continue;
    if (shoulderDiff > atr * 1.6 && shoulderSymPct > 0.012) continue;

    let endIdx = Math.min(n - 1, l3.idx + 14);
    let broke = false;
    for (let k = l3.idx + 1; k <= Math.min(n - 1, l3.idx + 28); k += 1) {
      const neckAtK = nh1.price + neckSlope * (k - nh1.idx);
      if (candles[k].close > neckAtK) {
        endIdx = k;
        broke = true;
        break;
      }
      if (candles[k].low < l2.price) {
        endIdx = -1;
        break;
      }
    }
    if (endIdx < 0) continue;
    const endNeckPrice = nh1.price + neckSlope * (endIdx - nh1.idx);

    candidates.push({
      id: `ihs-${l1.time}-${l3.time}`,
      name: 'Inv. Head & Shoulders',
      bias: 'Bullish',
      startIdx: l1.idx,
      endIdx,
      startTime: l1.time,
      endTime: candles[endIdx].time,
      lines: [
        {
          points: [
            { time: l1.time, price: l1.price },
            { time: nh1.time, price: nh1.price },
            { time: l2.time, price: l2.price },
            { time: nh2.time, price: nh2.price },
            { time: l3.time, price: l3.price },
          ],
          color: '#0284C7',
        },
        {
          points: [
            { time: nh1.time, price: nh1.price },
            { time: candles[endIdx].time, price: endNeckPrice },
          ],
          color: '#16A34A',
          dashed: true,
        },
      ],
      badgePoint: { time: l2.time, price: l2.price, position: 'below' },
      confidence: (broke ? 92 : 76) - shoulderSymPct * 600,
    });
  }

  // 3. Double Top (Bearish)
  for (let i = 0; i < highs.length - 1; i += 1) {
    const h1 = highs[i];
    const h2 = highs[i + 1];
    const span = h2.idx - h1.idx;
    if (span < 6 || span > 65) continue;

    const topDiff = Math.abs(h2.price - h1.price);
    const topDiffPct = topDiff / Math.max(1e-6, h1.price);
    if (topDiff > atr * 0.9 && topDiffPct > 0.0045) continue;

    const valleys = lows.filter((l) => l.idx > h1.idx && l.idx < h2.idx);
    if (valleys.length === 0) continue;
    const valley = valleys.reduce((a, b) => (b.price < a.price ? b : a), valleys[0]);
    const height = Math.min(h1.price, h2.price) - valley.price;
    if (height < atr * 0.9) continue;

    // Ensure intermediate highs didn't exceed peaks significantly
    let invalidated = false;
    const ceiling = Math.max(h1.price, h2.price) + atr * 0.25;
    for (let k = h1.idx + 1; k < h2.idx; k += 1) {
      if (candles[k].close > ceiling) {
        invalidated = true;
        break;
      }
    }
    if (invalidated) continue;

    let endIdx = Math.min(n - 1, h2.idx + 10);
    let broke = false;
    for (let k = h2.idx + 1; k <= Math.min(n - 1, h2.idx + 24); k += 1) {
      if (candles[k].close < valley.price) {
        endIdx = k;
        broke = true;
        break;
      }
      if (candles[k].close > ceiling) {
        endIdx = -1;
        break;
      }
    }
    if (endIdx < 0) continue;

    candidates.push({
      id: `dt-${h1.time}-${h2.time}`,
      name: 'Double Top',
      bias: 'Bearish',
      startIdx: h1.idx,
      endIdx,
      startTime: h1.time,
      endTime: candles[endIdx].time,
      lines: [
        {
          points: [
            { time: h1.time, price: h1.price },
            { time: valley.time, price: valley.price },
            { time: h2.time, price: h2.price },
            { time: candles[endIdx].time, price: valley.price },
          ],
          color: '#DC2626',
        },
        {
          points: [
            { time: valley.time, price: valley.price },
            { time: candles[endIdx].time, price: valley.price },
          ],
          color: '#DC2626',
          dashed: true,
        },
      ],
      badgePoint: { time: h2.time, price: h2.price, position: 'above' },
      confidence: (broke ? 88 : 72) - topDiffPct * 500,
    });
  }

  // 4. Double Bottom (Bullish)
  for (let i = 0; i < lows.length - 1; i += 1) {
    const l1 = lows[i];
    const l2 = lows[i + 1];
    const span = l2.idx - l1.idx;
    if (span < 6 || span > 65) continue;

    const botDiff = Math.abs(l2.price - l1.price);
    const botDiffPct = botDiff / Math.max(1e-6, l1.price);
    if (botDiff > atr * 0.9 && botDiffPct > 0.0045) continue;

    const peaks = highs.filter((h) => h.idx > l1.idx && h.idx < l2.idx);
    if (peaks.length === 0) continue;
    const peak = peaks.reduce((a, b) => (b.price > a.price ? b : a), peaks[0]);
    const height = peak.price - Math.max(l1.price, l2.price);
    if (height < atr * 0.9) continue;

    let invalidated = false;
    const floor = Math.min(l1.price, l2.price) - atr * 0.25;
    for (let k = l1.idx + 1; k < l2.idx; k += 1) {
      if (candles[k].close < floor) {
        invalidated = true;
        break;
      }
    }
    if (invalidated) continue;

    let endIdx = Math.min(n - 1, l2.idx + 10);
    let broke = false;
    for (let k = l2.idx + 1; k <= Math.min(n - 1, l2.idx + 24); k += 1) {
      if (candles[k].close > peak.price) {
        endIdx = k;
        broke = true;
        break;
      }
      if (candles[k].close < floor) {
        endIdx = -1;
        break;
      }
    }
    if (endIdx < 0) continue;

    candidates.push({
      id: `db-${l1.time}-${l2.time}`,
      name: 'Double Bottom',
      bias: 'Bullish',
      startIdx: l1.idx,
      endIdx,
      startTime: l1.time,
      endTime: candles[endIdx].time,
      lines: [
        {
          points: [
            { time: l1.time, price: l1.price },
            { time: peak.time, price: peak.price },
            { time: l2.time, price: l2.price },
            { time: candles[endIdx].time, price: peak.price },
          ],
          color: '#16A34A',
        },
        {
          points: [
            { time: peak.time, price: peak.price },
            { time: candles[endIdx].time, price: peak.price },
          ],
          color: '#16A34A',
          dashed: true,
        },
      ],
      badgePoint: { time: l2.time, price: l2.price, position: 'below' },
      confidence: (broke ? 88 : 72) - botDiffPct * 500,
    });
  }

  // 5. Rising Wedge (Bearish) & Falling Wedge (Bullish) from bounded swing pairs
  for (let i = 0; i < highs.length - 1; i += 1) {
    const h1 = highs[i];
    const h2 = highs[i + 1];
    if (h2.idx - h1.idx < 8 || h2.idx - h1.idx > 55) continue;

    const matchingLows = lows.filter((l) => l.idx >= h1.idx - 6 && l.idx <= h2.idx + 6);
    if (matchingLows.length < 2) continue;
    const l1 = matchingLows[0];
    const l2 = matchingLows[matchingLows.length - 1];
    if (l2.idx - l1.idx < 7) continue;

    const startIdx = Math.min(h1.idx, l1.idx);
    const patEndRef = Math.max(h2.idx, l2.idx);
    if (patEndRef - startIdx < 12 || patEndRef - startIdx > 68) continue;

    const slopeH = (h2.price - h1.price) / Math.max(1, h2.idx - h1.idx);
    const slopeL = (l2.price - l1.price) / Math.max(1, l2.idx - l1.idx);

    const isRisingWedge = slopeH > 0 && slopeL > 0 && slopeL > slopeH * 1.18;
    const isFallingWedge = slopeH < 0 && slopeL < 0 && slopeH < slopeL * 1.18;
    if (!isRisingWedge && !isFallingWedge) continue;

    const upAt = (idx: number) => h1.price + slopeH * (idx - h1.idx);
    const loAt = (idx: number) => l1.price + slopeL * (idx - l1.idx);

    const widthStart = upAt(startIdx) - loAt(startIdx);
    const widthEnd = upAt(patEndRef) - loAt(patEndRef);
    if (widthStart <= atr * 0.9 || widthEnd <= 0 || widthEnd >= widthStart * 0.88) continue;

    // Validate no extreme close-outside noise inside the wedge body
    let bodyViolations = 0;
    for (let k = startIdx + 1; k < patEndRef; k += 1) {
      if (candles[k].close > upAt(k) + atr * 0.35 || candles[k].close < loAt(k) - atr * 0.35) {
        bodyViolations += 1;
      }
    }
    if (bodyViolations > 2) continue;

    // Bounded breakout scan (stops strictly at breakout bar or apex/end)
    let endIdx = Math.min(n - 1, patEndRef + 6);
    let broke = false;
    for (let k = patEndRef + 1; k <= Math.min(n - 1, patEndRef + 18); k += 1) {
      const u = upAt(k);
      const l = loAt(k);
      if (u <= l) {
        endIdx = k;
        break;
      }
      if (isRisingWedge && candles[k].close < l) {
        endIdx = k;
        broke = true;
        break;
      }
      if (isFallingWedge && candles[k].close > u) {
        endIdx = k;
        broke = true;
        break;
      }
    }

    const color = isRisingWedge ? '#DC2626' : '#16A34A';
    candidates.push({
      id: `wdg-${startIdx}-${endIdx}`,
      name: isRisingWedge ? 'Rising Wedge' : 'Falling Wedge',
      bias: isRisingWedge ? 'Bearish' : 'Bullish',
      startIdx,
      endIdx,
      startTime: candles[startIdx].time,
      endTime: candles[endIdx].time,
      lines: [
        {
          points: [
            { time: candles[startIdx].time, price: upAt(startIdx) },
            { time: candles[endIdx].time, price: upAt(endIdx) },
          ],
          color,
        },
        {
          points: [
            { time: candles[startIdx].time, price: loAt(startIdx) },
            { time: candles[endIdx].time, price: loAt(endIdx) },
          ],
          color,
        },
      ],
      badgePoint: isRisingWedge
        ? { time: h2.time, price: h2.price, position: 'above' }
        : { time: l2.time, price: l2.price, position: 'below' },
      confidence: broke ? 86 : 74,
    });
  }

  // 6. Bull Flag & Bear Flag (Historical scan with bounded breakout termination)
  for (let poleStart = 4; poleStart < n - 18; poleStart += 4) {
    const poleEnd = poleStart + 8;
    if (poleEnd >= n - 6) break;
    const poleSlice = candles.slice(poleStart, poleEnd + 1);
    const poleLow = poleSlice.reduce((m, b) => Math.min(m, b.low), Infinity);
    const poleHigh = poleSlice.reduce((m, b) => Math.max(m, b.high), -Infinity);
    const poleRange = poleHigh - poleLow;
    if (poleRange < atr * 2.4) continue;

    const netMove = poleSlice[poleSlice.length - 1].close - poleSlice[0].open;
    const isBullPole = netMove > atr * 1.8 && poleSlice[poleSlice.length - 1].high >= poleHigh - atr * 0.25;
    const isBearPole = -netMove > atr * 1.8 && poleSlice[poleSlice.length - 1].low <= poleLow + atr * 0.25;
    if (!isBullPole && !isBearPole) continue;

    const flagLen = Math.min(12, n - 1 - poleEnd);
    if (flagLen < 5) continue;
    const flagSlice = candles.slice(poleEnd, poleEnd + flagLen + 1);
    const flagHigh = flagSlice.reduce((m, b) => Math.max(m, b.high), -Infinity);
    const flagLow = flagSlice.reduce((m, b) => Math.min(m, b.low), Infinity);
    const flagRange = flagHigh - flagLow;
    if (flagRange <= 0 || flagRange > poleRange * 0.48) continue;

    if (isBullPole && flagLow < poleLow + poleRange * 0.42) continue;
    if (isBearPole && flagHigh > poleHigh - poleRange * 0.42) continue;

    // Linear slope across flag closes to verify slight counter-trend/flat drift
    const firstMid = (flagSlice[0].high + flagSlice[0].low) * 0.5;
    const lastMid = (flagSlice[flagSlice.length - 1].high + flagSlice[flagSlice.length - 1].low) * 0.5;
    if (isBullPole && lastMid > firstMid + atr * 0.35) continue;
    if (isBearPole && lastMid < firstMid - atr * 0.35) continue;

    const drift = lastMid - firstMid;
    let endIdx = poleEnd + flagLen;
    let broke = false;
    for (let k = poleEnd + 4; k <= Math.min(n - 1, poleEnd + 16); k += 1) {
      const frac = (k - poleEnd) / Math.max(1, flagLen);
      const uBound = flagHigh + drift * frac * 0.5;
      const lBound = flagLow + drift * frac * 0.5;
      if (isBullPole && candles[k].close > uBound) {
        endIdx = k;
        broke = true;
        break;
      }
      if (isBearPole && candles[k].close < lBound) {
        endIdx = k;
        broke = true;
        break;
      }
    }
    if (!broke && endIdx < n - 3) continue;

    const color = isBullPole ? '#16A34A' : '#DC2626';
    const fStartT = candles[poleEnd].time;
    const fEndT = candles[endIdx].time;
    const fracEnd = (endIdx - poleEnd) / Math.max(1, flagLen);
    const uEnd = flagHigh + drift * fracEnd * 0.5;
    const lEnd = flagLow + drift * fracEnd * 0.5;

    candidates.push({
      id: `flg-${poleStart}-${endIdx}`,
      name: isBullPole ? 'Bull Flag' : 'Bear Flag',
      bias: isBullPole ? 'Bullish' : 'Bearish',
      startIdx: poleStart,
      endIdx,
      startTime: candles[poleStart].time,
      endTime: fEndT,
      lines: [
        {
          points: [
            { time: candles[poleStart].time, price: isBullPole ? poleLow : poleHigh },
            { time: fStartT, price: isBullPole ? poleHigh : poleLow },
          ],
          color,
        },
        {
          points: [
            { time: fStartT, price: flagHigh },
            { time: fEndT, price: uEnd },
          ],
          color,
          dashed: true,
        },
        {
          points: [
            { time: fStartT, price: flagLow },
            { time: fEndT, price: lEnd },
          ],
          color,
          dashed: true,
        },
      ],
      badgePoint: isBullPole
        ? { time: fStartT, price: flagHigh, position: 'above' }
        : { time: fStartT, price: flagLow, position: 'below' },
      confidence: broke ? 82 : 70,
    });
  }

  // Greedy non-overlapping historical selector (highest confidence first, sorted chronologically)
  candidates.sort((a, b) => b.confidence - a.confidence || b.endIdx - a.endIdx);
  const selected: ProChartPattern[] = [];
  for (const cand of candidates) {
    const overlaps = selected.some(
      (s) => Math.max(s.startIdx, cand.startIdx) <= Math.min(s.endIdx, cand.endIdx) - 2
    );
    if (!overlaps) {
      selected.push(cand);
      if (selected.length >= 6) break;
    }
  }
  selected.sort((a, b) => a.startIdx - b.startIdx);
  return selected;
}

/**
 * Anchored VWAP (AVWAP) from the major visible Swing High and Swing Low.
 * Uses strict (Typical Price * Volume) / Cumulative Volume.
 */
export function calcAnchoredVwapSeries(
  rawCandles: TerminalCandle[],
  visFromIdx: number,
  visToIdx: number
): AnchoredVwapOutput {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) {
    return { highAnchor: null, lowAnchor: null };
  }
  const fromIdx = Math.max(0, Math.min(candles.length - 1, visFromIdx));
  const toIdx = Math.max(fromIdx, Math.min(candles.length - 1, visToIdx));

  let highIdx = fromIdx;
  let highPrice = -Infinity;
  let lowIdx = fromIdx;
  let lowPrice = Infinity;

  for (let i = fromIdx; i <= toIdx; i += 1) {
    if (candles[i].high > highPrice) {
      highPrice = candles[i].high;
      highIdx = i;
    }
    if (candles[i].low < lowPrice) {
      lowPrice = candles[i].low;
      lowIdx = i;
    }
  }

  const buildFrom = (anchorIdx: number, kind: 'high' | 'low'): AnchoredVwapLine | null => {
    if (anchorIdx >= candles.length - 1) return null;
    let pv = 0;
    let vv = 0;
    const points: Array<{ time: UTCTimestamp; value: number }> = [];
    for (let i = anchorIdx; i < candles.length; i += 1) {
      const b = candles[i];
      const tp = (b.high + b.low + b.close) / 3;
      const vol = Number.isFinite(b.volume) && (b.volume ?? 0) > 0 ? (b.volume as number) : 1;
      pv += tp * vol;
      vv += vol;
      points.push({ time: b.time, value: vv > 0 ? pv / vv : tp });
    }
    if (points.length < 2) return null;
    return {
      kind,
      label: kind === 'high' ? 'AVWAP H' : 'AVWAP L',
      anchorIdx,
      anchorTime: candles[anchorIdx].time,
      anchorPrice: kind === 'high' ? candles[anchorIdx].high : candles[anchorIdx].low,
      color: kind === 'high' ? '#EA580C' : '#0284C7',
      points,
    };
  };

  return {
    highAnchor: buildFrom(highIdx, 'high'),
    lowAnchor: buildFrom(lowIdx, 'low'),
  };
}

/**
 * Multi-Timeframe SMC Engine (Strict Body-Close BOS/CHoCH + Unmitigated OB, FVG, IFVG).
 * Mitigated zones stop extending strictly at the mitigation candle.
 */
export function calcMtfSmcEngine(
  rawCandlesInput: TerminalCandle[],
  timeframe = '15m'
): MtfSmcOutput {
  const rawCandles = filterValidCandles(rawCandlesInput);
  if (rawCandles.length < 20) return { breaks: [], zones: [] };
  const candles = rawCandles.length > 300 ? rawCandles.slice(-300) : rawCandles;
  const n = candles.length;
  const latestBar = candles[n - 1];
  const atr = calcAtr(candles, 14);
  const pivotLen = n < 30 ? 3 : 5;

  const breaks: MtfSmcBreak[] = [];
  const zones: MtfSmcZone[] = [];

  // 1. Strict Body-Close LTF Structure (BOS / CHoCH)
  let trend: 1 | -1 = 1;
  let activeHigh: { time: UTCTimestamp; price: number; broken: boolean } | null = null;
  let activeLow: { time: UTCTimestamp; price: number; broken: boolean } | null = null;

  for (let i = pivotLen * 2; i < n; i += 1) {
    const pIdx = i - pivotLen;
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= pivotLen; j += 1) {
      if (candles[pIdx - j].high >= candles[pIdx].high || candles[pIdx + j].high > candles[pIdx].high) {
        isHigh = false;
      }
      if (candles[pIdx - j].low <= candles[pIdx].low || candles[pIdx + j].low < candles[pIdx].low) {
        isLow = false;
      }
    }
    if (isHigh) activeHigh = { time: candles[pIdx].time, price: candles[pIdx].high, broken: false };
    if (isLow) activeLow = { time: candles[pIdx].time, price: candles[pIdx].low, broken: false };

    const bar = candles[i];
    if (activeHigh && !activeHigh.broken && bar.close > activeHigh.price) {
      activeHigh.broken = true;
      const isChoch = trend === -1;
      trend = 1;
      breaks.push({
        t1: activeHigh.time,
        t2: bar.time,
        price: activeHigh.price,
        kind: isChoch ? 'CHoCH' : 'BOS',
        direction: 'bull',
        timeframeLabel: timeframe.toUpperCase(),
        isHtf: false,
      });
    }
    if (activeLow && !activeLow.broken && bar.close < activeLow.price) {
      activeLow.broken = true;
      const isChoch = trend === 1;
      trend = -1;
      breaks.push({
        t1: activeLow.time,
        t2: bar.time,
        price: activeLow.price,
        kind: isChoch ? 'CHoCH' : 'BOS',
        direction: 'bear',
        timeframeLabel: timeframe.toUpperCase(),
        isHtf: false,
      });
    }
  }

  // 2. Order Blocks (OB) that stop extending strictly at mitigation candle
  const startScan = Math.max(2, n - 150);
  for (let i = n - 3; i >= startScan; i -= 1) {
    const c = candles[i];
    const next1 = candles[i + 1];
    const next2 = candles[i + 2];
    const cRange = Math.max(1e-6, c.high - c.low);

    if (c.close < c.open && next1.close > c.high && next2.close - c.close > Math.max(cRange * 1.25, atr * 0.85)) {
      let mitTime = latestBar.time;
      let mitigated = false;
      for (let k = i + 2; k < n; k += 1) {
        if (candles[k].low <= c.low) {
          mitigated = true;
          mitTime = candles[k].time;
          break;
        }
      }
      if (!mitigated || Number(mitTime) >= Number(candles[Math.max(0, n - 35)].time)) {
        zones.push({
          id: `ob-bull-${c.time}`,
          category: 'OB',
          direction: 'Bullish',
          startTime: c.time,
          endTime: mitTime,
          low: c.low,
          high: c.high,
          mitigated,
          isHtf: false,
          label: mitigated ? 'Bull OB (Mit)' : 'Bull OB',
        });
      }
    } else if (c.close > c.open && next1.close < c.low && c.close - next2.close > Math.max(cRange * 1.25, atr * 0.85)) {
      let mitTime = latestBar.time;
      let mitigated = false;
      for (let k = i + 2; k < n; k += 1) {
        if (candles[k].high >= c.high) {
          mitigated = true;
          mitTime = candles[k].time;
          break;
        }
      }
      if (!mitigated || Number(mitTime) >= Number(candles[Math.max(0, n - 35)].time)) {
        zones.push({
          id: `ob-bear-${c.time}`,
          category: 'OB',
          direction: 'Bearish',
          startTime: c.time,
          endTime: mitTime,
          low: c.low,
          high: c.high,
          mitigated,
          isHtf: false,
          label: mitigated ? 'Bear OB (Mit)' : 'Bear OB',
        });
      }
    }
  }

  // 3. Fair Value Gaps (FVG) & Inverted FVGs (IFVG) stopping strictly at mitigation/inversion
  for (let i = n - 1; i >= startScan; i -= 1) {
    const prev2 = candles[i - 2];
    const curr = candles[i];
    if (!prev2 || !curr) continue;

    // Bullish FVG
    if (curr.low > prev2.high && curr.low - prev2.high >= atr * 0.14) {
      const gapLow = prev2.high;
      const gapHigh = curr.low;
      let mitTime = latestBar.time;
      let mitigated = false;
      let invIdx = -1;

      for (let k = i + 1; k < n; k += 1) {
        if (candles[k].low <= gapLow) {
          mitigated = true;
          mitTime = candles[k].time;
          if (candles[k].close < gapLow) {
            invIdx = k;
          }
          break;
        }
      }

      if (!mitigated) {
        zones.push({
          id: `fvg-bull-${prev2.time}`,
          category: 'FVG',
          direction: 'Bullish',
          startTime: prev2.time,
          endTime: latestBar.time,
          low: gapLow,
          high: gapHigh,
          mitigated: false,
          isHtf: false,
          label: 'FVG',
        });
      } else if (invIdx >= 0) {
        // Inverted into Bearish IFVG
        let invEnd = latestBar.time;
        let invMit = false;
        for (let m = invIdx + 1; m < n; m += 1) {
          if (candles[m].close > gapHigh) {
            invMit = true;
            invEnd = candles[m].time;
            break;
          }
        }
        if (!invMit) {
          zones.push({
            id: `ifvg-bear-${candles[invIdx].time}`,
            category: 'IFVG',
            direction: 'Bearish',
            startTime: candles[invIdx].time,
            endTime: invEnd,
            low: gapLow,
            high: gapHigh,
            mitigated: false,
            isHtf: false,
            label: 'IFVG',
          });
        }
      } else if (Number(mitTime) >= Number(candles[Math.max(0, n - 25)].time)) {
        zones.push({
          id: `fvg-bull-mit-${prev2.time}`,
          category: 'FVG',
          direction: 'Bullish',
          startTime: prev2.time,
          endTime: mitTime,
          low: gapLow,
          high: gapHigh,
          mitigated: true,
          isHtf: false,
          label: 'FVG',
        });
      }
    }

    // Bearish FVG
    if (curr.high < prev2.low && prev2.low - curr.high >= atr * 0.14) {
      const gapLow = curr.high;
      const gapHigh = prev2.low;
      let mitTime = latestBar.time;
      let mitigated = false;
      let invIdx = -1;

      for (let k = i + 1; k < n; k += 1) {
        if (candles[k].high >= gapHigh) {
          mitigated = true;
          mitTime = candles[k].time;
          if (candles[k].close > gapHigh) {
            invIdx = k;
          }
          break;
        }
      }

      if (!mitigated) {
        zones.push({
          id: `fvg-bear-${prev2.time}`,
          category: 'FVG',
          direction: 'Bearish',
          startTime: prev2.time,
          endTime: latestBar.time,
          low: gapLow,
          high: gapHigh,
          mitigated: false,
          isHtf: false,
          label: 'FVG',
        });
      } else if (invIdx >= 0) {
        let invEnd = latestBar.time;
        let invMit = false;
        for (let m = invIdx + 1; m < n; m += 1) {
          if (candles[m].close < gapLow) {
            invMit = true;
            invEnd = candles[m].time;
            break;
          }
        }
        if (!invMit) {
          zones.push({
            id: `ifvg-bull-${candles[invIdx].time}`,
            category: 'IFVG',
            direction: 'Bullish',
            startTime: candles[invIdx].time,
            endTime: invEnd,
            low: gapLow,
            high: gapHigh,
            mitigated: false,
            isHtf: false,
            label: 'IFVG',
          });
        }
      } else if (Number(mitTime) >= Number(candles[Math.max(0, n - 25)].time)) {
        zones.push({
          id: `fvg-bear-mit-${prev2.time}`,
          category: 'FVG',
          direction: 'Bearish',
          startTime: prev2.time,
          endTime: mitTime,
          low: gapLow,
          high: gapHigh,
          mitigated: true,
          isHtf: false,
          label: 'FVG',
        });
      }
    }
  }

  // 4. Higher Timeframe (4x aggregated OHLC) unmitigated OBs & FVGs
  const htfMap: Record<string, { mult: number; label: string }> = {
    '1m': { mult: 5, label: '5M' },
    '5m': { mult: 3, label: '15M' },
    '15m': { mult: 4, label: '1H' },
    '30m': { mult: 4, label: '2H' },
    '1h': { mult: 4, label: '4H' },
    '4h': { mult: 6, label: '1D' },
    '1d': { mult: 5, label: '5D' },
    '1w': { mult: 4, label: '1M' },
  };
  const htfCfg = htfMap[timeframe.toLowerCase()] ?? { mult: 4, label: 'HTF' };
  const htfBars: TerminalCandle[] = [];
  for (let i = 0; i < n; i += htfCfg.mult) {
    const chunk = candles.slice(i, i + htfCfg.mult);
    if (chunk.length === 0) continue;
    let hi = -Infinity;
    let lo = Infinity;
    let vol = 0;
    for (const b of chunk) {
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
      vol += b.volume ?? 0;
    }
    htfBars.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: hi,
      low: lo,
      close: chunk[chunk.length - 1].close,
      volume: vol,
    });
  }

  const htfZones: MtfSmcZone[] = [];
  if (htfBars.length >= 8) {
    for (let i = htfBars.length - 3; i >= 2; i -= 1) {
      const c = htfBars[i];
      const next1 = htfBars[i + 1];
      const next2 = htfBars[i + 2];
      const cRange = Math.max(1e-6, c.high - c.low);
      if (c.close < c.open && next1.close > c.high && next2.close - c.close > cRange * 1.1) {
        const mit = htfBars.slice(i + 2).some((b) => b.low <= c.low);
        if (!mit) {
          htfZones.push({
            id: `htf-ob-bull-${c.time}`,
            category: 'OB',
            direction: 'Bullish',
            startTime: c.time,
            endTime: latestBar.time,
            low: c.low,
            high: c.high,
            mitigated: false,
            isHtf: true,
            label: `${htfCfg.label} Bull OB`,
          });
        }
      } else if (c.close > c.open && next1.close < c.low && c.close - next2.close > cRange * 1.1) {
        const mit = htfBars.slice(i + 2).some((b) => b.high >= c.high);
        if (!mit) {
          htfZones.push({
            id: `htf-ob-bear-${c.time}`,
            category: 'OB',
            direction: 'Bearish',
            startTime: c.time,
            endTime: latestBar.time,
            low: c.low,
            high: c.high,
            mitigated: false,
            isHtf: true,
            label: `${htfCfg.label} Bear OB`,
          });
        }
      }
      if (htfZones.length >= 2) break;
    }
  }

  // Keep cleanly capped, prioritizing unmitigated LTF + HTF zones
  const unmitLtf = zones.filter((z) => !z.mitigated);
  const mitLtf = zones.filter((z) => z.mitigated).slice(0, 2);
  const compactZones = [
    ...unmitLtf.filter((z) => z.category === 'OB').slice(0, 2),
    ...unmitLtf.filter((z) => z.category === 'FVG' || z.category === 'IFVG').slice(0, 3),
    ...mitLtf,
    ...htfZones,
  ];

  return {
    breaks: breaks.slice(-6),
    zones: compactZones,
  };
}

/**
 * Liquidity Sweep (wick pierce + body close back inside) & Auto Fib Golden Pocket (0.618 - 0.786).
 */
export function calcSweepAndGoldenPocket(
  rawCandlesInput: TerminalCandle[],
  visFromIdx?: number,
  visToIdx?: number
): SweepAndFibOutput {
  const rawCandles = filterValidCandles(rawCandlesInput);
  if (rawCandles.length < 20) return { sweeps: [], goldenPocket: null };
  const candles = rawCandles.length > 300 ? rawCandles.slice(-300) : rawCandles;
  const n = candles.length;
  const pivotLen = n < 34 ? 3 : 5;
  const { highs, lows } = findStrictSwings(candles, pivotLen, pivotLen);

  // 1. Wick Sweeps across recent 150 bars
  const sweeps: SweepMarkerItem[] = [];
  const usedSwingTimes = new Set<number>();
  const startIdx = Math.max(pivotLen * 2 + 1, n - 150);

  for (let i = startIdx; i < n; i += 1) {
    const bar = candles[i];

    // Check most recent unswept swing high within 65 bars behind i
    for (let h = highs.length - 1; h >= 0; h -= 1) {
      const sw = highs[h];
      if (sw.idx >= i - pivotLen) continue;
      if (i - sw.idx > 65) break;
      if (usedSwingTimes.has(Number(sw.time))) continue;
      // Ensure no earlier bar already closed above sw.price
      let alreadyBroken = false;
      for (let m = sw.idx + 1; m < i; m += 1) {
        if (candles[m].close > sw.price) {
          alreadyBroken = true;
          break;
        }
      }
      if (alreadyBroken) continue;
      if (bar.high > sw.price && bar.close < sw.price && bar.open < sw.price) {
        usedSwingTimes.add(Number(sw.time));
        sweeps.push({
          direction: 'bear',
          swingTime: sw.time,
          sweepTime: bar.time,
          sweptPrice: sw.price,
          wickPrice: bar.high,
          label: '$$$ Sweep',
        });
        break;
      }
    }

    for (let l = lows.length - 1; l >= 0; l -= 1) {
      const sw = lows[l];
      if (sw.idx >= i - pivotLen) continue;
      if (i - sw.idx > 65) break;
      if (usedSwingTimes.has(Number(sw.time))) continue;
      let alreadyBroken = false;
      for (let m = sw.idx + 1; m < i; m += 1) {
        if (candles[m].close < sw.price) {
          alreadyBroken = true;
          break;
        }
      }
      if (alreadyBroken) continue;
      if (bar.low < sw.price && bar.close > sw.price && bar.open > sw.price) {
        usedSwingTimes.add(Number(sw.time));
        sweeps.push({
          direction: 'bull',
          swingTime: sw.time,
          sweepTime: bar.time,
          sweptPrice: sw.price,
          wickPrice: bar.low,
          label: '$$$ Sweep',
        });
        break;
      }
    }
  }

  // 2. Exact 0.618 - 0.786 Golden Pocket across visible/recent swing leg
  const offsetDelta = rawCandles.length - candles.length;
  const fIdx = Math.max(0, Math.min(n - 1, (visFromIdx ?? Math.max(0, n - 120)) - offsetDelta));
  const tIdx = Math.max(fIdx + 5, Math.min(n - 1, (visToIdx ?? n - 1) - offsetDelta));

  let maxIdx = fIdx;
  let maxHigh = -Infinity;
  let minIdx = fIdx;
  let minLow = Infinity;
  for (let i = fIdx; i <= tIdx; i += 1) {
    if (candles[i].high > maxHigh) {
      maxHigh = candles[i].high;
      maxIdx = i;
    }
    if (candles[i].low < minLow) {
      minLow = candles[i].low;
      minIdx = i;
    }
  }

  let goldenPocket: GoldenPocketZone | null = null;
  const span = maxHigh - minLow;
  if (span > 0 && maxIdx !== minIdx) {
    const isBullLeg = minIdx < maxIdx;
    const anchorStartIdx = Math.min(minIdx, maxIdx);
    const fib618 = isBullLeg ? maxHigh - span * 0.618 : minLow + span * 0.618;
    const fib705 = isBullLeg ? maxHigh - span * 0.705 : minLow + span * 0.705;
    const fib786 = isBullLeg ? maxHigh - span * 0.786 : minLow + span * 0.786;
    goldenPocket = {
      direction: isBullLeg ? 'Bullish' : 'Bearish',
      startTime: candles[anchorStartIdx].time,
      endTime: candles[n - 1].time,
      swingHigh: maxHigh,
      swingLow: minLow,
      fib618,
      fib705,
      fib786,
    };
  }

  return {
    sweeps: sweeps.slice(-6),
    goldenPocket,
  };
}

/**
 * Real High-Volume Cluster Bands (>2x SMA20 Volume Spikes) + Institutional S/R Walls.
 */
export function calcLiquidityVolumeHeatmap(
  rawCandlesInput: TerminalCandle[],
  precision = 2
): VolumeClusterBand[] {
  const rawCandles = filterValidCandles(rawCandlesInput);
  if (rawCandles.length < 24) return [];
  const candles = rawCandles.length > 300 ? rawCandles.slice(-300) : rawCandles;
  const n = candles.length;
  const latestTime = candles[n - 1].time;
  const atr = calcAtr(candles, 14);
  const { highs, lows } = findStrictSwings(candles, 4, 4);

  const bands: Array<VolumeClusterBand & { score: number }> = [];

  for (let i = 20; i < n; i += 1) {
    const curVol = candles[i].volume ?? 0;
    if (curVol <= 0) continue;

    let volSum = 0;
    let volCount = 0;
    for (let k = i - 20; k < i; k += 1) {
      const v = candles[k].volume ?? 0;
      if (v > 0) {
        volSum += v;
        volCount += 1;
      }
    }
    if (volCount < 10) continue;
    const avgVol = volSum / volCount;
    const volRatio = curVol / Math.max(1e-6, avgVol);
    if (volRatio < 2.0) continue;

    const bar = candles[i];
    const bodyHi = Math.max(bar.open, bar.close);
    const bodyLo = Math.min(bar.open, bar.close);
    const pad = Math.max(atr * 0.18, (bodyHi - bodyLo) * 0.25);
    const zLow = bodyLo - pad * 0.4;
    const zHigh = bodyHi + pad * 0.4;
    const mid = (zLow + zHigh) * 0.5;
    const isBull = bar.close >= bar.open;

    // Count historical pivot touches near this cluster
    const touchTol = Math.max(atr * 0.55, mid * 0.0012);
    let touches = 1;
    for (const sh of highs) {
      if (Math.abs(sh.price - mid) <= touchTol) touches += 1;
    }
    for (const sl of lows) {
      if (Math.abs(sl.price - mid) <= touchTol) touches += 1;
    }

    const existing = bands.find((b) => Math.abs(b.midPrice - mid) <= touchTol);
    if (existing) {
      existing.volRatio = Math.max(existing.volRatio, volRatio);
      existing.touches = Math.max(existing.touches, touches);
      existing.score += volRatio;
      existing.low = Math.min(existing.low, zLow);
      existing.high = Math.max(existing.high, zHigh);
      existing.midPrice = (existing.low + existing.high) * 0.5;
      existing.label = `${existing.kind === 'resistance' ? 'RES' : existing.kind === 'support' ? 'SUP' : 'VOL'} ${existing.volRatio.toFixed(1)}x`;
    } else {
      const lastClose = candles[n - 1].close;
      const kind: VolumeClusterBand['kind'] =
        touches >= 2
          ? mid >= lastClose
            ? 'resistance'
            : 'support'
          : isBull
            ? 'support'
            : 'resistance';
      bands.push({
        id: `vh-${bar.time}`,
        kind,
        startTime: bar.time,
        endTime: latestTime,
        low: zLow,
        high: zHigh,
        midPrice: mid,
        volRatio,
        touches,
        label: `${kind === 'resistance' ? 'RES' : 'SUP'} ${volRatio.toFixed(1)}x (${mid.toFixed(precision)})`,
        score: volRatio + touches * 0.85,
      });
    }
  }

  bands.sort((a, b) => b.score - a.score);
  const picked: VolumeClusterBand[] = [];
  for (const b of bands) {
    if (picked.some((p) => Math.abs(p.midPrice - b.midPrice) < atr * 0.85)) continue;
    picked.push(b);
    if (picked.length >= 6) break;
  }
  return picked;
}

const nyDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function getNyParts(unixSec: number): { dateKey: string; hour: number } {
  const parts = nyDateFormatter.formatToParts(new Date(unixSec * 1000));
  let y = '';
  let m = '';
  let d = '';
  let h = 0;
  for (const p of parts) {
    if (p.type === 'year') y = p.value;
    else if (p.type === 'month') m = p.value;
    else if (p.type === 'day') d = p.value;
    else if (p.type === 'hour') h = Number(p.value) % 24;
  }
  return { dateKey: `${y}-${m}-${d}`, hour: h };
}

/**
 * Exact 00:00 UTC + NY Midnight Open (00:00 America/New_York) Levels +
 * Real Cross-Pair SMT Divergence (BTC<->ETH or XAU<->XAG).
 */
export function calcSmtAndMidnightOpen(
  rawPrimaryCandles: TerminalCandle[],
  rawCorrCandles: TerminalCandle[],
  corrSymbol: string,
  timeframe = '15m'
): SmtAndMidnightOutput {
  const midnightLevels: MidnightOpenLevel[] = [];
  const divergences: SmtDivergenceItem[] = [];
  const primaryCandles = filterValidCandles(rawPrimaryCandles);
  const corrCandles = filterValidCandles(rawCorrCandles);
  if (primaryCandles.length < 20) return { midnightLevels, divergences };

  const candles = primaryCandles.length > 300 ? primaryCandles.slice(-300) : primaryCandles;
  const latestTime = candles[candles.length - 1].time;
  const tfLower = timeframe.toLowerCase();

  // Midnight opens make sense on intraday timeframes
  if (tfLower !== '1d' && tfLower !== '1w') {
    let latestUtcMidnightBar: TerminalCandle | null = null;
    let prevUtcDay = '';
    let latestNyMidnightBar: TerminalCandle | null = null;
    let prevNyDay = '';

    for (let i = 0; i < candles.length; i += 1) {
      const b = candles[i];
      const tSec = Number(b.time);
      const dt = new Date(tSec * 1000);
      const utcDay = dt.toISOString().slice(0, 10);
      if (prevUtcDay && utcDay !== prevUtcDay) {
        latestUtcMidnightBar = b;
      }
      prevUtcDay = utcDay;

      const ny = getNyParts(tSec);
      if (prevNyDay && ny.dateKey !== prevNyDay) {
        latestNyMidnightBar = b;
      }
      prevNyDay = ny.dateKey;
    }

    if (latestNyMidnightBar) {
      midnightLevels.push({
        kind: 'ny',
        label: 'NY 00:00',
        startTime: latestNyMidnightBar.time,
        endTime: latestTime,
        price: latestNyMidnightBar.open,
        color: '#2563EB',
      });
    }
    if (
      latestUtcMidnightBar &&
      (!latestNyMidnightBar ||
        Math.abs(latestUtcMidnightBar.open - latestNyMidnightBar.open) >
          latestUtcMidnightBar.open * 0.00015 ||
        latestUtcMidnightBar.time !== latestNyMidnightBar.time)
    ) {
      midnightLevels.push({
        kind: 'utc',
        label: 'UTC 00:00',
        startTime: latestUtcMidnightBar.time,
        endTime: latestTime,
        price: latestUtcMidnightBar.open,
        color: '#7C3AED',
      });
    }
  }

  // Real Cross-Pair SMT Divergence
  if (corrCandles.length >= 20 && candles.length >= 20 && corrSymbol) {
    const corrMap = new Map<number, number>();
    for (let i = 0; i < corrCandles.length; i += 1) {
      corrMap.set(Number(corrCandles[i].time), i);
    }

    const stepSec = Math.max(
      60,
      Number(candles[candles.length - 1].time) - Number(candles[candles.length - 2].time)
    );
    const findCorrIdxNear = (t: number): number => {
      const exact = corrMap.get(t);
      if (exact !== undefined) return exact;
      let bestIdx = -1;
      let bestDiff = stepSec * 2.5;
      for (let i = 0; i < corrCandles.length; i += 1) {
        const diff = Math.abs(Number(corrCandles[i].time) - t);
        if (diff <= bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const getLocalCorrHigh = (centerIdx: number): number => {
      let hi = -Infinity;
      for (
        let k = Math.max(0, centerIdx - 3);
        k <= Math.min(corrCandles.length - 1, centerIdx + 3);
        k += 1
      ) {
        if (corrCandles[k].high > hi) hi = corrCandles[k].high;
      }
      return hi;
    };

    const getLocalCorrLow = (centerIdx: number): number => {
      let lo = Infinity;
      for (
        let k = Math.max(0, centerIdx - 3);
        k <= Math.min(corrCandles.length - 1, centerIdx + 3);
        k += 1
      ) {
        if (corrCandles[k].low < lo) lo = corrCandles[k].low;
      }
      return lo;
    };

    const { highs, lows } = findStrictSwings(candles, 5, 5);

    // Check recent consecutive swing highs for Bearish SMT
    for (let i = Math.max(0, highs.length - 6); i < highs.length - 1; i += 1) {
      const h1 = highs[i];
      const h2 = highs[i + 1];
      if (h2.idx - h1.idx < 6 || h2.idx - h1.idx > 75) continue;
      const cIdx1 = findCorrIdxNear(Number(h1.time));
      const cIdx2 = findCorrIdxNear(Number(h2.time));
      if (cIdx1 < 0 || cIdx2 < 0) continue;

      const cHigh1 = getLocalCorrHigh(cIdx1);
      const cHigh2 = getLocalCorrHigh(cIdx2);
      const pHigherHigh = h2.price > h1.price;
      const cLowerHigh = cHigh2 < cHigh1 * 0.9997;
      const pLowerHigh = h2.price < h1.price * 0.9997;
      const cHigherHigh = cHigh2 > cHigh1;

      if ((pHigherHigh && cLowerHigh) || (pLowerHigh && cHigherHigh)) {
        divergences.push({
          direction: 'bear',
          t1: h1.time,
          p1: h1.price,
          t2: h2.time,
          p2: h2.price,
          label: `Bear SMT (${corrSymbol})`,
          corrSymbol,
        });
      }
    }

    // Check recent consecutive swing lows for Bullish SMT
    for (let i = Math.max(0, lows.length - 6); i < lows.length - 1; i += 1) {
      const l1 = lows[i];
      const l2 = lows[i + 1];
      if (l2.idx - l1.idx < 6 || l2.idx - l1.idx > 75) continue;
      const cIdx1 = findCorrIdxNear(Number(l1.time));
      const cIdx2 = findCorrIdxNear(Number(l2.time));
      if (cIdx1 < 0 || cIdx2 < 0) continue;

      const cLow1 = getLocalCorrLow(cIdx1);
      const cLow2 = getLocalCorrLow(cIdx2);
      const pLowerLow = l2.price < l1.price;
      const cHigherLow = cLow2 > cLow1 * 1.0003;
      const pHigherLow = l2.price > l1.price * 1.0003;
      const cLowerLow = cLow2 < cLow1;

      if ((pLowerLow && cHigherLow) || (pHigherLow && cLowerLow)) {
        divergences.push({
          direction: 'bull',
          t1: l1.time,
          p1: l1.price,
          t2: l2.time,
          p2: l2.price,
          label: `Bull SMT (${corrSymbol})`,
          corrSymbol,
        });
      }
    }
  }

  return {
    midnightLevels,
    divergences: divergences.slice(-4),
  };
}

export function getSmtCorrelatedPair(symbol: string): {
  fetchSymbol: string;
  displayLabel: string;
} {
  const s = symbol.toUpperCase();
  if (s === 'BTCUSDT') return { fetchSymbol: 'ETHUSDT', displayLabel: 'ETH' };
  if (s === 'ETHUSDT') return { fetchSymbol: 'BTCUSDT', displayLabel: 'BTC' };
  if (s === 'SOLUSDT' || s === 'BNBUSDT' || s === 'XRPUSDT' || s === 'DOGEUSDT') {
    return { fetchSymbol: 'BTCUSDT', displayLabel: 'BTC' };
  }
  if (s === 'XAUUSD') return { fetchSymbol: 'XAGUSD', displayLabel: 'XAG' };
  if (s === 'XAGUSD') return { fetchSymbol: 'XAUUSD', displayLabel: 'XAU' };
  if (s === 'EURUSD') return { fetchSymbol: 'GBPUSD', displayLabel: 'GBP' };
  if (s === 'GBPUSD') return { fetchSymbol: 'EURUSD', displayLabel: 'EUR' };
  if (s === 'US500') return { fetchSymbol: 'US30', displayLabel: 'US30' };
  if (s === 'US30') return { fetchSymbol: 'US500', displayLabel: 'US500' };
  return { fetchSymbol: s.endsWith('USDT') ? 'BTCUSDT' : 'XAUUSD', displayLabel: s.endsWith('USDT') ? 'BTC' : 'XAU' };
}
