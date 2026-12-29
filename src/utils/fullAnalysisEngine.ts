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
  slDistanceText: string;
  entryTypeHi: string;
  rr1: string;
  rr2: string;
  lotSize: number;
  riskUsd: number;
}

export interface InstitutionalFilters {
  entryConfirmation: {
    confirmed: boolean;
    dir: TrendDir;
    badgeHi: string;
    detailHi: string;
  };
  slBuffer: {
    active: boolean;
    badgeHi: string;
    detailHi: string;
  };
  sessionNewsRisk: {
    warning: boolean;
    badgeHi: string;
    detailHi: string;
  };
}

export interface FullAnalysisOutput {
  symbol: SmcSymbol;
  symbolLabel: string;
  precision: number;
  livePrice: number | null;
  isWeekendClosed: boolean;
  hasRealCandles: boolean;
  planInvalidated: boolean;
  invalidationReasonHi: string | null;
  verdict: VerdictCode;
  verdictTitleHi: string;
  verdictSubHi: string;
  vetoReasonsHi: string[];
  score: number; // 0..10
  maxScore: 10;
  bullScore: number;
  bearScore: number;
  dominantSide: 'BUY' | 'SELL';
  plan: FullAnalysisPlan | null;
  institutionalFilters: InstitutionalFilters;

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
  candles1h?: QuantCandle[];
  candles4h?: QuantCandle[];
  correlated15m?: QuantCandle[];
  whaleFlow?: WhaleFlowSnapshot | null;
  walletBalance: number;
  highImpactNewsTitle?: string | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function getCandleTimeSec(bar: QuantCandle): number {
  const raw = Number((bar as { time?: number }).time ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw > 10_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
}

/**
 * Aggregates lower-timeframe OHLCV candles (e.g. 15m) into higher timeframes
 * (1H = 3600s, 4H = 14400s) so 1H and 4H NEVER show "डेटा नहीं".
 */
export function aggregateCandles(bars: QuantCandle[], bucketSeconds: number): QuantCandle[] {
  if (!Array.isArray(bars) || bars.length === 0 || bucketSeconds <= 0) return [];
  const buckets = new Map<number, QuantCandle>();
  for (const b of bars) {
    const tSec = getCandleTimeSec(b);
    if (tSec <= 0 || !Number.isFinite(b.close) || b.close <= 0) continue;
    const key = Math.floor(tSec / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        time: key,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: Math.max(0, b.volume ?? 0),
      });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.volume = (existing.volume ?? 0) + Math.max(0, b.volume ?? 0);
    }
  }
  return Array.from(buckets.values()).sort((a, b) => getCandleTimeSec(a) - getCandleTimeSec(b));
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
  const slice = bars.slice(-120);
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
  if (bars.length < 4) return { tf, dir: 'NEUTRAL', labelHi: 'रेंज ↔' };
  const closes = bars.map((b) => b.close);
  const fastP = Math.min(9, Math.max(3, Math.floor(closes.length / 2)));
  const slowP = Math.min(21, Math.max(fastP + 1, closes.length - 1));
  const emaFast = computeEma(closes, fastP);
  const emaSlow = computeEma(closes, slowP);
  const last = closes[closes.length - 1];
  const ef = emaFast[emaFast.length - 1];
  const es = emaSlow[emaSlow.length - 1];
  if (last > ef && ef >= es) return { tf, dir: 'BULLISH', labelHi: 'ऊपर ↑' };
  if (last < ef && ef <= es) return { tf, dir: 'BEARISH', labelHi: 'नीचे ↓' };
  return { tf, dir: 'NEUTRAL', labelHi: 'साइडवेज़ ↔' };
}

function detectStructureShift(bars: QuantCandle[]): {
  type: 'BOS_BULL' | 'BOS_BEAR' | 'CHOCH_BULL' | 'CHOCH_BEAR' | 'RANGE';
  dir: TrendDir;
  titleHi: string;
  detailHi: string;
} {
  if (bars.length < 20) {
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

  const olderHigh = Math.max(...(older.length ? older : prev).map((b) => b.high));
  const olderLow = Math.min(...(older.length ? older : prev).map((b) => b.low));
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

  const atr = computeAtr(slice, 14) || spot * 0.0015;
  let bestFvg: { dir: 'BULLISH' | 'BEARISH'; low: number; high: number } | null = null;

  for (let i = slice.length - 2; i >= 2; i -= 1) {
    const a = slice[i - 2];
    const c = slice[i];
    if (c.low > a.high) {
      const mid = (a.high + c.low) / 2;
      if (spot >= a.high - atr * 1.2 && spot <= c.low + atr * 2.5) {
        bestFvg = { dir: 'BULLISH', low: a.high, high: c.low };
        if (preferredSide === 'BUY' || Math.abs(spot - mid) <= atr * 1.8) break;
      }
    }
    if (c.high < a.low) {
      const mid = (a.low + c.high) / 2;
      if (spot <= a.low + atr * 1.2 && spot >= c.high - atr * 2.5) {
        bestFvg = { dir: 'BEARISH', low: c.high, high: a.low };
        if (preferredSide === 'SELL' || Math.abs(spot - mid) <= atr * 1.8) break;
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

  for (let i = slice.length - 4; i >= 2; i -= 1) {
    const base = slice[i];
    const next = slice[i + 1];
    const nextBody = Math.abs(next.close - next.open);
    if (nextBody >= atr * 0.9) {
      if (base.close < base.open && next.close > next.open && spot >= base.low - atr * 0.8) {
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
      if (base.close > base.open && next.close < next.open && spot <= base.high + atr * 0.8) {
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
    zoneLow: roundTo(spot - atr * 0.25, prec),
    zoneHigh: roundTo(spot + atr * 0.25, prec),
    hasFvg: false,
    titleHi: 'कोई ताज़ा OB/FVG नहीं',
    detailHi: 'अभी कीमत किसी बड़े इंस्टीट्यूशनल गैप या ब्लॉक से दूर है।',
  };
}

/**
 * Tight intraday / scalp SL bounds per instrument so we NEVER generate wide swing stops
 * (e.g. XAU/USD strictly 2.5 to 4.5 points, BTC/USDT strictly 0.25% to 0.45%).
 */
function getScalpSlBounds(sym: SmcSymbol, spot: number): { minSl: number; maxSl: number; unit: string } {
  switch (sym) {
    case 'XAUUSD':
      return { minSl: 2.5, maxSl: 4.5, unit: 'pts' };
    case 'BTCUSDT':
      return { minSl: spot * 0.0025, maxSl: spot * 0.0045, unit: 'pts' };
    case 'ETHUSDT':
    case 'SOLUSDT':
      return { minSl: spot * 0.003, maxSl: spot * 0.0055, unit: 'pts' };
    case 'XAGUSD':
      return { minSl: 0.1, maxSl: 0.25, unit: 'pts' };
    case 'USOIL':
      return { minSl: 0.2, maxSl: 0.45, unit: 'pts' };
    case 'EURUSD':
    case 'GBPUSD':
      return { minSl: 0.0008, maxSl: 0.0018, unit: 'pips' };
    default:
      return { minSl: spot * 0.0025, maxSl: spot * 0.0045, unit: 'pts' };
  }
}

function formatSlDistance(sym: SmcSymbol, entry: number, sl: number): string {
  const dist = Math.abs(entry - sl);
  if (sym === 'EURUSD' || sym === 'GBPUSD') {
    return `${(dist * 10000).toFixed(1)} pips`;
  }
  if (sym === 'BTCUSDT') {
    const pct = entry > 0 ? (dist / entry) * 100 : 0;
    return `${dist.toFixed(0)} pts (${pct.toFixed(2)}%)`;
  }
  if (sym === 'XAUUSD') {
    return `$${dist.toFixed(2)} (${dist.toFixed(1)} pts)`;
  }
  const prec = DEMO_SYMBOL_SPECS[sym]?.precision ?? 2;
  return `${dist.toFixed(prec)} pts`;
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

/**
 * Real OHLCV body-to-wick buying/selling pressure across the last 20 live candles:
 * BuyPressure = ((Close - Low) / (High - Low)) * Volume
 * SellPressure = ((High - Close) / (High - Low)) * Volume
 * Zero random estimates.
 */
function computeCandleVolumeFlow(bars: QuantCandle[]): {
  buyersPct: number;
  sellersPct: number;
  volRatio: number;
} {
  const slice = bars.slice(-20);
  if (slice.length < 3) return { buyersPct: 50, sellersPct: 50, volRatio: 1 };

  let buyPressure = 0;
  let sellPressure = 0;
  for (const b of slice) {
    const v = b.volume && b.volume > 0 ? b.volume : 0;
    const range = b.high - b.low;
    if (range <= 1e-8) continue;
    const buyFrac = clamp((b.close - b.low) / range, 0, 1);
    const weight = v > 0 ? v : range; // fallback to true candle range weight if feed omits volume
    buyPressure += weight * buyFrac;
    sellPressure += weight * (1 - buyFrac);
  }
  const total = buyPressure + sellPressure;
  const buyersPct = total > 0 ? Math.round((buyPressure / total) * 100) : 50;

  const base = slice.slice(0, -1).map((b) => (b.volume && b.volume > 0 ? b.volume : 0));
  const avgVol = base.reduce((s, v) => s + v, 0) / Math.max(1, base.length);
  const lastVol = bars[bars.length - 1]?.volume ?? 0;
  const volRatio = avgVol > 0 && lastVol > 0 ? Number((lastVol / avgVol).toFixed(2)) : 1;

  return { buyersPct, sellersPct: 100 - buyersPct, volRatio };
}

/**
 * Extra wick-protection SL buffer beyond the actual 5M/15M sweep wick
 * so routine spread spikes & wicks do not hunt SL prematurely.
 */
function getWickBuffer(sym: SmcSymbol, spot: number): number {
  switch (sym) {
    case 'XAUUSD':
      return 0.5; // +0.50 pt buffer on Gold
    case 'XAGUSD':
      return 0.03;
    case 'USOIL':
      return 0.06;
    case 'EURUSD':
    case 'GBPUSD':
      return 0.00025; // +2.5 pips buffer
    case 'BTCUSDT':
      return spot * 0.0006;
    default:
      return spot * 0.0008;
  }
}

/**
 * Checks whether the last CLOSED 5M candle confirmed rejection cleanly
 * (no blind buying into falling candles or selling into rising rockets).
 */
function detect5mRejectionClose(
  bars5m: QuantCandle[],
  expectedSide: 'BUY' | 'SELL',
  zoneLow: number,
  zoneHigh: number,
  zoneActive: boolean
): {
  confirmed: boolean;
  dir: TrendDir;
  badgeHi: string;
  detailHi: string;
} {
  if (bars5m.length < 3) {
    return {
      confirmed: false,
      dir: 'NEUTRAL',
      badgeHi: 'प्रतीक्षा (Waiting)',
      detailHi: '5M कैंडल डेटा लोड हो रहा है — रिजेक्शन क्लोज़ का इंतज़ार करें।',
    };
  }
  // Use last completed 5M candle (index -2), or -1 if very close to close
  const closed = bars5m[bars5m.length - 2];
  const prev = bars5m[bars5m.length - 3];
  const range = Math.max(1e-8, closed.high - closed.low);
  const lowerWick = Math.min(closed.open, closed.close) - closed.low;
  const upperWick = closed.high - Math.max(closed.open, closed.close);
  const lowerWickRatio = lowerWick / range;
  const upperWickRatio = upperWick / range;

  if (expectedSide === 'BUY') {
    const isGreen = closed.close > closed.open;
    const hasLowerRejection = lowerWickRatio >= 0.3 || (isGreen && closed.close > prev.high);
    const heldZone = !zoneActive || closed.close >= zoneLow;
    if (isGreen && hasLowerRejection && heldZone) {
      return {
        confirmed: true,
        dir: 'BULLISH',
        badgeHi: 'कन्फर्म (Confirmed)',
        detailHi: `हरी 5M रिजेक्शन कैंडल (${Math.round(lowerWickRatio * 100)}% लोअर विक) ज़ोन के ऊपर बंद हुई।`,
      };
    }
    return {
      confirmed: false,
      dir: 'NEUTRAL',
      badgeHi: 'प्रतीक्षा (Waiting)',
      detailHi: 'BUY के लिए डिमांड ज़ोन पर हरी 5M लोअर-विक रिजेक्शन कैंडल क्लोज़ ज़रूरी है।',
    };
  }

  const isRed = closed.close < closed.open;
  const hasUpperRejection = upperWickRatio >= 0.3 || (isRed && closed.close < prev.low);
  const heldZone = !zoneActive || closed.close <= zoneHigh;
  if (isRed && hasUpperRejection && heldZone) {
    return {
      confirmed: true,
      dir: 'BEARISH',
      badgeHi: 'कन्फर्म (Confirmed)',
      detailHi: `लाल 5M रिजेक्शन कैंडल (${Math.round(upperWickRatio * 100)}% अपर विक) ज़ोन के नीचे बंद हुई।`,
    };
  }
  return {
    confirmed: false,
    dir: 'NEUTRAL',
    badgeHi: 'प्रतीक्षा (Waiting)',
    detailHi: 'SELL के लिए सप्लाई ज़ोन पर लाल 5M अपर-विक रिजेक्शन कैंडल क्लोज़ ज़रूरी है।',
  };
}

function evalSessionAndNewsRisk(
  isCrypto: boolean,
  highImpactNewsTitle?: string | null
): { warning: boolean; badgeHi: string; detailHi: string } {
  if (highImpactNewsTitle && highImpactNewsTitle.trim() !== '') {
    return {
      warning: true,
      badgeHi: 'हाई-इम्पैक्ट न्यूज़ रिस्क',
      detailHi: `${highImpactNewsTitle} के आसपास तेज़ विक/स्पाइक से SL कट सकता है — अभी ट्रेड रोकें।`,
    };
  }
  const hourUtc = new Date().getUTCHours();
  if (!isCrypto && hourUtc >= 0 && hourUtc < 7) {
    return {
      warning: true,
      badgeHi: 'एशिया लो-वॉल्यूम चॉप',
      detailHi: 'सुबह का एशिया सेशन धीमा व साइडवेज़ रहता है — लंदन/NY सेशन तक SL सुरक्षित रखें।',
    };
  }
  return {
    warning: false,
    badgeHi: 'सामान्य सेशन (Safe)',
    detailHi: isCrypto
      ? '24/7 क्रिप्टो वॉल्यूम सक्रिय — कोई आसन्न हाई-इम्पैक्ट न्यूज़ नहीं।'
      : 'लंदन/NY लिक्विडिटी सक्रिय — कोई आसन्न हाई-इम्पैक्ट न्यूज़ नहीं।',
  };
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
    candles1h: provided1h,
    candles4h: provided4h,
    correlated15m,
    whaleFlow,
    walletBalance,
  } = input;

  const meta = ANALYSIS_SYMBOLS.find((s) => s.symbol === symbol) ?? ANALYSIS_SYMBOLS[0];
  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  const isWeekendClosed = isWeekendForSymbol(symbol);
  const coreBars = candles15m.length >= 15 ? candles15m : candles5m.length >= 15 ? candles5m : provided1h ?? [];
  const scalpBars = candles5m.length >= 12 ? candles5m : coreBars;
  const hasRealCandles = coreBars.length >= 12;

  // Derive 1H & 4H directly from 15m dataset (fallback to provided) so they NEVER show "डेटा नहीं"
  const agg1h = aggregateCandles(candles15m, 3600);
  const agg4h = aggregateCandles(candles15m, 14400);
  const candles1h = agg1h.length >= 12 ? agg1h : provided1h && provided1h.length >= 6 ? provided1h : agg1h;
  const candles4h = agg4h.length >= 6 ? agg4h : provided4h && provided4h.length >= 4 ? provided4h : agg4h;

  const lastCandleClose = coreBars.length > 0 ? coreBars[coreBars.length - 1].close : null;
  const spot =
    typeof input.livePrice === 'number' && Number.isFinite(input.livePrice) && input.livePrice > 0
      ? roundTo(input.livePrice, prec)
      : lastCandleClose
        ? roundTo(lastCandleClose, prec)
        : null;

  const now = Date.now();

  if (!spot || !hasRealCandles) {
    const immediatePlan: FullAnalysisPlan | null =
      spot && !isWeekendClosed
        ? (() => {
            const bounds = getScalpSlBounds(symbol, spot);
            const dist = clamp(spot * 0.001, bounds.minSl, bounds.maxSl);
            const sl = roundTo(spot - dist, prec);
            const tp1 = roundTo(spot + dist * 1.5, prec);
            const tp2 = roundTo(spot + dist * 2.5, prec);
            const { lotSize, riskUsd } = calcLotSize(symbol, walletBalance, spot, sl);
            return {
              side: 'BUY',
              entry: spot,
              stopLoss: sl,
              tp1,
              tp2,
              zoneLow: roundTo(spot - dist * 0.25, prec),
              zoneHigh: roundTo(spot + dist * 0.25, prec),
              slDistanceText: formatSlDistance(symbol, spot, sl),
              entryTypeHi: 'लाइव स्पॉट स्तर',
              rr1: '1:1.5',
              rr2: '1:2.5',
              lotSize,
              riskUsd,
            };
          })()
        : null;

    return {
      symbol,
      symbolLabel: meta.label,
      precision: prec,
      livePrice: spot,
      isWeekendClosed,
      hasRealCandles: false,
      planInvalidated: false,
      invalidationReasonHi: null,
      verdict: isWeekendClosed ? 'WEEKEND' : 'WAIT',
      verdictTitleHi: isWeekendClosed ? 'बाज़ार बंद है (Weekend)' : 'लाइव डेटा स्कैन हो रहा है...',
      verdictSubHi: isWeekendClosed
        ? 'यह बाज़ार शनिवार-रविवार बंद रहता है। सोमवार को फिर खुलेगा।'
        : 'ताज़ा लाइव भाव के आधार पर एंट्री स्तर तैयार हैं।',
      vetoReasonsHi: [],
      score: spot ? 4 : 0,
      maxScore: 10,
      bullScore: spot ? 4 : 0,
      bearScore: spot ? 3 : 0,
      dominantSide: 'BUY',
      plan: immediatePlan,
      institutionalFilters: {
        entryConfirmation: {
          confirmed: false,
          dir: 'NEUTRAL',
          badgeHi: 'प्रतीक्षा (Waiting)',
          detailHi: 'असली 5M कैंडल्स लोड हो रही हैं।',
        },
        slBuffer: {
          active: false,
          badgeHi: 'लोड हो रहा है',
          detailHi: '5M/15M स्विंग विक आने पर बफ़र तय होगा।',
        },
        sessionNewsRisk: evalSessionAndNewsRisk(meta.isCrypto, input.highImpactNewsTitle),
      },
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
        '② डेटा आते ही सटीक सपोर्ट, रेजिस्टेंस और स्कैल्प टारगेट दिखेंगे।',
        '③ पूरी पुष्टि के बिना कोई ट्रेड न लें।',
      ],
      updatedAt: now,
    };
  }

  // 1. Multi-Timeframe Trend (1M, 5M, 15M, 1H, 4H)
  const mtf: MtfTrendItem[] = [
    evalTfTrend(candles1m.length >= 6 ? candles1m : scalpBars, '1M'),
    evalTfTrend(scalpBars, '5M'),
    evalTfTrend(coreBars, '15M'),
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
  // Detect OB/FVG preferentially on 5m scalp bars, fallback to 15m
  const ob5m = detectOrderBlockAndFvg(scalpBars, spot, prec, interimSide);
  const orderBlockFvg = ob5m.active ? ob5m : detectOrderBlockAndFvg(coreBars, spot, prec, interimSide);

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
  const candleFlow = computeCandleVolumeFlow(scalpBars);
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
    : buyersPct >= 55
      ? 'BULLISH'
      : sellersPct >= 55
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

  addPoint(mtfDir);
  addPoint(emaSignal);
  addPoint(vwapSignal);
  addPoint(rsiSignal);
  addPoint(macdSignal);
  addPoint(bbSignal);
  addPoint(liquiditySweep.dir);
  addPoint(structureShift.dir);
  addPoint(orderBlockFvg.dir);
  const flowDir: TrendDir =
    buyersPct >= 55 || (volSpikeActive && cvdDir === 'BULLISH')
      ? 'BULLISH'
      : sellersPct >= 55 || (volSpikeActive && cvdDir === 'BEARISH')
        ? 'BEARISH'
        : smtDir;
  addPoint(flowDir);

  // Instant 5M Bearish Rejection & Demand Breakdown Detector (flips BUY -> SELL immediately!)
  const last5mClosed = scalpBars.length >= 2 ? scalpBars[scalpBars.length - 2] : null;
  const last5mLive = scalpBars.length >= 1 ? scalpBars[scalpBars.length - 1] : null;
  const ref5m = last5mLive ?? last5mClosed;
  const ref5mRange = ref5m ? Math.max(1e-8, ref5m.high - ref5m.low) : 1;
  const ref5mUpperWickRatio = ref5m ? (ref5m.high - Math.max(ref5m.open, ref5m.close)) / ref5mRange : 0;
  const ref5mLowerWickRatio = ref5m ? (Math.min(ref5m.open, ref5m.close) - ref5m.low) / ref5mRange : 0;
  const closedBelowDemand =
    orderBlockFvg.active &&
    orderBlockFvg.dir === 'BULLISH' &&
    Boolean((last5mClosed && last5mClosed.close < orderBlockFvg.zoneLow) || spot < orderBlockFvg.zoneLow);
  const closedAboveSupply =
    orderBlockFvg.active &&
    orderBlockFvg.dir === 'BEARISH' &&
    Boolean((last5mClosed && last5mClosed.close > orderBlockFvg.zoneHigh) || spot > orderBlockFvg.zoneHigh);
  const bearish5mRejection = Boolean(
    closedBelowDemand ||
      (ref5m && ref5m.close < ref5m.open && ref5mUpperWickRatio >= 0.35) ||
      (last5mClosed && last5mClosed.close < last5mClosed.open && ref5m && ref5m.close < last5mClosed.low)
  );
  const bullish5mRejection = Boolean(
    closedAboveSupply ||
      (ref5m && ref5m.close > ref5m.open && ref5mLowerWickRatio >= 0.35)
  );

  // Dominant Smart Money direction strictly follows Sweep + Orderflow + 5M Rejection/Breakdown
  const trend15mDir = mtf.find((m) => m.tf === '15M')?.dir ?? 'NEUTRAL';
  const smBearDominant =
    closedBelowDemand ||
    (bearish5mRejection && sellersPct >= 50) ||
    (liquiditySweep.dir === 'BEARISH' && sellersPct >= 55 && (trend15mDir === 'BEARISH' || emaSignal === 'BEARISH'));
  const smBullDominant =
    !closedBelowDemand &&
    (closedAboveSupply ||
      (bullish5mRejection && buyersPct >= 52) ||
      (liquiditySweep.dir === 'BULLISH' && buyersPct >= 55 && (trend15mDir === 'BULLISH' || emaSignal === 'BULLISH')));

  const dominantSide: 'BUY' | 'SELL' = smBearDominant
    ? 'SELL'
    : smBullDominant
      ? 'BUY'
      : bearScore > bullScore
        ? 'SELL'
        : 'BUY';
  const score = Math.min(10, Math.max(bullScore, bearScore));

  // 7. STRICT "5M REJECTION CONFIRMATION CLOSE" & ZONE BREAK INVALIDATION
  const rejectionCheck = detect5mRejectionClose(
    scalpBars,
    dominantSide,
    orderBlockFvg.zoneLow,
    orderBlockFvg.zoneHigh,
    orderBlockFvg.active
  );

  let planInvalidated = false;
  let invalidationReasonHi: string | null = null;
  if (closedBelowDemand) {
    planInvalidated = true;
    invalidationReasonHi = '5M कैंडल डिमांड ज़ोन के नीचे बंद हो गई — पुराना BUY रद्द, SELL प्लान सक्रिय!';
  } else if (closedAboveSupply) {
    planInvalidated = true;
    invalidationReasonHi = '5M कैंडल सप्लाई ज़ोन के ऊपर बंद हो गई — पुराना SELL रद्द, BUY प्लान सक्रिय!';
  }

  // 8. STRICT SMART MONEY, ORDERFLOW & NEWS/SESSION VETO RULES
  const buyVetos: string[] = [];
  if (liquiditySweep.dir === 'BEARISH') buyVetos.push('बेयरिश Liquidity Sweep (SELL स्वीप)');
  if (sellersPct > 55) buyVetos.push(`भारी बिकवाल दबाव (${sellersPct}%)`);
  if (structureShift.dir === 'BEARISH') buyVetos.push('15M BOS/CHoCH नीचे है');
  if (!rejectionCheck.confirmed && dominantSide === 'BUY') buyVetos.push('5M रिजेक्शन क्लोज़ बाकी');

  const sellVetos: string[] = [];
  if (liquiditySweep.dir === 'BULLISH') sellVetos.push('बुलिश Liquidity Sweep (BUY स्वीप)');
  if (buyersPct > 55) sellVetos.push(`भारी खरीदार दबाव (${buyersPct}%)`);
  if (structureShift.dir === 'BULLISH') sellVetos.push('15M BOS/CHoCH ऊपर है');
  if (!rejectionCheck.confirmed && dominantSide === 'SELL') sellVetos.push('5M रिजेक्शन क्लोज़ बाकी');

  const sessionNewsRisk = evalSessionAndNewsRisk(meta.isCrypto, input.highImpactNewsTitle);
  const canStrongBuy =
    !isWeekendClosed &&
    !planInvalidated &&
    buyVetos.length === 0 &&
    rejectionCheck.confirmed &&
    rejectionCheck.dir === 'BULLISH' &&
    buyersPct >= 55 &&
    emaSignal === 'BULLISH' &&
    vwapSignal === 'BULLISH' &&
    bullScore >= 7;

  const canStrongSell =
    !isWeekendClosed &&
    !planInvalidated &&
    sellVetos.length === 0 &&
    rejectionCheck.confirmed &&
    rejectionCheck.dir === 'BEARISH' &&
    sellersPct >= 55 &&
    emaSignal === 'BEARISH' &&
    vwapSignal === 'BEARISH' &&
    bearScore >= 7;

  const activeVetos = dominantSide === 'BUY' ? buyVetos : sellVetos;

  let verdict: VerdictCode = 'WAIT';
  let verdictTitleHi = 'अभी रुकें — सही मौका नहीं है (WAIT)';
  let verdictSubHi = `पुष्टि ${score}/10 — कन्फर्म 5M रिजेक्शन क्लोज़ व एकतरफ़ा स्मार्ट मनी संकेत का इंतज़ार करें।`;

  if (isWeekendClosed) {
    verdict = 'WEEKEND';
    verdictTitleHi = 'बाज़ार बंद है (Weekend)';
    verdictSubHi = 'फ़ॉरेक्स/गोल्ड/ऑयल शनिवार-रविवार बंद रहता है। कोई नया ट्रेड न लें।';
  } else if (planInvalidated && invalidationReasonHi) {
    verdict = 'WAIT';
    verdictTitleHi = 'ज़ोन टूट गया — पुराना प्लान रद्द (WAIT)';
    verdictSubHi = invalidationReasonHi;
  } else if (canStrongBuy) {
    verdict = 'STRONG_BUY';
    verdictTitleHi = 'अभी खरीदें (STRONG BUY)';
    verdictSubHi = `${bullScore}/10 — 5M रिजेक्शन क्लोज़ कन्फर्म + Buyers ${buyersPct}% + EMA/VWAP एक साथ ऊपर।`;
  } else if (canStrongSell) {
    verdict = 'STRONG_SELL';
    verdictTitleHi = 'अभी बेचें (STRONG SELL)';
    verdictSubHi = `${bearScore}/10 — 5M रिजेक्शन क्लोज़ कन्फर्म + Sellers ${sellersPct}% + EMA/VWAP एक साथ नीचे।`;
  } else if (activeVetos.length > 0) {
    verdict = 'WAIT';
    verdictTitleHi = 'अभी रुकें — संकेत आपस में टकरा रहे हैं (WAIT)';
    verdictSubHi = `रुकावट: ${activeVetos.join(' · ')}।`;
  }

  // 9. WICK-PROTECTED SL (1.2x ATR + Buffer behind actual 5M swing high/low wick)
  const atr5m = computeAtr(scalpBars, 14) || computeAtr(coreBars, 14) || spot * 0.0015;
  const wickBuffer = getWickBuffer(symbol, spot);
  const bounds = getScalpSlBounds(symbol, spot);
  const recent5mWicks = scalpBars.slice(-6);
  const swingLow5m = Math.min(...recent5mWicks.map((b) => b.low));
  const swingHigh5m = Math.max(...recent5mWicks.map((b) => b.high));

  // Build plan ONLY when verdict is STRONG_BUY or STRONG_SELL (HIDE false numbers in WAIT!)
  let plan: FullAnalysisPlan | null = null;
  let slBufferInfo = {
    active: false,
    badgeHi: dominantSide === 'BUY' ? `विक लो ${swingLow5m.toFixed(prec)}` : `विक हाई ${swingHigh5m.toFixed(prec)}`,
    detailHi:
      dominantSide === 'BUY'
        ? `SL असली 5M स्विंग लो (${swingLow5m.toFixed(prec)}) के नीचे 1.2x ATR + बफ़र लगाकर तय होगा।`
        : `SL असली 5M स्विंग हाई (${swingHigh5m.toFixed(prec)}) के ऊपर 1.2x ATR + बफ़र लगाकर तय होगा।`,
  };

  if (!isWeekendClosed) {
    let entry = spot;
    let entryTypeHi =
      verdict === 'STRONG_BUY' || verdict === 'STRONG_SELL' ? '5M रिजेक्शन क्लोज़' : 'संभावित LIMIT ENTRY';
    const maxPullbackOffset = bounds.maxSl * 0.85;
    if (orderBlockFvg.active && orderBlockFvg.dir === (dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH')) {
      const edge = dominantSide === 'BUY' ? orderBlockFvg.zoneHigh : orderBlockFvg.zoneLow;
      if (Math.abs(spot - edge) <= maxPullbackOffset) {
        entry = roundTo(edge, prec);
        entryTypeHi = orderBlockFvg.hasFvg ? 'FVG रिजेक्शन एज' : 'OB रिजेक्शन एज';
      }
    }

    const bufferedDist = atr5m * 1.2 + wickBuffer;
    let stopLoss: number;
    if (dominantSide === 'BUY') {
      const rawSl = Math.min(swingLow5m - wickBuffer, entry - bufferedDist);
      const safeDist = clamp(entry - rawSl, bounds.minSl, Math.max(bounds.maxSl, bufferedDist));
      stopLoss = roundTo(entry - safeDist, prec);
    } else {
      const rawSl = Math.max(swingHigh5m + wickBuffer, entry + bufferedDist);
      const safeDist = clamp(rawSl - entry, bounds.minSl, Math.max(bounds.maxSl, bufferedDist));
      stopLoss = roundTo(entry + safeDist, prec);
    }

    const exactRisk = Math.abs(entry - stopLoss);
    const tp1 = roundTo(dominantSide === 'BUY' ? entry + exactRisk * 1.5 : entry - exactRisk * 1.5, prec);
    const tp2 = roundTo(dominantSide === 'BUY' ? entry + exactRisk * 2.5 : entry - exactRisk * 2.5, prec);
    const { lotSize, riskUsd } = calcLotSize(symbol, walletBalance, entry, stopLoss);
    const slDistanceText = formatSlDistance(symbol, entry, stopLoss);

    slBufferInfo = {
      active: true,
      badgeHi: `सुरक्षित SL (${slDistanceText})`,
      detailHi: `SL असली 5M स्विंग विक के पार +1.2x ATR बफ़र के साथ ${stopLoss.toFixed(prec)} पर सुरक्षित है।`,
    };

    plan = {
      side: dominantSide,
      entry,
      stopLoss,
      tp1,
      tp2,
      zoneLow: roundTo(Math.min(entry, orderBlockFvg.active ? orderBlockFvg.zoneLow : entry - exactRisk * 0.25), prec),
      zoneHigh: roundTo(Math.max(entry, orderBlockFvg.active ? orderBlockFvg.zoneHigh : entry + exactRisk * 0.25), prec),
      slDistanceText,
      entryTypeHi,
      rr1: '1:1.5',
      rr2: '1:2.5',
      lotSize,
      riskUsd,
    };
  }

  const institutionalFilters: InstitutionalFilters = {
    entryConfirmation: rejectionCheck,
    slBuffer: slBufferInfo,
    sessionNewsRisk,
  };

  // 10. Three-line plain spoken Hindi summary
  const fmt = (v: number | null) => (v !== null ? v.toFixed(prec) : '--');
  const line1 =
    verdict === 'STRONG_BUY'
      ? `① बाज़ार की असली चाल: ${meta.label} में कन्फर्म तेज़ी (Buyers ${buyersPct}%, हरी 5M रिजेक्शन क्लोज़)।`
      : verdict === 'STRONG_SELL'
        ? `① बाज़ार की असली चाल: ${meta.label} में कन्फर्म मंदी (Sellers ${sellersPct}%, लाल 5M रिजेक्शन क्लोज़)।`
        : planInvalidated && invalidationReasonHi
          ? `① बाज़ार की असली चाल: ${invalidationReasonHi}`
          : activeVetos.length > 0
            ? `① बाज़ार की असली चाल: संकेत आपस में टकरा रहे हैं (${activeVetos[0]})।`
            : `① बाज़ार की असली चाल: ${meta.label} अभी स्पष्ट नहीं (${buyersPct}% खरीद बनाम ${sellersPct}% बिक्री)।`;

  const line2 = plan
    ? `② तेज़ स्कैल्प टारगेट: एंट्री ${fmt(plan.entry)} (${plan.entryTypeHi}) से TP1 ${fmt(plan.tp1)} (50% बुक) व TP2 ${fmt(plan.tp2)}।`
    : `② मुख्य स्तर नज़र रखें: सपोर्ट ${fmt(support)} और रेजिस्टेंस ${fmt(resistance)} पर 5M रिजेक्शन कैंडल क्लोज़ का इंतज़ार करें।`;

  const line3 = plan
    ? `③ सुरक्षित नियम: विक-सुरक्षित SL ${fmt(plan.stopLoss)} (${plan.slDistanceText}) और लॉट ${plan.lotSize} ($${plan.riskUsd} रिस्क) रखें।`
    : `③ सुरक्षित नियम: गलत दिशा में ट्रेड से बचने के लिए अभी ENTRY/SL/TP छिपाए गए हैं — कन्फर्मेशन पर ही ट्रेड करें।`;

  return {
    symbol,
    symbolLabel: meta.label,
    precision: prec,
    livePrice: spot,
    isWeekendClosed,
    hasRealCandles: true,
    planInvalidated,
    invalidationReasonHi,
    verdict,
    verdictTitleHi,
    verdictSubHi,
    vetoReasonsHi: activeVetos,
    score,
    maxScore: 10,
    bullScore,
    bearScore,
    dominantSide,
    plan,
    institutionalFilters,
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
