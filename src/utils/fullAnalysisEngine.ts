import type { SmcSymbol } from '../components/ProSmcTerminal';
import type { QuantCandle } from './apexQuantEngine';
import { DEMO_SYMBOL_SPECS } from './demoAccount';
import type { WhaleFlowSnapshot } from './globalLivePriceStore';
import { isWeekendForSymbol } from './marketHours';
import {
  computeKeySessionLevels,
  detectRetailTrap,
  detectSmartMoneyAbsorption,
  detectSmtDivergence,
} from './smcConfluenceEngine';

export interface AnalysisAssetOption {
  symbol: SmcSymbol;
  label: string;
  shortLabel: string;
  isCrypto: boolean;
}

export const ANALYSIS_SYMBOLS: AnalysisAssetOption[] = [
  { symbol: 'XAUUSD', label: 'XAU/USD', shortLabel: 'Gold', isCrypto: false },
  { symbol: 'BTCUSDT', label: 'BTC/USDT', shortLabel: 'BTC', isCrypto: true },
  { symbol: 'XAGUSD', label: 'XAG/USD', shortLabel: 'Silver', isCrypto: false },
  { symbol: 'USOIL', label: 'USOIL', shortLabel: 'Oil', isCrypto: false },
  { symbol: 'EURUSD', label: 'EUR/USD', shortLabel: 'EUR', isCrypto: false },
  { symbol: 'GBPUSD', label: 'GBP/USD', shortLabel: 'GBP', isCrypto: false },
  { symbol: 'ETHUSDT', label: 'ETH/USDT', shortLabel: 'ETH', isCrypto: true },
  { symbol: 'SOLUSDT', label: 'SOL/USDT', shortLabel: 'SOL', isCrypto: true },
];

export type TrendDir = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type VerdictCode = 'STRONG_BUY' | 'STRONG_SELL' | 'WAIT' | 'WEEKEND';

export interface MtfTrendItem {
  tf: '1M' | '5M' | '15M' | '1H' | '4H';
  dir: TrendDir;
  labelHi: string;
}

export interface FullAnalysisPlan {
  side: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  zoneLow: number;
  zoneHigh: number;
  rr1: string;
  rr2: string;
  lotSize: number;
  riskUsd: number;
}

export interface FullAnalysisOutput {
  symbol: SmcSymbol;
  symbolLabel: string;
  precision: number;
  livePrice: number | null;
  isWeekendClosed: boolean;
  hasRealCandles: boolean;
  verdict: VerdictCode;
  verdictTitleHi: string;
  verdictSubHi: string;
  score: number; // 0..10
  maxScore: 10;
  bullScore: number;
  bearScore: number;
  dominantSide: 'BUY' | 'SELL';
  plan: FullAnalysisPlan | null;

  // 1. Multi-Timeframe Trend
  mtf: MtfTrendItem[];
  mtfAlignedCount: number;
  mtfDir: TrendDir;

  // 2. Moving Averages & Momentum
  ema20: number;
  ema50: number;
  emaSignal: TrendDir;
  emaLabelHi: string;

  vwap: number;
  vwapSignal: TrendDir;
  vwapLabelHi: string;

  rsi14: number;
  rsiSignal: TrendDir;
  rsiLabelHi: string;

  macdLine: number;
  macdSignalLine: number;
  macdHistogram: number;
  macdSignal: TrendDir;
  macdLabelHi: string;

  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbState: 'SQUEEZE' | 'UPPER_BREAK' | 'LOWER_BREAK' | 'MID';
  bbSignal: TrendDir;
  bbLabelHi: string;

  // 3. Smart Money & Trap Detector
  liquiditySweep: {
    active: boolean;
    dir: TrendDir;
    titleHi: string;
    detailHi: string;
    sweepLevel: number | null;
  };
  structureShift: {
    type: 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR' | 'RANGE';
    dir: TrendDir;
    titleHi: string;
    detailHi: string;
  };
  orderBlockFvg: {
    active: boolean;
    dir: TrendDir;
    zoneLow: number;
    zoneHigh: number;
    hasFvg: boolean;
    titleHi: string;
    detailHi: string;
  };
  smt: {
    available: boolean;
    dir: TrendDir;
    correlatedLabel: string;
    titleHi: string;
    detailHi: string;
  };

  // 4. Volume & Orderflow (X-Ray)
  orderflow: {
    buyersPct: number;
    sellersPct: number;
    isRealOrderflow: boolean;
    cvdDeltaUsd: number;
    cvdLabelHi: string;
    cvdDir: TrendDir;
    volRatio: number;
    volSpikeActive: boolean;
    volLabelHi: string;
    whaleActive: boolean;
    whaleSide: 'BUY' | 'SELL' | 'NONE';
    whaleLabelHi: string;
  };

  // 5. Key Levels
  levels: {
    resistance: number | null;
    support: number | null;
    vah: number | null;
    poc: number | null;
    val: number | null;
    pdh: number | null;
    pdl: number | null;
  };

  // 6. Three-line plain Hindi summary
  summary3Lines: [string, string, string];
  updatedAt: number;
}

export interface FullAnalysisInput {
  symbol: SmcSymbol;
  livePrice: number | null;
  candles1m: QuantCandle[];
  candles5m: QuantCandle[];
  candles15m: QuantCandle[];
  candles1h: QuantCandle[];
  candles4h: QuantCandle[];
  correlated15m?: QuantCandle[];
  whaleFlow?: WhaleFlowSnapshot | null;
  walletBalance: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function computeEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i += 1) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function computeAtr(bars: QuantCandle[], period = 14): number {
  if (bars.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const h = bars[i].high;
    const l = bars[i].low;
    const pc = bars[i - 1].close;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((s, v) => s + v, 0) / Math.max(1, slice.length);
}

function computeRsi(closes: number[], period = 14): number {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i += 1) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i += 1) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (d >= 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
  }
  if (avgLoss <= 1e-10) return 90;
  return clamp(100 - 100 / (1 + avgGain / avgLoss), 5, 95);
}

function computeMacd(closes: number[]): { macd: number; signal: number; hist: number } {
  if (closes.length < 26) return { macd: 0, signal: 0, hist: 0 };
  const ema12 = computeEma(closes, 12);
  const ema26 = computeEma(closes, 26);
  const line = ema12.map((v, i) => v - ema26[i]);
  const sig = computeEma(line, 9);
  const lastM = line[line.length - 1];
  const lastS = sig[sig.length - 1];
  return { macd: lastM, signal: lastS, hist: lastM - lastS };
}

function computeBollinger(closes: number[], period = 20, mult = 2): {
  upper: number;
  middle: number;
  lower: number;
  widthPct: number;
} {
  if (closes.length < period) {
    const last = closes[closes.length - 1] ?? 0;
    return { upper: last, middle: last, lower: last, widthPct: 0 };
  }
  const slice = closes.slice(-period);
  const middle = slice.reduce((s, v) => s + v, 0) / period;
  const variance = slice.reduce((s, v) => s + (v - middle) ** 2, 0) / period;
  const sd = Math.sqrt(variance);
  const upper = middle + sd * mult;
  const lower = Math.max(0, middle - sd * mult);
  const widthPct = middle > 0 ? ((upper - lower) / middle) * 100 : 0;
  return { upper, middle, lower, widthPct };
}

function computeAnchoredVwap(bars: QuantCandle[]): number {
  const slice = bars.slice(-64);
  if (slice.length === 0) return 0;
  let pv = 0;
  let vv = 0;
  for (const b of slice) {
    const v = Math.max(1e-6, b.volume && b.volume > 0 ? b.volume : 1);
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * v;
    vv += v;
  }
  return vv > 0 ? pv / vv : slice[slice.length - 1].close;
}

function computeVolumeProfile(bars: QuantCandle[], prec: number): {
  vah: number | null;
  poc: number | null;
  val: number | null;
} {
  const slice = bars.slice(-100);
  if (slice.length < 10) return { vah: null, poc: null, val: null };
  const lo = Math.min(...slice.map((b) => b.low));
  const hi = Math.max(...slice.map((b) => b.high));
  const range = hi - lo;
  if (range <= 1e-8) return { vah: roundTo(hi, prec), poc: roundTo(hi, prec), val: roundTo(lo, prec) };

  const bins = 16;
  const binSize = range / bins;
  const vols = new Array<number>(bins).fill(0);
  for (const b of slice) {
    const v = Math.max(1e-6, b.volume && b.volume > 0 ? b.volume : 1);
    const tp = (b.high + b.low + b.close) / 3;
    const idx = clamp(Math.floor((tp - lo) / binSize), 0, bins - 1);
    vols[idx] += v;
  }

  let pocIdx = 0;
  let total = 0;
  for (let i = 0; i < bins; i += 1) {
    total += vols[i];
    if (vols[i] > vols[pocIdx]) pocIdx = i;
  }

  let lowIdx = pocIdx;
  let highIdx = pocIdx;
  let acc = vols[pocIdx];
  const target = total * 0.7;
  while (acc < target && (lowIdx > 0 || highIdx < bins - 1)) {
    const nextLo = lowIdx > 0 ? vols[lowIdx - 1] : -1;
    const nextHi = highIdx < bins - 1 ? vols[highIdx + 1] : -1;
    if (nextHi >= nextLo) {
      highIdx += 1;
      acc += vols[highIdx];
    } else {
      lowIdx -= 1;
      acc += vols[lowIdx];
    }
  }

  return {
    poc: roundTo(lo + (pocIdx + 0.5) * binSize, prec),
    vah: roundTo(lo + (highIdx + 1) * binSize, prec),
    val: roundTo(lo + lowIdx * binSize, prec),
  };
}

function evalTfTrend(bars: QuantCandle[], tf: MtfTrendItem['tf']): MtfTrendItem {
  if (bars.length < 12) return { tf, dir: 'NEUTRAL', labelHi: 'डेटा नहीं' };
  const closes = bars.map((b) => b.close);
  const ema9 = computeEma(closes, 9);
  const ema21 = computeEma(closes, 21);
  const last = closes[closes.length - 1];
  const e9 = ema9[ema9.length - 1];
  const e21 = ema21[ema21.length - 1];
  if (last > e9 && e9 >= e21) return { tf, dir: 'BULLISH', labelHi: 'ऊपर ↑' };
  if (last < e9 && e9 <= e21) return { tf, dir: 'BEARISH', labelHi: 'नीचे ↓' };
  return { tf, dir: 'NEUTRAL', labelHi: 'साइडवेज़ ↔' };
}

function detectStructureShift(bars: QuantCandle[]): {
  type: 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR' | 'RANGE';
  dir: TrendDir;
  titleHi: string;
  detailHi: string;
} {
  if (bars.length < 24) {
    return {
      type: 'RANGE',
      dir: 'NEUTRAL',
      titleHi: 'रेंज में घूम रहा है',
      detailHi: 'BOS/CHoCH जाँचने के लिए पर्याप्त कैंडल्स लोड हो रही हैं।',
    };
  }
  const older = bars.slice(-30, -14);
  const prev = bars.slice(-14, -4);
  const recent = bars.slice(-4);

  const olderHigh = Math.max(...older.map((b) => b.high));
  const olderLow = Math.min(...older.map((b) => b.low));
  const prevHigh = Math.max(...prev.map((b) => b.high));
  const prevLow = Math.min(...prev.map((b) => b.low));
  const lastClose = recent[recent.length - 1].close;

  const wasBear = prevHigh < olderHigh && prevLow <= olderLow;
  const wasBull = prevLow > olderLow && prevHigh >= olderHigh;

  if (lastClose > prevHigh) {
    if (wasBear) {
      return {
        type: 'CHOCH_BULL',
        dir: 'BULLISH',
        titleHi: 'CHoCH ऊपर (रिवर्सल)',
        detailHi: 'गिरावट के बाद पिछला हाई टूटा — अब ऊपर की दिशा शुरू होने का मज़बूत संकेत।',
      };
    }
    return {
      type: 'BOS_BULL',
      dir: 'BULLISH',
      titleHi: 'BOS ऊपर (ब्रेक)',
      detailHi: 'पिछले स्विंग हाई के ऊपर कैंडल बंद हुई — तेज़ी जारी रहने का संकेत।',
    };
  }

  if (lastClose < prevLow) {
    if (wasBull) {
      return {
        type: 'CHOCH_BEAR',
        dir: 'BEARISH',
        titleHi: 'CHoCH नीचे (रिवर्सल)',
        detailHi: 'तेज़ी के बाद पिछला लो टूटा — अब नीचे गिरने का मज़बूत संकेत।',
      };
    }
    return {
      type: 'BOS_BEAR',
      dir: 'BEARISH',
      titleHi: 'BOS नीचे (ब्रेक)',
      detailHi: 'पिछले स्विंग लो के नीचे कैंडल बंद हुई — मंदी जारी रहने का संकेत।',
    };
  }

  return {
    type: 'RANGE',
    dir: 'NEUTRAL',
    titleHi: 'कोई नया BOS/CHoCH नहीं',
    detailHi: 'कीमत अभी पिछले हाई और लो के बीच फंसी है।',
  };
}

function detectOrderBlockAndFvg(
  bars: QuantCandle[],
  spot: number,
  prec: number,
  preferredSide: 'BUY' | 'SELL'
): {
  active: boolean;
  dir: TrendDir;
  zoneLow: number;
  zoneHigh: number;
  hasFvg: boolean;
  titleHi: string;
  detailHi: string;
} {
  const slice = bars.slice(-45);
  if (slice.length < 10 || spot <= 0) {
    return {
      active: false,
      dir: 'NEUTRAL',
      zoneLow: roundTo(spot, prec),
      zoneHigh: roundTo(spot, prec),
      hasFvg: false,
      titleHi: 'ज़ोन स्कैन हो रहा है',
      detailHi: 'कैंडल्स लोड होते ही ताज़ा OB/FVG दिखेगा।',
    };
  }

  const atr = computeAtr(slice, 14) || spot * 0.002;
  let bestFvg: { dir: 'BULLISH' | 'BEARISH'; low: number; high: number } | null = null;

  for (let i = slice.length - 2; i >= 2; i -= 1) {
    const a = slice[i - 2];
    const c = slice[i];
    if (c.low > a.high) {
      const mid = (a.high + c.low) / 2;
      if (spot >= a.high - atr * 0.8 && spot <= c.low + atr * 2.2) {
        bestFvg = { dir: 'BULLISH', low: a.high, high: c.low };
        if (preferredSide === 'BUY' || Math.abs(spot - mid) <= atr * 1.5) break;
      }
    }
    if (c.high < a.low) {
      const mid = (a.low + c.high) / 2;
      if (spot <= a.low + atr * 0.8 && spot >= c.high - atr * 2.2) {
        bestFvg = { dir: 'BEARISH', low: c.high, high: a.low };
        if (preferredSide === 'SELL' || Math.abs(spot - mid) <= atr * 1.5) break;
      }
    }
  }

  if (bestFvg) {
    const isBull = bestFvg.dir === 'BULLISH';
    return {
      active: true,
      dir: bestFvg.dir,
      zoneLow: roundTo(bestFvg.low, prec),
      zoneHigh: roundTo(bestFvg.high, prec),
      hasFvg: true,
      titleHi: isBull ? 'बुलिश FVG + OB ज़ोन' : 'बेयरिश FVG + OB ज़ोन',
      detailHi: `${roundTo(bestFvg.low, prec)} – ${roundTo(bestFvg.high, prec)} के पास ताज़ा बिना-भरा गैप मौजूद है।`,
    };
  }

  // Unmitigated Order Block fallback: last strong opposite candle before impulse
  for (let i = slice.length - 4; i >= 2; i -= 1) {
    const base = slice[i];
    const next = slice[i + 1];
    const nextBody = Math.abs(next.close - next.open);
    if (nextBody >= atr * 1.1) {
      if (base.close < base.open && next.close > next.open && spot >= base.low - atr * 0.5) {
        return {
          active: true,
          dir: 'BULLISH',
          zoneLow: roundTo(base.low, prec),
          zoneHigh: roundTo(base.high, prec),
          hasFvg: false,
          titleHi: 'बुलिश ऑर्डर ब्लॉक (OB)',
          detailHi: `डिमांड ज़ोन ${roundTo(base.low, prec)} – ${roundTo(base.high, prec)} से खरीदारों का बचाव संभव।`,
        };
      }
      if (base.close > base.open && next.close < next.open && spot <= base.high + atr * 0.5) {
        return {
          active: true,
          dir: 'BEARISH',
          zoneLow: roundTo(base.low, prec),
          zoneHigh: roundTo(base.high, prec),
          hasFvg: false,
          titleHi: 'बेयरिश ऑर्डर ब्लॉक (OB)',
          detailHi: `सप्लाई ज़ोन ${roundTo(base.low, prec)} – ${roundTo(base.high, prec)} से बिकवाली का दबाव संभव।`,
        };
      }
    }
  }

  return {
    active: false,
    dir: 'NEUTRAL',
    zoneLow: roundTo(spot - atr * 0.3, prec),
    zoneHigh: roundTo(spot + atr * 0.3, prec),
    hasFvg: false,
    titleHi: 'कोई ताज़ा OB/FVG नहीं',
    detailHi: 'अभी कीमत किसी बड़े इंस्टीट्यूशनल गैप या ब्लॉक से दूर है।',
  };
}

function calcLotSize(sym: SmcSymbol, walletBalance: number, entry: number, sl: number): {
  lotSize: number;
  riskUsd: number;
} {
  const safeWallet = walletBalance > 0 ? walletBalance : 1000;
  const riskUsd = Number((safeWallet * 0.015).toFixed(2));
  const spec = DEMO_SYMBOL_SPECS[sym];
  const dist = Math.abs(entry - sl);
  if (!spec || dist <= 0) return { lotSize: 0.01, riskUsd };
  const rawLots = riskUsd / (dist * spec.contractSize);
  const clamped = Math.max(0.01, Math.min(50, rawLots));
  const rounded = Math.floor(clamped * 100) / 100;
  return {
    lotSize: Math.max(0.01, Number(rounded.toFixed(2))),
    riskUsd,
  };
}

function computeCandleVolumeFlow(bars: QuantCandle[]): {
  buyersPct: number;
  sellersPct: number;
  volRatio: number;
} {
  const slice = bars.slice(-20);
  if (slice.length < 3) return { buyersPct: 50, sellersPct: 50, volRatio: 1 };

  const recent = slice.slice(-5);
  let buyPressure = 0;
  let sellPressure = 0;
  for (const b of recent) {
    const v = Math.max(1e-6, b.volume && b.volume > 0 ? b.volume : 1);
    const range = Math.max(1e-8, b.high - b.low);
    const bullFrac = clamp((b.close - b.low) / range, 0.05, 0.95);
    buyPressure += v * bullFrac;
    sellPressure += v * (1 - bullFrac);
  }
  const total = buyPressure + sellPressure;
  const buyersPct = total > 0 ? Math.round((buyPressure / total) * 100) : 50;

  const base = slice.slice(0, -1).map((b) => (b.volume && b.volume > 0 ? b.volume : 0));
  const avgVol = base.reduce((s, v) => s + v, 0) / Math.max(1, base.length);
  const lastVol = bars[bars.length - 1]?.volume ?? 0;
  const volRatio = avgVol > 0 && lastVol > 0 ? Number((lastVol / avgVol).toFixed(2)) : 1;

  return { buyersPct, sellersPct: 100 - buyersPct, volRatio };
}

function formatUsdCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${n < 0 ? '-' : ''}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${n < 0 ? '-' : ''}$${(abs / 1_000).toFixed(1)}K`;
  return `${n < 0 ? '-' : ''}$${Math.round(abs)}`;
}

export function runFullAnalysisEngine(input: FullAnalysisInput): FullAnalysisOutput {
  const {
    symbol,
    candles1m,
    candles5m,
    candles15m,
    candles1h,
    candles4h,
    correlated15m,
    whaleFlow,
    walletBalance,
  } = input;

  const meta = ANALYSIS_SYMBOLS.find((s) => s.symbol === symbol) ?? ANALYSIS_SYMBOLS[0];
  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  const isWeekendClosed = isWeekendForSymbol(symbol);
  const coreBars = candles15m.length >= 15 ? candles15m : candles5m.length >= 15 ? candles5m : candles1h;
  const hasRealCandles = coreBars.length >= 12;

  const lastCandleClose = coreBars.length > 0 ? coreBars[coreBars.length - 1].close : null;
  const spot =
    typeof input.livePrice === 'number' && Number.isFinite(input.livePrice) && input.livePrice > 0
      ? roundTo(input.livePrice, prec)
      : lastCandleClose
        ? roundTo(lastCandleClose, prec)
        : null;

  const now = Date.now();

  // If no real data yet, return a clean honest waiting snapshot (ZERO fake numbers)
  if (!spot || !hasRealCandles) {
    return {
      symbol,
      symbolLabel: meta.label,
      precision: prec,
      livePrice: spot,
      isWeekendClosed,
      hasRealCandles: false,
      verdict: isWeekendClosed ? 'WEEKEND' : 'WAIT',
      verdictTitleHi: isWeekendClosed ? 'बाज़ार बंद है (Weekend)' : 'असली डेटा जुड़ रहा है...',
      verdictSubHi: isWeekendClosed
        ? 'यह बाज़ार शनिवार-रविवार बंद रहता है। सोमवार को फिर खुलेगा।'
        : 'लाइव कैंडल्स और वॉल्यूम मिलते ही पूरा एनालिसिस दिखेगा।',
      score: 0,
      maxScore: 10,
      bullScore: 0,
      bearScore: 0,
      dominantSide: 'BUY',
      plan: null,
      mtf: [
        { tf: '1M', dir: 'NEUTRAL', labelHi: '...' },
        { tf: '5M', dir: 'NEUTRAL', labelHi: '...' },
        { tf: '15M', dir: 'NEUTRAL', labelHi: '...' },
        { tf: '1H', dir: 'NEUTRAL', labelHi: '...' },
        { tf: '4H', dir: 'NEUTRAL', labelHi: '...' },
      ],
      mtfAlignedCount: 0,
      mtfDir: 'NEUTRAL',
      ema20: 0,
      ema50: 0,
      emaSignal: 'NEUTRAL',
      emaLabelHi: 'लोड हो रहा है',
      vwap: 0,
      vwapSignal: 'NEUTRAL',
      vwapLabelHi: 'लोड हो रहा है',
      rsi14: 50,
      rsiSignal: 'NEUTRAL',
      rsiLabelHi: 'लोड हो रहा है',
      macdLine: 0,
      macdSignalLine: 0,
      macdHistogram: 0,
      macdSignal: 'NEUTRAL',
      macdLabelHi: 'लोड हो रहा है',
      bbUpper: 0,
      bbMiddle: 0,
      bbLower: 0,
      bbState: 'MID',
      bbSignal: 'NEUTRAL',
      bbLabelHi: 'लोड हो रहा है',
      liquiditySweep: { active: false, dir: 'NEUTRAL', titleHi: 'लोड हो रहा है', detailHi: 'असली कैंडल्स आ रही हैं।', sweepLevel: null },
      structureShift: { type: 'RANGE', dir: 'NEUTRAL', titleHi: 'लोड हो रहा है', detailHi: 'असली कैंडल्स आ रही हैं।' },
      orderBlockFvg: { active: false, dir: 'NEUTRAL', zoneLow: 0, zoneHigh: 0, hasFvg: false, titleHi: 'लोड हो रहा है', detailHi: 'असली कैंडल्स आ रही हैं।' },
      smt: { available: false, dir: 'NEUTRAL', correlatedLabel: '--', titleHi: 'लोड हो रहा है', detailHi: 'असली कैंडल्स आ रही हैं।' },
      orderflow: {
        buyersPct: 50,
        sellersPct: 50,
        isRealOrderflow: false,
        cvdDeltaUsd: 0,
        cvdLabelHi: 'संतुलित',
        cvdDir: 'NEUTRAL',
        volRatio: 1,
        volSpikeActive: false,
        volLabelHi: 'सामान्य',
        whaleActive: false,
        whaleSide: 'NONE',
        whaleLabelHi: 'कोई बड़ा ऑर्डर नहीं',
      },
      levels: { resistance: null, support: null, vah: null, poc: null, val: null, pdh: null, pdl: null },
      summary3Lines: [
        '① अभी लाइव बाज़ार डेटा सर्वर से आ रहा है।',
        '② डेटा आते ही सटीक सपोर्ट, रेजिस्टेंस और टारगेट दिखेंगे।',
        '③ पूरी पुष्टि के बिना कोई ट्रेड न लें।',
      ],
      updatedAt: now,
    };
  }

  // 1. Multi-Timeframe Trend (1M, 5M, 15M, 1H, 4H)
  const mtf: MtfTrendItem[] = [
    evalTfTrend(candles1m, '1M'),
    evalTfTrend(candles5m, '5M'),
    evalTfTrend(candles15m, '15M'),
    evalTfTrend(candles1h, '1H'),
    evalTfTrend(candles4h, '4H'),
  ];
  const mtfBull = mtf.filter((m) => m.dir === 'BULLISH').length;
  const mtfBear = mtf.filter((m) => m.dir === 'BEARISH').length;
  const mtfDir: TrendDir = mtfBull >= 3 ? 'BULLISH' : mtfBear >= 3 ? 'BEARISH' : 'NEUTRAL';
  const mtfAlignedCount = Math.max(mtfBull, mtfBear);

  // 2. Moving Averages & Momentum on core 15m chart
  const closes = coreBars.map((b) => b.close);
  const ema20Arr = computeEma(closes, 20);
  const ema50Arr = computeEma(closes, Math.min(50, Math.max(12, closes.length - 1)));
  const ema20 = roundTo(ema20Arr[ema20Arr.length - 1] ?? spot, prec);
  const ema50 = roundTo(ema50Arr[ema50Arr.length - 1] ?? spot, prec);
  const emaSignal: TrendDir =
    spot > ema20 && ema20 >= ema50
      ? 'BULLISH'
      : spot < ema20 && ema20 <= ema50
        ? 'BEARISH'
        : 'NEUTRAL';
  const emaLabelHi =
    emaSignal === 'BULLISH'
      ? 'भाव दोनों EMA से ऊपर — तेज़ी'
      : emaSignal === 'BEARISH'
        ? 'भाव दोनों EMA से नीचे — मंदी'
        : 'EMA आपस में उलझे हैं — इंतज़ार';

  const vwap = roundTo(computeAnchoredVwap(coreBars), prec);
  const vwapSignal: TrendDir = spot > vwap * 1.0001 ? 'BULLISH' : spot < vwap * 0.9999 ? 'BEARISH' : 'NEUTRAL';
  const vwapLabelHi =
    vwapSignal === 'BULLISH'
      ? 'VWAP से ऊपर — खरीदारों का कब्ज़ा'
      : vwapSignal === 'BEARISH'
        ? 'VWAP से नीचे — बिकवालों का दबाव'
        : 'ठीक VWAP पर — संतुलन';

  const rsi14 = Number(computeRsi(closes, 14).toFixed(1));
  const rsiSignal: TrendDir =
    rsi14 >= 52 && rsi14 <= 72
      ? 'BULLISH'
      : rsi14 <= 48 && rsi14 >= 28
        ? 'BEARISH'
        : 'NEUTRAL';
  const rsiLabelHi =
    rsi14 > 72
      ? 'ओवरबॉट — ऊपर से गिरावट संभव'
      : rsi14 < 28
        ? 'ओवरसोल्ड — नीचे से उछाल संभव'
        : rsi14 >= 52
          ? 'खरीदारी की ताकत है'
          : rsi14 <= 48
            ? 'बिकवाली की ताकत है'
            : 'न्यूट्रल ज़ोन (50 के पास)';

  const macdObj = computeMacd(closes);
  const macdSignal: TrendDir =
    macdObj.hist > 0 && macdObj.macd >= macdObj.signal
      ? 'BULLISH'
      : macdObj.hist < 0 && macdObj.macd <= macdObj.signal
        ? 'BEARISH'
        : 'NEUTRAL';
  const macdLabelHi =
    macdSignal === 'BULLISH'
      ? 'हिस्टोग्राम हरा — ऊपर का मोमेंटम'
      : macdSignal === 'BEARISH'
        ? 'हिस्टोग्राम लाल — नीचे का मोमेंटम'
        : 'क्रॉसओवर स्पष्ट नहीं';

  const bb = computeBollinger(closes, 20, 2);
  const bbUpper = roundTo(bb.upper, prec);
  const bbLower = roundTo(bb.lower, prec);
  const bbMiddle = roundTo(bb.middle, prec);
  const bbState: FullAnalysisOutput['bbState'] =
    spot >= bbUpper
      ? 'UPPER_BREAK'
      : spot <= bbLower
        ? 'LOWER_BREAK'
        : bb.widthPct < (symbol.includes('USD') && !symbol.startsWith('X') ? 0.2 : 0.6)
          ? 'SQUEEZE'
          : 'MID';
  const bbSignal: TrendDir =
    spot > bbMiddle && bbState !== 'UPPER_BREAK'
      ? 'BULLISH'
      : spot < bbMiddle && bbState !== 'LOWER_BREAK'
        ? 'BEARISH'
        : 'NEUTRAL';
  const bbLabelHi =
    bbState === 'SQUEEZE'
      ? 'बैंड सिकुड़े हैं — बड़ा मूव आने वाला है'
      : bbState === 'UPPER_BREAK'
        ? 'ऊपरी बैंड पर — हल्का पुलबैक संभव'
        : bbState === 'LOWER_BREAK'
          ? 'निचले बैंड पर — उछाल संभव'
          : spot > bbMiddle
            ? 'मिड-बैंड से ऊपर — पॉज़िटिव'
            : 'मिड-बैंड से नीचे — नेगेटिव';

  // 3. Smart Money & Trap Detector
  const trap = detectRetailTrap(coreBars, candles1h, prec);
  const liquiditySweep = {
    active: trap.active,
    dir: (trap.type === 'BEAR_TRAP_BUY' ? 'BULLISH' : trap.type === 'BULL_TRAP_SELL' ? 'BEARISH' : 'NEUTRAL') as TrendDir,
    titleHi:
      trap.type === 'BEAR_TRAP_BUY'
        ? 'रिटेल ट्रैप (BUY स्वीप)'
        : trap.type === 'BULL_TRAP_SELL'
          ? 'रिटेल ट्रैप (SELL स्वीप)'
          : 'कोई ताज़ा स्टॉप-हंट नहीं',
    detailHi: trap.detailHi,
    sweepLevel: trap.sweepLevel > 0 ? roundTo(trap.sweepLevel, prec) : null,
  };

  const structureShift = detectStructureShift(coreBars);
  const interimSide: 'BUY' | 'SELL' = mtfBull >= mtfBear ? 'BUY' : 'SELL';
  const orderBlockFvg = detectOrderBlockAndFvg(coreBars, spot, prec, interimSide);

  const smtRaw = detectSmtDivergence(symbol, coreBars, correlated15m);
  const smtDir: TrendDir =
    smtRaw.type === 'BULLISH_SMT' ? 'BULLISH' : smtRaw.type === 'BEARISH_SMT' ? 'BEARISH' : 'NEUTRAL';
  const smt = {
    available: smtRaw.available,
    dir: smtDir,
    correlatedLabel: smtRaw.correlatedLabel,
    titleHi:
      smtRaw.type === 'BULLISH_SMT'
        ? `बुलिश SMT (${smtRaw.correlatedLabel})`
        : smtRaw.type === 'BEARISH_SMT'
          ? `बेयरिश SMT (${smtRaw.correlatedLabel})`
          : smtRaw.available
            ? `कोई SMT नहीं (${smtRaw.correlatedLabel})`
            : smtRaw.title,
    detailHi: smtRaw.detailHi,
  };

  // 4. Volume & Orderflow (X-Ray) — Real Bybit WS publicTrade first, else real OHLCV pressure
  const candleFlow = computeCandleVolumeFlow(coreBars);
  const useRealWsFlow = Boolean(whaleFlow && whaleFlow.isRealOrderflow && whaleFlow.tradeCount >= 5);
  const buyersPct = useRealWsFlow && whaleFlow ? whaleFlow.buyersPct : candleFlow.buyersPct;
  const sellersPct = 100 - buyersPct;
  const cvdDeltaUsd = useRealWsFlow && whaleFlow ? whaleFlow.cvdDeltaUsd : 0;
  const cvdDir: TrendDir = useRealWsFlow && whaleFlow
    ? whaleFlow.cvdTrend === 'RISING'
      ? 'BULLISH'
      : whaleFlow.cvdTrend === 'FALLING'
        ? 'BEARISH'
        : 'NEUTRAL'
    : buyersPct >= 56
      ? 'BULLISH'
      : sellersPct >= 56
        ? 'BEARISH'
        : 'NEUTRAL';
  const cvdLabelHi = useRealWsFlow && whaleFlow
    ? whaleFlow.cvdTrend === 'RISING'
      ? `ऊपर ↑ (${formatUsdCompact(cvdDeltaUsd)})`
      : whaleFlow.cvdTrend === 'FALLING'
        ? `नीचे ↓ (${formatUsdCompact(cvdDeltaUsd)})`
        : `संतुलित (${formatUsdCompact(cvdDeltaUsd)})`
    : cvdDir === 'BULLISH'
      ? 'खरीद दबाव बढ़ रहा है ↑'
      : cvdDir === 'BEARISH'
        ? 'बिकवाली दबाव बढ़ रहा है ↓'
        : 'बराबरी पर ↔';

  const volRatio = candleFlow.volRatio;
  const volSpikeActive = volRatio >= 1.5;
  const volLabelHi = volSpikeActive
    ? `${volRatio.toFixed(1)}x तेज़ वॉल्यूम स्पाइक!`
    : `${volRatio.toFixed(1)}x सामान्य वॉल्यूम`;

  const absorption = detectSmartMoneyAbsorption(coreBars);
  const latestWhale = whaleFlow?.recentWhales?.[0];
  const whaleActive = Boolean(
    (latestWhale && now - latestWhale.ts <= 90_000) || absorption.active
  );
  const whaleSide: 'BUY' | 'SELL' | 'NONE' =
    latestWhale && now - latestWhale.ts <= 90_000
      ? latestWhale.side
      : absorption.active && absorption.side === 'BULLISH'
        ? 'BUY'
        : absorption.active && absorption.side === 'BEARISH'
          ? 'SELL'
          : 'NONE';
  const whaleLabelHi =
    latestWhale && now - latestWhale.ts <= 90_000
      ? `${latestWhale.side === 'BUY' ? 'बड़ा BUY' : 'बड़ा SELL'} ${formatUsdCompact(latestWhale.usd)}`
      : absorption.active
        ? `बड़ा खिलाड़ी (${absorption.side === 'BULLISH' ? 'खरीद' : 'बिक्री'}) ${absorption.volMultiplier}x`
        : 'अभी कोई बड़ा व्हेल ऑर्डर नहीं';

  // 5. Key Levels (S/R, Volume Profile VAH/POC/VAL, PDH/PDL)
  const sessionLevels = computeKeySessionLevels(coreBars, candles1h);
  const vp = computeVolumeProfile(coreBars, prec);
  const srSlice = coreBars.slice(-40);
  const highs = srSlice.map((b) => b.high);
  const lows = srSlice.map((b) => b.low);
  const resistance = highs.length ? roundTo(Math.max(...highs), prec) : sessionLevels.pdh;
  const support = lows.length ? roundTo(Math.min(...lows), prec) : sessionLevels.pdl;

  // 6. Confluence Score (X/10) across all 10 factors
  let bullScore = 0;
  let bearScore = 0;
  const addPoint = (dir: TrendDir) => {
    if (dir === 'BULLISH') bullScore += 1;
    else if (dir === 'BEARISH') bearScore += 1;
  };

  addPoint(mtfDir);                                          // 1. MTF Trend
  addPoint(emaSignal);                                       // 2. EMA 20 & 50
  addPoint(vwapSignal);                                      // 3. Anchored VWAP
  addPoint(rsiSignal);                                       // 4. RSI (14)
  addPoint(macdSignal);                                      // 5. MACD
  addPoint(bbSignal);                                        // 6. Bollinger Bands
  addPoint(liquiditySweep.dir);                              // 7. Liquidity Sweep
  addPoint(structureShift.dir);                              // 8. BOS / CHoCH
  addPoint(orderBlockFvg.dir);                               // 9. OB & FVG
  const flowDir: TrendDir =                                  // 10. Orderflow / Volume / SMT
    buyersPct >= 58 || (volSpikeActive && cvdDir === 'BULLISH')
      ? 'BULLISH'
      : sellersPct >= 58 || (volSpikeActive && cvdDir === 'BEARISH')
        ? 'BEARISH'
        : smtDir;
  addPoint(flowDir);

  const dominantSide: 'BUY' | 'SELL' = bullScore >= bearScore ? 'BUY' : 'SELL';
  const score = Math.min(10, Math.max(bullScore, bearScore));

  let verdict: VerdictCode = 'WAIT';
  let verdictTitleHi = 'अभी रुकें — सही मौका नहीं है (WAIT)';
  let verdictSubHi = `पुष्टि केवल ${score}/10 है — सुरक्षित ट्रेड के लिए 7/10 ज़रूरी है।`;

  if (isWeekendClosed) {
    verdict = 'WEEKEND';
    verdictTitleHi = 'बाज़ार बंद है (Weekend)';
    verdictSubHi = 'फ़ॉरेक्स/गोल्ड/ऑयल शनिवार-रविवार बंद रहता है। कोई नया ट्रेड न लें।';
  } else if (score >= 7 && bullScore > bearScore) {
    verdict = 'STRONG_BUY';
    verdictTitleHi = 'अभी खरीदें (STRONG BUY)';
    verdictSubHi = `${score}/10 मज़बूत संकेत एक साथ ऊपर की ओर इशारा कर रहे हैं।`;
  } else if (score >= 7 && bearScore > bullScore) {
    verdict = 'STRONG_SELL';
    verdictTitleHi = 'अभी बेचें (STRONG SELL)';
    verdictSubHi = `${score}/10 मज़बूत संकेत एक साथ नीचे की ओर इशारा कर रहे हैं।`;
  }

  // 7. Execution Plan (always show exact reference zone derived from real ATR/levels)
  const atr = computeAtr(coreBars, 14) || spot * 0.0025;
  const entry = spot;
  let stopLoss: number;
  if (dominantSide === 'BUY') {
    const baseLow = liquiditySweep.active && liquiditySweep.dir === 'BULLISH' && liquiditySweep.sweepLevel
      ? Math.min(spot - atr * 0.8, liquiditySweep.sweepLevel)
      : support && support < spot && spot - support <= atr * 2.5
        ? support
        : spot - atr * 1.4;
    stopLoss = roundTo(baseLow - atr * 0.3, prec);
  } else {
    const baseHigh = liquiditySweep.active && liquiditySweep.dir === 'BEARISH' && liquiditySweep.sweepLevel
      ? Math.max(spot + atr * 0.8, liquiditySweep.sweepLevel)
      : resistance && resistance > spot && resistance - spot <= atr * 2.5
        ? resistance
        : spot + atr * 1.4;
    stopLoss = roundTo(baseHigh + atr * 0.3, prec);
  }
  const riskDist = Math.max(spot * 0.0004, Math.abs(entry - stopLoss));
  const tp1 = roundTo(dominantSide === 'BUY' ? entry + riskDist * 2 : entry - riskDist * 2, prec);
  const tp2 = roundTo(dominantSide === 'BUY' ? entry + riskDist * 3.5 : entry - riskDist * 3.5, prec);
  const { lotSize, riskUsd } = calcLotSize(symbol, walletBalance, entry, stopLoss);

  const plan: FullAnalysisPlan = {
    side: dominantSide,
    entry,
    stopLoss,
    tp1,
    tp2,
    zoneLow: roundTo(Math.min(entry, orderBlockFvg.active ? orderBlockFvg.zoneLow : entry - atr * 0.25), prec),
    zoneHigh: roundTo(Math.max(entry, orderBlockFvg.active ? orderBlockFvg.zoneHigh : entry + atr * 0.25), prec),
    rr1: '1:2',
    rr2: '1:3.5',
    lotSize,
    riskUsd,
  };

  // 8. Three-line plain spoken Hindi summary
  const fmt = (v: number | null) => (v !== null ? v.toFixed(prec) : '--');
  const line1 =
    verdict === 'STRONG_BUY'
      ? `① बाज़ार की असली चाल: ${meta.label} में तेज़ी है (${buyersPct}% खरीदार, ${mtfBull}/5 टाइमफ्रेम ऊपर)।`
      : verdict === 'STRONG_SELL'
        ? `① बाज़ार की असली चाल: ${meta.label} में मंदी है (${sellersPct}% बिकवाल, ${mtfBear}/5 टाइमफ्रेम नीचे)।`
        : `① बाज़ार की असली चाल: ${meta.label} अभी उलझा हुआ है (${buyersPct}% खरीद बनाम ${sellersPct}% बिक्री)।`;

  const line2 =
    dominantSide === 'BUY'
      ? `② टारगेट/ब्रेकआउट: ${fmt(resistance)} टूटते ही ऊपर ${fmt(tp1)} और ${fmt(tp2)} तक चाल संभव।`
      : `② टारगेट/ब्रेकडाउन: ${fmt(support)} टूटते ही नीचे ${fmt(tp1)} और ${fmt(tp2)} तक गिरावट संभव।`;

  const line3 =
    verdict === 'STRONG_BUY' || verdict === 'STRONG_SELL'
      ? `③ सुरक्षित नियम: केवल ${lotSize} लॉट ($${riskUsd} रिस्क) रखें और SL ${fmt(stopLoss)} जरूर लगाएं।`
      : `③ सुरक्षित नियम: अभी जल्दबाज़ी न करें — 7/10 संकेत मिलने पर या ${fmt(support)} / ${fmt(resistance)} पर ही एंट्री लें।`;

  return {
    symbol,
    symbolLabel: meta.label,
    precision: prec,
    livePrice: spot,
    isWeekendClosed,
    hasRealCandles: true,
    verdict,
    verdictTitleHi,
    verdictSubHi,
    score,
    maxScore: 10,
    bullScore,
    bearScore,
    dominantSide,
    plan,
    mtf,
    mtfAlignedCount,
    mtfDir,
    ema20,
    ema50,
    emaSignal,
    emaLabelHi,
    vwap,
    vwapSignal,
    vwapLabelHi,
    rsi14,
    rsiSignal,
    rsiLabelHi,
    macdLine: roundTo(macdObj.macd, Math.max(prec, 2)),
    macdSignalLine: roundTo(macdObj.signal, Math.max(prec, 2)),
    macdHistogram: roundTo(macdObj.hist, Math.max(prec, 2)),
    macdSignal,
    macdLabelHi,
    bbUpper,
    bbMiddle,
    bbLower,
    bbState,
    bbSignal,
    bbLabelHi,
    liquiditySweep,
    structureShift,
    orderBlockFvg,
    smt,
    orderflow: {
      buyersPct,
      sellersPct,
      isRealOrderflow: useRealWsFlow,
      cvdDeltaUsd,
      cvdLabelHi,
      cvdDir,
      volRatio,
      volSpikeActive,
      volLabelHi,
      whaleActive,
      whaleSide,
      whaleLabelHi,
    },
    levels: {
      resistance,
      support,
      vah: vp.vah,
      poc: vp.poc,
      val: vp.val,
      pdh: sessionLevels.pdh ? roundTo(sessionLevels.pdh, prec) : null,
      pdl: sessionLevels.pdl ? roundTo(sessionLevels.pdl, prec) : null,
    },
    summary3Lines: [line1, line2, line3],
    updatedAt: now,
  };
}
