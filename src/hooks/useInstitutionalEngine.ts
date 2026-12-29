import { useMemo } from 'react';
import type { SmcSymbol } from '../components/ProSmcTerminal';
import { useMarketData } from '../context/MarketDataContext';
import type { QuantCandle } from '../utils/apexQuantEngine';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import type { OrderbookWallsSnapshot, WhaleFlowSnapshot } from '../utils/globalLivePriceStore';
import { computeXrayOrderflowMetrics, type XrayOrderflowMetrics } from '../utils/institutional105Engine';

export type StructureDir = 'BULL' | 'BEAR' | 'NEUTRAL';
export type SweepSide = 'BULL_SWEEP' | 'BEAR_SWEEP' | 'NONE';
export type RsiDivergenceType = 'REGULAR_BULL' | 'REGULAR_BEAR' | 'HIDDEN_BULL' | 'HIDDEN_BEAR' | 'NONE';

export interface ActiveOrderBlock {
  side: 'BULL' | 'BEAR';
  low: number;
  high: number;
  mid: number;
  valid: boolean;
}

export interface ActiveFvgZone {
  side: 'BULL' | 'BEAR';
  kind: 'FVG' | 'IFVG';
  low: number;
  high: number;
  ce50: number;
}

export interface SmcSuiteSnapshot {
  bos5m: StructureDir;
  bos15m: StructureDir;
  bos1h: StructureDir;
  choch5m: StructureDir;
  choch15m: StructureDir;
  choch1h: StructureDir;
  activeOb: ActiveOrderBlock | null;
  activeFvg: ActiveFvgZone | null;
  eqh: number | null;
  eql: number | null;
  pdh: number | null;
  pdl: number | null;
  pwh: number | null;
  pwl: number | null;
  sweep: SweepSide;
  sweepLevel: number | null;
  sweepLabelHi: string;
  rejectionConfirmed: 'BUY' | 'SELL' | 'NONE';
  rejectionLabelHi: string;
  structureLabelHi: string;
  zoneLabelHi: string;
}

export interface VolumeOrderflowSuiteSnapshot extends XrayOrderflowMetrics {
  vwap: number | null;
  vwapUp1: number | null;
  vwapDn1: number | null;
  vwapUp2: number | null;
  vwapDn2: number | null;
  vwapBiasHi: string;
  topBidWallPrice: number | null;
  topBidWallUsd: number;
  topAskWallPrice: number | null;
  topAskWallUsd: number;
  recentWhalesCount: number;
  lastWhaleSide: 'BUY' | 'SELL' | 'NONE';
  lastWhaleUsd: number;
}

export interface MomentumTrendSuiteSnapshot {
  hma21: number | null;
  hma55: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  supertrendDir: 'BULL' | 'BEAR';
  supertrendValue: number | null;
  supertrendLabelHi: string;
  ttmSqueezing: boolean;
  ttmMomentum: number;
  ttmLabelHi: string;
  rsi14: number;
  rsiDivergence: RsiDivergenceType;
  rsiLabelHi: string;
  trendBias5m: StructureDir;
  trendBias15m: StructureDir;
  trendBias1h: StructureDir;
  trendBias4h: StructureDir;
  atr5m: number;
}

export interface SniperSignalPlan {
  confluencePct: number;
  grade: 'A+' | 'B' | 'C';
  verdict: 'BUY' | 'SELL' | 'WAIT';
  side: 'BUY' | 'SELL';
  headlineHi: string;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  slDistText: string;
  rr1: number;
  rr2: number;
  lotSize: number;
  riskUsd: number;
  intel3LinesHi: [string, string, string];
  scoreBreakdown: Array<{ labelHi: string; pts: number; max: number; passed: boolean }>;
}

export interface IndicatorMatrixRow {
  id: string;
  nameHi: string;
  readingHi: string;
  state: 'BULL' | 'BEAR' | 'WAIT';
}

export interface InstitutionalEngineResult {
  symbol: SmcSymbol;
  symbolLabel: string;
  precision: number;
  livePrice: number;
  isWeekend: boolean;
  isLoading: boolean;
  activeChartTimeframe: string;
  dxyPrice: number | null;
  dxyChangePct: number;
  whaleFlow: WhaleFlowSnapshot | undefined;
  orderbookWalls: OrderbookWallsSnapshot | undefined;
  smc: SmcSuiteSnapshot;
  volume: VolumeOrderflowSuiteSnapshot;
  momentum: MomentumTrendSuiteSnapshot;
  signal: SniperSignalPlan;
  matrixRows: IndicatorMatrixRow[];
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function roundTo(n: number, prec: number): number {
  return Number(n.toFixed(prec));
}

function calcEma(bars: QuantCandle[], period: number): number | null {
  if (bars.length < Math.min(5, period)) return null;
  const k = 2 / (period + 1);
  let e = bars[0].close;
  for (let i = 1; i < bars.length; i += 1) {
    e = bars[i].close * k + e * (1 - k);
  }
  return e;
}

function calcWmaSlice(vals: number[], period: number): number {
  const n = Math.min(period, vals.length);
  if (n === 0) return 0;
  let num = 0;
  let den = 0;
  const start = vals.length - n;
  for (let i = 0; i < n; i += 1) {
    const w = i + 1;
    num += vals[start + i] * w;
    den += w;
  }
  return den > 0 ? num / den : 0;
}

function calcHma(bars: QuantCandle[], period: number): number | null {
  if (bars.length < Math.max(6, Math.floor(period * 0.6))) return null;
  const half = Math.max(2, Math.floor(period / 2));
  const sqrtP = Math.max(2, Math.floor(Math.sqrt(period)));
  const closes = bars.map((b) => b.close);
  const rawSeries: number[] = [];
  const start = Math.max(period, closes.length - sqrtP - 4);
  for (let i = start; i <= closes.length; i += 1) {
    const sub = closes.slice(0, i);
    const wHalf = calcWmaSlice(sub, half);
    const wFull = calcWmaSlice(sub, period);
    rawSeries.push(2 * wHalf - wFull);
  }
  if (rawSeries.length === 0) return null;
  return calcWmaSlice(rawSeries, sqrtP);
}

function calcAtr(bars: QuantCandle[], period = 14): number {
  if (bars.length < 2) return 0;
  const slice = bars.slice(-(period + 1));
  let sum = 0;
  let count = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const c = slice[i];
    const p = slice[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p), Math.abs(c.low - p));
    sum += tr;
    count += 1;
  }
  return count > 0 ? sum / count : 0;
}

function calcRsiSeries(bars: QuantCandle[], period = 14): number[] {
  if (bars.length < period + 2) return [];
  const rsis: number[] = [];
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) avgGain += diff;
    else avgLoss += -diff;
  }
  avgGain /= period;
  avgLoss /= period;
  const pushRsi = () => {
    if (avgLoss === 0) rsis.push(100);
    else rsis.push(100 - 100 / (1 + avgGain / avgLoss));
  };
  pushRsi();
  for (let i = period + 1; i < bars.length; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    avgGain = (avgGain * (period - 1) + Math.max(0, diff)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(0, -diff)) / period;
    pushRsi();
  }
  return rsis;
}

function detectRsiDivergence(bars: QuantCandle[], rsis: number[]): RsiDivergenceType {
  if (bars.length < 26 || rsis.length < 20) return 'NONE';
  const offset = bars.length - rsis.length;
  const recentLows: Array<{ idx: number; price: number; rsi: number }> = [];
  const recentHighs: Array<{ idx: number; price: number; rsi: number }> = [];
  for (let i = Math.max(offset + 2, bars.length - 36); i < bars.length - 2; i += 1) {
    const ri = i - offset;
    if (ri < 0 || ri >= rsis.length) continue;
    if (bars[i].low < bars[i - 1].low && bars[i].low <= bars[i + 1].low && bars[i].low <= bars[i - 2].low) {
      recentLows.push({ idx: i, price: bars[i].low, rsi: rsis[ri] });
    }
    if (bars[i].high > bars[i - 1].high && bars[i].high >= bars[i + 1].high && bars[i].high >= bars[i - 2].high) {
      recentHighs.push({ idx: i, price: bars[i].high, rsi: rsis[ri] });
    }
  }
  if (recentLows.length >= 2) {
    const a = recentLows[recentLows.length - 2];
    const b = recentLows[recentLows.length - 1];
    if (b.idx - a.idx >= 3) {
      if (b.price < a.price && b.rsi > a.rsi + 1.5) return 'REGULAR_BULL';
      if (b.price > a.price && b.rsi < a.rsi - 1.5) return 'HIDDEN_BULL';
    }
  }
  if (recentHighs.length >= 2) {
    const a = recentHighs[recentHighs.length - 2];
    const b = recentHighs[recentHighs.length - 1];
    if (b.idx - a.idx >= 3) {
      if (b.price > a.price && b.rsi < a.rsi - 1.5) return 'REGULAR_BEAR';
      if (b.price < a.price && b.rsi > a.rsi + 1.5) return 'HIDDEN_BEAR';
    }
  }
  return 'NONE';
}

function calcSupertrend(bars: QuantCandle[], period = 10, mult = 3): { dir: 'BULL' | 'BEAR'; value: number | null } {
  if (bars.length < period + 3) return { dir: 'BULL', value: null };
  const start = Math.max(1, bars.length - 60);
  let upperBand = 0;
  let lowerBand = 0;
  let dir: 'BULL' | 'BEAR' = 'BULL';
  for (let i = start; i < bars.length; i += 1) {
    const windowBars = bars.slice(Math.max(0, i - period), i + 1);
    const atr = calcAtr(windowBars, period);
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const rawUpper = hl2 + mult * atr;
    const rawLower = hl2 - mult * atr;
    const prevClose = bars[i - 1].close;
    upperBand = i === start ? rawUpper : rawUpper < upperBand || prevClose > upperBand ? rawUpper : upperBand;
    lowerBand = i === start ? rawLower : rawLower > lowerBand || prevClose < lowerBand ? rawLower : lowerBand;
    if (bars[i].close > upperBand) dir = 'BULL';
    else if (bars[i].close < lowerBand) dir = 'BEAR';
  }
  return { dir, value: dir === 'BULL' ? lowerBand : upperBand };
}

function calcTtmSqueeze(bars: QuantCandle[], period = 20): { squeezing: boolean; momentum: number; labelHi: string } {
  if (bars.length < period + 2) {
    return { squeezing: false, momentum: 0, labelHi: 'डेटा जुट रहा है' };
  }
  const win = bars.slice(-period);
  const mean = win.reduce((s, b) => s + b.close, 0) / period;
  const variance = win.reduce((s, b) => s + (b.close - mean) ** 2, 0) / period;
  const std = Math.sqrt(variance);
  const bbUpper = mean + 2 * std;
  const bbLower = mean - 2 * std;

  const atr = calcAtr(bars, period);
  const kcUpper = mean + 1.5 * atr;
  const kcLower = mean - 1.5 * atr;

  const squeezing = bbUpper <= kcUpper && bbLower >= kcLower;
  const hiMax = Math.max(...win.map((b) => b.high));
  const loMin = Math.min(...win.map((b) => b.low));
  const midRef = ((hiMax + loMin) / 2 + mean) / 2;
  const momentum = bars[bars.length - 1].close - midRef;
  const labelHi = squeezing
    ? 'स्क्वीज़ चालू (बड़ा मूव आने वाला है)'
    : momentum >= 0
      ? 'बुलिश मोमेंटम जारी (तेज़ी)'
      : 'बेयरिश मोमेंटम जारी (गिरावट)';
  return { squeezing, momentum, labelHi };
}

function calcAnchoredVwapBands(bars: QuantCandle[]): {
  vwap: number | null;
  up1: number | null;
  dn1: number | null;
  up2: number | null;
  dn2: number | null;
} {
  if (bars.length < 5) return { vwap: null, up1: null, dn1: null, up2: null, dn2: null };
  const win = bars.slice(-60);
  let pv = 0;
  let volSum = 0;
  const tps: number[] = [];
  const vs: number[] = [];
  for (const b of win) {
    const tp = (b.high + b.low + b.close) / 3;
    const v = b.volume && b.volume > 0 ? b.volume : Math.max(0.0001, b.high - b.low);
    pv += tp * v;
    volSum += v;
    tps.push(tp);
    vs.push(v);
  }
  if (volSum <= 0) return { vwap: null, up1: null, dn1: null, up2: null, dn2: null };
  const vwap = pv / volSum;
  let varSum = 0;
  for (let i = 0; i < tps.length; i += 1) {
    varSum += vs[i] * (tps[i] - vwap) ** 2;
  }
  const sd = Math.sqrt(varSum / volSum);
  return {
    vwap,
    up1: vwap + sd,
    dn1: vwap - sd,
    up2: vwap + 2 * sd,
    dn2: vwap - 2 * sd,
  };
}

function detectBosChoch(bars: QuantCandle[]): { bos: StructureDir; choch: StructureDir } {
  if (bars.length < 18) return { bos: 'NEUTRAL', choch: 'NEUTRAL' };
  const win = bars.slice(-45);
  const swingHighs: number[] = [];
  const swingLows: number[] = [];
  for (let i = 2; i < win.length - 3; i += 1) {
    if (win[i].high >= win[i - 1].high && win[i].high >= win[i + 1].high && win[i].high >= win[i - 2].high) {
      swingHighs.push(win[i].high);
    }
    if (win[i].low <= win[i - 1].low && win[i].low <= win[i + 1].low && win[i].low <= win[i - 2].low) {
      swingLows.push(win[i].low);
    }
  }
  if (swingHighs.length === 0 || swingLows.length === 0) return { bos: 'NEUTRAL', choch: 'NEUTRAL' };
  const lastClose = win[win.length - 1].close;
  const lastHigh = swingHighs[swingHighs.length - 1];
  const lastLow = swingLows[swingLows.length - 1];
  const prevTrendBull =
    swingHighs.length >= 2 &&
    swingLows.length >= 2 &&
    swingHighs[swingHighs.length - 1] >= swingHighs[swingHighs.length - 2] &&
    swingLows[swingLows.length - 1] >= swingLows[swingLows.length - 2];
  const prevTrendBear =
    swingHighs.length >= 2 &&
    swingLows.length >= 2 &&
    swingHighs[swingHighs.length - 1] <= swingHighs[swingHighs.length - 2] &&
    swingLows[swingLows.length - 1] <= swingLows[swingLows.length - 2];

  if (lastClose > lastHigh) {
    return { bos: 'BULL', choch: prevTrendBear ? 'BULL' : 'NEUTRAL' };
  }
  if (lastClose < lastLow) {
    return { bos: 'BEAR', choch: prevTrendBull ? 'BEAR' : 'NEUTRAL' };
  }
  return {
    bos: prevTrendBull ? 'BULL' : prevTrendBear ? 'BEAR' : 'NEUTRAL',
    choch: 'NEUTRAL',
  };
}

function findActiveOrderBlock(bars: QuantCandle[], spot: number): ActiveOrderBlock | null {
  if (bars.length < 15) return null;
  const win = bars.slice(-60);
  // Search newest-first for the last unmitigated institutional Order Block
  for (let i = win.length - 4; i >= 2; i -= 1) {
    const ob = win[i];
    const imp1 = win[i + 1];
    const imp2 = win[i + 2];
    const obBody = Math.abs(ob.close - ob.open);
    const impRange = Math.max(imp1.high - imp1.low, imp2.high - imp2.low);
    if (impRange <= obBody * 1.15 && impRange <= 0) continue;

    // Bullish OB: red candle followed by strong bullish break
    if (ob.close < ob.open && imp1.close > ob.high && imp2.close > ob.high) {
      const broken = win.slice(i + 2).some((b) => b.close < ob.low);
      if (!broken && ob.low <= spot * 1.015) {
        return {
          side: 'BULL',
          low: ob.low,
          high: Math.max(ob.open, ob.high),
          mid: (ob.low + Math.max(ob.open, ob.high)) / 2,
          valid: true,
        };
      }
    }
    // Bearish OB: green candle followed by strong bearish break
    if (ob.close > ob.open && imp1.close < ob.low && imp2.close < ob.low) {
      const broken = win.slice(i + 2).some((b) => b.close > ob.high);
      if (!broken && ob.high >= spot * 0.985) {
        return {
          side: 'BEAR',
          low: Math.min(ob.open, ob.low),
          high: ob.high,
          mid: (Math.min(ob.open, ob.low) + ob.high) / 2,
          valid: true,
        };
      }
    }
  }
  return null;
}

function findActiveFvg(bars: QuantCandle[]): ActiveFvgZone | null {
  if (bars.length < 10) return null;
  const win = bars.slice(-36);
  for (let i = win.length - 2; i >= 2; i -= 1) {
    const c1 = win[i - 2];
    const c3 = win[i];
    // Bullish FVG: gap between c1.high and c3.low
    if (c3.low > c1.high) {
      const inverted = win.slice(i + 1).some((b) => b.close < c1.high);
      return {
        side: inverted ? 'BEAR' : 'BULL',
        kind: inverted ? 'IFVG' : 'FVG',
        low: c1.high,
        high: c3.low,
        ce50: (c1.high + c3.low) / 2,
      };
    }
    // Bearish FVG: gap between c3.high and c1.low
    if (c3.high < c1.low) {
      const inverted = win.slice(i + 1).some((b) => b.close > c1.low);
      return {
        side: inverted ? 'BULL' : 'BEAR',
        kind: inverted ? 'IFVG' : 'FVG',
        low: c3.high,
        high: c1.low,
        ce50: (c3.high + c1.low) / 2,
      };
    }
  }
  return null;
}

function detectLiquidityLevelsAndSweep(
  bars5m: QuantCandle[],
  bars1h: QuantCandle[],
  bars4h: QuantCandle[],
  prec: number
): {
  eqh: number | null;
  eql: number | null;
  pdh: number | null;
  pdl: number | null;
  pwh: number | null;
  pwl: number | null;
  sweep: SweepSide;
  sweepLevel: number | null;
  sweepLabelHi: string;
} {
  const win5 = bars5m.slice(-60);
  const highs = win5.slice(0, -3).map((b) => b.high);
  const lows = win5.slice(0, -3).map((b) => b.low);
  const tol = bars5m.length ? bars5m[bars5m.length - 1].close * 0.0006 : 0;

  // Equal Highs / Equal Lows
  let eqh: number | null = null;
  let eql: number | null = null;
  if (highs.length >= 12) {
    const sortedH = highs.slice().sort((a, b) => b - a);
    for (let i = 0; i < sortedH.length - 1; i += 1) {
      if (Math.abs(sortedH[i] - sortedH[i + 1]) <= tol) {
        eqh = (sortedH[i] + sortedH[i + 1]) / 2;
        break;
      }
    }
  }
  if (lows.length >= 12) {
    const sortedL = lows.slice().sort((a, b) => a - b);
    for (let i = 0; i < sortedL.length - 1; i += 1) {
      if (Math.abs(sortedL[i] - sortedL[i + 1]) <= tol) {
        eql = (sortedL[i] + sortedL[i + 1]) / 2;
        break;
      }
    }
  }

  // PDH/PDL from last 24-48 1H bars; PWH/PWL from 4H bars
  const prevDayBars = bars1h.length >= 30 ? bars1h.slice(-48, -24) : bars1h.slice(0, Math.max(1, bars1h.length - 8));
  const pdh = prevDayBars.length ? Math.max(...prevDayBars.map((b) => b.high)) : null;
  const pdl = prevDayBars.length ? Math.min(...prevDayBars.map((b) => b.low)) : null;
  const pwh = bars4h.length >= 6 ? Math.max(...bars4h.slice(-42, -6).map((b) => b.high)) : null;
  const pwl = bars4h.length >= 6 ? Math.min(...bars4h.slice(-42, -6).map((b) => b.low)) : null;

  // Live Turtle Soup / Liquidity Sweep on last 3 completed/forming 5M candles
  let sweep: SweepSide = 'NONE';
  let sweepLevel: number | null = null;
  let sweepLabelHi = 'कोई नया Liquidity Sweep नहीं';
  if (win5.length >= 20) {
    const refHigh = Math.max(...win5.slice(-24, -3).map((b) => b.high));
    const refLow = Math.min(...win5.slice(-24, -3).map((b) => b.low));
    const last3 = win5.slice(-3);
    const sweptBear = last3.some((b) => b.high > refHigh && b.close < refHigh);
    const sweptBull = last3.some((b) => b.low < refLow && b.close > refLow);
    if (sweptBear && !sweptBull) {
      sweep = 'BEAR_SWEEP';
      sweepLevel = refHigh;
      sweepLabelHi = `बेयरिश Liquidity Sweep @ ${refHigh.toFixed(prec)}`;
    } else if (sweptBull && !sweptBear) {
      sweep = 'BULL_SWEEP';
      sweepLevel = refLow;
      sweepLabelHi = `बुलिश Liquidity Sweep @ ${refLow.toFixed(prec)}`;
    }
  }
  return { eqh, eql, pdh, pdl, pwh, pwl, sweep, sweepLevel, sweepLabelHi };
}

function detect5mRejectionClose(bars5m: QuantCandle[]): { side: 'BUY' | 'SELL' | 'NONE'; labelHi: string } {
  if (bars5m.length < 3) return { side: 'NONE', labelHi: '5M क्लोज़ कन्फ़र्मेशन का इंतज़ार' };
  const c = bars5m[bars5m.length - 2]; // Use last CLOSED 5M candle (strict anti-falling-knife rule)
  const range = Math.max(1e-9, c.high - c.low);
  const body = Math.abs(c.close - c.open);
  const upperWick = c.high - Math.max(c.open, c.close);
  const lowerWick = Math.min(c.open, c.close) - c.low;
  if (c.close >= c.open && lowerWick >= body * 0.8 && lowerWick / range >= 0.38) {
    return { side: 'BUY', labelHi: 'पक्का 5M बुलिश रिजेक्शन क्लोज़ ✓' };
  }
  if (c.close <= c.open && upperWick >= body * 0.8 && upperWick / range >= 0.38) {
    return { side: 'SELL', labelHi: 'पक्का 5M बेयरिश रिजेक्शन क्लोज़ ✓' };
  }
  return { side: 'NONE', labelHi: 'अभी पक्का 5M रिजेक्शन क्लोज़ बाकी' };
}

function getScalpBounds(sym: SmcSymbol, spot: number): { minSl: number; maxSl: number; wickBuf: number } {
  switch (sym) {
    case 'XAUUSD':
      return { minSl: 2.5, maxSl: 5.5, wickBuf: 0.5 };
    case 'BTCUSDT':
      return { minSl: spot * 0.0025, maxSl: spot * 0.005, wickBuf: spot * 0.0005 };
    case 'ETHUSDT':
    case 'SOLUSDT':
      return { minSl: spot * 0.003, maxSl: spot * 0.006, wickBuf: spot * 0.0007 };
    case 'XAGUSD':
      return { minSl: 0.1, maxSl: 0.28, wickBuf: 0.03 };
    case 'USOIL':
      return { minSl: 0.2, maxSl: 0.5, wickBuf: 0.05 };
    case 'EURUSD':
    case 'GBPUSD':
      return { minSl: 0.0008, maxSl: 0.002, wickBuf: 0.0002 };
    default:
      return { minSl: spot * 0.002, maxSl: spot * 0.005, wickBuf: spot * 0.0005 };
  }
}

function trendBiasOf(bars: QuantCandle[]): StructureDir {
  if (bars.length < 10) return 'NEUTRAL';
  const last = bars[bars.length - 1].close;
  const e20 = calcEma(bars.slice(-30), 20);
  const e50 = calcEma(bars.slice(-65), 50);
  if (e20 !== null && e50 !== null) {
    if (last >= e20 && e20 >= e50) return 'BULL';
    if (last <= e20 && e20 <= e50) return 'BEAR';
  }
  if (e20 !== null) return last >= e20 ? 'BULL' : 'BEAR';
  return 'NEUTRAL';
}

export function useInstitutionalEngine(symbolOverride?: SmcSymbol, walletBalance = 10_000): InstitutionalEngineResult {
  const ctx = useMarketData();
  const symbol = symbolOverride ?? ctx.activeSymbol;
  const pack = symbol === ctx.activeSymbol ? ctx.activeCandles : ctx.candlesBySymbol[symbol];
  const livePrice = ctx.getLivePrice(symbol);
  const wf = ctx.whaleFlow[symbol];
  const obWall = ctx.orderbookWalls[symbol];

  return useMemo<InstitutionalEngineResult>(() => {
    const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    const prec = spec.precision;
    const c5m = pack?.c5m ?? [];
    const c15m = pack?.c15m ?? [];
    const c1h = pack?.c1h ?? [];
    const c4h = pack?.c4h ?? [];
    const spot =
      livePrice > 0
        ? livePrice
        : c5m.length > 0
          ? c5m[c5m.length - 1].close
          : c15m.length > 0
            ? c15m[c15m.length - 1].close
            : 0;
    const isWeekend = ctx.isWeekendClosed(symbol);

    // 1. ICT / LuxAlgo SMC Suite
    const st5 = detectBosChoch(c5m);
    const st15 = detectBosChoch(c15m);
    const st1h = detectBosChoch(c1h);
    const activeOb = findActiveOrderBlock(c5m.length >= 20 ? c5m : c15m, spot);
    const activeFvg = findActiveFvg(c5m.length >= 16 ? c5m : c15m);
    const liq = detectLiquidityLevelsAndSweep(c5m, c1h, c4h, prec);
    const rej = detect5mRejectionClose(c5m);

    const structureLabelHi =
      st5.choch === 'BULL'
        ? '5M बुलिश CHoCH (ट्रेंड पलट रहा है)'
        : st5.choch === 'BEAR'
          ? '5M बेयरिश CHoCH (ट्रेंड पलट रहा है)'
          : st15.bos === 'BULL'
            ? '15M बुलिश BOS (तेज़ी जारी)'
            : st15.bos === 'BEAR'
              ? '15M बेयरिश BOS (गिरावट जारी)'
              : 'साइडवेज़ स्ट्रक्चर (रेंज)';

    const zoneLabelHi = activeOb
      ? `${activeOb.side === 'BULL' ? 'बुलिश OB' : 'बेयरिश OB'} @ ${activeOb.low.toFixed(prec)}–${activeOb.high.toFixed(prec)}`
      : activeFvg
        ? `${activeFvg.kind} (${activeFvg.side === 'BULL' ? 'तेज़ी' : 'मंदी'}) CE ${activeFvg.ce50.toFixed(prec)}`
        : 'कोई नया OB/FVG ज़ोन सक्रिय नहीं';

    const smc: SmcSuiteSnapshot = {
      bos5m: st5.bos,
      bos15m: st15.bos,
      bos1h: st1h.bos,
      choch5m: st5.choch,
      choch15m: st15.choch,
      choch1h: st1h.choch,
      activeOb,
      activeFvg,
      ...liq,
      sweep: liq.sweep,
      rejectionConfirmed: rej.side,
      rejectionLabelHi: rej.labelHi,
      structureLabelHi,
      zoneLabelHi,
    };

    // 2. Volume & Orderflow Suite (reuses exact proven X-Ray helper for 100% wick+body & UTF-8 Hindi strings)
    const rawXray = computeXrayOrderflowMetrics(c5m, c15m, wf, obWall, 0);
    const baseXray: XrayOrderflowMetrics = rawXray ?? {
      buyersPct: wf?.buyersPct ?? 50,
      sellersPct: wf?.sellersPct ?? 50,
      isRealWs: Boolean(wf?.isRealOrderflow),
      cvdTrend: wf?.cvdTrend ?? 'FLAT',
      cvdDeltaUsd: wf?.cvdDeltaUsd ?? 0,
      cvdDivergenceHi: 'डेटा जुट रहा है',
      hiddenAbsorptionActive: false,
      hiddenAbsorptionHi: 'अभी कोई Hidden Absorption नहीं मिला।',
      stackedImbalanceActive: false,
      stackedImbalanceSide: 'NONE',
      stackedImbalanceHi: 'पिछली 3 कैंडलों में कोई स्टैक्ड इम्बैलेंस नहीं मिला।',
      vah: null,
      poc: null,
      val: null,
      hvn: null,
      hvnNoteHi: 'वॉल्यूम प्रोफ़ाइल कैंडलों का इंतज़ार कर रहा है।',
      adrValue: 0,
      todayRange: 0,
      adrExhaustionPct: 0,
      adrNoteHi: 'ADR डेटा जुट रहा है।',
      washTradeSuspected: false,
      washTradeNoteHi: 'वॉल्यूम सामान्य है।',
      volSpikeRatio: 1,
      upperWickPct: 20,
      lowerWickPct: 20,
      bodyPct: 60,
      candleBiasHi: 'लाइव कैंडल डेटा जुट रहा है...',
    };
    const vwapBands = calcAnchoredVwapBands(c5m.length >= 10 ? c5m : c15m);
    const vwapBiasHi =
      vwapBands.vwap === null
        ? 'VWAP डेटा जुट रहा है'
        : spot >= (vwapBands.up1 ?? Infinity)
          ? 'VWAP +1σ से ऊपर (तेज़ प्रीमियम)'
          : spot <= (vwapBands.dn1 ?? -Infinity)
            ? 'VWAP -1σ से नीचे (सस्ता डिस्काउंट)'
            : spot >= vwapBands.vwap
              ? `VWAP (${vwapBands.vwap.toFixed(prec)}) के ऊपर — खरीदार भारी`
              : `VWAP (${vwapBands.vwap.toFixed(prec)}) के नीचे — बिकवाल भारी`;

    const volume: VolumeOrderflowSuiteSnapshot = {
      ...baseXray,
      vwap: vwapBands.vwap,
      vwapUp1: vwapBands.up1,
      vwapDn1: vwapBands.dn1,
      vwapUp2: vwapBands.up2,
      vwapDn2: vwapBands.dn2,
      vwapBiasHi,
      topBidWallPrice: obWall?.topBidWall?.price ?? null,
      topBidWallUsd: obWall?.topBidWall?.usd ?? 0,
      topAskWallPrice: obWall?.topAskWall?.price ?? null,
      topAskWallUsd: obWall?.topAskWall?.usd ?? 0,
      recentWhalesCount: wf?.recentWhales?.length ?? 0,
      lastWhaleSide: wf?.lastWhaleSide ?? 'NONE',
      lastWhaleUsd: wf?.lastWhaleUsd ?? 0,
    };

    // 3. Trend & Momentum Suite
    const hma21 = calcHma(c5m, 21);
    const hma55 = calcHma(c5m, 55);
    const ema20 = calcEma(c15m.length >= 20 ? c15m : c5m, 20);
    const ema50 = calcEma(c15m.length >= 30 ? c15m : c5m, 50);
    const ema200 = calcEma(c15m.length >= 50 ? c15m : c1h, 200);
    const st = calcSupertrend(c5m.length >= 16 ? c5m : c15m, 10, 3);
    const ttm = calcTtmSqueeze(c5m.length >= 22 ? c5m : c15m, 20);
    const rsis = calcRsiSeries(c5m.length >= 20 ? c5m : c15m, 14);
    const rsi14 = rsis.length > 0 ? roundTo(rsis[rsis.length - 1], 1) : 50;
    const rsiDivergence = detectRsiDivergence(c5m.length >= 20 ? c5m : c15m, rsis);
    const atr5m = calcAtr(c5m, 14) || getScalpBounds(symbol, spot).minSl * 0.8;

    const rsiLabelHi =
      rsiDivergence === 'REGULAR_BULL'
        ? `RSI ${rsi14} • रेगुलर बुलिश डायवर्जेंस`
        : rsiDivergence === 'REGULAR_BEAR'
          ? `RSI ${rsi14} • रेगुलर बेयरिश डायवर्जेंस`
          : rsiDivergence === 'HIDDEN_BULL'
            ? `RSI ${rsi14} • हिडन बुलिश डायवर्जेंस`
            : rsiDivergence === 'HIDDEN_BEAR'
              ? `RSI ${rsi14} • हिडन बेयरिश डायवर्जेंस`
              : rsi14 >= 70
                ? `RSI ${rsi14} • ओवरबॉट (सचेत रहें)`
                : rsi14 <= 30
                  ? `RSI ${rsi14} • ओवरसोल्ड (उछाल संभव)`
                  : `RSI ${rsi14} • न्यूट्रल रेंज`;

    const supertrendLabelHi =
      st.dir === 'BULL'
        ? `बुलिश सपोर्ट ${st.value !== null ? `@ ${st.value.toFixed(prec)}` : ''}`
        : `बेयरिश रेज़िस्टेंस ${st.value !== null ? `@ ${st.value.toFixed(prec)}` : ''}`;

    const momentum: MomentumTrendSuiteSnapshot = {
      hma21,
      hma55,
      ema20,
      ema50,
      ema200,
      supertrendDir: st.dir,
      supertrendValue: st.value,
      supertrendLabelHi,
      ttmSqueezing: ttm.squeezing,
      ttmMomentum: ttm.momentum,
      ttmLabelHi: ttm.labelHi,
      rsi14,
      rsiDivergence,
      rsiLabelHi,
      trendBias5m: trendBiasOf(c5m),
      trendBias15m: trendBiasOf(c15m),
      trendBias1h: trendBiasOf(c1h),
      trendBias4h: trendBiasOf(c4h),
      atr5m,
    };

    // 4. Weighted Institutional Confluence Score (0–100%)
    let bullScore = 0;
    let bearScore = 0;

    // A) Smart Money Direction (BOS/CHoCH + OB/FVG + Sweep) — max 30
    const smcBull =
      (st5.bos === 'BULL' || st5.choch === 'BULL' ? 10 : 0) +
      (st15.bos === 'BULL' || st15.choch === 'BULL' ? 8 : 0) +
      (activeOb?.side === 'BULL' || activeFvg?.side === 'BULL' ? 6 : 0) +
      (liq.sweep === 'BULL_SWEEP' ? 6 : 0);
    const smcBear =
      (st5.bos === 'BEAR' || st5.choch === 'BEAR' ? 10 : 0) +
      (st15.bos === 'BEAR' || st15.choch === 'BEAR' ? 8 : 0) +
      (activeOb?.side === 'BEAR' || activeFvg?.side === 'BEAR' ? 6 : 0) +
      (liq.sweep === 'BEAR_SWEEP' ? 6 : 0);
    bullScore += smcBull;
    bearScore += smcBear;

    // B) Volume & Orderflow (Buyers/Sellers + CVD + VWAP + Absorption) — max 25
    if (volume.buyersPct >= 55) bullScore += 10;
    else if (volume.buyersPct >= 51) bullScore += 5;
    if (volume.sellersPct >= 55) bearScore += 10;
    else if (volume.sellersPct >= 51) bearScore += 5;
    if (volume.cvdTrend === 'RISING') bullScore += 7;
    if (volume.cvdTrend === 'FALLING') bearScore += 7;
    if (vwapBands.vwap !== null) {
      if (spot >= vwapBands.vwap) bullScore += 8;
      else bearScore += 8;
    }

    // C) Trend & Momentum (MTF + SuperTrend + HMA + RSI Div) — max 30
    if (momentum.trendBias15m === 'BULL') bullScore += 7;
    if (momentum.trendBias15m === 'BEAR') bearScore += 7;
    if (momentum.trendBias1h === 'BULL') bullScore += 5;
    if (momentum.trendBias1h === 'BEAR') bearScore += 5;
    if (st.dir === 'BULL') bullScore += 6;
    if (st.dir === 'BEAR') bearScore += 6;
    if (hma21 !== null && hma55 !== null) {
      if (hma21 >= hma55) bullScore += 6;
      else bearScore += 6;
    }
    if (rsiDivergence === 'REGULAR_BULL' || rsiDivergence === 'HIDDEN_BULL') bullScore += 6;
    if (rsiDivergence === 'REGULAR_BEAR' || rsiDivergence === 'HIDDEN_BEAR') bearScore += 6;

    // D) Strict 5M Rejection Close Confirmation — max 15
    if (rej.side === 'BUY') bullScore += 15;
    if (rej.side === 'SELL') bearScore += 15;

    const side: 'BUY' | 'SELL' = bearScore > bullScore ? 'SELL' : 'BUY';
    const rawBest = side === 'BUY' ? bullScore : bearScore;
    const confluencePct = isWeekend ? 0 : Math.round(clamp(rawBest, 10, 96));

    // Strict unlock rule: >= 70% immediately unlocks A+ BUY or A+ SELL (never stuck on WAIT at 70%+)
    const verdict: 'BUY' | 'SELL' | 'WAIT' = isWeekend
      ? 'WAIT'
      : confluencePct >= 70
        ? side
        : 'WAIT';
    const grade: 'A+' | 'B' | 'C' = confluencePct >= 70 ? 'A+' : confluencePct >= 50 ? 'B' : 'C';

    // Exact Execution Plan (ALWAYS calculated even in WAIT mode, pullback to OB/FVG 50% CE when aligned)
    const bounds = getScalpBounds(symbol, spot);
    const refCandle = c5m.length >= 2 ? c5m[c5m.length - 2] : c5m[c5m.length - 1];
    let entry = spot;
    if (side === 'BUY') {
      if (activeOb?.side === 'BULL' && activeOb.mid < spot && spot - activeOb.mid <= bounds.maxSl * 1.4) {
        entry = activeOb.mid;
      } else if (activeFvg?.side === 'BULL' && activeFvg.ce50 < spot && spot - activeFvg.ce50 <= bounds.maxSl * 1.4) {
        entry = activeFvg.ce50;
      }
    } else {
      if (activeOb?.side === 'BEAR' && activeOb.mid > spot && activeOb.mid - spot <= bounds.maxSl * 1.4) {
        entry = activeOb.mid;
      } else if (activeFvg?.side === 'BEAR' && activeFvg.ce50 > spot && activeFvg.ce50 - spot <= bounds.maxSl * 1.4) {
        entry = activeFvg.ce50;
      }
    }
    entry = roundTo(entry, prec);

    const sweepExtra = side === 'BUY' && refCandle ? Math.max(0, entry - (refCandle.low - bounds.wickBuf)) : refCandle ? Math.max(0, refCandle.high + bounds.wickBuf - entry) : bounds.minSl;
    const atrSlDist = Math.max(bounds.minSl, Math.min(bounds.maxSl, Math.max(atr5m * 1.25 + bounds.wickBuf, sweepExtra)));
    const sl = roundTo(side === 'BUY' ? entry - atrSlDist : entry + atrSlDist, prec);
    const tp1 = roundTo(side === 'BUY' ? entry + atrSlDist * 1.5 : entry - atrSlDist * 1.5, prec);
    const tp2 = roundTo(side === 'BUY' ? entry + atrSlDist * 3.0 : entry - atrSlDist * 3.0, prec);

    const riskUsd = Math.max(10, Math.round(walletBalance * 0.01));
    const lotRaw = riskUsd / Math.max(1e-6, atrSlDist * (spec.contractSize || 1));
    const lotSize = clamp(Number(lotRaw.toFixed(2)), 0.01, 25);
    const slDistText = `${atrSlDist.toFixed(prec)} pt`;

    const headlineHi = isWeekend
      ? 'बाज़ार अभी बंद है (वीकेंड)'
      : verdict === 'BUY'
        ? 'पक्का खरीदने का मौका (A+ BUY)'
        : verdict === 'SELL'
          ? 'पक्का बेचने का मौका (A+ SELL)'
          : 'अभी रुकें — कन्फ़र्मेशन बाकी (WAIT)';

    const intel3LinesHi: [string, string, string] = [
      `① स्मार्ट मनी की असली चाल: ${side === 'BUY' ? 'बड़े खिलाड़ी नीचे से खरीददारी कर रहे हैं' : 'बड़े खिलाड़ी ऊपर से बिकवाली दबा रहे हैं'} (${volume.buyersPct}% Buyers / ${volume.sellersPct}% Sellers • ${structureLabelHi})।`,
      `② रिटेल ट्रैप व जोखिम चेतावनी: ${liq.sweep !== 'NONE' ? liq.sweepLabelHi + ' — स्टॉप-लॉस हंट के बाद उल्टी चाल का खतरा।' : volume.hiddenAbsorptionActive ? volume.hiddenAbsorptionHi : `FOMO में चलती कैंडल न पकड़ें; ${ttm.squeezing ? 'TTM Squeeze में अचानक तेज़ स्पाइक संभव।' : 'सिर्फ़ SL सुरक्षा के साथ ही एंट्री लें।'}`}`,
      `③ सटीक एंट्री व टारगेट नियम: ${verdict === 'WAIT' ? `अभी स्कोर ${confluencePct}/100% है — 70%+ व 5M रिजेक्शन क्लोज़ का इंतज़ार करें। ` : ''}एंट्री ${entry.toFixed(prec)} पर रखें, SL ${sl.toFixed(prec)} सुरक्षित रखें, TP1 (${tp1.toFixed(prec)}) पर 50% प्रॉफिट बुक कर SL को एंट्री पर लाएं।`,
    ];

    const scoreBreakdown = [
      { labelHi: 'ICT SMC स्ट्रक्चर (BOS/CHoCH/OB)', pts: side === 'BUY' ? smcBull : smcBear, max: 30, passed: (side === 'BUY' ? smcBull : smcBear) >= 16 },
      { labelHi: 'ऑर्डरफ़्लो व VWAP वॉल्यूम', pts: clamp(side === 'BUY' ? (volume.buyersPct >= 55 ? 10 : 5) + (volume.cvdTrend === 'RISING' ? 7 : 0) + (vwapBands.vwap && spot >= vwapBands.vwap ? 8 : 0) : (volume.sellersPct >= 55 ? 10 : 5) + (volume.cvdTrend === 'FALLING' ? 7 : 0) + (vwapBands.vwap && spot < vwapBands.vwap ? 8 : 0), 0, 25), max: 25, passed: (side === 'BUY' ? volume.buyersPct : volume.sellersPct) >= 54 },
      { labelHi: 'MTF ट्रेंड + SuperTrend + HMA', pts: clamp(side === 'BUY' ? (momentum.trendBias15m === 'BULL' ? 7 : 0) + (momentum.trendBias1h === 'BULL' ? 5 : 0) + (st.dir === 'BULL' ? 6 : 0) + (hma21 && hma55 && hma21 >= hma55 ? 6 : 0) + (rsiDivergence.includes('BULL') ? 6 : 0) : (momentum.trendBias15m === 'BEAR' ? 7 : 0) + (momentum.trendBias1h === 'BEAR' ? 5 : 0) + (st.dir === 'BEAR' ? 6 : 0) + (hma21 && hma55 && hma21 < hma55 ? 6 : 0) + (rsiDivergence.includes('BEAR') ? 6 : 0), 0, 30), max: 30, passed: momentum.trendBias15m === (side === 'BUY' ? 'BULL' : 'BEAR') },
      { labelHi: '5M रिजेक्शन कैंडल क्लोज़', pts: rej.side === side ? 15 : 0, max: 15, passed: rej.side === side },
    ];

    const signal: SniperSignalPlan = {
      confluencePct,
      grade,
      verdict,
      side,
      headlineHi,
      entry,
      sl,
      tp1,
      tp2,
      slDistText,
      rr1: 1.5,
      rr2: 3.0,
      lotSize,
      riskUsd,
      intel3LinesHi,
      scoreBreakdown,
    };

    const matrixRows: IndicatorMatrixRow[] = [
      {
        id: 'smc',
        nameHi: 'ICT SMC (BOS / CHoCH)',
        readingHi: structureLabelHi,
        state: st5.bos === 'BULL' || st15.bos === 'BULL' ? 'BULL' : st5.bos === 'BEAR' || st15.bos === 'BEAR' ? 'BEAR' : 'WAIT',
      },
      {
        id: 'ob-fvg',
        nameHi: 'Order Block / FVG',
        readingHi: zoneLabelHi,
        state: activeOb?.side === 'BULL' || activeFvg?.side === 'BULL' ? 'BULL' : activeOb?.side === 'BEAR' || activeFvg?.side === 'BEAR' ? 'BEAR' : 'WAIT',
      },
      {
        id: 'sweep',
        nameHi: 'Liquidity Sweep',
        readingHi: liq.sweepLabelHi,
        state: liq.sweep === 'BULL_SWEEP' ? 'BULL' : liq.sweep === 'BEAR_SWEEP' ? 'BEAR' : 'WAIT',
      },
      {
        id: 'st-hma',
        nameHi: 'SuperTrend + HMA',
        readingHi: `${supertrendLabelHi}${hma21 && hma55 ? (hma21 >= hma55 ? ' • HMA ऊपर' : ' • HMA नीचे') : ''}`,
        state: st.dir === 'BULL' ? 'BULL' : 'BEAR',
      },
      {
        id: 'vwap',
        nameHi: 'VWAP Bands (±1σ/2σ)',
        readingHi: vwapBiasHi,
        state: vwapBands.vwap === null ? 'WAIT' : spot >= vwapBands.vwap ? 'BULL' : 'BEAR',
      },
      {
        id: 'squeeze',
        nameHi: 'TTM Squeeze',
        readingHi: ttm.labelHi,
        state: ttm.squeezing ? 'WAIT' : ttm.momentum >= 0 ? 'BULL' : 'BEAR',
      },
      {
        id: 'rsi-div',
        nameHi: 'RSI (14) डायवर्जेंस',
        readingHi: rsiLabelHi,
        state: rsiDivergence.includes('BULL') ? 'BULL' : rsiDivergence.includes('BEAR') ? 'BEAR' : 'WAIT',
      },
      {
        id: 'cvd',
        nameHi: 'CVD ऑर्डरफ़्लो',
        readingHi: `${volume.buyersPct}% खरीदार / ${volume.sellersPct}% बिकवाल (${volume.cvdTrend === 'RISING' ? 'बढ़ रहा है' : volume.cvdTrend === 'FALLING' ? 'गिर रहा है' : 'स्थिर'})`,
        state: volume.buyersPct >= 54 ? 'BULL' : volume.sellersPct >= 54 ? 'BEAR' : 'WAIT',
      },
    ];

    return {
      symbol,
      symbolLabel: spec.shortLabel,
      precision: prec,
      livePrice: spot,
      isWeekend,
      isLoading: ctx.isLoadingCandles && c5m.length === 0,
      activeChartTimeframe: ctx.activeChartTimeframe,
      dxyPrice: ctx.dxyPrice,
      dxyChangePct: ctx.dxyChangePct,
      whaleFlow: wf,
      orderbookWalls: obWall,
      smc,
      volume,
      momentum,
      signal,
      matrixRows,
    };
  }, [symbol, pack, livePrice, wf, obWall, ctx, walletBalance]);
}
