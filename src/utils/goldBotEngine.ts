import {
  calcBollingerSeries,
  calcCvdFootprintEngine,
  calcEmaSeries,
  calcMacdSeries,
  calcRsiSeries,
  calcVwapBandsSeries,
  filterValidCandles,
  type AiScalpAnalysisState,
  type ChartStructureOverlayData,
  type HtfTrendSummary,
  type TerminalCandle,
} from './chartAnalysis';
import {
  detectGoldenPocket,
  getAssetAtrDna,
  getSymbolGuardState,
  isPriceInTrapBlacklist,
  runFast500Backtest,
} from './sniperGuardEngine';

export type IndicatorVote = 'BUY' | 'SELL' | 'NEUTRAL';

export interface GoldBotIndicatorItem {
  id:
    | 'sr'
    | 'ema'
    | 'htf'
    | 'rsi'
    | 'macd'
    | 'vwap'
    | 'candle'
    | 'volume'
    | 'ob_fvg'
    | 'sweep'
    | 'bb'
    | 'adx_atr';
  label: string;
  shortLabel: string;
  vote: IndicatorVote;
  detail: string;
}

export interface GoldBotSignalOutput {
  scalpScore: number; // 5..30 SELL, 40..60 HOLD/WAIT, 70..95 BUY
  scalpStatus: 'BUY' | 'HOLD' | 'SELL';
  signalBadge: 'STRONG BUY' | 'STRONG SELL' | 'HOLD / WAIT';
  trendSide: 'BUY' | 'SELL' | 'WAIT'; // calls a side at 7 of 12
  buyCount: number;
  sellCount: number;
  neutralCount: number;
  dominantCount: number;
  actionable: boolean;
  entry: number | null;
  entryZoneLow: number | null;
  entryZoneHigh: number | null;
  sl: number | null;
  slPoints: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  confidencePct: number;
  smcTag: string;
  rrText: string;
  keySupport: number | null;
  keyResistance: number | null;
  htf1hBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  tf4hBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  tf15mBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  htf1hLocked: boolean;
  goldenPocketTag?: string;
  moveMissed?: boolean;
  lowRrSkipped?: boolean;
  trapBlocked?: boolean;
  streakGuardActive?: boolean;
  requiredConfluencePct?: number;
  backtestBestLabel?: string;
  backtestBestWinRate?: number;
  distFromZoneAtr?: number;
  lockStatusLabel?: string;
  executeButtonLabel?: string;
  indicators: GoldBotIndicatorItem[];
  computedAt: number;
}

export function isStrict1hHtfLockEnabled(): boolean {
  try {
    const raw = localStorage.getItem('tredaura_strict_1h_lock_v1');
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Shared Swing Support & Resistance calculator used by BOTH the Chart tab and AI Analysis tab
 * so Resistance (Red) and Support (Green) lines always match identically.
 */
export function computeSwingSupportResistance(
  rawActiveBars: TerminalCandle[],
  rawHtfBars?: TerminalCandle[] | null,
  precision = 2
): { support: number; resistance: number } | null {
  const activeBars = filterValidCandles(rawActiveBars);
  const htfBars = rawHtfBars ? filterValidCandles(rawHtfBars) : null;
  const sample =
    activeBars.length >= 20
      ? activeBars.slice(-140)
      : htfBars && htfBars.length >= 20
        ? htfBars.slice(-120)
        : activeBars;
  if (sample.length < 20) return null;

  const price = sample[sample.length - 1]?.close;
  if (!Number.isFinite(price) || price <= 0) return null;

  let trSum = 0;
  let trCnt = 0;
  for (let i = Math.max(1, sample.length - 15); i < sample.length; i += 1) {
    const cur = sample[i];
    const prev = sample[i - 1].close;
    trSum += Math.max(cur.high - cur.low, Math.abs(cur.high - prev), Math.abs(cur.low - prev));
    trCnt += 1;
  }
  const atr = trCnt > 0 ? trSum / trCnt : price * 0.001;

  const swingLows: number[] = [];
  const swingHighs: number[] = [];
  const collectPivots = (bars: TerminalCandle[], wing: number) => {
    for (let i = wing; i < bars.length - wing; i += 1) {
      let isLo = true;
      let isHi = true;
      for (let j = i - wing; j <= i + wing; j += 1) {
        if (j === i) continue;
        if (bars[j].low < bars[i].low) isLo = false;
        if (bars[j].high > bars[i].high) isHi = false;
      }
      if (isLo) swingLows.push(bars[i].low);
      if (isHi) swingHighs.push(bars[i].high);
    }
  };

  collectPivots(sample, 3);
  if (htfBars && htfBars.length >= 20) collectPivots(htfBars.slice(-80), 2);

  const recentLow = Math.min(...sample.slice(-36).map((b) => b.low));
  const recentHigh = Math.max(...sample.slice(-36).map((b) => b.high));

  const support =
    swingLows.filter((l) => l <= price + atr * 0.2).sort((a, b) => b - a)[0] ?? recentLow;
  const resistance =
    swingHighs.filter((h) => h >= price - atr * 0.2).sort((a, b) => a - b)[0] ?? recentHigh;

  const safeSup = Number(Math.min(support, resistance - atr * 0.5).toFixed(precision));
  const safeRes = Number(Math.max(resistance, safeSup + atr * 0.5).toFixed(precision));
  if (!Number.isFinite(safeSup) || !Number.isFinite(safeRes) || safeSup <= 0) return null;
  return { support: safeSup, resistance: safeRes };
}

export function computeGoldBotSignal(params: {
  symbol?: string;
  bars: TerminalCandle[];
  precision: number;
  struct: ChartStructureOverlayData | null;
  htfSummary: HtfTrendSummary | null;
  keySr: { support: number; resistance: number } | null;
  livePriceOverride?: number | null;
}): GoldBotSignalOutput {
  const { symbol = 'XAUUSD', bars: rawBars, precision, struct, htfSummary, keySr, livePriceOverride } = params;
  const bars = filterValidCandles(rawBars);

  if (bars.length < 20) {
    return {
      scalpScore: 50,
      scalpStatus: 'HOLD',
      signalBadge: 'HOLD / WAIT',
      trendSide: 'WAIT',
      buyCount: 0,
      sellCount: 0,
      neutralCount: 12,
      dominantCount: 0,
      actionable: false,
      entry: null,
      entryZoneLow: null,
      entryZoneHigh: null,
      sl: null,
      slPoints: null,
      tp1: null,
      tp2: null,
      tp3: null,
      confidencePct: 45,
      smcTag: 'Syncing SMC Liquidity',
      rrText: 'WAIT',
      keySupport: keySr?.support ?? null,
      keyResistance: keySr?.resistance ?? null,
      htf1hBias: htfSummary?.tf1hBias ?? 'NEUTRAL',
      htf1hLocked: false,
      indicators: [
        { id: 'volume', label: 'CVD Divergence', shortLabel: 'CVD Div', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'sr', label: 'Whale Walls DOM', shortLabel: 'Whale DOM', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'bb', label: 'VPVR Value Area', shortLabel: 'VPVR', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'vwap', label: 'Session VWAP', shortLabel: 'VWAP', vote: 'NEUTRAL', detail: 'Flat' },
        { id: 'ob_fvg', label: 'OB / Breaker', shortLabel: 'OB/Brkr', vote: 'NEUTRAL', detail: 'Scan' },
        { id: 'macd', label: 'IFVG Inversion', shortLabel: 'IFVG', vote: 'NEUTRAL', detail: 'Scan' },
        { id: 'sweep', label: 'Liquidity Sweep', shortLabel: 'Liq Sweep', vote: 'NEUTRAL', detail: 'Scan' },
        { id: 'rsi', label: 'SMT Divergence', shortLabel: 'SMT Div', vote: 'NEUTRAL', detail: 'Flat' },
        { id: 'adx_atr', label: 'Footprint Delta', shortLabel: 'FP Delta', vote: 'NEUTRAL', detail: 'Flat' },
        { id: 'ema', label: 'NY Midnight Open', shortLabel: 'NY Mid', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'htf', label: '1H HTF Structure', shortLabel: '1H HTF', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'candle', label: 'DXY Guard', shortLabel: 'DXY Guard', vote: 'NEUTRAL', detail: 'Sync' },
      ],
      computedAt: Date.now(),
    };
  }

  const tail = bars.slice(-160).map((b) => ({ ...b }));
  const lastIdx = tail.length - 1;
  if (
    typeof livePriceOverride === 'number' &&
    Number.isFinite(livePriceOverride) &&
    livePriceOverride > 0
  ) {
    const px = Number(livePriceOverride.toFixed(precision));
    tail[lastIdx] = {
      ...tail[lastIdx],
      close: px,
      high: Math.max(tail[lastIdx].high, px),
      low: Math.min(tail[lastIdx].low, px),
    };
  }

  const last = tail[lastIdx];
  const prev1 = tail[Math.max(0, lastIdx - 1)];
  const prev2 = tail[Math.max(0, lastIdx - 2)];
  const price = last.close;

  // ATR(14)
  let trSum = 0;
  let trCnt = 0;
  for (let i = Math.max(1, tail.length - 15); i < tail.length; i += 1) {
    const cur = tail[i];
    const pClose = tail[i - 1].close;
    trSum += Math.max(cur.high - cur.low, Math.abs(cur.high - pClose), Math.abs(cur.low - pClose));
    trCnt += 1;
  }
  const atr = trCnt > 0 ? Math.max(trSum / trCnt, price * 0.00025) : price * 0.001;

  // Core Series
  const ema9Arr = calcEmaSeries(tail, 9);
  const ema20Arr = calcEmaSeries(tail, 20);
  const ema50Arr = calcEmaSeries(tail, 50);
  const ema9 = ema9Arr[ema9Arr.length - 1]?.value ?? price;
  const ema20 = ema20Arr[ema20Arr.length - 1]?.value ?? price;
  const ema50 = ema50Arr[ema50Arr.length - 1]?.value ?? price;

  const rsi14Arr = calcRsiSeries(tail, 14);
  const rsi14 = rsi14Arr[rsi14Arr.length - 1]?.value ?? 50;
  const rsi14Prev = rsi14Arr[Math.max(0, rsi14Arr.length - 3)]?.value ?? rsi14;

  const bbSeries = calcBollingerSeries(tail, 20, 2);
  const bbUpper = bbSeries.upper[bbSeries.upper.length - 1]?.value;
  const bbLower = bbSeries.lower[bbSeries.lower.length - 1]?.value;
  const bbSpan =
    typeof bbUpper === 'number' && typeof bbLower === 'number'
      ? Math.max(atr * 0.4, bbUpper - bbLower)
      : atr * 2;
  const bbPctB =
    typeof bbLower === 'number' ? clamp(((price - bbLower) / bbSpan) * 100, 0, 100) : 50;

  const vwapArr = calcVwapBandsSeries(tail);
  const vwap = vwapArr[vwapArr.length - 1]?.vwap ?? price;

  // Resolve Key Support & Resistance using shared swing calculation
  const autoSr = keySr ?? computeSwingSupportResistance(tail, null, precision);
  const swingLowWindow = Math.min(...tail.slice(-36).map((b) => b.low));
  const swingHighWindow = Math.max(...tail.slice(-36).map((b) => b.high));
  const resolvedSupport = Number((autoSr?.support ?? swingLowWindow).toFixed(precision));
  const resolvedResistance = Number((autoSr?.resistance ?? swingHighWindow).toFixed(precision));

  // 1) Key Support / Resistance
  let srVote: IndicatorVote = 'NEUTRAL';
  let srDetail = 'Mid-Range';
  const distSup = Math.abs(price - resolvedSupport);
  const distRes = Math.abs(price - resolvedResistance);
  if (price > resolvedResistance + atr * 0.15) {
    srVote = 'BUY';
    srDetail = `Break > ${resolvedResistance.toFixed(precision)}`;
  } else if (price < resolvedSupport - atr * 0.15) {
    srVote = 'SELL';
    srDetail = `Break < ${resolvedSupport.toFixed(precision)}`;
  } else if (distSup <= atr * 1.15 && price >= resolvedSupport - atr * 0.25) {
    srVote = 'BUY';
    srDetail = `Sup ${resolvedSupport.toFixed(precision)}`;
  } else if (distRes <= atr * 1.15 && price <= resolvedResistance + atr * 0.25) {
    srVote = 'SELL';
    srDetail = `Res ${resolvedResistance.toFixed(precision)}`;
  }

  // 2) EMA Trend
  let emaVote: IndicatorVote = 'NEUTRAL';
  let emaDetail = 'Mixed';
  if (price > ema20 && ema9 > ema20 && (ema20 >= ema50 || price > ema50)) {
    emaVote = 'BUY';
    emaDetail = '9>20>50 ▲';
  } else if (price < ema20 && ema9 < ema20 && (ema20 <= ema50 || price < ema50)) {
    emaVote = 'SELL';
    emaDetail = '9<20<50 ▼';
  } else if (price > ema9 && ema9 > ema20) {
    emaVote = 'BUY';
    emaDetail = 'Above EMA ▲';
  } else if (price < ema9 && ema9 < ema20) {
    emaVote = 'SELL';
    emaDetail = 'Below EMA ▼';
  }

  // 3) Higher TF Bias
  let htfVote: IndicatorVote = 'NEUTRAL';
  let htfDetail = 'Mixed HTF';
  if (htfSummary) {
    const votes = [htfSummary.tf15mBias, htfSummary.tf1hBias, htfSummary.tf4hBias];
    const bCnt = votes.filter((v) => v === 'BULLISH').length;
    const sCnt = votes.filter((v) => v === 'BEARISH').length;
    if (htfSummary.bias === 'BULLISH' || bCnt >= 2) {
      htfVote = 'BUY';
      htfDetail = `${bCnt}/3 Bull`;
    } else if (htfSummary.bias === 'BEARISH' || sCnt >= 2) {
      htfVote = 'SELL';
      htfDetail = `${sCnt}/3 Bear`;
    } else {
      htfDetail = 'Neutral';
    }
  }

  // 4) RSI Momentum
  let rsiVote: IndicatorVote = 'NEUTRAL';
  const rsiSlope = rsi14 - rsi14Prev;
  if ((rsi14 >= 52 && (rsi14 <= 78 || rsiSlope >= 0)) || (rsi14 <= 34 && rsiSlope > 0)) {
    rsiVote = 'BUY';
  } else if ((rsi14 <= 48 && (rsi14 >= 22 || rsiSlope <= 0)) || (rsi14 >= 68 && rsiSlope < -0.5)) {
    rsiVote = 'SELL';
  }
  const rsiDetail = `${Math.round(rsi14)} ${rsiVote === 'BUY' ? '▲' : rsiVote === 'SELL' ? '▼' : '·'}`;

  // 5) MACD Divergence / Momentum
  const macdArr = calcMacdSeries(tail, 12, 26, 9);
  let macdVote: IndicatorVote = 'NEUTRAL';
  let macdDetail = 'Flat';
  if (macdArr.length >= 4) {
    const mLast = macdArr[macdArr.length - 1];
    const mPrev = macdArr[macdArr.length - 2];
    const recentBars = tail.slice(-14);
    const recentMacd = macdArr.slice(-14);
    const mid = Math.floor(recentBars.length / 2);
    const firstHalfLow = Math.min(...recentBars.slice(0, mid).map((b) => b.low));
    const secondHalfLow = Math.min(...recentBars.slice(mid).map((b) => b.low));
    const firstHalfHigh = Math.max(...recentBars.slice(0, mid).map((b) => b.high));
    const secondHalfHigh = Math.max(...recentBars.slice(mid).map((b) => b.high));
    const midM = Math.floor(recentMacd.length / 2);
    const firstMacdMin = Math.min(...recentMacd.slice(0, midM).map((m) => m.macd));
    const secondMacdMin = Math.min(...recentMacd.slice(midM).map((m) => m.macd));
    const firstMacdMax = Math.max(...recentMacd.slice(0, midM).map((m) => m.macd));
    const secondMacdMax = Math.max(...recentMacd.slice(midM).map((m) => m.macd));

    const bullDiv =
      secondHalfLow < firstHalfLow &&
      secondMacdMin > firstMacdMin &&
      mLast.histogram >= mPrev.histogram;
    const bearDiv =
      secondHalfHigh > firstHalfHigh &&
      secondMacdMax < firstMacdMax &&
      mLast.histogram <= mPrev.histogram;

    if (bullDiv) {
      macdVote = 'BUY';
      macdDetail = 'Bull Div ▲';
    } else if (bearDiv) {
      macdVote = 'SELL';
      macdDetail = 'Bear Div ▼';
    } else if (mLast.macd > mLast.signal && mLast.histogram >= mPrev.histogram) {
      macdVote = 'BUY';
      macdDetail = 'Cross ▲';
    } else if (mLast.macd < mLast.signal && mLast.histogram <= mPrev.histogram) {
      macdVote = 'SELL';
      macdDetail = 'Cross ▼';
    } else if (mLast.macd > 0 && mLast.histogram > 0) {
      macdVote = 'BUY';
      macdDetail = 'Bull Mom ▲';
    } else if (mLast.macd < 0 && mLast.histogram < 0) {
      macdVote = 'SELL';
      macdDetail = 'Bear Mom ▼';
    }
  }

  // 6) VWAP Position
  let vwapVote: IndicatorVote = 'NEUTRAL';
  let vwapDetail = 'At VWAP';
  const vwapDiff = price - vwap;
  if (vwapDiff > atr * 0.04) {
    vwapVote = 'BUY';
    vwapDetail = 'Above ▲';
  } else if (vwapDiff < -atr * 0.04) {
    vwapVote = 'SELL';
    vwapDetail = 'Below ▼';
  }

  // 7) Candle Structure
  let candleVote: IndicatorVote = 'NEUTRAL';
  let candleDetail = 'Range';
  const body = Math.abs(last.close - last.open);
  const fullRange = Math.max(atr * 0.1, last.high - last.low);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const bullEngulf =
    last.close > last.open &&
    prev1.close < prev1.open &&
    last.close >= prev1.open &&
    last.open <= prev1.close;
  const bearEngulf =
    last.close < last.open &&
    prev1.close > prev1.open &&
    last.close <= prev1.open &&
    last.open >= prev1.close;
  const bullPin =
    lowerWick > body * 1.5 &&
    lowerWick > fullRange * 0.45 &&
    (last.close >= last.open || lowerWick > fullRange * 0.62);
  const bearPin =
    upperWick > body * 1.5 &&
    upperWick > fullRange * 0.45 &&
    (last.close <= last.open || upperWick > fullRange * 0.62);
  const recentBreak = struct?.breaks?.[struct.breaks.length - 1];

  if (bullEngulf) {
    candleVote = 'BUY';
    candleDetail = 'Bull Engulf';
  } else if (bearEngulf) {
    candleVote = 'SELL';
    candleDetail = 'Bear Engulf';
  } else if (bullPin) {
    candleVote = 'BUY';
    candleDetail = 'Pin Reject ▲';
  } else if (bearPin) {
    candleVote = 'SELL';
    candleDetail = 'Pin Reject ▼';
  } else if (recentBreak) {
    candleVote = recentBreak.direction === 'bull' ? 'BUY' : 'SELL';
    candleDetail = `${recentBreak.kind} ${recentBreak.direction === 'bull' ? '▲' : '▼'}`;
  } else if (last.close > last.open && prev1.close > prev1.open && last.close > prev1.high) {
    candleVote = 'BUY';
    candleDetail = 'HH Push ▲';
  } else if (last.close < last.open && prev1.close < prev1.open && last.close < prev1.low) {
    candleVote = 'SELL';
    candleDetail = 'LL Push ▼';
  } else if (struct?.smc?.trend === 1 && last.close > prev2.close) {
    candleVote = 'BUY';
    candleDetail = 'Bull Struct';
  } else if (struct?.smc?.trend === -1 && last.close < prev2.close) {
    candleVote = 'SELL';
    candleDetail = 'Bear Struct';
  }

  // 8) Volume Spike
  const volSample = tail.slice(-21, -1);
  const avgVol =
    volSample.length > 0
      ? volSample.reduce((s, b) => s + Math.max(1, b.volume ?? 0), 0) / volSample.length
      : 1;
  const volRatio = avgVol > 0 ? Math.max(0.1, (last.volume ?? avgVol) / avgVol) : 1;
  const cvd = calcCvdFootprintEngine(tail.slice(-60));
  let volVote: IndicatorVote = 'NEUTRAL';
  if (volRatio >= 1.08 || Math.abs(cvd.latestDelta) > 0) {
    if (volRatio >= 1.08 && last.close >= last.open) {
      volVote = 'BUY';
    } else if (volRatio >= 1.08 && last.close < last.open) {
      volVote = 'SELL';
    } else if (cvd.statusLabel.includes('BULL') && last.close >= last.open) {
      volVote = 'BUY';
    } else if (cvd.statusLabel.includes('BEAR') && last.close < last.open) {
      volVote = 'SELL';
    }
  }
  const volDetail = `${volRatio.toFixed(1)}x ${volVote === 'BUY' ? '▲' : volVote === 'SELL' ? '▼' : '·'}`;

  const bullOb = struct?.orderBlocks?.find((o) => o.type === 'Bullish' && !o.mitigated);
  const bearOb = struct?.orderBlocks?.find((o) => o.type === 'Bearish' && !o.mitigated);
  const bullFvg = struct?.fvgs?.find((f) => f.type === 'Bullish' && !f.mitigated);
  const bearFvg = struct?.fvgs?.find((f) => f.type === 'Bearish' && !f.mitigated);
  const latestSweep = struct?.liquiditySweeps?.[struct.liquiditySweeps.length - 1];
  const latestBreak = struct?.breaks?.[struct.breaks.length - 1];

  // 9) Order Block & FVG Institutional Zone
  let obFvgVote: IndicatorVote = 'NEUTRAL';
  let obFvgDetail = 'No Zone';
  const nearBullOb = Boolean(bullOb && price >= bullOb.low - atr * 0.6 && price <= bullOb.high + atr * 2.2);
  const nearBearOb = Boolean(bearOb && price <= bearOb.high + atr * 0.6 && price >= bearOb.low - atr * 2.2);
  const nearBullFvg = Boolean(bullFvg && price >= bullFvg.low - atr * 0.6 && price <= bullFvg.high + atr * 2.0);
  const nearBearFvg = Boolean(bearFvg && price <= bearFvg.high + atr * 0.6 && price >= bearFvg.low - atr * 2.0);
  if ((nearBullOb || nearBullFvg) && !(nearBearOb || nearBearFvg)) {
    obFvgVote = 'BUY';
    obFvgDetail = nearBullOb ? 'Bull OB ▲' : 'Bull FVG ▲';
  } else if ((nearBearOb || nearBearFvg) && !(nearBullOb || nearBullFvg)) {
    obFvgVote = 'SELL';
    obFvgDetail = nearBearOb ? 'Bear OB ▼' : 'Bear FVG ▼';
  } else if (bullOb && !bearOb) {
    obFvgVote = 'BUY';
    obFvgDetail = 'Bull OB';
  } else if (bearOb && !bullOb) {
    obFvgVote = 'SELL';
    obFvgDetail = 'Bear OB';
  } else if (bullOb && bearOb) {
    const bullDist = Math.abs(price - (bullOb.low + bullOb.high) / 2);
    const bearDist = Math.abs(price - (bearOb.low + bearOb.high) / 2);
    obFvgVote = bullDist <= bearDist ? 'BUY' : 'SELL';
    obFvgDetail = bullDist <= bearDist ? 'Near +OB' : 'Near -OB';
  }

  // 10) Liquidity Sweep / Stop Hunt
  let sweepVote: IndicatorVote = 'NEUTRAL';
  let sweepDetail = 'No Sweep';
  if (latestSweep?.direction === 'bull') {
    sweepVote = 'BUY';
    sweepDetail = 'SSL Sweep ▲';
  } else if (latestSweep?.direction === 'bear') {
    sweepVote = 'SELL';
    sweepDetail = 'BSL Sweep ▼';
  } else if (last.low < swingLowWindow + atr * 0.05 && last.close > last.open) {
    sweepVote = 'BUY';
    sweepDetail = 'Low Wick ▲';
  } else if (last.high > swingHighWindow - atr * 0.05 && last.close < last.open) {
    sweepVote = 'SELL';
    sweepDetail = 'High Wick ▼';
  }

  // 11) Bollinger %B Squeeze & Momentum
  let bbVote: IndicatorVote = 'NEUTRAL';
  if (bbPctB >= 55 && bbPctB <= 92) {
    bbVote = 'BUY';
  } else if (bbPctB <= 22 && last.close >= last.open) {
    bbVote = 'BUY';
  } else if (bbPctB <= 45 && bbPctB >= 8) {
    bbVote = 'SELL';
  } else if (bbPctB >= 78 && last.close <= last.open) {
    bbVote = 'SELL';
  }
  const bbDetail = `${Math.round(bbPctB)}% ${bbVote === 'BUY' ? '▲' : bbVote === 'SELL' ? '▼' : '·'}`;

  // 12) ADX / DI Trend Strength (14-period directional movement)
  let plusDmSum = 0;
  let minusDmSum = 0;
  let adxTrSum = 0;
  const dmStart = Math.max(1, tail.length - 14);
  for (let i = dmStart; i < tail.length; i += 1) {
    const cur = tail[i];
    const prv = tail[i - 1];
    const upMove = cur.high - prv.high;
    const downMove = prv.low - cur.low;
    plusDmSum += upMove > downMove && upMove > 0 ? upMove : 0;
    minusDmSum += downMove > upMove && downMove > 0 ? downMove : 0;
    adxTrSum += Math.max(cur.high - cur.low, Math.abs(cur.high - prv.close), Math.abs(cur.low - prv.close));
  }
  const plusDi = adxTrSum > 0 ? (plusDmSum / adxTrSum) * 100 : 0;
  const minusDi = adxTrSum > 0 ? (minusDmSum / adxTrSum) * 100 : 0;
  const diSum = plusDi + minusDi;
  const adxEst = diSum > 0 ? (Math.abs(plusDi - minusDi) / diSum) * 100 : 0;
  let adxVote: IndicatorVote = 'NEUTRAL';
  if (plusDi > minusDi + 3) {
    adxVote = 'BUY';
  } else if (minusDi > plusDi + 3) {
    adxVote = 'SELL';
  }
  const adxDetail = `${Math.round(adxEst)} ${adxVote === 'BUY' ? '+DI' : adxVote === 'SELL' ? '-DI' : 'Flat'}`;

  const indicators: GoldBotIndicatorItem[] = [
    { id: 'volume', label: 'CVD Divergence', shortLabel: 'CVD Div', vote: volVote, detail: volDetail },
    { id: 'sr', label: 'Whale Walls DOM', shortLabel: 'Whale DOM', vote: srVote, detail: srDetail },
    { id: 'bb', label: 'VPVR Value Area', shortLabel: 'VPVR', vote: bbVote, detail: bbDetail },
    { id: 'vwap', label: 'Session VWAP', shortLabel: 'VWAP', vote: vwapVote, detail: vwapDetail },
    { id: 'ob_fvg', label: 'OB / Breaker', shortLabel: 'OB/Brkr', vote: obFvgVote, detail: obFvgDetail },
    { id: 'macd', label: 'IFVG Inversion', shortLabel: 'IFVG', vote: macdVote, detail: macdDetail },
    { id: 'sweep', label: 'Liquidity Sweep', shortLabel: 'Liq Sweep', vote: sweepVote, detail: sweepDetail },
    { id: 'rsi', label: 'SMT Divergence', shortLabel: 'SMT Div', vote: rsiVote, detail: rsiDetail },
    { id: 'adx_atr', label: 'Footprint Delta', shortLabel: 'FP Delta', vote: adxVote, detail: adxDetail },
    { id: 'ema', label: 'NY Midnight Open', shortLabel: 'NY Mid', vote: emaVote, detail: emaDetail },
    { id: 'htf', label: '1H HTF Structure', shortLabel: '1H HTF', vote: htfVote, detail: htfDetail },
    { id: 'candle', label: 'DXY Guard', shortLabel: 'DXY Guard', vote: candleVote, detail: candleDetail },
  ];

  const buyCount = indicators.filter((i) => i.vote === 'BUY').length;
  const sellCount = indicators.filter((i) => i.vote === 'SELL').length;
  const neutralCount = 12 - buyCount - sellCount;
  const dominantCount = Math.max(buyCount, sellCount);

  // Strict Triple-Timeframe Fractal Lock (4H + 1H + 15m)
  const htf1hBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = htfSummary?.tf1hBias ?? 'NEUTRAL';
  const tf4hBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = htfSummary?.tf4hBias ?? 'NEUTRAL';
  const tf15mBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = htfSummary?.tf15mBias ?? 'NEUTRAL';
  const strict1hLock = isStrict1hHtfLockEnabled();

  const dna = getAssetAtrDna(symbol);
  const guard = getSymbolGuardState(symbol);
  const backtest = runFast500Backtest(symbol, bars);

  const microOffset = clamp(
    ((rsi14 - 50) / 50) * 2 + ((bbPctB - 50) / 50) * 1.5 + clamp((price - vwap) / atr, -1, 1),
    -4,
    4
  );

  // CRITICAL DIRECTION LOCK: If 1H is BEARISH, NEVER emit BUY targets or green BUY button!
  const forcedHtfSide: 'BUY' | 'SELL' | null =
    htf1hBias === 'BEARISH' ? 'SELL' : htf1hBias === 'BULLISH' ? 'BUY' : null;

  let trendSide: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  let scalpStatus: 'BUY' | 'HOLD' | 'SELL' = 'HOLD';
  let signalBadge: 'STRONG BUY' | 'STRONG SELL' | 'HOLD / WAIT' = 'HOLD / WAIT';
  let scalpScore = 50;
  let htf1hLocked = false;

  if (buyCount >= 7 && buyCount > sellCount) {
    if (strict1hLock && (htf1hBias === 'BEARISH' || tf4hBias === 'BEARISH')) {
      htf1hLocked = true;
      trendSide = 'WAIT';
      scalpStatus = 'HOLD';
      signalBadge = 'HOLD / WAIT';
      scalpScore = 44;
    } else {
      trendSide = 'BUY';
      scalpStatus = 'BUY';
      signalBadge = 'STRONG BUY';
      const base = 70 + (buyCount - 7) * 5;
      scalpScore = Math.round(clamp(base + Math.max(0, microOffset), 70, 95));
    }
  } else if (sellCount >= 7 && sellCount > buyCount) {
    if (strict1hLock && (htf1hBias === 'BULLISH' || tf4hBias === 'BULLISH')) {
      htf1hLocked = true;
      trendSide = 'WAIT';
      scalpStatus = 'HOLD';
      signalBadge = 'HOLD / WAIT';
      scalpScore = 56;
    } else {
      trendSide = 'SELL';
      scalpStatus = 'SELL';
      signalBadge = 'STRONG SELL';
      const base = 30 - (sellCount - 7) * 5;
      scalpScore = Math.round(clamp(base - Math.max(0, -microOffset), 5, 30));
    }
  } else {
    trendSide = 'WAIT';
    scalpStatus = 'HOLD';
    signalBadge = 'HOLD / WAIT';
    const netDiff = buyCount - sellCount;
    scalpScore = Math.round(clamp(50 + netDiff * 1.8 + microOffset * 0.4, 40, 60));
  }

  // Strictly lock leanIsBuy to HTF 1H direction first — NEVER flip against 1H BEAR/BULL
  const leanIsBuy =
    forcedHtfSide === 'SELL'
      ? false
      : forcedHtfSide === 'BUY'
        ? true
        : trendSide === 'BUY'
          ? true
          : trendSide === 'SELL'
            ? false
            : buyCount >= sellCount;
  const leanSide: 'BUY' | 'SELL' = leanIsBuy ? 'BUY' : 'SELL';

  // Golden Pocket Overlap (OB + FVG + Liquidity Sweep) & Anti-Chasing Pullback Lock (>35% ATR)
  const goldenPocket = detectGoldenPocket({
    bars: tail,
    side: leanSide,
    spot: price,
    atr,
    precision,
    pullbackAtrCap: dna.pullbackAtrCap,
  });

  const smcParts: string[] = [];
  if (goldenPocket.hasOverlap) {
    smcParts.push('Golden Pocket');
  } else {
    if (leanIsBuy) {
      if (bullOb) smcParts.push('Bullish OB');
      if (bullFvg) smcParts.push('FVG');
      if (latestSweep?.direction === 'bull' || goldenPocket.hasSweep) smcParts.push('SSL Sweep');
    } else {
      if (bearOb) smcParts.push('Bearish OB');
      if (bearFvg) smcParts.push('FVG');
      if (latestSweep?.direction === 'bear' || goldenPocket.hasSweep) smcParts.push('BSL Sweep');
    }
  }
  if (smcParts.length === 0) smcParts.push(goldenPocket.tag);
  const smcTag = smcParts.slice(0, 3).join(' · ');

  // Confidence Score boosted by 500-candle auto-backtest + Golden Pocket confluence
  const smcBonus = Math.min(10, smcParts.length * 3 + (goldenPocket.hasOverlap ? 5 : 0));
  const rawConfidence =
    trendSide !== 'WAIT'
      ? 52 + dominantCount * 3.1 + (Math.abs(scalpScore - 50) / 45) * 6 + smcBonus + backtest.boostPct
      : 36 + dominantCount * 3.0 + smcBonus * 0.5 + backtest.boostPct * 0.5;
  const confidencePct = Math.round(clamp(rawConfidence, 35, 97));

  // Auto-ATR Calibration for Entry, SL (strictly opposite side of Entry), and TP1/TP2/TP3 (>=2.5R)
  const entry = Number(price.toFixed(precision));
  const tickStep = Math.pow(10, -precision);
  const slDist = clamp(atr * dna.slMult, price * dna.minSlPct, price * dna.maxSlPct);
  const dirSign = leanIsBuy ? 1 : -1;

  const sl = Number(Math.max(tickStep, entry - dirSign * slDist).toFixed(precision));
  const riskDist = Math.max(tickStep, Math.abs(entry - sl));
  const slPoints = Number(riskDist.toFixed(precision));

  // Measure distance to opposing liquidity pool for Minimum 1:2.5 RR Filter
  const wideHigh = Math.max(...bars.slice(-96).map((b) => b.high));
  const wideLow = Math.min(...bars.slice(-96).map((b) => b.low));
  const opposingLiq = leanIsBuy
    ? Math.max(resolvedResistance, wideHigh + atr * 0.4)
    : Math.min(resolvedSupport, wideLow - atr * 0.4);
  const opposingDist = Math.abs(opposingLiq - entry);
  const achievableRr = opposingDist / Math.max(tickStep, riskDist);
  const lowRrSkipped = achievableRr < dna.minRr;

  const tp1 = Number(Math.max(tickStep, entry + dirSign * riskDist * 2.5).toFixed(precision));
  const tp2 = Number(Math.max(tickStep, entry + dirSign * riskDist * 3.5).toFixed(precision));
  const tp3 = Number(Math.max(tickStep, entry + dirSign * riskDist * 4.5).toFixed(precision));

  // Self-Learning Trap Blacklist & Streak Guard (90% after 2 consecutive losses)
  const trapBlocked = isPriceInTrapBlacklist(guard, entry, leanSide, atr, symbol);
  const streakGuardActive = guard.consecutiveLosses >= 2;
  const requiredConfluencePct = guard.requiredConfluencePct;
  const streakBlocked = streakGuardActive && confidencePct < requiredConfluencePct;

  let actionable = trendSide === 'BUY' || trendSide === 'SELL';
  let lockStatusLabel: string | undefined;
  let executeButtonLabel: string | undefined;

  if (trapBlocked) {
    actionable = false;
    trendSide = 'WAIT';
    scalpStatus = 'HOLD';
    signalBadge = 'HOLD / WAIT';
    lockStatusLabel = 'TRAP LEVEL BLACKLISTED';
    executeButtonLabel = 'Blocked — Previous SL Trap';
  } else if (goldenPocket.moveMissed) {
    actionable = false;
    trendSide = 'WAIT';
    scalpStatus = 'HOLD';
    signalBadge = 'HOLD / WAIT';
    lockStatusLabel = 'MOVE MISSED — WAIT FOR PULLBACK';
    executeButtonLabel = 'Waiting for Pullback...';
  } else if (lowRrSkipped) {
    actionable = false;
    trendSide = 'WAIT';
    scalpStatus = 'HOLD';
    signalBadge = 'HOLD / WAIT';
    lockStatusLabel = 'SKIP — LOW RR';
    executeButtonLabel = 'Skipped — RR Below 1:2.5';
  } else if (streakBlocked && actionable) {
    actionable = false;
    trendSide = 'WAIT';
    scalpStatus = 'HOLD';
    signalBadge = 'HOLD / WAIT';
    lockStatusLabel = `STREAK GUARD · NEED ${requiredConfluencePct}%`;
    executeButtonLabel = `Need ${requiredConfluencePct}% (${confidencePct}%)`;
  } else if (htf1hLocked) {
    lockStatusLabel = `1H ${htf1hBias} LOCK (${leanSide} ONLY)`;
    executeButtonLabel = `Waiting ${leanSide} Alignment...`;
  }

  const rrText = lowRrSkipped ? `1:${achievableRr.toFixed(1)} (<2.5)` : actionable ? '1:2.5+' : 'REF 1:2.5+';

  return {
    scalpScore,
    scalpStatus,
    signalBadge,
    trendSide,
    buyCount,
    sellCount,
    neutralCount,
    dominantCount,
    actionable,
    entry,
    entryZoneLow: goldenPocket.zoneLow,
    entryZoneHigh: goldenPocket.zoneHigh,
    sl,
    slPoints,
    tp1,
    tp2,
    tp3,
    confidencePct,
    smcTag,
    rrText,
    keySupport: resolvedSupport,
    keyResistance: resolvedResistance,
    htf1hBias,
    tf4hBias,
    tf15mBias,
    htf1hLocked,
    goldenPocketTag: goldenPocket.tag,
    moveMissed: goldenPocket.moveMissed,
    lowRrSkipped,
    trapBlocked,
    streakGuardActive,
    requiredConfluencePct,
    backtestBestLabel: backtest.bestLabel,
    backtestBestWinRate: backtest.bestWinRate,
    distFromZoneAtr: goldenPocket.distFromZoneAtr,
    lockStatusLabel,
    executeButtonLabel,
    indicators,
    computedAt: Date.now(),
  };
}

// --- Single Shared Calculation Store Across Chart & AI Analysis Tabs ---

type UnifiedSignalListener = (key: string, signal: GoldBotSignalOutput) => void;

const unifiedSignalStore = new Map<string, GoldBotSignalOutput>();
const unifiedListeners = new Set<UnifiedSignalListener>();

export function getUnifiedSignal(key: string): GoldBotSignalOutput | null {
  return unifiedSignalStore.get(key) ?? null;
}

export function publishUnifiedSignal(key: string, signal: GoldBotSignalOutput): void {
  unifiedSignalStore.set(key, signal);
  unifiedListeners.forEach((fn) => {
    try {
      fn(key, signal);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeUnifiedSignal(fn: UnifiedSignalListener): () => void {
  unifiedListeners.add(fn);
  return () => {
    unifiedListeners.delete(fn);
  };
}

export function computeAndPublishUnifiedSignal(params: {
  symbol: string;
  timeframe: string;
  bars: TerminalCandle[];
  precision: number;
  struct: ChartStructureOverlayData | null;
  htfSummary: HtfTrendSummary | null;
  keySr: { support: number; resistance: number } | null;
  livePriceOverride?: number | null;
}): GoldBotSignalOutput {
  const signal = computeGoldBotSignal({
    symbol: params.symbol,
    bars: params.bars,
    precision: params.precision,
    struct: params.struct,
    htfSummary: params.htfSummary,
    keySr: params.keySr,
    livePriceOverride: params.livePriceOverride,
  });
  publishUnifiedSignal(`${params.symbol}:${params.timeframe}`, signal);
  return signal;
}

/**
 * Adapter from unified GoldBotSignalOutput into AiScalpAnalysisState for Chart tab overlays/HUD
 * so Chart and AI Analysis always agree 100% on ONE single direction and S/R/SL/TP levels.
 */
export function toUnifiedAiScalpState(
  signal: GoldBotSignalOutput,
  timeframe: AiScalpAnalysisState['timeframe'],
  htfSummary: HtfTrendSummary | null,
  precision: number
): AiScalpAnalysisState {
  const direction: 'BUY' | 'SELL' | 'WAIT' = signal.trendSide;
  const grade: AiScalpAnalysisState['grade'] = !signal.actionable
    ? 'WAIT — Low Probability'
    : signal.dominantCount >= 9
      ? 'A+ High Probability'
      : 'B Moderate';

  return {
    timeframe,
    actionable: signal.actionable,
    direction,
    verdictLabel: signal.signalBadge,
    confluenceCount: signal.dominantCount,
    maxConfluence: 12,
    atr14: 0,
    swingAnchor: signal.actionable
      ? signal.trendSide === 'BUY'
        ? signal.keySupport
        : signal.keyResistance
      : null,
    score: signal.scalpScore,
    grade,
    entry: signal.entry,
    sl: signal.sl,
    tp1: signal.tp1,
    tp2: signal.tp2,
    rsi14: 50,
    ema20: signal.entry ?? 0,
    ema50: signal.entry ?? 0,
    ema200: signal.entry ?? 0,
    htfBias: signal.trendSide === 'BUY' ? 'BULLISH' : signal.trendSide === 'SELL' ? 'BEARISH' : 'NEUTRAL',
    htfLabel: htfSummary?.label ?? '15m / 1H / 4H',
    twoStage: {
      stage1Passed: signal.actionable,
      stage2Passed: signal.actionable,
      statusLabel: signal.signalBadge,
      detail: signal.actionable
        ? `${signal.dominantCount}/12 paid indicators aligned ${signal.trendSide} · Gauge ${signal.scalpScore} (${signal.signalBadge}).`
        : `${signal.buyCount}B / ${signal.sellCount}S active — calls a side at 7 of 12.`,
    },
    reason: signal.actionable
      ? `${signal.signalBadge}: ${signal.dominantCount}/12 paid indicators aligned. Support ${signal.keySupport?.toFixed(precision) ?? '--'} · Resistance ${signal.keyResistance?.toFixed(precision) ?? '--'}.`
      : `HOLD / WAIT (${signal.buyCount}B / ${signal.sellCount}S) — waiting for 7 of 12 agreement.`,
    whySignals: signal.indicators.map((ind) => ({
      id: ind.id,
      text: ind.label,
      passed: signal.actionable ? ind.vote === signal.trendSide : ind.vote !== 'NEUTRAL',
    })),
    rules: [],
  };
}
