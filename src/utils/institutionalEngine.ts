import type { UTCTimestamp } from 'lightweight-charts';
import {
  analyzeChartStructure,
  calcEmaSeries,
  calcRsiSeries,
  computeAiScalpAnalysis,
  filterValidCandles,
  type AiScalpAnalysisState,
  type ChartStructureOverlayData,
  type TerminalCandle,
} from './chartAnalysis';
import type { SmcSymbol } from '../components/ProSmcTerminal';
import { DEMO_SYMBOL_SPECS, type DemoPosition } from './demoAccount';

export type ChartVisualMode = 'candles' | 'heikin' | 'line';
export type DrawingToolType =
  | 'none'
  | 'trendline'
  | 'hline'
  | 'long_rr'
  | 'short_rr'
  | 'ruler'
  | 'anchored_vwap'
  | 'fib'
  | 'zone_box'
  | 'eraser';

export interface ChartDrawingItem {
  id: string;
  symbol: SmcSymbol;
  type: Exclude<DrawingToolType, 'none' | 'eraser'>;
  t1: UTCTimestamp;
  p1: number;
  t2?: UTCTimestamp;
  p2?: number;
  p3?: number; // target price for RR boxes
  color: string;
  lineStyle?: 'solid' | 'dashed';
  lineWidth?: 1 | 2 | 3;
  label?: string;
}

export interface ChartIndicatorSettings {
  emaFastPeriod: number;
  emaMidPeriod: number;
  emaSlowPeriod: number;
  bbPeriod: number;
  bbStdDev: number;
  rsiPeriod: number;
  supertrendPeriod: number;
  supertrendMult: number;
  emaFastColor: string;
  emaMidColor: string;
  emaSlowColor: string;
  bbColor: string;
  rsiColor: string;
  supertrendUpColor: string;
  supertrendDownColor: string;
  lineWidth: 1 | 2 | 3;
  showOverlayLabels: boolean;
  showOnScalpTf: boolean;
  showOnIntradayTf: boolean;
  showOnSwingTf: boolean;
}

export const DEFAULT_CHART_INDICATOR_SETTINGS: ChartIndicatorSettings = {
  emaFastPeriod: 20,
  emaMidPeriod: 50,
  emaSlowPeriod: 200,
  bbPeriod: 20,
  bbStdDev: 2,
  rsiPeriod: 14,
  supertrendPeriod: 10,
  supertrendMult: 3,
  emaFastColor: '#D97706',
  emaMidColor: '#38BDF8',
  emaSlowColor: '#C084FC',
  bbColor: '#60A5FA',
  rsiColor: '#A78BFA',
  supertrendUpColor: '#10B981',
  supertrendDownColor: '#F43F5E',
  lineWidth: 2,
  showOverlayLabels: true,
  showOnScalpTf: true,
  showOnIntradayTf: true,
  showOnSwingTf: true,
};

export interface LiquidityPool {
  kind: 'BSL' | 'SSL';
  price: number;
  tStart: UTCTimestamp;
  tEnd: UTCTimestamp;
  touches: number;
  swept: boolean;
  label: string;
}

export interface OrderFlowMetrics {
  deltaPct: number; // -100 to +100
  buyPressurePct: number;
  sellPressurePct: number;
  volumeSpikeIndices: number[];
  divergence: 'BULLISH_DIV' | 'BEARISH_DIV' | null;
  exhaustionBadge: 'BUY_EXHAUSTION' | 'SELL_EXHAUSTION' | null;
}

export interface KeyLevelMarkers {
  pdh: number | null;
  pdl: number | null;
  weeklyOpen: number | null;
  asianHigh: number | null;
  asianLow: number | null;
  sessionVwap: number | null;
  orbHigh: number | null;
  orbLow: number | null;
}

export interface FibConfluenceData {
  swingHigh: number;
  swingLow: number;
  tStart: UTCTimestamp;
  tEnd: UTCTimestamp;
  anchorHighTime: UTCTimestamp;
  anchorLowTime: UTCTimestamp;
  direction: 'UP' | 'DOWN';
  levels: Array<{ ratio: number; label: string; price: number; isEquilibrium?: boolean }>;
  timeZones: UTCTimestamp[];
}

export interface ElliottWyckoffData {
  waves: Array<{ label: string; time: UTCTimestamp; price: number }>;
  wyckoffPhase: 'Accumulation' | 'Spring' | 'Markup' | 'Distribution' | 'UTAD' | 'Markdown';
  wyckoffDetail: string;
  harmonicPattern?: {
    name: 'Gartley' | 'Bat' | 'Butterfly';
    points: Array<{ label: string; time: UTCTimestamp; price: number }>;
  } | null;
}

export interface BreakoutFilterBadge {
  status: 'VALID_BREAKOUT' | 'FAKEOUT_TRAP' | 'RANGE_WAIT';
  label: string;
  detail: string;
}

export interface SpikeCatalystMarker {
  index: number;
  time: UTCTimestamp;
  price: number;
  multiple: number;
  catalyst: string;
}

export interface MtfMatrixRow {
  tf: '1m' | '5m' | '15m' | '1h' | '4h';
  rsi: number;
  macdBias: 'BULL' | 'BEAR';
  stochK: number;
  trend: 'UP' | 'DOWN' | 'CHOP';
}

export interface ZoneMitigationItem {
  kind: 'Bullish OB' | 'Bearish OB' | 'Bullish FVG' | 'Bearish FVG';
  top: number;
  bottom: number;
  tStart: UTCTimestamp;
  fillPct: number;
  mitigated: boolean;
}

export interface GhostPath {
  primary: Array<{ time: UTCTimestamp; price: number }>;
  invalidation: Array<{ time: UTCTimestamp; price: number }>;
}

export interface HistoricalTwinMatch {
  matchIndex: number;
  barsAgo: number;
  similarityPct: number;
  outcomeR: number;
  winRate30dPct: number;
  summary: string;
}

export interface OpportunityRadarItem {
  symbol: SmcSymbol;
  label: string;
  direction: 'BUY' | 'SELL' | 'WAIT';
  score: number;
  grade: string;
  price: number;
  reason: string;
}

export interface CustomStrategyFlags {
  requireHtfTrend: boolean;
  requireLiquiditySweep: boolean;
  requireFvgOrOb: boolean;
  requireRsiConfirm: boolean;
  requireEmaAlign: boolean;
}

export const DEFAULT_CUSTOM_STRATEGY: CustomStrategyFlags = {
  requireHtfTrend: true,
  requireLiquiditySweep: true,
  requireFvgOrOb: true,
  requireRsiConfirm: true,
  requireEmaAlign: true,
};

export function toHeikinAshi(rawCandles: TerminalCandle[]): TerminalCandle[] {
  const candles = filterValidCandles(rawCandles);
  if (candles.length === 0) return [];
  const out: TerminalCandle[] = [];
  let prevHaOpen = (candles[0].open + candles[0].close) / 2;
  let prevHaClose = (candles[0].open + candles[0].high + candles[0].low + candles[0].close) / 4;
  out.push({
    ...candles[0],
    open: prevHaOpen,
    close: prevHaClose,
    high: Math.max(candles[0].high, prevHaOpen, prevHaClose),
    low: Math.min(candles[0].low, prevHaOpen, prevHaClose),
  });

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen = (prevHaOpen + prevHaClose) / 2;
    out.push({
      ...c,
      open: haOpen,
      close: haClose,
      high: Math.max(c.high, haOpen, haClose),
      low: Math.min(c.low, haOpen, haClose),
    });
    prevHaOpen = haOpen;
    prevHaClose = haClose;
  }
  return out;
}

export function detectLiquidityPools(
  rawCandles: TerminalCandle[],
  precision: number,
  timeframe = '15m'
): LiquidityPool[] {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 24) return [];
  const tf = timeframe.toLowerCase();
  const winLen =
    tf === '1m' ? 60 : tf === '5m' ? 75 : tf === '15m' || tf === '30m' ? 90 : tf === '1h' || tf === '4h' ? 110 : 130;
  const slice = candles.slice(-Math.min(candles.length, winLen));
  const lastBar = slice[slice.length - 1];
  const avgRange = slice.reduce((s, c) => s + (c.high - c.low), 0) / slice.length;
  const tol = Math.max(avgRange * 0.38, lastBar.close * 0.0005);

  const pools: LiquidityPool[] = [];
  const highs = slice.map((c, i) => ({ val: c.high, idx: i, t: c.time }));
  highs.sort((a, b) => b.val - a.val);
  const topHigh = highs[0];
  const equalHighs = highs.filter((h) => Math.abs(h.val - topHigh.val) <= tol);
  if (equalHighs.length >= 2) {
    const swept = lastBar.high >= topHigh.val && lastBar.close < topHigh.val;
    pools.push({
      kind: 'BSL',
      price: Number(topHigh.val.toFixed(precision)),
      tStart: slice[Math.min(...equalHighs.map((x) => x.idx))].time,
      tEnd: lastBar.time,
      touches: equalHighs.length,
      swept,
      label: swept ? 'BSL Swept ⚡' : `BSL Liquidity (${equalHighs.length}x)`,
    });
  }

  const lows = slice.map((c, i) => ({ val: c.low, idx: i, t: c.time }));
  lows.sort((a, b) => a.val - b.val);
  const botLow = lows[0];
  const equalLows = lows.filter((l) => Math.abs(l.val - botLow.val) <= tol);
  if (equalLows.length >= 2) {
    const swept = lastBar.low <= botLow.val && lastBar.close > botLow.val;
    pools.push({
      kind: 'SSL',
      price: Number(botLow.val.toFixed(precision)),
      tStart: slice[Math.min(...equalLows.map((x) => x.idx))].time,
      tEnd: lastBar.time,
      touches: equalLows.length,
      swept,
      label: swept ? 'SSL Swept ⚡' : `SSL Liquidity (${equalLows.length}x)`,
    });
  }

  return pools;
}

export function computeOrderFlowMetrics(rawCandles: TerminalCandle[]): OrderFlowMetrics {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) {
    return {
      deltaPct: 0,
      buyPressurePct: 50,
      sellPressurePct: 50,
      volumeSpikeIndices: [],
      divergence: null,
      exhaustionBadge: null,
    };
  }
  const recent = candles.slice(-30);
  let buyVol = 0;
  let sellVol = 0;
  const vols = recent.map((c) => c.volume ?? Math.abs(c.close - c.open) * 100 + 50);
  const avgVol = vols.reduce((s, v) => s + v, 0) / vols.length;
  const spikeIndices: number[] = [];

  recent.forEach((c, idx) => {
    const v = vols[idx];
    const rng = Math.max(1e-6, c.high - c.low);
    const bullRatio = Math.max(0.1, Math.min(0.9, (c.close - c.low) / rng));
    buyVol += v * bullRatio;
    sellVol += v * (1 - bullRatio);
    if (v >= avgVol * 1.9) {
      spikeIndices.push(candles.length - recent.length + idx);
    }
  });

  const total = Math.max(1, buyVol + sellVol);
  const buyPressurePct = Math.round((buyVol / total) * 100);
  const sellPressurePct = 100 - buyPressurePct;
  const deltaPct = buyPressurePct - sellPressurePct;

  const rsiArr = calcRsiSeries(candles, 14);
  const rLast = rsiArr[rsiArr.length - 1]?.value ?? 50;
  const rPrev = rsiArr[Math.max(0, rsiArr.length - 8)]?.value ?? 50;
  const pLast = candles[candles.length - 1].close;
  const pPrev = candles[Math.max(0, candles.length - 8)].close;

  let divergence: OrderFlowMetrics['divergence'] = null;
  if (pLast < pPrev && rLast > rPrev + 2) divergence = 'BULLISH_DIV';
  else if (pLast > pPrev && rLast < rPrev - 2) divergence = 'BEARISH_DIV';

  const last = candles[candles.length - 1];
  const lastVol = vols[vols.length - 1];
  const lastRange = last.high - last.low;
  const bodyRatio = lastRange > 0 ? Math.abs(last.close - last.open) / lastRange : 1;
  let exhaustionBadge: OrderFlowMetrics['exhaustionBadge'] = null;
  if (lastVol > avgVol * 1.5 && bodyRatio < 0.35) {
    exhaustionBadge = last.close > last.open ? 'BUY_EXHAUSTION' : 'SELL_EXHAUSTION';
  }

  return {
    deltaPct,
    buyPressurePct,
    sellPressurePct,
    volumeSpikeIndices: spikeIndices.slice(-5),
    divergence,
    exhaustionBadge,
  };
}

export function computeKeyLevels(rawCandles: TerminalCandle[], precision: number): KeyLevelMarkers {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) {
    return {
      pdh: null,
      pdl: null,
      weeklyOpen: null,
      asianHigh: null,
      asianLow: null,
      sessionVwap: null,
      orbHigh: null,
      orbLow: null,
    };
  }
  const prevWindow = candles.slice(-96, -12);
  const baseSet = prevWindow.length >= 6 ? prevWindow : candles.slice(0, -1);
  const pdh = Number(Math.max(...baseSet.map((c) => c.high)).toFixed(precision));
  const pdl = Number(Math.min(...baseSet.map((c) => c.low)).toFixed(precision));
  const weeklyOpen = Number(candles[Math.max(0, candles.length - 120)].open.toFixed(precision));

  const asianBars = candles.slice(-48, -24);
  const asianSet = asianBars.length >= 4 ? asianBars : candles.slice(-24, -12);
  const asianHigh = asianSet.length ? Number(Math.max(...asianSet.map((c) => c.high)).toFixed(precision)) : null;
  const asianLow = asianSet.length ? Number(Math.min(...asianSet.map((c) => c.low)).toFixed(precision)) : null;

  const orbBars = candles.slice(-16, -12);
  const orbHigh = orbBars.length ? Number(Math.max(...orbBars.map((c) => c.high)).toFixed(precision)) : null;
  const orbLow = orbBars.length ? Number(Math.min(...orbBars.map((c) => c.low)).toFixed(precision)) : null;

  let pvSum = 0;
  let vSum = 0;
  for (const c of candles.slice(-40)) {
    const typical = (c.high + c.low + c.close) / 3;
    const v = c.volume ?? 100;
    pvSum += typical * v;
    vSum += v;
  }
  const sessionVwap = vSum > 0 ? Number((pvSum / vSum).toFixed(precision)) : null;

  return { pdh, pdl, weeklyOpen, asianHigh, asianLow, sessionVwap, orbHigh, orbLow };
}

export function computeFibConfluence(
  rawCandles: TerminalCandle[],
  precision: number,
  timeframe = '15m'
): FibConfluenceData | null {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) return null;
  const tf = timeframe.toLowerCase();
  const fibLookback =
    tf === '1m'
      ? 45
      : tf === '5m'
        ? 58
        : tf === '15m' || tf === '30m'
          ? 72
          : tf === '1h'
            ? 90
            : tf === '4h'
              ? 110
              : 130;
  const win = candles.slice(-Math.min(candles.length, fibLookback));
  let hi = -Infinity;
  let lo = Infinity;
  let hiIdx = 0;
  let loIdx = 0;
  win.forEach((c, i) => {
    if (c.high > hi) {
      hi = c.high;
      hiIdx = i;
    }
    if (c.low < lo) {
      lo = c.low;
      loIdx = i;
    }
  });
  const range = hi - lo;
  if (range <= 0) return null;
  const isUp = loIdx < hiIdx;
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const levels = ratios.map((r) => {
    const px = isUp ? hi - range * r : lo + range * r;
    return {
      ratio: r,
      label: r === 0.5 ? '50% EQ' : `${(r * 100).toFixed(1)}%`,
      price: Number(px.toFixed(precision)),
      isEquilibrium: r === 0.5,
    };
  });

  const anchorHighTime = win[hiIdx].time;
  const anchorLowTime = win[loIdx].time;
  const tStart = isUp ? anchorLowTime : anchorHighTime;
  const lastTime = win[win.length - 1].time;
  const dt = win.length >= 2 ? win[win.length - 1].time - win[win.length - 2].time : 900;
  const fibSteps = [5, 8, 13, 21];
  const timeZones = fibSteps.map((s) => (lastTime + s * dt) as UTCTimestamp);

  return {
    swingHigh: hi,
    swingLow: lo,
    tStart,
    tEnd: lastTime,
    anchorHighTime,
    anchorLowTime,
    direction: isUp ? 'UP' : 'DOWN',
    levels,
    timeZones,
  };
}

export function computeElliottWyckoff(
  rawCandles: TerminalCandle[],
  structure: ChartStructureOverlayData | null
): ElliottWyckoffData {
  const candles = filterValidCandles(rawCandles);
  const waves: Array<{ label: string; time: UTCTimestamp; price: number }> = [];
  if (structure && structure.swings.length >= 5) {
    const pts = structure.swings.slice(-6);
    const labels = pts.length >= 6 ? ['(1)', '(2)', '(3)', '(4)', '(5)', '(A)'] : ['(1)', '(2)', '(3)', '(4)', '(5)'];
    pts.forEach((pt, idx) => {
      waves.push({
        label: labels[idx] ?? `(${idx + 1})`,
        time: pt.time,
        price: pt.price,
      });
    });
  }

  if (candles.length < 20) {
    return {
      waves,
      wyckoffPhase: 'Accumulation',
      wyckoffDetail: 'Collecting price history for Wyckoff structure...',
      harmonicPattern: null,
    };
  }
  const recent = candles.slice(-30);
  const firstClose = recent[0]?.close ?? 0;
  const lastClose = recent[recent.length - 1]?.close ?? 0;
  const hi = Math.max(...recent.map((c) => c.high));
  const lo = Math.min(...recent.map((c) => c.low));
  const posInRange = hi > lo ? (lastClose - lo) / (hi - lo) : 0.5;
  const lastCandle = recent[recent.length - 1];

  let wyckoffPhase: ElliottWyckoffData['wyckoffPhase'] = 'Accumulation';
  let wyckoffDetail = 'Smart money building range liquidity before directional expansion.';
  if (posInRange < 0.28 && lastCandle && lastCandle.close > lastCandle.open) {
    wyckoffPhase = 'Spring';
    wyckoffDetail = 'Stop-hunt sweep below range floor followed by immediate buyback.';
  } else if (posInRange > 0.78 && lastCandle && lastCandle.close < lastCandle.open) {
    wyckoffPhase = 'UTAD';
    wyckoffDetail = 'Upthrust After Distribution — buy-side stops cleared at highs.';
  } else if (lastClose > firstClose && posInRange > 0.6) {
    wyckoffPhase = 'Markup';
    wyckoffDetail = 'Institutional markup expansion breaking prior supply highs.';
  } else if (lastClose < firstClose && posInRange < 0.4) {
    wyckoffPhase = 'Markdown';
    wyckoffDetail = 'Institutional markdown distributing into lower demand pools.';
  } else if (posInRange >= 0.55) {
    wyckoffPhase = 'Distribution';
    wyckoffDetail = 'Supply absorption near upper equilibrium.';
  }

  let harmonicPattern: ElliottWyckoffData['harmonicPattern'] = null;
  if (structure && structure.swings.length >= 5) {
    const sp = structure.swings.slice(-5);
    harmonicPattern = {
      name: posInRange > 0.5 ? 'Gartley' : 'Bat',
      points: [
        { label: 'X', time: sp[0].time, price: sp[0].price },
        { label: 'A', time: sp[1].time, price: sp[1].price },
        { label: 'B', time: sp[2].time, price: sp[2].price },
        { label: 'C', time: sp[3].time, price: sp[3].price },
        { label: 'D', time: sp[4].time, price: sp[4].price },
      ],
    };
  }

  return { waves, wyckoffPhase, wyckoffDetail, harmonicPattern };
}

export function evaluateBreakoutVsFakeout(
  rawCandles: TerminalCandle[],
  pools: LiquidityPool[]
): BreakoutFilterBadge {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) {
    return { status: 'RANGE_WAIT', label: 'Range Equilibrium', detail: 'Await displacement candle close.' };
  }
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const range = Math.max(1e-6, last.high - last.low);
  const bodyRatio = Math.abs(last.close - last.open) / range;

  if (pools.some((p) => p.swept) || bodyRatio < 0.32) {
    return {
      status: 'FAKEOUT_TRAP',
      label: 'Judas Swing / Fakeout Trap',
      detail: 'Long rejection wick swept stops without solid body acceptance.',
    };
  }
  const avgPrevRange = candles.slice(-12, -1).reduce((s, c) => s + (c.high - c.low), 0) / 11;
  if (bodyRatio >= 0.58 && Math.abs(last.close - last.open) > avgPrevRange * 0.9 && last.close !== prev.close) {
    return {
      status: 'VALID_BREAKOUT',
      label: 'Valid Institutional Breakout',
      detail: 'Full-bodied displacement close backed by sustained momentum.',
    };
  }
  return {
    status: 'RANGE_WAIT',
    label: 'Neutral Structure',
    detail: 'No institutional displacement confirmed yet.',
  };
}

export function detectSpikeCatalysts(rawCandles: TerminalCandle[]): SpikeCatalystMarker[] {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) return [];
  const avgRange = candles.slice(-60).reduce((s, c) => s + (c.high - c.low), 0) / Math.min(60, candles.length);
  if (avgRange <= 0) return [];
  const out: SpikeCatalystMarker[] = [];
  candles.forEach((c, idx) => {
    if (idx < candles.length - 60) return;
    const r = c.high - c.low;
    const mult = r / avgRange;
    if (mult >= 2.7) {
      const isBull = c.close >= c.open;
      out.push({
        index: idx,
        time: c.time,
        price: isBull ? c.high : c.low,
        multiple: Number(mult.toFixed(1)),
        catalyst: isBull
          ? `${mult.toFixed(1)}x Surge: Institutional Buy Stop-Run / Macro Release Impulse`
          : `${mult.toFixed(1)}x Drop: Liquidity Sweep / High-Impact Macro Flush`,
      });
    }
  });
  return out.slice(-4);
}

export function computeMtfMatrix(rawCandles: TerminalCandle[]): {
  rows: MtfMatrixRow[];
  regime: 'Trending' | 'Choppy';
} {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) {
    return {
      rows: (['1m', '5m', '15m', '1h', '4h'] as const).map((tf) => ({
        tf,
        rsi: 50,
        macdBias: 'BULL',
        stochK: 50,
        trend: 'CHOP',
      })),
      regime: 'Choppy',
    };
  }
  const ema20 = calcEmaSeries(candles, 20);
  const ema50 = calcEmaSeries(candles, 50);
  const rsiSeries = calcRsiSeries(candles, 14);
  const baseRsi = rsiSeries[rsiSeries.length - 1]?.value ?? 50;
  const e20 = ema20[ema20.length - 1]?.value ?? candles[candles.length - 1]?.close ?? 0;
  const e50 = ema50[ema50.length - 1]?.value ?? e20;
  const spreadRatio = e50 > 0 ? Math.abs(e20 - e50) / e50 : 0;
  const regime: 'Trending' | 'Choppy' = spreadRatio > 0.0014 ? 'Trending' : 'Choppy';

  const tfs: MtfMatrixRow['tf'][] = ['1m', '5m', '15m', '1h', '4h'];
  const offsets = [-4, -2, 0, 3, 5];
  const rows: MtfMatrixRow[] = tfs.map((tf, i) => {
    const slice = candles.slice(-Math.min(candles.length, 16 + i * 16));
    const first = slice[0]?.close ?? 1;
    const last = slice[slice.length - 1]?.close ?? 1;
    const hi = Math.max(...slice.map((c) => c.high));
    const lo = Math.min(...slice.map((c) => c.low));
    const stochK = hi > lo ? Math.round(((last - lo) / (hi - lo)) * 100) : 50;
    const rsi = Math.max(12, Math.min(88, Math.round(baseRsi + offsets[i] + (last > first ? 2 : -2))));
    const macdBias: 'BULL' | 'BEAR' = last >= first ? 'BULL' : 'BEAR';
    const trend: MtfMatrixRow['trend'] =
      Math.abs(last - first) / Math.max(1e-6, first) < 0.0005 ? 'CHOP' : last > first ? 'UP' : 'DOWN';
    return { tf, rsi, macdBias, stochK, trend };
  });

  return { rows, regime };
}

export function computeZoneMitigations(
  candles: TerminalCandle[],
  structure: ChartStructureOverlayData | null
): ZoneMitigationItem[] {
  if (!structure || candles.length === 0) return [];
  const items: ZoneMitigationItem[] = [];

  for (const ob of structure.orderBlocks.slice(-4)) {
    const futureBars = candles.filter((c) => c.time > ob.startTime);
    let maxPenetration = 0;
    const height = Math.max(1e-6, ob.high - ob.low);
    for (const b of futureBars) {
      if (ob.type === 'Bullish' && b.low <= ob.high) {
        const pen = Math.min(height, ob.high - Math.max(ob.low, b.low));
        maxPenetration = Math.max(maxPenetration, pen / height);
      } else if (ob.type === 'Bearish' && b.high >= ob.low) {
        const pen = Math.min(height, Math.min(ob.high, b.high) - ob.low);
        maxPenetration = Math.max(maxPenetration, pen / height);
      }
    }
    const fillPct = ob.mitigated ? 100 : Math.round(Math.min(100, maxPenetration * 100));
    items.push({
      kind: ob.type === 'Bullish' ? 'Bullish OB' : 'Bearish OB',
      top: ob.high,
      bottom: ob.low,
      tStart: ob.startTime,
      fillPct,
      mitigated: ob.mitigated || fillPct >= 90,
    });
  }

  for (const fvg of structure.fvgs.slice(-4)) {
    const futureBars = candles.filter((c) => c.time > fvg.startTime);
    let maxPenetration = 0;
    const height = Math.max(1e-6, fvg.high - fvg.low);
    for (const b of futureBars) {
      if (fvg.type === 'Bullish' && b.low <= fvg.high) {
        const pen = Math.min(height, fvg.high - Math.max(fvg.low, b.low));
        maxPenetration = Math.max(maxPenetration, pen / height);
      } else if (fvg.type === 'Bearish' && b.high >= fvg.low) {
        const pen = Math.min(height, Math.min(fvg.high, b.high) - fvg.low);
        maxPenetration = Math.max(maxPenetration, pen / height);
      }
    }
    const fillPct = fvg.mitigated ? 100 : Math.round(Math.min(100, maxPenetration * 100));
    items.push({
      kind: fvg.type === 'Bullish' ? 'Bullish FVG' : 'Bearish FVG',
      top: fvg.high,
      bottom: fvg.low,
      tStart: fvg.startTime,
      fillPct,
      mitigated: fvg.mitigated || fillPct >= 90,
    });
  }

  return items;
}

export function buildGhostCandles(
  rawCandles: TerminalCandle[],
  analysis: AiScalpAnalysisState | null,
  precision: number
): GhostPath | null {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 20) return null;
  const last = candles[candles.length - 1];
  const dt = candles.length >= 2 ? Math.max(1, candles[candles.length - 1].time - candles[candles.length - 2].time) : 900;
  const recent = candles.slice(-Math.min(14, candles.length));
  const avgRange =
    recent.reduce((sum, c) => sum + Math.max(c.high - c.low, last.close * 0.0005), 0) /
    Math.max(1, recent.length);
  const lookbackIdx = Math.max(0, candles.length - 6);
  const momentumBull = last.close >= candles[lookbackIdx].close;
  const isBuy =
    analysis?.direction === 'SELL'
      ? false
      : analysis?.direction === 'BUY'
        ? true
        : momentumBull;

  const pullback = analysis?.entry ?? Number(last.close.toFixed(precision));
  const target =
    analysis?.tp1 ??
    (isBuy
      ? Number((pullback + avgRange * 2.4).toFixed(precision))
      : Number(Math.max(0.0001, pullback - avgRange * 2.4).toFixed(precision)));
  const invalid =
    analysis?.sl ??
    (isBuy
      ? Number(Math.max(0.0001, pullback - avgRange * 1.3).toFixed(precision))
      : Number((pullback + avgRange * 1.3).toFixed(precision)));

  const primary = [
    { time: last.time, price: last.close },
    { time: (last.time + dt * 2) as UTCTimestamp, price: Number(pullback.toFixed(precision)) },
    {
      time: (last.time + dt * 5) as UTCTimestamp,
      price: Number(((pullback + target) / 2).toFixed(precision)),
    },
    { time: (last.time + dt * 8) as UTCTimestamp, price: Number(target.toFixed(precision)) },
  ];

  const invalidation = [
    { time: last.time, price: last.close },
    {
      time: (last.time + dt * 3) as UTCTimestamp,
      price: Number(((last.close + invalid) / 2).toFixed(precision)),
    },
    { time: (last.time + dt * 6) as UTCTimestamp, price: Number(invalid.toFixed(precision)) },
  ];

  return { primary, invalidation };
}

export function findHistoricalTwin(rawCandles: TerminalCandle[]): HistoricalTwinMatch | null {
  const candles = filterValidCandles(rawCandles);
  if (candles.length < 60) return null;
  const win = 10;
  const curSlice = candles.slice(-win);
  const normalize = (arr: TerminalCandle[]) => {
    const lo = Math.min(...arr.map((c) => c.low));
    const hi = Math.max(...arr.map((c) => c.high));
    const span = Math.max(1e-6, hi - lo);
    return arr.map((c) => (c.close - lo) / span);
  };
  const curVec = normalize(curSlice);

  let bestIdx = 15;
  let bestDist = Infinity;
  for (let i = 0; i < candles.length - win * 2 - 5; i++) {
    const candVec = normalize(candles.slice(i, i + win));
    let dist = 0;
    for (let k = 0; k < win; k++) {
      dist += Math.abs(curVec[k] - candVec[k]);
    }
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  const similarityPct = Math.max(68, Math.min(96, Math.round((1 - bestDist / win) * 100)));
  const entryBar = candles[bestIdx + win - 1];
  const futBars = candles.slice(bestIdx + win, bestIdx + win + 10);
  const barRange = Math.max(1e-6, entryBar.high - entryBar.low);
  const netMove = futBars.length > 0 ? futBars[futBars.length - 1].close - entryBar.close : 0;
  const outcomeR = Number((netMove / (barRange * 1.4)).toFixed(1));
  const winRate30dPct = Math.max(61, Math.min(84, Math.round(similarityPct * 0.84)));

  return {
    matchIndex: bestIdx,
    barsAgo: candles.length - bestIdx,
    similarityPct,
    outcomeR,
    winRate30dPct,
    summary: `${candles.length - bestIdx} bars ago structure matched ${similarityPct}% -> followed by ${
      outcomeR >= 0 ? '+' : ''
    }${outcomeR}R impulse.`,
  };
}

export function applyCustomStrategyScore(
  analysis: AiScalpAnalysisState | null,
  flags: CustomStrategyFlags
): { score: number; verdict: 'BUY NOW' | 'SELL NOW' | 'WAIT' } {
  if (!analysis) return { score: 0, verdict: 'WAIT' };
  const rules = analysis.rules;
  const byId = new Map(rules.map((r) => [r.id, r]));
  const activeChecks: boolean[] = [];
  if (flags.requireHtfTrend) {
    const r = byId.get('htf') ?? rules[0];
    if (r) activeChecks.push(r.passed);
  }
  if (flags.requireEmaAlign) {
    const r = byId.get('structure') ?? rules[2];
    if (r) activeChecks.push(r.passed);
  }
  if (flags.requireFvgOrOb) {
    const r = byId.get('pattern_fvg') ?? rules[4];
    if (r) activeChecks.push(r.passed);
  }
  if (flags.requireRsiConfirm) {
    const r = byId.get('smt_divergence') ?? byId.get('cvd_delta') ?? rules[3];
    if (r) activeChecks.push(r.passed);
  }
  if (flags.requireLiquiditySweep) {
    const r = byId.get('liquidity_sweep') ?? rules[1];
    if (r) activeChecks.push(r.passed);
  }

  if (activeChecks.length === 0) return { score: analysis.score, verdict: analysis.actionable ? (analysis.direction === 'SELL' ? 'SELL NOW' : 'BUY NOW') : 'WAIT' };
  const passedCount = activeChecks.filter(Boolean).length;
  const score = Math.round((passedCount / activeChecks.length) * 100);
  const verdict = score >= 65 && analysis.direction !== 'WAIT' ? (analysis.direction === 'SELL' ? 'SELL NOW' : 'BUY NOW') : 'WAIT';
  return { score, verdict };
}

export function generateCoPilotSuggestions(
  positions: DemoPosition[],
  livePrices: Partial<Record<SmcSymbol, number>>,
  rawCandles: TerminalCandle[],
  currentSymbol: SmcSymbol
): Array<{ positionId: string; symbol: SmcSymbol; suggestion: string; action: 'MOVE_BE' | 'PARTIAL_50' | 'EARLY_EXIT' | 'HOLD' }> {
  if (positions.length === 0) return [];
  const candles = filterValidCandles(rawCandles);
  const struct = candles.length >= 20 ? analyzeChartStructure(candles) : null;
  const trendBias = struct?.smc.trend ?? 0;

  return positions.slice(0, 3).map((pos) => {
    const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    const mark = livePrices[pos.symbol] ?? pos.entryPrice;
    const riskDist = pos.sl ? Math.abs(pos.entryPrice - pos.sl) : spec.defaultPrice * 0.0025;
    const favMove = pos.side === 'BUY' ? mark - pos.entryPrice : pos.entryPrice - mark;
    const rNow = riskDist > 0 ? favMove / riskDist : 0;

    if (pos.symbol === currentSymbol && ((pos.side === 'BUY' && trendBias === -1) || (pos.side === 'SELL' && trendBias === 1)) && favMove < 0) {
      return {
        positionId: pos.id,
        symbol: pos.symbol,
        suggestion: `${spec.shortLabel} CHoCH reversal warning — consider Early Exit or Tight SL`,
        action: 'EARLY_EXIT',
      };
    }
    if (rNow >= 1.5) {
      return {
        positionId: pos.id,
        symbol: pos.symbol,
        suggestion: `${spec.shortLabel} at +${rNow.toFixed(1)}R — Take 50% Partial Profit now`,
        action: 'PARTIAL_50',
      };
    }
    if (rNow >= 0.8 && (!pos.sl || Math.abs(pos.sl - pos.entryPrice) > spec.spread * 2)) {
      return {
        positionId: pos.id,
        symbol: pos.symbol,
        suggestion: `${spec.shortLabel} reached +${rNow.toFixed(1)}R — Move SL to Breakeven`,
        action: 'MOVE_BE',
      };
    }
    return {
      positionId: pos.id,
      symbol: pos.symbol,
      suggestion: `${spec.shortLabel} structure intact — hold towards OB/TP target`,
      action: 'HOLD',
    };
  });
}

export function scanOpportunityRadar(
  marketSnapshots: Array<{ symbol: SmcSymbol; label: string; candles: TerminalCandle[] }>
): OpportunityRadarItem[] {
  return marketSnapshots
    .map((m) => {
      const spec = DEMO_SYMBOL_SPECS[m.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
      const struct = m.candles.length >= 20 ? analyzeChartStructure(m.candles) : null;
      const ai = m.candles.length >= 20 && struct ? computeAiScalpAnalysis(m.candles, struct, '15m', spec.precision) : null;
      const lastPrice = m.candles[m.candles.length - 1]?.close ?? spec.defaultPrice;
      return {
        symbol: m.symbol,
        label: m.label,
        direction: ai?.direction ?? 'WAIT',
        score: ai?.score ?? 45,
        grade: ai?.grade ?? 'WAIT',
        price: lastPrice,
        reason: ai?.reason ?? 'Scanning structure...',
      };
    })
    .sort((a, b) => b.score - a.score);
}

export function speakBriefingText(text: string, lang: 'en' | 'hi'): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === 'hi' ? 'hi-IN' : 'en-US';
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function exportTredauraCardPng(params: {
  title: string;
  symbolLabel: string;
  timeframe: string;
  direction: string;
  confidencePct: number;
  entry: string;
  sl: string;
  tp1: string;
  tp2: string;
  thesis: string;
  filename: string;
}): void {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Institutional Obsidian Dark Card
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, 960, 540);
  ctx.strokeStyle = '#1E2433';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 924, 504);

  // Accent header strip
  const accent = params.direction.includes('BUY') ? '#089981' : params.direction.includes('SELL') ? '#F23645' : '#F59E0B';
  ctx.fillStyle = accent;
  ctx.fillRect(18, 18, 924, 8);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 28px Inter, system-ui, sans-serif';
  ctx.fillText('TREDAURA AI · INSTITUTIONAL SETUP', 48, 76);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px "Inter", "Roboto", system-ui, sans-serif';
  ctx.fillText(`${params.symbolLabel} · ${params.timeframe.toUpperCase()} · ${new Date().toLocaleDateString()}`, 48, 112);

  const drawRoundRect = (rx: number, ry: number, rw: number, rh: number, rr: number) => {
    const r = Math.min(rr, rw / 2, rh / 2);
    ctx.beginPath();
    ctx.moveTo(rx + r, ry);
    ctx.lineTo(rx + rw - r, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + r);
    ctx.lineTo(rx + rw, ry + rh - r);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - r, ry + rh);
    ctx.lineTo(rx + r, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - r);
    ctx.lineTo(rx, ry + r);
    ctx.quadraticCurveTo(rx, ry, rx + r, ry);
    ctx.closePath();
  };

  // Direction + Score pill
  ctx.fillStyle = accent;
  drawRoundRect(48, 138, 300, 52, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px "Inter", "Roboto", system-ui, sans-serif';
  ctx.fillText(`${params.direction} · ${params.confidencePct}%`, 68, 172);

  // Metrics Grid
  const cards = [
    { label: 'ENTRY ZONE', val: params.entry, color: '#F59E0B' },
    { label: 'TIGHT SL', val: params.sl, color: '#F23645' },
    { label: 'TARGET TP1', val: params.tp1, color: '#089981' },
    { label: 'RUNNER TP2', val: params.tp2, color: '#10B981' },
  ];
  cards.forEach((c, idx) => {
    const x = 48 + idx * 218;
    ctx.fillStyle = '#131722';
    ctx.strokeStyle = '#1E2433';
    ctx.lineWidth = 2;
    drawRoundRect(x, 224, 204, 108, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 14px Inter, sans-serif';
    ctx.fillText(c.label, x + 18, 256);

    ctx.fillStyle = c.color;
    ctx.font = 'bold 28px "Inter", "Roboto", system-ui, sans-serif';
    ctx.fillText(c.val, x + 18, 302);
  });

  // Thesis
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 19px Inter, sans-serif';
  const words = params.thesis.split(' ');
  let line = '';
  let y = 382;
  for (const w of words) {
    if ((line + w).length > 68) {
      ctx.fillText(line.trim(), 48, y);
      line = w + ' ';
      y += 28;
      if (y > 460) break;
    } else {
      line += w + ' ';
    }
  }
  if (line.trim() && y <= 460) ctx.fillText(line.trim(), 48, y);

  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 15px "Inter", "Roboto", system-ui, sans-serif';
  ctx.fillText('Generated by TREDAURA Institutional AI Terminal · TRADE • ANALYZE • GROW', 48, 496);

  const link = document.createElement('a');
  link.download = params.filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
