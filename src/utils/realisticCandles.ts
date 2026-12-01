import type { UTCTimestamp } from 'lightweight-charts';
import type { TerminalCandle } from './chartAnalysis';

function createMulberry32(seedInput: number): () => number {
  let state = (Math.floor(seedInput) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeedString(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
}

/**
 * Generates realistic market candlesticks walking forward to `endPrice` with
 * natural small-to-medium bodies, dojis/pinbars, shifting micro-regimes, and
 * independent asymmetric upper/lower wicks (never repetitive sine-wave zig-zags).
 */
export function generateRealisticCandles(params: {
  count: number;
  endPrice: number;
  endTimeSec: number;
  tfSec: number;
  precision: number;
  seedKey: string;
  avgRange?: number;
  avgVolume?: number;
  lockLastClose?: boolean;
}): TerminalCandle[] {
  const {
    count,
    endPrice,
    endTimeSec,
    tfSec,
    precision,
    seedKey,
    avgRange,
    avgVolume = 1200,
    lockLastClose = true,
  } = params;

  if (count <= 0 || !Number.isFinite(endPrice) || endPrice <= 0) return [];

  const rand = createMulberry32(hashSeedString(seedKey));
  const minMove = Math.pow(10, -Math.max(0, precision));
  const safeAvgRange =
    typeof avgRange === 'number' && Number.isFinite(avgRange) && avgRange > 0
      ? Math.max(minMove * 3, Math.min(endPrice * 0.015, avgRange))
      : Math.max(minMove * 4, endPrice * 0.00095);

  // Bell-shaped zero-mean noise in roughly [-1.25, +1.25] using 3 uniform samples
  const nextNormalish = () => (rand() + rand() + rand() - 1.5) * 0.85;

  // Step 1: Walk forward in relative steps from a realistic starting level,
  // then translate/scale smoothly so the final bar ends cleanly at `endPrice`.
  const closes: number[] = new Array(count + 1);
  closes[0] = endPrice;

  let regimeDrift = (rand() - 0.5) * 0.16;
  let regimeLen = 8 + Math.floor(rand() * 18);
  let volatilityCluster = 0.85 + rand() * 0.35;

  for (let i = 0; i < count; i += 1) {
    if (regimeLen <= 0) {
      regimeDrift = (rand() - 0.5) * 0.22;
      regimeLen = 7 + Math.floor(rand() * 22);
      volatilityCluster = 0.65 + rand() * 0.65;
    }
    regimeLen -= 1;

    // Gentle mean reversion prevents runaway drift over hundreds of bars
    const deviation = (closes[i] - endPrice) / Math.max(safeAvgRange * 14, endPrice * 0.01);
    const meanRev = -deviation * 0.09;

    // Decide candle character: ~20% small doji/indecision, ~65% normal small body, ~15% impulse bar
    const roll = rand();
    let bodyScale: number;
    if (roll < 0.2) {
      bodyScale = 0.05 + rand() * 0.18;
    } else if (roll < 0.85) {
      bodyScale = 0.2 + rand() * 0.45;
    } else {
      bodyScale = 0.72 + rand() * 0.55;
    }

    const dirNoise = nextNormalish();
    const rawMove =
      (regimeDrift + meanRev + dirNoise * 0.72) * safeAvgRange * bodyScale * volatilityCluster;

    const nextC = Math.max(minMove * 10, closes[i] + rawMove);
    closes[i + 1] = nextC;
  }

  // Shift entire random path smoothly so closes[count] === endPrice when locked,
  // and rescale deviations gently if deep 5,000+ bar histories approach zero.
  const shift = lockLastClose ? endPrice - closes[count] : 0;
  const minFloor = Math.max(minMove * 10, endPrice * 0.22);
  let minShifted = Infinity;
  for (let k = 0; k <= count; k += 1) {
    const shiftedVal = closes[k] + shift;
    if (shiftedVal < minShifted) minShifted = shiftedVal;
  }
  const squeezeScale =
    minShifted < minFloor && endPrice > minShifted + minMove
      ? (endPrice - minFloor) / Math.max(minMove, endPrice - minShifted)
      : 1;

  const candles: TerminalCandle[] = [];
  for (let i = 0; i < count; i += 1) {
    const barTime = (endTimeSec - (count - 1 - i) * tfSec) as UTCTimestamp;
    const shiftedOpen = closes[i] + shift;
    const shiftedClose = closes[i + 1] + shift;
    const rawOpen = squeezeScale < 1 ? endPrice + (shiftedOpen - endPrice) * squeezeScale : shiftedOpen;
    const rawClose =
      i === count - 1 && lockLastClose
        ? endPrice
        : squeezeScale < 1
          ? endPrice + (shiftedClose - endPrice) * squeezeScale
          : shiftedClose;

    const open =
      i === 0
        ? Number(Math.max(minMove * 10, rawOpen).toFixed(precision))
        : candles[i - 1].close;
    const close = Number(Math.max(minMove * 10, rawClose).toFixed(precision));
    const body = Math.abs(close - open);

    // Independent asymmetric upper/lower wicks proportional to realistic bar range
    const wickBase = Math.max(safeAvgRange * (0.28 + rand() * 0.42), body * 0.35);
    const upperMult = rand() < 0.15 ? 1.1 + rand() * 0.9 : 0.12 + rand() * 0.75;
    const lowerMult = rand() < 0.15 ? 1.1 + rand() * 0.9 : 0.12 + rand() * 0.75;

    const upperWick = wickBase * upperMult;
    const lowerWick = wickBase * lowerMult;

    const high = Number((Math.max(open, close) + upperWick).toFixed(precision));
    const low = Number(Math.max(minMove * 5, Math.min(open, close) - lowerWick).toFixed(precision));

    const volFactor = 0.55 + rand() * 0.9 + (body / Math.max(safeAvgRange, minMove)) * 0.65;
    const volume = Math.max(10, Math.round(avgVolume * volFactor));

    candles.push({
      time: barTime,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
    });
  }

  return candles;
}

/**
 * Generates `chunkCount` realistic historical candles strictly older than `existing[0]`,
 * calibrated to the earliest bars' volatility so infinite backward scrolling works seamlessly.
 */
export function generateOlderRealisticChunk(
  existing: TerminalCandle[],
  chunkCount = 1000,
  tfSec = 900,
  precision = 2
): TerminalCandle[] {
  const first = existing[0];
  if (!first || chunkCount <= 0) return [];

  const sample = existing.slice(0, Math.min(48, existing.length));
  const ranges: number[] = [];
  const volumes: number[] = [];
  for (const bar of sample) {
    const r = bar.high - bar.low;
    if (Number.isFinite(r) && r > 0) ranges.push(r);
    if (typeof bar.volume === 'number' && Number.isFinite(bar.volume) && bar.volume > 0) {
      volumes.push(bar.volume);
    }
  }

  const medianRange = median(ranges, first.open * 0.0009);
  const medianVol = median(volumes, 1100);

  return generateRealisticCandles({
    count: chunkCount,
    endPrice: first.open,
    endTimeSec: Number(first.time) - tfSec,
    tfSec,
    precision,
    seedKey: `hist:${first.time}:${first.open.toFixed(precision)}:${tfSec}:${chunkCount}`,
    avgRange: medianRange,
    avgVolume: medianVol,
    lockLastClose: true,
  });
}

/**
 * Prepends realistic historical candles to the left of `raw` whenever fewer than
 * `targetCount` bars are available, calibrated directly to `raw`'s real volatility
 * and body proportions so historical bars blend naturally with live candles.
 */
export function prependRealisticHistory(
  raw: TerminalCandle[],
  targetCount = 5200,
  tfSec = 900,
  precision = 2
): TerminalCandle[] {
  if (raw.length >= targetCount) return raw;
  const needed = targetCount - raw.length;
  if (raw.length === 0) return raw;
  const synthetic = generateOlderRealisticChunk(raw, needed, tfSec, precision);
  return [...synthetic, ...raw];
}

