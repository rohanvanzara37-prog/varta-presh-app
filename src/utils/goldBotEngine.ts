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

export type IndicatorVote = 'BUY' | 'SELL' | 'NEUTRAL';

export interface GoldBotIndicatorItem {
  id: 'sr' | 'ema' | 'htf' | 'rsi' | 'macd' | 'vwap' | 'candle' | 'volume';
  label: string;
  shortLabel: string;
  vote: IndicatorVote;
  detail: string;
}

export interface GoldBotSignalOutput {
  scalpScore: number; // 5..30 SELL, 40..60 HOLD/WAIT, 70..95 BUY
  scalpStatus: 'BUY' | 'HOLD' | 'SELL';
  signalBadge: 'STRONG BUY' | 'STRONG SELL' | 'HOLD / WAIT';
  trendSide: 'BUY' | 'SELL' | 'WAIT'; // calls a side at 5 of 8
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
  indicators: GoldBotIndicatorItem[];
  computedAt: number;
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
  bars: TerminalCandle[];
  precision: number;
  struct: ChartStructureOverlayData | null;
  htfSummary: HtfTrendSummary | null;
  keySr: { support: number; resistance: number } | null;
  livePriceOverride?: number | null;
}): GoldBotSignalOutput {
  const { bars: rawBars, precision, struct, htfSummary, keySr, livePriceOverride } = params;
  const bars = filterValidCandles(rawBars);

  if (bars.length < 20) {
    return {
      scalpScore: 50,
      scalpStatus: 'HOLD',
      signalBadge: 'HOLD / WAIT',
      trendSide: 'WAIT',
      buyCount: 0,
      sellCount: 0,
      neutralCount: 8,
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
      indicators: [
        { id: 'sr', label: 'Key S/R', shortLabel: 'Key S/R', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'ema', label: 'EMA Trend', shortLabel: 'EMA', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'htf', label: 'Higher TF Bias', shortLabel: 'HTF Bias', vote: 'NEUTRAL', detail: 'Sync' },
        { id: 'rsi', label: 'RSI Momentum', shortLabel: 'RSI', vote: 'NEUTRAL', detail: '50' },
        { id: 'macd', label: 'MACD Divergence', shortLabel: 'MACD', vote: 'NEUTRAL', detail: 'Flat' },
        { id: 'vwap', label: 'VWAP Position', shortLabel: 'VWAP', vote: 'NEUTRAL', detail: 'Flat' },
        { id: 'candle', label: 'Candle Structure', shortLabel: 'Candle', vote: 'NEUTRAL', detail: 'Wait' },
        { id: 'volume', label: 'Volume Spike', shortLabel: 'Volume', vote: 'NEUTRAL', detail: '1.0x' },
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

  const indicators: GoldBotIndicatorItem[] = [
    { id: 'sr', label: 'Key S/R', shortLabel: 'Key S/R', vote: srVote, detail: srDetail },
    { id: 'ema', label: 'EMA Trend', shortLabel: 'EMA', vote: emaVote, detail: emaDetail },
    { id: 'htf', label: 'Higher TF Bias', shortLabel: 'HTF Bias', vote: htfVote, detail: htfDetail },
    { id: 'rsi', label: 'RSI Momentum', shortLabel: 'RSI', vote: rsiVote, detail: rsiDetail },
    { id: 'macd', label: 'MACD Divergence', shortLabel: 'MACD', vote: macdVote, detail: macdDetail },
    { id: 'vwap', label: 'VWAP Position', shortLabel: 'VWAP', vote: vwapVote, detail: vwapDetail },
    { id: 'candle', label: 'Candle Structure', shortLabel: 'Candle', vote: candleVote, detail: candleDetail },
    { id: 'volume', label: 'Volume Spike', shortLabel: 'Volume', vote: volVote, detail: volDetail },
  ];

  const buyCount = indicators.filter((i) => i.vote === 'BUY').length;
  const sellCount = indicators.filter((i) => i.vote === 'SELL').length;
  const neutralCount = 8 - buyCount - sellCount;
  const dominantCount = Math.max(buyCount, sellCount);

  // Strict Unified Synchronization ("calls a side at 5 of 8")
  // - 5+ of 8 Bullish -> BUY (Gauge 70..95, Badge STRONG BUY)
  // - 5+ of 8 Bearish -> SELL (Gauge 5..30, Badge STRONG SELL)
  // - < 5 of 8 -> WAIT (Gauge 40..60, Badge HOLD / WAIT, EXECUTE ENTRY locked)
  const microOffset = clamp(
    ((rsi14 - 50) / 50) * 2 + ((bbPctB - 50) / 50) * 1.5 + clamp((price - vwap) / atr, -1, 1),
    -4,
    4
  );

  let trendSide: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  let scalpStatus: 'BUY' | 'HOLD' | 'SELL' = 'HOLD';
  let signalBadge: 'STRONG BUY' | 'STRONG SELL' | 'HOLD / WAIT' = 'HOLD / WAIT';
  let scalpScore = 50;

  if (buyCount >= 5 && buyCount > sellCount) {
    trendSide = 'BUY';
    scalpStatus = 'BUY';
    signalBadge = 'STRONG BUY';
    const base = 70 + (buyCount - 5) * 7; // 5->70, 6->77, 7->84, 8->91
    scalpScore = Math.round(clamp(base + Math.max(0, microOffset), 70, 95));
  } else if (sellCount >= 5 && sellCount > buyCount) {
    trendSide = 'SELL';
    scalpStatus = 'SELL';
    signalBadge = 'STRONG SELL';
    const base = 30 - (sellCount - 5) * 7; // 5->30, 6->23, 7->16, 8->9
    scalpScore = Math.round(clamp(base - Math.max(0, -microOffset), 5, 30));
  } else {
    trendSide = 'WAIT';
    scalpStatus = 'HOLD';
    signalBadge = 'HOLD / WAIT';
    const netDiff = buyCount - sellCount;
    scalpScore = Math.round(clamp(50 + netDiff * 2.5 + microOffset * 0.5, 40, 60));
  }

  const actionable = trendSide === 'BUY' || trendSide === 'SELL';

  let entry: number | null = null;
  let entryZoneLow: number | null = null;
  let entryZoneHigh: number | null = null;
  let sl: number | null = null;
  let slPoints: number | null = null;
  let tp1: number | null = null;
  let tp2: number | null = null;
  let tp3: number | null = null;
  let rrText = 'WAIT';

  const bullOb = struct?.orderBlocks?.find((o) => o.type === 'Bullish' && !o.mitigated);
  const bearOb = struct?.orderBlocks?.find((o) => o.type === 'Bearish' && !o.mitigated);
  const bullFvg = struct?.fvgs?.find((f) => f.type === 'Bullish' && !f.mitigated);
  const bearFvg = struct?.fvgs?.find((f) => f.type === 'Bearish' && !f.mitigated);
  const latestSweep = struct?.liquiditySweeps?.[struct.liquiditySweeps.length - 1];
  const latestBreak = struct?.breaks?.[struct.breaks.length - 1];

  const smcParts: string[] = [];
  if (trendSide === 'BUY') {
    if (bullOb) smcParts.push('Bullish OB');
    if (bullFvg) smcParts.push('FVG');
    if (latestSweep?.side === 'bull') smcParts.push('SSL Sweep');
    if (latestBreak?.direction === 'bull') smcParts.push(latestBreak.kind);
  } else if (trendSide === 'SELL') {
    if (bearOb) smcParts.push('Bearish OB');
    if (bearFvg) smcParts.push('FVG');
    if (latestSweep?.side === 'bear') smcParts.push('BSL Sweep');
    if (latestBreak?.direction === 'bear') smcParts.push(latestBreak.kind);
  } else {
    if (bullOb || bearOb) smcParts.push('Order Block');
    if (bullFvg || bearFvg) smcParts.push('FVG');
    if (latestSweep) smcParts.push('Liquidity Sweep');
  }
  const smcTag = smcParts.length > 0 ? smcParts.slice(0, 3).join(' · ') : 'Price Action Range';

  // Confidence Score (0-100) calibrated by indicator alignment, gauge extremity & SMC confluence
  const smcBonus = Math.min(8, smcParts.length * 3);
  const rawConfidence = actionable
    ? 52 + dominantCount * 4.5 + (Math.abs(scalpScore - 50) / 45) * 6 + smcBonus
    : 36 + dominantCount * 4.5 + smcBonus * 0.5;
  const confidencePct = Math.round(clamp(rawConfidence, 35, 96));

  if (actionable) {
    const isBuy = trendSide === 'BUY';
    entry = Number(price.toFixed(precision));
    const tickStep = Math.pow(10, -precision);
    const localLow = Math.min(...tail.slice(-14).map((b) => b.low));
    const localHigh = Math.max(...tail.slice(-14).map((b) => b.high));
    const slBuffer = Math.max(atr * 0.25, tickStep * 2);
    const minRisk = Math.max(price * 0.0005, atr * 0.7);
    const maxRisk = Math.max(price * 0.025, atr * 3.8);

    const matchingOb = isBuy ? bullOb : bearOb;
    const matchingFvg = isBuy ? bullFvg : bearFvg;
    const zoneCenter =
      matchingOb && Math.abs((matchingOb.high + matchingOb.low) / 2 - entry) <= atr * 2.2
        ? (matchingOb.high + matchingOb.low) / 2
        : matchingFvg && Math.abs((matchingFvg.high + matchingFvg.low) / 2 - entry) <= atr * 2.0
          ? (matchingFvg.high + matchingFvg.low) / 2
          : entry;
    const zoneHalf = Math.max(tickStep * 2, Math.min(atr * 0.35, Math.abs(entry - zoneCenter) + atr * 0.18));
    entryZoneLow = Number(Math.max(1e-4, Math.min(entry, zoneCenter) - zoneHalf * 0.55).toFixed(precision));
    entryZoneHigh = Number((Math.max(entry, zoneCenter) + zoneHalf * 0.55).toFixed(precision));

    let slRaw: number;
    if (isBuy) {
      const obAnchor = matchingOb && matchingOb.low < entry ? matchingOb.low : resolvedSupport;
      const structAnchor = Math.min(resolvedSupport, localLow, obAnchor);
      const candidate = structAnchor < entry ? structAnchor - slBuffer : entry - minRisk;
      slRaw = Math.min(entry - minRisk, Math.max(entry - maxRisk, candidate));
    } else {
      const obAnchor = matchingOb && matchingOb.high > entry ? matchingOb.high : resolvedResistance;
      const structAnchor = Math.max(resolvedResistance, localHigh, obAnchor);
      const candidate = structAnchor > entry ? structAnchor + slBuffer : entry + minRisk;
      slRaw = Math.max(entry + minRisk, Math.min(entry + maxRisk, candidate));
    }
    sl = Number(Math.max(1e-4, slRaw).toFixed(precision));
    const riskDist = Math.max(tickStep, Math.abs(entry - sl));
    slPoints = Number(riskDist.toFixed(precision));
    tp1 = Number((isBuy ? entry + riskDist * 1.5 : Math.max(1e-4, entry - riskDist * 1.5)).toFixed(precision));
    tp2 = Number((isBuy ? entry + riskDist * 3.0 : Math.max(1e-4, entry - riskDist * 3.0)).toFixed(precision));
    tp3 = Number((isBuy ? entry + riskDist * 4.5 : Math.max(1e-4, entry - riskDist * 4.5)).toFixed(precision));
    rrText = '1:4.5';
  }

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
    entryZoneLow,
    entryZoneHigh,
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
    : signal.dominantCount >= 7
      ? 'A+ High Probability'
      : 'B Moderate';

  return {
    timeframe,
    actionable: signal.actionable,
    direction,
    verdictLabel: signal.signalBadge,
    confluenceCount: signal.dominantCount,
    maxConfluence: 8,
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
        ? `${signal.dominantCount}/8 indicators aligned ${signal.trendSide} · Gauge ${signal.scalpScore} (${signal.signalBadge}).`
        : `${signal.buyCount}B / ${signal.sellCount}S active — calls a side at 5 of 8.`,
    },
    reason: signal.actionable
      ? `${signal.signalBadge}: ${signal.dominantCount}/8 indicators aligned. Support ${signal.keySupport?.toFixed(precision) ?? '--'} · Resistance ${signal.keyResistance?.toFixed(precision) ?? '--'}.`
      : `HOLD / WAIT (${signal.buyCount}B / ${signal.sellCount}S) — waiting for 5 of 8 agreement.`,
    whySignals: signal.indicators.map((ind) => ({
      id: ind.id,
      text: ind.label,
      passed: signal.actionable ? ind.vote === signal.trendSide : ind.vote !== 'NEUTRAL',
    })),
    rules: [],
  };
}
