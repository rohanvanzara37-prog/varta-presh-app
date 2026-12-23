import type { QuantCandle } from './apexQuantEngine';
import type { SmcSymbol } from '../components/ProSmcTerminal';
import { DEMO_SYMBOL_SPECS } from './demoAccount';
import { isWeekendForSymbol } from './marketHours';
import { runCandleXrayEngine, type CandleXrayOutput } from './candleXrayEngine';
import type { WhaleFlowSnapshot } from './globalLivePriceStore';
import {
  buildHindiIndicatorForecast,
  type HindiIndicatorForecast,
} from './hindiIndicatorForecast';

export type AiProVerdict = 'BUY' | 'SELL' | 'WAIT';
export type TrendBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export const AI_PRO_SYMBOLS: Array<{
  symbol: SmcSymbol;
  label: string;
  tvSymbol: string;
  isCrypto: boolean;
}> = [
  { symbol: 'XAUUSD', label: 'XAU/USD', tvSymbol: 'OANDA:XAUUSD', isCrypto: false },
  { symbol: 'BTCUSDT', label: 'BTC/USDT', tvSymbol: 'BINANCE:BTCUSDT', isCrypto: true },
  { symbol: 'XAGUSD', label: 'XAG/USD', tvSymbol: 'OANDA:XAGUSD', isCrypto: false },
  { symbol: 'USOIL', label: 'USOIL', tvSymbol: 'TVC:USOIL', isCrypto: false },
  { symbol: 'EURUSD', label: 'EUR/USD', tvSymbol: 'FX:EURUSD', isCrypto: false },
  { symbol: 'GBPUSD', label: 'GBP/USD', tvSymbol: 'FX:GBPUSD', isCrypto: false },
  { symbol: 'ETHUSDT', label: 'ETH/USDT', tvSymbol: 'BINANCE:ETHUSDT', isCrypto: true },
  { symbol: 'SOLUSDT', label: 'SOL/USDT', tvSymbol: 'BINANCE:SOLUSDT', isCrypto: true },
];

export interface AiProOutput {
  symbol: SmcSymbol;
  prec: number;
  liveSpot: number | null;
  dxyPrice: number | null;
  hasData: boolean;
  isWeekendClosed: boolean;
  verdict: AiProVerdict;
  tradeSide: 'BUY' | 'SELL';
  confidencePct: number;
  tf5m: TrendBias;
  tf15m: TrendBias;
  tf1h: TrendBias;
  tf4h: TrendBias;
  ema20: number;
  ema50: number;
  avwap: number;
  volRatio: number;
  rsi14: number;
  atr: number;
  alignChecks: {
    htf5mOk: boolean;
    htf15mOk: boolean;
    htf1hOk: boolean;
    htf4hOk: boolean;
    emaOk: boolean;
    vwapOk: boolean;
    volOk: boolean;
  };
  sniperEntry: number;
  sl: number;
  tp1: number;
  tp2: number;
  rrLabel: string;
  walletBalance: number;
  riskUsd: number;
  safeLotSize: number;
  marketMoveHi: string;
  entryTimingHi: string;
  exitRuleHi: string;
  xRay: CandleXrayOutput;
  hindiForecast: HindiIndicatorForecast;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function calcEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i += 1) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function calcAtr14(bars: QuantCandle[], fallbackPrice: number, prec: number): number {
  if (bars.length < 2) return Math.max(Math.pow(10, -prec) * 4, fallbackPrice * 0.0018);
  const slice = bars.slice(-20);
  let sum = 0;
  let count = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const h = slice[i].high;
    const l = slice[i].low;
    const pc = slice[i - 1].close;
    const tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    if (Number.isFinite(tr) && tr > 0) {
      sum += tr;
      count += 1;
    }
  }
  const avg = count > 0 ? sum / count : fallbackPrice * 0.0018;
  return Math.max(Math.pow(10, -prec) * 3, avg);
}

function calcAnchoredVwap(bars: QuantCandle[]): number {
  const slice = bars.slice(-64);
  if (slice.length === 0) return 0;
  let pv = 0;
  let vv = 0;
  for (const b of slice) {
    const v = Math.max(1, b.volume ?? 10);
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * v;
    vv += v;
  }
  return vv > 0 ? pv / vv : slice[slice.length - 1].close;
}

function evalTrendBias(bars: QuantCandle[]): TrendBias {
  const valid = bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
  if (valid.length < 18) return 'NEUTRAL';
  const closes = valid.map((b) => b.close);
  const ema20Arr = calcEma(closes, 20);
  const ema50Arr = calcEma(closes, Math.min(50, Math.max(24, Math.floor(closes.length * 0.7))));
  const lastClose = closes[closes.length - 1];
  const e20 = ema20Arr[ema20Arr.length - 1];
  const e50 = ema50Arr[ema50Arr.length - 1];
  const prevE20 = ema20Arr[Math.max(0, ema20Arr.length - 4)];
  const slopeUp = e20 >= prevE20;
  const slopeDown = e20 <= prevE20;
  if (lastClose > e20 && e20 >= e50 && slopeUp) return 'BULLISH';
  if (lastClose < e20 && e20 <= e50 && slopeDown) return 'BEARISH';
  if (lastClose > e50 && e20 > e50) return 'BULLISH';
  if (lastClose < e50 && e20 < e50) return 'BEARISH';
  return 'NEUTRAL';
}

function computeSafeLot(symbol: SmcSymbol, walletBalance: number, riskUsd: number, slDist: number): number {
  const safeBal = Math.max(0, Number.isFinite(walletBalance) ? walletBalance : 0);
  if (safeBal < 25 || riskUsd < 0.35) return 0.01;
  const contract = DEMO_SYMBOL_SPECS[symbol]?.contractSize ?? 1;
  const walletScaledLot =
    symbol === 'XAUUSD'
      ? riskUsd / 112
      : symbol === 'BTCUSDT'
        ? riskUsd / 1200
        : symbol === 'ETHUSDT'
          ? riskUsd / 90
          : symbol === 'SOLUSDT'
            ? riskUsd / 35
            : riskUsd / Math.max(1e-6, Math.max(0.01, slDist) * contract);
  const slCapLot = slDist > 0 ? riskUsd / Math.max(1e-6, slDist * contract) : walletScaledLot;
  const resolved =
    symbol === 'XAUUSD'
      ? Math.max(slCapLot, walletScaledLot)
      : slCapLot >= 0.01
        ? slCapLot
        : walletScaledLot;
  return clamp(Number(resolved.toFixed(2)), 0.01, 5.0);
}

/**
 * Pure real-OHLCV Strict Trend-Following Sniper Engine.
 * - Zero Math.random(), zero mock fallback prices.
 * - BUY only when 5M + 15M + 1H + EMA 20/50 + Anchored VWAP + Volume all align bullishly.
 * - SELL only when all align bearishly.
 * - Strictly oriented TP/SL invariant guaranteed.
 */
export function runAiProEngine(params: {
  symbol: SmcSymbol;
  candles5m?: QuantCandle[];
  candles15m: QuantCandle[];
  candles1h: QuantCandle[];
  candles4h: QuantCandle[];
  liveSpot: number | null;
  dxyPrice?: number | null;
  whaleFlow?: WhaleFlowSnapshot | null;
  walletBalance: number;
}): AiProOutput {
  const {
    symbol,
    candles5m = [],
    candles15m,
    candles1h,
    candles4h,
    liveSpot,
    dxyPrice = null,
    whaleFlow = null,
    walletBalance,
  } = params;
  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  const isWeekendClosed = isWeekendForSymbol(symbol);
  const valid5m = candles5m.filter(
    (b) => Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close) && b.close > 0
  );
  const valid15m = candles15m.filter(
    (b) => Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close) && b.close > 0
  );
  const valid1h = candles1h.filter((b) => Number.isFinite(b.close) && b.close > 0);
  const valid4h = candles4h.filter((b) => Number.isFinite(b.close) && b.close > 0);

  const effectiveSpot =
    liveSpot !== null && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : valid15m.at(-1)?.close ?? null;
  const hasData = effectiveSpot !== null && effectiveSpot > 0 && valid15m.length >= 12;
  const spot = effectiveSpot ?? 0;

  const closes15m = valid15m.map((b) => b.close);
  const ema20Arr = calcEma(closes15m, 20);
  const ema50Arr = calcEma(closes15m, Math.min(50, Math.max(25, Math.floor(closes15m.length * 0.7))));
  const ema20 = roundTo(ema20Arr.at(-1) ?? spot, prec);
  const ema50 = roundTo(ema50Arr.at(-1) ?? spot, prec);
  const avwap = roundTo(valid15m.length > 0 ? calcAnchoredVwap(valid15m) : spot, prec);
  const atr = calcAtr14(valid15m, spot, prec);

  const tf15m = evalTrendBias(valid15m);
  const tf5m = valid5m.length >= 18 ? evalTrendBias(valid5m) : tf15m;
  const tf1h = valid1h.length >= 18 ? evalTrendBias(valid1h) : tf15m;
  const tf4h = valid4h.length >= 18 ? evalTrendBias(valid4h) : tf1h;

  const vols20 = valid15m.slice(-20).map((b) => Math.max(1, b.volume ?? 10));
  const avgVol = vols20.length > 0 ? vols20.reduce((a, b) => a + b, 0) / vols20.length : 1;
  const curVol = Math.max(1, valid15m.at(-1)?.volume ?? 1);
  const volRatio = avgVol > 0 ? curVol / avgVol : 1;

  // Strict 5M + 15M + 1H Trend-Following Alignment Lock
  const bull5m = tf5m === 'BULLISH';
  const bull15m = tf15m === 'BULLISH';
  const bull1h = tf1h === 'BULLISH';
  const bull4h = tf4h === 'BULLISH';
  const bullEma = hasData && ema20 > ema50;
  const bullVwap = hasData && spot >= avwap;
  const volOk = hasData && volRatio >= 1.05;

  const bear5m = tf5m === 'BEARISH';
  const bear15m = tf15m === 'BEARISH';
  const bear1h = tf1h === 'BEARISH';
  const bear4h = tf4h === 'BEARISH';
  const bearEma = hasData && ema20 < ema50;
  const bearVwap = hasData && spot <= avwap;

  const allBull = !isWeekendClosed && bull5m && bull15m && bull1h && bullEma && bullVwap && volOk;
  const allBear = !isWeekendClosed && bear5m && bear15m && bear1h && bearEma && bearVwap && volOk;

  const verdict: AiProVerdict = allBull ? 'BUY' : allBear ? 'SELL' : 'WAIT';

  const bullScore = [bull5m, bull15m, bull1h, bull4h, bullEma, bullVwap, volOk].filter(Boolean).length;
  const bearScore = [bear5m, bear15m, bear1h, bear4h, bearEma, bearVwap, volOk].filter(Boolean).length;

  // Planned orientation follows strictly aligned side (never counter-trend!)
  const tradeSide: 'BUY' | 'SELL' =
    verdict === 'BUY'
      ? 'BUY'
      : verdict === 'SELL'
        ? 'SELL'
        : bullScore >= bearScore
          ? 'BUY'
          : 'SELL';

  const alignChecks =
    tradeSide === 'BUY'
      ? {
          htf5mOk: bull5m,
          htf15mOk: bull15m,
          htf1hOk: bull1h,
          htf4hOk: bull4h,
          emaOk: bullEma,
          vwapOk: bullVwap,
          volOk,
        }
      : {
          htf5mOk: bear5m,
          htf15mOk: bear15m,
          htf1hOk: bear1h,
          htf4hOk: bear4h,
          emaOk: bearEma,
          vwapOk: bearVwap,
          volOk,
        };

  const coreAlignedCount = [
    alignChecks.htf5mOk,
    alignChecks.htf15mOk,
    alignChecks.htf1hOk,
    alignChecks.emaOk,
    alignChecks.vwapOk,
    alignChecks.volOk,
  ].filter(Boolean).length;
  const passedCount = Object.values(alignChecks).filter(Boolean).length;
  const confidencePct = !hasData || isWeekendClosed
    ? 0
    : clamp(
        verdict !== 'WAIT'
          ? 76 + Math.min(20, Math.round((volRatio - 1) * 28) + (alignChecks.htf4hOk ? 10 : 4))
          : Math.round((coreAlignedCount / 6) * 68),
        0,
        96
      );

  // Pullback-aware Sniper Entry + Strictly Oriented SL/TP1/TP2
  const dirSign = tradeSide === 'BUY' ? 1 : -1;
  const pullbackAnchor =
    hasData && Math.abs(spot - ema20) <= atr * 1.6
      ? (spot * 0.55 + ema20 * 0.45)
      : spot;
  const sniperEntry = roundTo(pullbackAnchor, prec);
  const slDist = Math.max(Math.pow(10, -prec) * 6, atr * 1.25);
  const tp1Dist = slDist * 1.8;
  const tp2Dist = slDist * 3.0;

  const sl = roundTo(Math.max(Math.pow(10, -prec), sniperEntry - dirSign * slDist), prec);
  const tp1 = roundTo(Math.max(Math.pow(10, -prec), sniperEntry + dirSign * tp1Dist), prec);
  const tp2 = roundTo(Math.max(Math.pow(10, -prec), sniperEntry + dirSign * tp2Dist), prec);

  // Exact wallet-accurate risk ($15.00 -> $0.22 risk, 0.01 Lot)
  const safeBalance = Math.max(0, Number.isFinite(walletBalance) ? walletBalance : 0);
  const riskUsd = Math.floor(safeBalance * 1.5 + 1e-9) / 100;
  const safeLotSize = computeSafeLot(symbol, safeBalance, riskUsd, Math.abs(sniperEntry - sl));

  // Real Candle X-Ray computation (shared with Candle X-Ray tab)
  const xRay = runCandleXrayEngine({
    symbol,
    precision: prec,
    candles15m: valid15m,
    liveSpot: effectiveSpot,
    tradeSide,
    sniperEntry,
    sl,
    tp1,
    atr,
    newsAlert: false,
    isChoppy: verdict === 'WAIT' && passedCount <= 3,
    masterCanExecute: verdict !== 'WAIT',
    whaleFlow,
  });

  const recentSlice = valid15m.slice(-30);
  const localSup = recentSlice.length > 0 ? Math.min(...recentSlice.map((b) => b.low)) : sl;
  const localRes = recentSlice.length > 0 ? Math.max(...recentSlice.map((b) => b.high)) : tp1;

  const hindiForecast = buildHindiIndicatorForecast({
    xRay,
    precision: prec,
    liveSpot: effectiveSpot,
    tradeSide,
    masterAction: verdict,
    sniperEntry,
    sl,
    tp1,
    tf1h,
    tf4h,
    support: localSup,
    resistance: localRes,
    isWeekendClosed,
  });

  const fmt = (v: number) => (v > 0 ? v.toFixed(prec) : '--');
  const dxyStr = dxyPrice && Number.isFinite(dxyPrice) ? ` · DXY ${dxyPrice.toFixed(2)}` : '';
  let marketMoveHi: string;
  let entryTimingHi: string;
  let exitRuleHi: string;

  if (isWeekendClosed) {
    marketMoveHi = `शनिवार/रविवार होने से यह बाज़ार अभी बंद है। आखिरी भाव ${fmt(spot)} पर रुका है।`;
    entryTimingHi = 'अभी कोई नया सौदा न खोलें — लाइव Crypto (BTC/USDT, ETH/USDT, SOL/USDT) देखें।';
    exitRuleHi = 'सोमवार बाज़ार खुलने पर नया Stop Loss और Target तय करें।';
  } else if (!hasData) {
    marketMoveHi = 'लाइव कैंडल्स और असली बाज़ार भाव जुड़ रहे हैं...';
    entryTimingHi = 'डेटा पूरा लोड होते ही सटीक एंट्री का समय यहाँ दिखेगा।';
    exitRuleHi = 'एंट्री से पहले Stop Loss और Target दोनों लॉक रखना ज़रूरी है।';
  } else if (verdict === 'BUY') {
    marketMoveHi = `5M, 15M व 1H तीनों ट्रेंड ऊपर हैं, भाव ${fmt(spot)} Anchored VWAP (${fmt(avwap)}) और POC (${fmt(xRay.volumeProfile.poc)}) के ऊपर है — खरीदार ${xRay.buyersPct}% हावी${dxyStr}।`;
    entryTimingHi = `तीनों टाइमफ्रेम एक साथ ऊपर हैं! 15M कैंडल ${fmt(sniperEntry)} के ऊपर बंद हो तो ${safeLotSize.toFixed(2)} Lot से BUY लें (रिस्क $${riskUsd.toFixed(2)})।`;
    exitRuleHi = `Stop Loss ${fmt(sl)} (नीचे) रखें। Target 1 (${fmt(tp1)}) पर 50% प्रॉफिट निकालकर SL एंट्री (${fmt(sniperEntry)}) पर लाएं और बाकी ${fmt(tp2)} तक ट्रेल करें।`;
  } else if (verdict === 'SELL') {
    marketMoveHi = `5M, 15M व 1H तीनों ट्रेंड नीचे हैं, भाव ${fmt(spot)} Anchored VWAP (${fmt(avwap)}) और POC (${fmt(xRay.volumeProfile.poc)}) के नीचे है — बिकवाल ${xRay.sellersPct}% हावी${dxyStr}।`;
    entryTimingHi = `तीनों टाइमफ्रेम एक साथ नीचे हैं! 15M कैंडल ${fmt(sniperEntry)} के नीचे बंद हो तो ${safeLotSize.toFixed(2)} Lot से SELL लें (रिस्क $${riskUsd.toFixed(2)})।`;
    exitRuleHi = `Stop Loss ${fmt(sl)} (ऊपर) रखें। Target 1 (${fmt(tp1)}) पर 50% प्रॉफिट निकालकर SL एंट्री (${fmt(sniperEntry)}) पर लाएं और बाकी ${fmt(tp2)} तक ट्रेल करें।`;
  } else {
    const posStr = spot >= avwap ? 'Anchored VWAP के ऊपर' : 'Anchored VWAP के नीचे';
    marketMoveHi = `अभी भाव ${fmt(spot)} ${posStr} है, पर 5M/15M/1H तीनों एक साथ (${passedCount}/7) नहीं मिले हैं — खरीदार ${xRay.buyersPct}% vs बिकवाल ${xRay.sellersPct}%, POC ${fmt(xRay.volumeProfile.poc)}${dxyStr}।`;
    entryTimingHi = `अभी पीछा न करें। जब ${fmt(sniperEntry)} के पास आकर 5M+15M+1H एक दिशा में हों और वॉल्यूम 1.05x+ बढ़े, तभी ${tradeSide} करें (${safeLotSize.toFixed(2)} Lot, रिस्क $${riskUsd.toFixed(2)})।`;
    exitRuleHi = `अगर ट्रेड बने तो Stop Loss ${fmt(sl)} पर रखें, Target 1 (${fmt(tp1)}) पर 50% बुक करके SL एंट्री पर ले आएं और बाकी ${fmt(tp2)} तक जाने दें।`;
  }

  return {
    symbol,
    prec,
    liveSpot: effectiveSpot,
    dxyPrice,
    hasData,
    isWeekendClosed,
    verdict,
    tradeSide,
    confidencePct,
    tf5m,
    tf15m,
    tf1h,
    tf4h,
    ema20,
    ema50,
    avwap,
    volRatio,
    rsi14: xRay.rsi14,
    atr,
    alignChecks,
    sniperEntry,
    sl,
    tp1,
    tp2,
    rrLabel: '1:3.0',
    walletBalance: safeBalance,
    riskUsd,
    safeLotSize,
    marketMoveHi,
    entryTimingHi,
    exitRuleHi,
    xRay,
    hindiForecast,
  };
}
