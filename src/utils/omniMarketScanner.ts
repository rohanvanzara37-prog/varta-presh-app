import { DEMO_SYMBOL_SPECS } from './demoAccount';
import type { QuantCandle } from './apexQuantEngine';
import { calcAtr14, evalTfStructureBias, type TfBias } from './sniperGuardEngine';
import type { SmcSymbol } from '../components/ProSmcTerminal';

import { isWeekendForSymbol } from './marketHours';

export const OMNI_SCAN_SYMBOLS: SmcSymbol[] = [
  'XAUUSD',
  'BTCUSDT',
  'XAGUSD',
  'USOIL',
  'EURUSD',
  'GBPUSD',
  'ETHUSDT',
  'SOLUSDT',
];

export interface OmniMarketDataset {
  symbol: SmcSymbol;
  candles15m: QuantCandle[];
  candles1h: QuantCandle[];
  liveSpot?: number | null;
}

export interface OmniScoredSetup {
  symbol: SmcSymbol;
  label: string;
  precision: number;
  side: 'BUY' | 'SELL';
  htf1hBias: TfBias;
  dxyAligned: boolean;
  orderflowAligned: boolean;
  trapAligned: boolean;
  isTopPick: boolean;
  rawScore: number;
  displayConfluencePct: number;
  exactEntry: number;
  maxTarget: number;
  targetPts: number;
  exitSl: number;
  spot: number;
  hindiInstruction: string;
}

export interface OmniScannerResult {
  hasData: boolean;
  dxySpot: number | null;
  dxyDirection: 'UP' | 'DOWN' | 'FLAT';
  dxyChangePct: number;
  scannedCount: number;
  isWeekendCryptoMode: boolean;
  topPick: OmniScoredSetup | null;
  bestCandidate: OmniScoredSetup | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function computeEmaValues(closes: number[], period: number): number[] {
  if (closes.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(closes.length);
  out[0] = closes[0];
  for (let i = 1; i < closes.length; i += 1) {
    out[i] = closes[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function computeRsi14(closes: number[]): number {
  if (closes.length < 15) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - 14; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / 14;
  const avgLoss = losses / 14;
  if (avgLoss <= 1e-10) return 90;
  return clamp(100 - 100 / (1 + avgGain / avgLoss), 5, 95);
}

function computeVwap(bars: QuantCandle[]): number {
  let pv = 0;
  let vv = 0;
  for (const c of bars) {
    const v = Math.max(1, c.volume ?? 10);
    const tp = (c.high + c.low + c.close) / 3;
    pv += tp * v;
    vv += v;
  }
  return vv > 0 ? pv / vv : bars[bars.length - 1]?.close ?? 0;
}

function evaluateSymbolSetup(
  ds: OmniMarketDataset,
  dxyDirection: 'UP' | 'DOWN' | 'FLAT'
): OmniScoredSetup | null {
  const valid15 = ds.candles15m.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.close > 0 &&
      c.high >= c.low
  );
  if (valid15.length < 25) return null;

  const spec = DEMO_SYMBOL_SPECS[ds.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const prec = spec.precision;
  const label = spec.shortLabel;
  const tail = valid15.slice(-64);
  const closes = tail.map((c) => c.close);
  const last = tail[tail.length - 1];
  const spot =
    typeof ds.liveSpot === 'number' && Number.isFinite(ds.liveSpot) && ds.liveSpot > 0
      ? ds.liveSpot
      : last.close;

  const htf1hBias: TfBias =
    ds.candles1h.length >= 22 ? evalTfStructureBias(ds.candles1h) : evalTfStructureBias(valid15);

  const ema21Arr = computeEmaValues(closes, 21);
  const ema21 = ema21Arr[ema21Arr.length - 1];
  const vwap = computeVwap(tail.slice(-36));
  const atr = calcAtr14(tail);
  const rsi14 = computeRsi14(closes);

  // Orderflow close-location volume delta over last 20 bars
  let buyVol = 0;
  let sellVol = 0;
  for (const c of tail.slice(-20)) {
    const rng = Math.max(1e-8, c.high - c.low);
    const vol = Math.max(1, c.volume ?? 10);
    const bShare = clamp((c.close - c.low) / rng, 0.1, 0.9);
    buyVol += vol * bShare;
    sellVol += vol * (1 - bShare);
  }
  const buyPct = (buyVol / Math.max(1, buyVol + sellVol)) * 100;

  // Direction strictly follows 1H HTF when defined, else live EMA21/Orderflow
  const side: 'BUY' | 'SELL' =
    htf1hBias === 'BULLISH'
      ? 'BUY'
      : htf1hBias === 'BEARISH'
        ? 'SELL'
        : buyPct >= 50
          ? 'BUY'
          : 'SELL';

  // DXY inverse correlation check
  const inverseUsd =
    ds.symbol === 'XAUUSD' ||
    ds.symbol === 'XAGUSD' ||
    ds.symbol === 'BTCUSDT' ||
    ds.symbol === 'EURUSD';
  const dxyAligned = inverseUsd
    ? side === 'BUY'
      ? dxyDirection === 'DOWN'
      : dxyDirection === 'UP'
    : dxyDirection === 'FLAT' ||
      (side === 'BUY' && dxyDirection === 'DOWN') ||
      (side === 'SELL' && dxyDirection === 'UP');

  // Orderflow alignment
  const orderflowAligned = side === 'BUY' ? buyPct >= 52 : buyPct <= 48;

  // Adversarial trap & wick rejection alignment in last 3 bars
  const recent3 = tail.slice(-3);
  const hasLowerReject = recent3.some((b) => {
    const rng = Math.max(1e-8, b.high - b.low);
    return (Math.min(b.open, b.close) - b.low) / rng >= 0.34;
  });
  const hasUpperReject = recent3.some((b) => {
    const rng = Math.max(1e-8, b.high - b.low);
    return (b.high - Math.max(b.open, b.close)) / rng >= 0.34;
  });
  const trapAligned =
    side === 'BUY'
      ? hasLowerReject || rsi14 <= 46
      : hasUpperReject || rsi14 >= 54;

  // Exact Entry: EMA21 / VWAP pullback zone
  const anchorBlend = (ema21 * 0.58 + vwap * 0.42);
  const entryRaw =
    Math.abs(spot - anchorBlend) <= atr * 1.4
      ? anchorBlend
      : side === 'BUY'
        ? spot - atr * 0.28
        : spot + atr * 0.28;
  const exactEntry = roundTo(Math.max(1e-4, entryRaw), prec);

  // Exit / SL: exact swing invalidation buffered by 0.35x ATR
  const recentSwings = tail.slice(-16);
  const swHigh = Math.max(...recentSwings.map((c) => c.high));
  const swLow = Math.min(...recentSwings.map((c) => c.low));
  const rawSlDist =
    side === 'BUY'
      ? clamp(exactEntry - (swLow - atr * 0.35), atr * 0.9, atr * 2.0)
      : clamp(swHigh + atr * 0.35 - exactEntry, atr * 0.9, atr * 2.0);
  const exitSl = roundTo(
    Math.max(1e-4, side === 'BUY' ? exactEntry - rawSlDist : exactEntry + rawSlDist),
    prec
  );

  // Major liquidity target (60-bar swing extreme + 0.25x ATR sweep, min 2.4R)
  const majorHigh = Math.max(...tail.map((c) => c.high));
  const majorLow = Math.min(...tail.map((c) => c.low));
  const risk = Math.max(Math.pow(10, -prec), Math.abs(exactEntry - exitSl));
  const liqTargetRaw =
    side === 'BUY'
      ? Math.max(majorHigh + atr * 0.25, exactEntry + risk * 2.4)
      : Math.min(Math.max(1e-4, majorLow - atr * 0.25), exactEntry - risk * 2.4);
  const maxTarget = roundTo(Math.max(1e-4, liqTargetRaw), prec);
  const targetPts = roundTo(Math.abs(maxTarget - exactEntry), prec);

  // Pullback proximity score
  const distAtr = Math.abs(spot - exactEntry) / Math.max(1e-8, atr);
  const proximityScore = clamp(1 - distAtr / 2.2, 0, 1);

  // Real weighted confluence score
  const rawScore = Math.round(
    (htf1hBias !== 'NEUTRAL' ? 32 : 12) +
      (dxyAligned ? 20 : 4) +
      (orderflowAligned ? 22 : 6) +
      (trapAligned ? 16 : 4) +
      proximityScore * 10
  );

  // Full 4-way institutional alignment unlocks TOP PICK (92%–96%)
  const allAligned =
    htf1hBias !== 'NEUTRAL' && dxyAligned && orderflowAligned && trapAligned;
  const displayConfluencePct = allAligned
    ? clamp(92 + Math.round(proximityScore * 4), 92, 96)
    : clamp(rawScore, 35, 89);

  const entryStr = exactEntry.toFixed(prec);
  const exitStr = exitSl.toFixed(prec);
  const hindiInstruction = allAligned
    ? side === 'BUY'
      ? `प्रवेश: ${entryStr} वापसी पर | निकास: ${exitStr} के नीचे 15 मिनट बंद होने पर तुरंत बाहर निकलें।`
      : `प्रवेश: ${entryStr} वापसी पर | निकास: ${exitStr} के ऊपर 15 मिनट बंद होने पर तुरंत बाहर निकलें।`
    : `1 घंटे की संरचना, डॉलर सूचकांक और प्रवाह के मिलान की प्रतीक्षा है — ${label} सबसे नज़दीक है।`;

  return {
    symbol: ds.symbol,
    label,
    precision: prec,
    side,
    htf1hBias,
    dxyAligned,
    orderflowAligned,
    trapAligned,
    isTopPick: allAligned,
    rawScore,
    displayConfluencePct,
    exactEntry,
    maxTarget,
    targetPts,
    exitSl,
    spot: roundTo(spot, prec),
    hindiInstruction,
  };
}

/**
 * 24/7 Omni-Market & DXY Precision Entry/Exit Scanner.
 * Scores all 6 live markets simultaneously with real OHLCV, EMA21, VWAP, RSI14, ATR14, and DXY correlation.
 */
export function runOmniMarketScanner(params: {
  datasets: OmniMarketDataset[];
  dxySpot: number | null;
}): OmniScannerResult {
  const eurDs = params.datasets.find((d) => d.symbol === 'EURUSD');
  let dxyChangePct = 0;
  let dxyDirection: 'UP' | 'DOWN' | 'FLAT' = 'FLAT';

  if (eurDs && eurDs.candles15m.length >= 16) {
    const first = eurDs.candles15m[eurDs.candles15m.length - 16].close;
    const last = eurDs.candles15m[eurDs.candles15m.length - 1].close;
    if (first > 0 && last > 0) {
      const eurChg = ((last - first) / first) * 100;
      dxyChangePct = Number((-eurChg).toFixed(2));
      if (dxyChangePct >= 0.03) dxyDirection = 'UP';
      else if (dxyChangePct <= -0.03) dxyDirection = 'DOWN';
    }
  }

  const scored: OmniScoredSetup[] = [];
  for (const ds of params.datasets) {
    const res = evaluateSymbolSetup(ds, dxyDirection);
    if (res) scored.push(res);
  }

  const isWeekendCryptoMode = isWeekendForSymbol('XAUUSD');

  if (scored.length === 0) {
    return {
      hasData: false,
      dxySpot: params.dxySpot,
      dxyDirection,
      dxyChangePct,
      scannedCount: 0,
      isWeekendCryptoMode,
      topPick: null,
      bestCandidate: null,
    };
  }

  // Weekend Smart Switch: focus live scanning on 24/7 Crypto pairs when Forex/Metals are closed
  const activePool = isWeekendCryptoMode
    ? scored.filter((s) => !isWeekendForSymbol(s.symbol))
    : scored;
  const effectivePool = activePool.length > 0 ? activePool : scored;

  const aligned = effectivePool
    .filter((s) => s.isTopPick)
    .sort((a, b) => b.displayConfluencePct - a.displayConfluencePct || b.rawScore - a.rawScore);

  const byRaw = [...effectivePool].sort((a, b) => b.rawScore - a.rawScore);

  return {
    hasData: true,
    dxySpot: params.dxySpot,
    dxyDirection,
    dxyChangePct,
    scannedCount: effectivePool.length,
    isWeekendCryptoMode,
    topPick: aligned[0] ?? null,
    bestCandidate: aligned[0] ?? byRaw[0] ?? null,
  };
}
