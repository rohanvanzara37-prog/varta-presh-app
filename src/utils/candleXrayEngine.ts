import type { QuantCandle } from './apexQuantEngine';
import type { ApexTone } from './algoApexEngine';
import { isWeekendForSymbol } from './marketHours';
import type { SmcSymbol } from '../components/ProSmcTerminal';
import type { WhaleFlowSnapshot, WhaleTradeEvent } from './globalLivePriceStore';

export interface EntryChecklistItem {
  id: 'zone' | 'volume' | 'close';
  stepNumber: 1 | 2 | 3;
  labelHi: string;
  detail: string;
  passed: boolean;
}

export interface ZeroLagIndicatorReadout {
  id: 'zlema-hma' | 'avwap' | 'fvg-ob' | 'rsi-stoch';
  name: string;
  signal: 'BULL' | 'BEAR' | 'FLAT';
  tone: ApexTone;
  valueText: string;
  detailHi: string;
}

export interface VolumeProfileLevel {
  poc: number;
  vah: number;
  val: number;
  bins: Array<{ price: number; pct: number; isPoc: boolean; inValueArea: boolean }>;
}

export interface CandleXrayOutput {
  isWeekendClosed: boolean;
  // 4 Zero-Lag Sniper Entry indicators
  zeroLagIndicators: ZeroLagIndicatorReadout[];
  zeroLagAlignedCount: number;
  // Live 3-Step Entry Checklist
  checklist: EntryChecklistItem[];
  entryChecklistPassed: number;
  entryConfirmed: boolean;
  // Exact Timing & Bodyguard in everyday spoken Devanagari Hindi
  exactTimingHi: string;
  bodyguardHi: string;
  bodyguardTone: ApexTone;
  // Volume Profile (POC, VAH, VAL)
  volumeProfile: VolumeProfileLevel;
  // Inside-Candle Footprint Delta
  buyersPct: number;
  sellersPct: number;
  netDeltaPct: number;
  flowType: 'NEW_BUYERS' | 'NEW_SELLERS' | 'SHORT_COVERING' | 'LONG_LIQUIDATION' | 'BALANCED';
  flowLabelHi: string;
  flowDetailHi: string;
  flowTone: ApexTone;
  // Whale / Big Order Alert
  whaleAlertActive: boolean;
  whaleSide: 'BUY' | 'SELL' | 'NONE';
  whaleAlertHi: string;
  // Large Buyers vs Large Sellers live tracker
  largeBuyerCount: number;
  largeSellerCount: number;
  largeBuyersPct: number;
  largeSellersPct: number;
  largeBuyUsd: number;
  largeSellUsd: number;
  isRealOrderflow: boolean;
  cvdDeltaUsd: number;
  cvdTrend: 'RISING' | 'FALLING' | 'FLAT';
  cvdSeries: number[];
  cvdDivergenceState: 'ALIGNED' | 'BULLISH_DIV' | 'BEARISH_DIV';
  cvdDivergenceHi: string;
  recentWhales: WhaleTradeEvent[];
  newEntrantsHi: string;
  exitingHi: string;
  volRatio: number;
  rsi14: number;
  stochRsiK: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function computeWma(values: number[], period: number): number[] {
  const n = values.length;
  const out = new Array<number>(n).fill(values[0] ?? 0);
  if (n < period || period < 1) return out;
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < n; i += 1) {
    let sum = 0;
    for (let j = 0; j < period; j += 1) {
      sum += values[i - j] * (period - j);
    }
    out[i] = sum / denom;
  }
  return out;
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

/** Zero-Lag EMA (ZLEMA) removing EMA lag using de-lagged price series */
function computeZlema(closes: number[], period = 21): number[] {
  if (closes.length === 0) return [];
  const lag = Math.max(1, Math.floor((period - 1) / 2));
  const delagged = closes.map((c, i) => (i >= lag ? c + (c - closes[i - lag]) : c));
  return computeEma(delagged, period);
}

/** Hull Moving Average (HMA 21) = WMA(2*WMA(n/2) - WMA(n), sqrt(n)) */
function computeHma(closes: number[], period = 21): number[] {
  if (closes.length < period + 5) return closes.slice();
  const half = Math.max(2, Math.floor(period / 2));
  const sqrtP = Math.max(2, Math.round(Math.sqrt(period)));
  const wHalf = computeWma(closes, half);
  const wFull = computeWma(closes, period);
  const raw = closes.map((_, i) => 2 * wHalf[i] - wFull[i]);
  return computeWma(raw, sqrtP);
}

/** RSI(14) array for divergence & StochRSI(14) */
function computeRsiSeries(closes: number[], period = 14): number[] {
  const n = closes.length;
  const out = new Array<number>(n).fill(50);
  if (n <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss <= 1e-10 ? 90 : clamp(100 - 100 / (1 + avgGain / avgLoss), 5, 95);
  for (let i = period + 1; i < n; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const g = diff >= 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss <= 1e-10 ? 90 : clamp(100 - 100 / (1 + avgGain / avgLoss), 5, 95);
  }
  return out;
}

/** Anchored VWAP + ±1 StdDev Bands over the active session slice */
function computeAnchoredVwap(bars: QuantCandle[]): {
  vwap: number;
  upper1: number;
  lower1: number;
} {
  const slice = bars.slice(-64);
  if (slice.length === 0) return { vwap: 0, upper1: 0, lower1: 0 };
  let pv = 0;
  let vv = 0;
  for (const b of slice) {
    const v = Math.max(1, b.volume ?? 10);
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * v;
    vv += v;
  }
  const vwap = vv > 0 ? pv / vv : slice[slice.length - 1].close;
  let varSum = 0;
  for (const b of slice) {
    const v = Math.max(1, b.volume ?? 10);
    const tp = (b.high + b.low + b.close) / 3;
    varSum += v * Math.pow(tp - vwap, 2);
  }
  const sd = Math.sqrt(varSum / Math.max(1, vv));
  return { vwap, upper1: vwap + sd, lower1: Math.max(1e-5, vwap - sd) };
}

/** Real Volume Profile computing POC, VAH, VAL covering 70% of volume */
function computeVolumeProfile(bars: QuantCandle[], prec: number, fallbackPrice: number): VolumeProfileLevel {
  const slice = bars.slice(-120);
  if (slice.length < 6) {
    const p = roundTo(fallbackPrice, prec);
    return { poc: p, vah: p, val: p, bins: [] };
  }
  const lo = Math.min(...slice.map((b) => b.low));
  const hi = Math.max(...slice.map((b) => b.high));
  const range = Math.max(1e-6, hi - lo);
  const binCount = 16;
  const binSize = range / binCount;
  const vols = new Array<number>(binCount).fill(0);

  for (const b of slice) {
    const v = Math.max(1, b.volume ?? 10);
    const tp = (b.high + b.low + b.close) / 3;
    const idx = clamp(Math.floor((tp - lo) / binSize), 0, binCount - 1);
    vols[idx] += v;
  }

  let pocIdx = 0;
  let maxVol = vols[0];
  let totalVol = 0;
  for (let i = 0; i < binCount; i += 1) {
    totalVol += vols[i];
    if (vols[i] > maxVol) {
      maxVol = vols[i];
      pocIdx = i;
    }
  }

  // Expand outward from POC until >= 70% of total volume is inside Value Area
  let lowIdx = pocIdx;
  let highIdx = pocIdx;
  let accVol = vols[pocIdx];
  const targetVol = totalVol * 0.7;
  while (accVol < targetVol && (lowIdx > 0 || highIdx < binCount - 1)) {
    const nextLowVol = lowIdx > 0 ? vols[lowIdx - 1] : -1;
    const nextHighVol = highIdx < binCount - 1 ? vols[highIdx + 1] : -1;
    if (nextHighVol >= nextLowVol) {
      highIdx += 1;
      accVol += vols[highIdx];
    } else {
      lowIdx -= 1;
      accVol += vols[lowIdx];
    }
  }

  const poc = roundTo(lo + (pocIdx + 0.5) * binSize, prec);
  const vah = roundTo(lo + (highIdx + 1) * binSize, prec);
  const val = roundTo(lo + lowIdx * binSize, prec);
  const bins = vols.map((v, i) => ({
    price: roundTo(lo + (i + 0.5) * binSize, prec),
    pct: maxVol > 0 ? Math.round((v / maxVol) * 100) : 0,
    isPoc: i === pocIdx,
    inValueArea: i >= lowIdx && i <= highIdx,
  }));

  return { poc, vah, val, bins };
}

/** Detect active FVG + 50% Fib Order Block midline */
function detectFvgAndFibOb(bars: QuantCandle[], side: 'BUY' | 'SELL', prec: number, spot: number): {
  found: boolean;
  mid: number;
  label: string;
} {
  const slice = bars.slice(-40);
  if (slice.length < 10) {
    return { found: false, mid: roundTo(spot, prec), label: 'Scanning' };
  }

  // Search latest 3-bar Fair Value Gap aligned with side
  for (let i = slice.length - 2; i >= 2; i -= 1) {
    const c1 = slice[i - 2];
    const c3 = slice[i];
    if (side === 'BUY' && c3.low > c1.high) {
      const fvgMid = (c3.low + c1.high) * 0.5;
      return { found: true, mid: roundTo(fvgMid, prec), label: 'FVG + OB' };
    }
    if (side === 'SELL' && c1.low > c3.high) {
      const fvgMid = (c1.low + c3.high) * 0.5;
      return { found: true, mid: roundTo(fvgMid, prec), label: 'FVG + OB' };
    }
  }

  // Fallback: 50% Fib retracement of last impulse leg (Order Block equilibrium)
  const high = Math.max(...slice.slice(-24).map((b) => b.high));
  const low = Math.min(...slice.slice(-24).map((b) => b.low));
  const fib50 = (high + low) * 0.5;
  return { found: true, mid: roundTo(fib50, prec), label: '50% Fib OB' };
}

export function runCandleXrayEngine(params: {
  symbol: SmcSymbol;
  precision: number;
  candles15m: QuantCandle[];
  liveSpot: number | null;
  tradeSide: 'BUY' | 'SELL';
  sniperEntry: number;
  sl: number;
  tp1: number;
  atr: number;
  newsAlert: boolean;
  isChoppy: boolean;
  masterCanExecute: boolean;
  whaleFlow?: WhaleFlowSnapshot | null;
}): CandleXrayOutput {
  const {
    symbol,
    precision: prec,
    candles15m,
    liveSpot,
    tradeSide,
    sniperEntry,
    atr,
    newsAlert,
    isChoppy,
  } = params;

  const isWeekendClosed = isWeekendForSymbol(symbol);
  const valid = candles15m.filter(
    (b) => Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close) && b.close > 0
  );
  const spot =
    liveSpot !== null && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : valid.at(-1)?.close ?? sniperEntry;
  const closes = valid.map((b) => b.close);
  const safeAtr = Math.max(Math.pow(10, -prec) * 4, atr > 0 ? atr : spot * 0.0018);

  // 1. Zero-Lag EMA + Hull MA (HMA 21) Cross
  const zlemaArr = computeZlema(closes, 21);
  const hmaArr = computeHma(closes, 21);
  const lastZlema = zlemaArr.at(-1) ?? spot;
  const lastHma = hmaArr.at(-1) ?? spot;
  const zlemaSignal: 'BULL' | 'BEAR' | 'FLAT' =
    valid.length < 15 ? 'FLAT' : lastHma > lastZlema ? 'BULL' : lastHma < lastZlema ? 'BEAR' : 'FLAT';

  // 2. Anchored VWAP + ±1σ StdDev Bands
  const avwap = computeAnchoredVwap(valid);
  const avwapSignal: 'BULL' | 'BEAR' | 'FLAT' =
    valid.length < 10
      ? 'FLAT'
      : spot >= avwap.vwap
        ? 'BULL'
        : 'BEAR';

  // 3. Fair Value Gap (FVG) + 50% Fib Order Block
  const fvgOb = detectFvgAndFibOb(valid, tradeSide, prec, sniperEntry || spot);
  const distToFvg = Math.abs(spot - fvgOb.mid);
  const fvgSignal: 'BULL' | 'BEAR' | 'FLAT' =
    fvgOb.found && distToFvg <= safeAtr * 1.4
      ? tradeSide === 'BUY'
        ? 'BULL'
        : 'BEAR'
      : 'FLAT';

  // 4. RSI(14) Divergence + StochRSI(14) Hook
  const rsiSeries = computeRsiSeries(closes, 14);
  const rsi14 = rsiSeries.at(-1) ?? 50;
  const rsiTail = rsiSeries.slice(-14);
  const minR = Math.min(...rsiTail);
  const maxR = Math.max(...rsiTail);
  const stochRsiK = maxR > minR ? clamp(((rsi14 - minR) / (maxR - minR)) * 100, 0, 100) : 50;
  const prevRsi = rsiSeries.length >= 2 ? rsiSeries[rsiSeries.length - 2] : rsi14;
  const prevClose = closes.length >= 6 ? closes[closes.length - 6] : spot;
  const prevOldRsi = rsiSeries.length >= 6 ? rsiSeries[rsiSeries.length - 6] : rsi14;
  const bullDiv = spot < prevClose && rsi14 > prevOldRsi + 2;
  const bearDiv = spot > prevClose && rsi14 < prevOldRsi - 2;
  const hookUp = stochRsiK <= 35 && rsi14 >= prevRsi;
  const hookDown = stochRsiK >= 65 && rsi14 <= prevRsi;
  const rsiSignal: 'BULL' | 'BEAR' | 'FLAT' =
    bullDiv || hookUp ? 'BULL' : bearDiv || hookDown ? 'BEAR' : 'FLAT';
  const rsiValueLabel = bullDiv
    ? `BULL DIV · ${Math.round(stochRsiK)}`
    : bearDiv
      ? `BEAR DIV · ${Math.round(stochRsiK)}`
      : hookUp
        ? `HOOK UP · ${Math.round(stochRsiK)}`
        : hookDown
          ? `HOOK DN · ${Math.round(stochRsiK)}`
          : `RSI ${Math.round(rsi14)} · K ${Math.round(stochRsiK)}`;

  const zeroLagIndicators: ZeroLagIndicatorReadout[] = [
    {
      id: 'zlema-hma',
      name: 'ZLEMA + HMA 21',
      signal: zlemaSignal,
      tone: zlemaSignal === 'BULL' ? 'emerald' : zlemaSignal === 'BEAR' ? 'rose' : 'slate',
      valueText: roundTo(lastHma, prec).toFixed(prec),
      detailHi:
        zlemaSignal === 'BULL'
          ? 'तेज़ लाइन ऊपर क्रॉस कर गई है।'
          : zlemaSignal === 'BEAR'
            ? 'तेज़ लाइन नीचे क्रॉस कर गई है।'
            : 'क्रॉस अभी पक्का नहीं हुआ।',
    },
    {
      id: 'avwap',
      name: 'AVWAP ±1σ Band',
      signal: avwapSignal,
      tone: avwapSignal === 'BULL' ? 'emerald' : avwapSignal === 'BEAR' ? 'rose' : 'slate',
      valueText: roundTo(avwap.vwap, prec).toFixed(prec),
      detailHi:
        spot > avwap.upper1
          ? 'कीमत ऊपरी बैंड के ऊपर खिंची है।'
          : spot < avwap.lower1
            ? 'कीमत निचले बैंड के नीचे है।'
            : 'कीमत संतुलित बैंड के अंदर है।',
    },
    {
      id: 'fvg-ob',
      name: fvgOb.label,
      signal: fvgSignal,
      tone: fvgSignal === 'BULL' ? 'emerald' : fvgSignal === 'BEAR' ? 'rose' : 'amber',
      valueText: fvgOb.mid.toFixed(prec),
      detailHi:
        distToFvg <= safeAtr * 0.75
          ? 'कीमत सही ऑर्डर ज़ोन में आ चुकी है।'
          : `ज़ोन ${fvgOb.mid.toFixed(prec)} का इंतज़ार करें।`,
    },
    {
      id: 'rsi-stoch',
      name: 'RSI Div + Stoch',
      signal: rsiSignal,
      tone: rsiSignal === 'BULL' ? 'emerald' : rsiSignal === 'BEAR' ? 'rose' : 'slate',
      valueText: rsiValueLabel,
      detailHi: bullDiv
        ? 'नीचे जाने की ताकत खत्म — पलटाव संकेत।'
        : bearDiv
          ? 'ऊपर जाने की ताकत खत्म — गिरावट संकेत।'
          : hookUp
            ? 'StochRSI नीचे से ऊपर मुड़ा।'
            : hookDown
              ? 'StochRSI ऊपर से नीचे मुड़ा।'
              : 'डाइवर्जेंस अभी नहीं बना।',
    },
  ];

  const targetSig = tradeSide === 'BUY' ? 'BULL' : 'BEAR';
  const zeroLagAlignedCount = zeroLagIndicators.filter((ind) => ind.signal === targetSig).length;

  // Volume calculation
  const vols20 = valid.slice(-20).map((b) => Math.max(1, b.volume ?? 10));
  const avgVol = vols20.length > 0 ? vols20.reduce((s, v) => s + v, 0) / vols20.length : 1;
  const activeBar = valid.at(-1);
  const closedBar = valid.length >= 2 ? valid[valid.length - 2] : activeBar;
  const activeVol = Math.max(1, activeBar?.volume ?? 1);
  const volRatio = avgVol > 0 ? activeVol / avgVol : 1;

  // Live 3-Step Entry Checklist (ALL 3 required for 100% CONFIRMED ENTRY)
  const inSniperZone =
    sniperEntry > 0 && Math.abs(spot - sniperEntry) <= safeAtr * 0.65;
  const volConfirmed = volRatio >= 1.2;
  const candleCloseConfirmed = closedBar
    ? tradeSide === 'BUY'
      ? closedBar.close > closedBar.open && closedBar.close >= sniperEntry - safeAtr * 0.2
      : closedBar.close < closedBar.open && closedBar.close <= sniperEntry + safeAtr * 0.2
    : false;

  const checklist: EntryChecklistItem[] = [
    {
      id: 'zone',
      stepNumber: 1,
      labelHi: '① कीमत स्नाइपर ज़ोन पर आई',
      detail: `${sniperEntry.toFixed(prec)} ± ${(safeAtr * 0.65).toFixed(prec)}`,
      passed: inSniperZone,
    },
    {
      id: 'volume',
      stepNumber: 2,
      labelHi: '② वॉल्यूम (1.2x+) बढ़ा',
      detail: `${volRatio.toFixed(2)}x`,
      passed: volConfirmed,
    },
    {
      id: 'close',
      stepNumber: 3,
      labelHi: '③ 15M कैंडल क्लोज़ कन्फर्म',
      detail: candleCloseConfirmed ? 'CONFIRMED' : 'WAITING',
      passed: candleCloseConfirmed,
    },
  ];
  const entryChecklistPassed = checklist.filter((c) => c.passed).length;
  const entryConfirmed = !isWeekendClosed && !newsAlert && entryChecklistPassed === 3;

  // Exact Entry Timing in simple everyday spoken Devanagari Hindi
  let exactTimingHi: string;
  if (isWeekendClosed) {
    exactTimingHi =
      'शनिवार/रविवार को यह बाज़ार बंद है। अभी BTC/USDT, ETH/USDT या SOL/USDT पर लाइव ट्रेड देखें।';
  } else if (newsAlert) {
    exactTimingHi =
      'बड़ी खबर (FOMC/CPI/NFP) आने वाली है — अभी नया ट्रेड बिल्कुल न लें, खबर के बाद ही देखें।';
  } else if (entryConfirmed) {
    exactTimingHi =
      `तीनों शर्तें पूरी हो गईं! 15M कैंडल ${sniperEntry.toFixed(prec)} के ${tradeSide === 'BUY' ? 'ऊपर' : 'नीचे'} बंद हुई और वॉल्यूम भी ${volRatio.toFixed(2)}x है — अब ${tradeSide} ले सकते हैं।`;
  } else if (tradeSide === 'SELL') {
    exactTimingHi =
      `जब 15M कैंडल ${sniperEntry.toFixed(prec)} के नीचे बंद हो और वॉल्यूम बढ़े (1.2x+), तभी SELL दबाएं — अभी इंतज़ार करें।`;
  } else {
    exactTimingHi =
      `जब 15M कैंडल ${sniperEntry.toFixed(prec)} के ऊपर बंद हो और वॉल्यूम बढ़े (1.2x+), तभी BUY दबाएं — अभी इंतज़ार करें।`;
  }

  // Post-Entry AI Bodyguard Exit Alert
  let bodyguardHi: string;
  let bodyguardTone: ApexTone;
  if (isWeekendClosed) {
    bodyguardHi = 'मार्केट बंद है — सोमवार खुलने पर बॉडीगार्ड फिर से चालू होगा।';
    bodyguardTone = 'amber';
  } else if (tradeSide === 'BUY' && (bearDiv || hookDown)) {
    bodyguardHi = 'सावधान: ऊपर जाने की ताकत कम हो रही है — आधा मुनाफ़ा बुक कर SL एंट्री पर ले आएं।';
    bodyguardTone = 'amber';
  } else if (tradeSide === 'SELL' && (bullDiv || hookUp)) {
    bodyguardHi = 'सावधान: गिरने की ताकत कम हो रही है — आधा मुनाफ़ा बुक कर SL एंट्री पर ले आएं।';
    bodyguardTone = 'amber';
  } else if (isChoppy) {
    bodyguardHi = 'चाल धीमी पड़ गई है — स्टॉप-लॉस को कसकर रखें।';
    bodyguardTone = 'slate';
  } else {
    bodyguardHi = 'सब ठीक चल रहा है — तय Target 1 पर 50% प्रॉफिट लेकर SL एंट्री पर ले आएं।';
    bodyguardTone = 'emerald';
  }

  // Inside-Candle Footprint Delta (use real Binance @aggTrade flow when live!)
  const realFlow =
    params.whaleFlow && params.whaleFlow.isRealOrderflow && params.whaleFlow.tradeCount >= 5
      ? params.whaleFlow
      : null;

  let buyersPct = 50;
  if (realFlow) {
    buyersPct = clamp(realFlow.buyersPct, 4, 96);
  } else if (activeBar) {
    const rng = Math.max(1e-8, activeBar.high - activeBar.low);
    const closeLoc = (activeBar.close - activeBar.low) / rng;
    const bodySign = activeBar.close >= activeBar.open ? 1 : -1;
    const bodyRatio = Math.abs(activeBar.close - activeBar.open) / rng;
    buyersPct = Math.round(clamp(closeLoc * 75 + (bodySign > 0 ? 18 : 7) + bodySign * bodyRatio * 8, 8, 92));
  }
  const sellersPct = 100 - buyersPct;
  const netDeltaPct = buyersPct - sellersPct;

  // Large Buyers vs Large Sellers (real @aggTrade count for Crypto; candle volume burst count for FX/Metals/Oil)
  let largeBuyerCount = 0;
  let largeSellerCount = 0;
  let largeBuyersPct = buyersPct;
  let largeSellersPct = sellersPct;
  let largeBuyUsd = 0;
  let largeSellUsd = 0;
  const isRealOrderflow = Boolean(realFlow);

  if (realFlow) {
    largeBuyerCount = realFlow.largeBuyerCount;
    largeSellerCount = realFlow.largeSellerCount;
    largeBuyersPct = realFlow.largeBuyersPct;
    largeSellersPct = realFlow.largeSellersPct;
    largeBuyUsd = realFlow.largeBuyVol;
    largeSellUsd = realFlow.largeSellVol;
  } else {
    const lookback = valid.slice(-16);
    for (const b of lookback) {
      const bv = Math.max(1, b.volume ?? 1);
      if (bv >= avgVol * 1.15) {
        if (b.close >= b.open) largeBuyerCount += 1;
        else largeSellerCount += 1;
      }
    }
    const totBig = largeBuyerCount + largeSellerCount;
    if (totBig > 0) {
      largeBuyersPct = Math.round((largeBuyerCount / totBig) * 100);
      largeSellersPct = 100 - largeBuyersPct;
    }
  }

  // Live Flow Classification: New Entrants vs Short Covering / Long Liquidation
  const barRange = activeBar ? Math.max(1e-8, activeBar.high - activeBar.low) : 1;
  const lowerWickPct = activeBar ? (Math.min(activeBar.open, activeBar.close) - activeBar.low) / barRange : 0;
  const upperWickPct = activeBar ? (activeBar.high - Math.max(activeBar.open, activeBar.close)) / barRange : 0;
  const isUpBar = activeBar ? activeBar.close >= activeBar.open : true;

  let flowType: CandleXrayOutput['flowType'] = 'BALANCED';
  let flowLabelHi = 'बैलेंस (संतुलित चाल)';
  let flowDetailHi = 'खरीदार और बेचने वाले दोनों बराबर ताकत से लड़ रहे हैं।';
  let flowTone: ApexTone = 'slate';

  if (isUpBar && (volRatio >= 1.05 || Boolean(realFlow)) && buyersPct >= 56) {
    flowType = 'NEW_BUYERS';
    flowLabelHi = 'नए Buyers आ रहे हैं';
    flowDetailHi = 'असली नए खरीदार तेज़ी से घुस रहे हैं और कीमत ऊपर खींच रहे हैं।';
    flowTone = 'emerald';
  } else if (!isUpBar && (volRatio >= 1.05 || Boolean(realFlow)) && sellersPct >= 56) {
    flowType = 'NEW_SELLERS';
    flowLabelHi = 'नए Sellers आ रहे हैं';
    flowDetailHi = 'असली नए बिकवाल बाज़ार में उतर रहे हैं और नीचे दबाव बढ़ा रहे हैं।';
    flowTone = 'rose';
  } else if (isUpBar && (lowerWickPct >= 0.35 || rsi14 <= 42)) {
    flowType = 'SHORT_COVERING';
    flowLabelHi = 'पुराने Sellers भाग रहे हैं (Short Covering)';
    flowDetailHi = 'पहले बेचने वाले डरकर सौदा बंद कर रहे हैं, इसलिए अचानक उछाल आया।';
    flowTone = 'amber';
  } else if (!isUpBar && (upperWickPct >= 0.35 || rsi14 >= 58)) {
    flowType = 'LONG_LIQUIDATION';
    flowLabelHi = 'पुराने Buyers भाग रहे हैं (Long Liquidation)';
    flowDetailHi = 'पहले खरीदने वाले मुनाफ़ा निकालकर बाहर जा रहे हैं, इसलिए गिरावट आई।';
    flowTone = 'amber';
  }

  // Clear side-by-side spoken Hindi summary: who is entering vs who is exiting
  const newEntrantsHi =
    flowType === 'NEW_BUYERS'
      ? `नए खरीदार तेज़ी से आ रहे हैं (${buyersPct}% दबाव)`
      : flowType === 'NEW_SELLERS'
        ? `नए बिकवाल तेज़ी से आ रहे हैं (${sellersPct}% दबाव)`
        : buyersPct >= sellersPct
          ? `खरीदार थोड़ा आगे (${buyersPct}%) — बड़ा उछाल बाकी`
          : `बिकवाल थोड़ा आगे (${sellersPct}%) — दबाव हल्का है`;
  const exitingHi =
    flowType === 'SHORT_COVERING'
      ? 'पुराने Sellers डरकर सौदा काट रहे हैं'
      : flowType === 'LONG_LIQUIDATION'
        ? 'पुराने Buyers मुनाफ़ा निकालकर बाहर जा रहे हैं'
        : buyersPct >= 62
          ? 'पुराने Sellers पर दबाव बढ़ रहा है'
          : sellersPct >= 62
            ? 'पुराने Buyers पर दबाव बढ़ रहा है'
            : 'अभी कोई बड़ी घबराहट वाली निकासी नहीं';

  // Whale / Big Order Alert (prefers real @aggTrade block alert for Crypto)
  const hasRealWhale = Boolean(realFlow && realFlow.lastWhaleSide !== 'NONE');
  const whaleAlertActive = hasRealWhale || volRatio >= 1.35;
  const whaleSide: 'BUY' | 'SELL' | 'NONE' = hasRealWhale
    ? realFlow!.lastWhaleSide
    : whaleAlertActive
      ? buyersPct >= 52
        ? 'BUY'
        : 'SELL'
      : 'NONE';
  const fmtUsdK = (usd: number) =>
    usd >= 1_000_000
      ? `$${(usd / 1_000_000).toFixed(2)}M`
      : usd >= 1_000
        ? `$${Math.round(usd / 1_000)}K`
        : `$${Math.round(usd)}`;
  const whaleAlertHi = hasRealWhale
    ? whaleSide === 'BUY'
      ? `अभी बड़ा BUY ऑर्डर आया (${fmtUsdK(realFlow!.lastWhaleUsd)}) — खरीदार हावी हो गए हैं।`
      : `अभी बड़ा SELL ऑर्डर आया (${fmtUsdK(realFlow!.lastWhaleUsd)}) — बिकवाल हावी हो गए हैं।`
    : whaleAlertActive
      ? whaleSide === 'BUY'
        ? `अभी बड़ा BUY ऑर्डर आया है (${volRatio.toFixed(2)}x वॉल्यूम) — खरीदार हावी हो गए हैं।`
        : `अभी बड़ा SELL ऑर्डर आया है (${volRatio.toFixed(2)}x वॉल्यूम) — बिकवाल हावी हो गए हैं।`
      : `सामान्य वॉल्यूम (${volRatio.toFixed(2)}x) — अभी कोई बहुत बड़ा व्हेल ऑर्डर नहीं दिखा।`;

  const volumeProfile = computeVolumeProfile(valid, prec, spot);

  // Live CVD trend & Price-vs-CVD divergence detection (100% consistent with buyersPct / sellersPct)
  const priceTail = valid.slice(-6);
  const priceSlopeUp =
    priceTail.length >= 2 ? priceTail[priceTail.length - 1].close >= priceTail[0].open : isUpBar;
  const fallbackCvdSeries = valid.slice(-16).reduce<number[]>((acc, b) => {
    const prev = acc.length > 0 ? acc[acc.length - 1] : 0;
    const rng = Math.max(1e-8, b.high - b.low);
    const bodySign = b.close >= b.open ? 1 : -1;
    const signedVol = Math.max(1, b.volume ?? 1) * (Math.abs(b.close - b.open) / rng) * bodySign;
    acc.push(Math.round(prev + signedVol));
    return acc;
  }, []);
  const cvdDeltaUsd = realFlow ? realFlow.cvdDeltaUsd : fallbackCvdSeries.at(-1) ?? 0;
  const cvdSeries =
    realFlow && realFlow.cvdSeries.length >= 2 ? realFlow.cvdSeries : fallbackCvdSeries;
  const cvdTrend: 'RISING' | 'FALLING' | 'FLAT' = realFlow
    ? realFlow.cvdTrend
    : cvdSeries.length >= 4
      ? cvdSeries[cvdSeries.length - 1] > cvdSeries[0]
        ? 'RISING'
        : cvdSeries[cvdSeries.length - 1] < cvdSeries[0]
          ? 'FALLING'
          : 'FLAT'
      : 'FLAT';
  let cvdDivergenceState: 'ALIGNED' | 'BULLISH_DIV' | 'BEARISH_DIV' = 'ALIGNED';
  let cvdDivergenceHi =
    cvdTrend === 'RISING'
      ? 'CVD लगातार ऊपर जा रहा है — असली खरीदारी भाव का साथ दे रही है।'
      : cvdTrend === 'FALLING'
        ? 'CVD लगातार नीचे गिर रहा है — असली बिकवाली भाव पर दबाव बना रही है।'
        : 'CVD और भाव दोनों फिलहाल संतुलित चल रहे हैं।';

  if (priceSlopeUp && cvdTrend === 'FALLING') {
    cvdDivergenceState = 'BEARISH_DIV';
    cvdDivergenceHi = 'सावधान: भाव ऊपर जा रहा है पर CVD नीचे गिर रहा है (Diverging from Price) — नकली उछाल का ख़तरा!';
  } else if (!priceSlopeUp && cvdTrend === 'RISING') {
    cvdDivergenceState = 'BULLISH_DIV';
    cvdDivergenceHi = 'बढ़िया संकेत: भाव नीचे है पर CVD ऊपर चढ़ रहा है (Diverging from Price) — नीचे से असली खरीदारी हो रही है!';
  }

  return {
    isWeekendClosed,
    zeroLagIndicators,
    zeroLagAlignedCount,
    checklist,
    entryChecklistPassed,
    entryConfirmed,
    exactTimingHi,
    bodyguardHi,
    bodyguardTone,
    volumeProfile,
    buyersPct,
    sellersPct,
    netDeltaPct,
    flowType,
    flowLabelHi,
    flowDetailHi,
    flowTone,
    whaleAlertActive,
    whaleSide,
    whaleAlertHi,
    largeBuyerCount,
    largeSellerCount,
    largeBuyersPct,
    largeSellersPct,
    largeBuyUsd,
    largeSellUsd,
    isRealOrderflow,
    cvdDeltaUsd,
    cvdTrend,
    cvdSeries,
    cvdDivergenceState,
    cvdDivergenceHi,
    recentWhales: realFlow?.recentWhales ?? [],
    newEntrantsHi,
    exitingHi,
    volRatio,
    rsi14,
    stochRsiK,
  };
}
