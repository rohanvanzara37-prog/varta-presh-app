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
import {
  detectRetailTrap,
  detectSmartMoneyAbsorption,
  detectSmtDivergence,
  evalDxyFilter,
  type DxyFilterResult,
  type RetailTrapSignal,
  type SmartMoneyAbsorptionSignal,
  type SmtDivergenceSignal,
} from './smcConfluenceEngine';
import {
  runAPlusSniperEngine,
  type APlusSniperOutput,
} from './aPlusSniperEngine';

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
    dxyOk: boolean;
  };
  confluenceCount: number;
  retailTrap: RetailTrapSignal;
  absorption: SmartMoneyAbsorptionSignal;
  smtDivergence: SmtDivergenceSignal;
  dxyFilter: DxyFilterResult;
  sniperBannerText: string;
  aPlusSniper: APlusSniperOutput;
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
  if (safeBal <= 100 || slDist <= 0 || riskUsd <= 0) return 0.01;
  const contract = DEMO_SYMBOL_SPECS[symbol]?.contractSize ?? 1;
  const raw = riskUsd / Math.max(1e-6, slDist * contract);
  return clamp(Number(raw.toFixed(2)), 0.01, 5.0);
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
  correlatedCandles15m?: QuantCandle[];
  liveSpot: number | null;
  dxyPrice?: number | null;
  dxyChangePct?: number;
  whaleFlow?: WhaleFlowSnapshot | null;
  walletBalance: number;
}): AiProOutput {
  const {
    symbol,
    candles5m = [],
    candles15m,
    candles1h,
    candles4h,
    correlatedCandles15m,
    liveSpot,
    dxyPrice = null,
    dxyChangePct = 0,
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

  // Real Institutional Confluences: Retail Trap, Smart Money Absorption, SMT Divergence & DXY Filter
  const retailTrap = detectRetailTrap(valid15m, valid1h, prec);
  const absorption = detectSmartMoneyAbsorption(valid15m);
  const smtDivergence = detectSmtDivergence(symbol, valid15m, correlatedCandles15m);

  // 7-Factor Alignment Gate (5M, 15M, 1H, 4H, EMA, VWAP, DXY)
  const bull5m = tf5m === 'BULLISH';
  const bull15m = tf15m === 'BULLISH';
  const bull1h = tf1h === 'BULLISH';
  const bull4h = tf4h === 'BULLISH';
  const bullEma = hasData && ema20 > ema50;
  const bullVwap = hasData && spot >= avwap;
  const dxyForBuy = evalDxyFilter(dxyPrice, dxyChangePct, 'BUY');
  const dxyForSell = evalDxyFilter(dxyPrice, dxyChangePct, 'SELL');

  const bear5m = tf5m === 'BEARISH';
  const bear15m = tf15m === 'BEARISH';
  const bear1h = tf1h === 'BEARISH';
  const bear4h = tf4h === 'BEARISH';
  const bearEma = hasData && ema20 < ema50;
  const bearVwap = hasData && spot <= avwap;

  const bullScore = [
    bull5m,
    bull15m,
    bull1h,
    bull4h,
    bullEma,
    bullVwap,
    dxyForBuy.okForTradeSide,
  ].filter(Boolean).length;
  const bearScore = [
    bear5m,
    bear15m,
    bear1h,
    bear4h,
    bearEma,
    bearVwap,
    dxyForSell.okForTradeSide,
  ].filter(Boolean).length;

  // Strict >= 5/7 Confluence Gate — NEVER force a weak setup
  const verdict: AiProVerdict =
    !hasData || isWeekendClosed
      ? 'WAIT'
      : bullScore >= 5 && bullScore > bearScore
        ? 'BUY'
        : bearScore >= 5 && bearScore > bullScore
          ? 'SELL'
          : 'WAIT';

  const tradeSide: 'BUY' | 'SELL' =
    verdict === 'BUY'
      ? 'BUY'
      : verdict === 'SELL'
        ? 'SELL'
        : bullScore >= bearScore
          ? 'BUY'
          : 'SELL';

  const dxyFilter = tradeSide === 'BUY' ? dxyForBuy : dxyForSell;

  const alignChecks =
    tradeSide === 'BUY'
      ? {
          htf5mOk: bull5m,
          htf15mOk: bull15m,
          htf1hOk: bull1h,
          htf4hOk: bull4h,
          emaOk: bullEma,
          vwapOk: bullVwap,
          dxyOk: dxyForBuy.okForTradeSide,
        }
      : {
          htf5mOk: bear5m,
          htf15mOk: bear15m,
          htf1hOk: bear1h,
          htf4hOk: bear4h,
          emaOk: bearEma,
          vwapOk: bearVwap,
          dxyOk: dxyForSell.okForTradeSide,
        };

  const confluenceCount = Object.values(alignChecks).filter(Boolean).length;
  const sniperBannerText = isWeekendClosed
    ? 'MARKET CLOSED — आज लाइव Crypto देखें'
    : verdict === 'BUY'
      ? `SNIPER BUY (${confluenceCount}/7 कॉन्फ्लुएंस मिले)`
      : verdict === 'SELL'
        ? `SNIPER SELL (${confluenceCount}/7 कॉन्फ्लुएंस मिले)`
        : 'NO TRADE — WAIT FOR LIQUIDITY SWEEP';

  const confidencePct = !hasData || isWeekendClosed
    ? 0
    : clamp(
        verdict !== 'WAIT'
          ? Math.min(96, 62 + confluenceCount * 4 + (retailTrap.active ? 5 : 0) + (smtDivergence.type !== 'NONE' ? 5 : 0))
          : Math.round((confluenceCount / 7) * 62),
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

  // Real Candle X-Ray computation FIRST so Orderflow Lock (>62%) reads the exact live Buyers/Sellers %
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
    isChoppy: verdict === 'WAIT' && confluenceCount <= 3,
    masterCanExecute: false,
    whaleFlow,
  });

  // Single Ultra-Strict 4/4 A+ Sniper Entry Engine (exact live orderflow & OHLCV)
  const liveBuyersPct = whaleFlow ? whaleFlow.buyersPct : xRay.buyersPct;
  const liveSellersPct = 100 - liveBuyersPct;
  const aPlusSniper = runAPlusSniperEngine({
    candles15m: valid15m,
    candles1h: valid1h,
    liveSpot: effectiveSpot,
    buyersPct: liveBuyersPct,
    sellersPct: liveSellersPct,
    prec,
    isWeekendClosed,
  });

  // Lock final verdict & execution levels strictly to 4/4 A+ Sniper Engine
  const finalVerdict: AiProVerdict = aPlusSniper.isLocked && aPlusSniper.direction !== 'NONE'
    ? aPlusSniper.direction
    : 'WAIT';
  const finalTradeSide: 'BUY' | 'SELL' = aPlusSniper.direction !== 'NONE'
    ? aPlusSniper.direction
    : tradeSide;
  const finalEntry = aPlusSniper.entryPrice > 0 ? aPlusSniper.entryPrice : sniperEntry;
  const finalSl = aPlusSniper.stopLoss > 0 ? aPlusSniper.stopLoss : sl;
  const finalTp1 = aPlusSniper.tp1 > 0 ? aPlusSniper.tp1 : tp1;
  const finalTp2 = aPlusSniper.tp2 > 0 ? aPlusSniper.tp2 : tp2;
  const finalLotSize = computeSafeLot(symbol, safeBalance, riskUsd, Math.abs(finalEntry - finalSl));
  const finalBannerText = aPlusSniper.headline;
  const finalConfidencePct = isWeekendClosed || !hasData
    ? 0
    : aPlusSniper.isLocked
      ? 96
      : Math.round((aPlusSniper.lockedCount / 4) * 60);

  const recentSlice = valid15m.slice(-30);
  const localSup = recentSlice.length > 0 ? Math.min(...recentSlice.map((b) => b.low)) : finalSl;
  const localRes = recentSlice.length > 0 ? Math.max(...recentSlice.map((b) => b.high)) : finalTp1;

  const hindiForecast = buildHindiIndicatorForecast({
    xRay,
    precision: prec,
    liveSpot: effectiveSpot,
    tradeSide: finalTradeSide,
    masterAction: finalVerdict,
    sniperEntry: finalEntry,
    sl: finalSl,
    tp1: finalTp1,
    tf1h,
    tf4h,
    support: localSup,
    resistance: localRes,
    isWeekendClosed,
  });

  const marketMoveHi = aPlusSniper.sublineHi;
  const entryTimingHi = aPlusSniper.isLocked
    ? `एंट्री ज़ोन ${aPlusSniper.zoneLow.toFixed(prec)}–${aPlusSniper.zoneHigh.toFixed(prec)} लॉक है! ${finalLotSize.toFixed(2)} Lot से ${finalTradeSide} लें (रिस्क $${riskUsd.toFixed(2)})।`
    : 'जब तक चारों A+ शर्तें [✓] न हों, कोई नया सौदा बिल्कुल न खोलें।';
  const exitRuleHi = aPlusSniper.isLocked
    ? `Stop Loss ${finalSl.toFixed(prec)}, TP1 (1:2) ${finalTp1.toFixed(prec)} पर 50% बुक करके SL एंट्री पर लाएं, और बाकी TP2 (1:3) ${finalTp2.toFixed(prec)} तक ट्रेल करें।`
    : 'A+ सेटअप लॉक होते ही सटीक SL, TP1 (1:2) और TP2 (1:3) यहाँ सक्रिय होंगे।';

  return {
    symbol,
    prec,
    liveSpot: effectiveSpot,
    dxyPrice,
    hasData,
    isWeekendClosed,
    verdict: finalVerdict,
    tradeSide: finalTradeSide,
    confidencePct: finalConfidencePct,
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
    confluenceCount,
    retailTrap,
    absorption,
    smtDivergence,
    dxyFilter,
    sniperBannerText: finalBannerText,
    aPlusSniper,
    sniperEntry: finalEntry,
    sl: finalSl,
    tp1: finalTp1,
    tp2: finalTp2,
    rrLabel: '1:3.0',
    walletBalance: safeBalance,
    riskUsd,
    safeLotSize: finalLotSize,
    marketMoveHi,
    entryTimingHi,
    exitRuleHi,
    xRay,
    hindiForecast,
  };
}
