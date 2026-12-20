import type { QuantCandle } from './apexQuantEngine';
import { calcAtr14, type TfBias } from './sniperGuardEngine';

export interface AdversarialMmInput {
  candles: QuantCandle[];
  liveSpot: number | null;
  precision: number;
  htf1hBias: TfBias;
  smartMoneyBuyPct: number;
  tradeSide: 'BUY' | 'SELL';
}

export interface AdversarialMmOutput {
  hasData: boolean;
  retailLongPct: number;
  retailShortPct: number;
  retailSide: 'LONG' | 'SHORT';
  retailTrapped: boolean;
  smartMoneySide: 'LONG' | 'SHORT';
  counterCrowdSide: 'BUY' | 'SELL';
  rsi14: number;
  stopHuntTarget: number;
  stopHuntKind: 'BSL SWEEP' | 'SSL SWEEP';
  bayesianLiqPct: number;
  bayesianFlowPct: number;
  bayesianMomPct: number;
  passedGates: number;
  totalGates: number;
  approved: boolean;
  vetoLabel: string;
  hindiVerdict: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function computeRsi14(closes: number[]): number {
  if (closes.length < 15) return 50;
  let gains = 0;
  let losses = 0;
  const start = closes.length - 14;
  for (let i = start; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / 14;
  const avgLoss = losses / 14;
  if (avgLoss <= 1e-10) return 90;
  const rs = avgGain / avgLoss;
  return clamp(100 - 100 / (1 + rs), 5, 95);
}

function computeEma(closes: number[], period: number): number[] {
  if (closes.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(closes.length);
  out[0] = closes[0];
  for (let i = 1; i < closes.length; i += 1) {
    out[i] = closes[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

/**
 * Adversarial Market-Maker & Bayesian AI Engine.
 * 100% deterministic calculation from live OHLCV candles, RSI/BB extremes,
 * wick rejections, ATR volatility, and closed-candle Bayesian sub-engine accuracy.
 */
export function runAdversarialMmEngine(input: AdversarialMmInput): AdversarialMmOutput {
  const valid = input.candles.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.close > 0 &&
      c.high >= c.low
  );

  const prec = input.precision;
  const htfSide: 'BUY' | 'SELL' =
    input.htf1hBias === 'BEARISH'
      ? 'SELL'
      : input.htf1hBias === 'BULLISH'
        ? 'BUY'
        : input.tradeSide;

  if (valid.length < 24) {
    const spot = input.liveSpot && input.liveSpot > 0 ? input.liveSpot : valid.at(-1)?.close ?? 0;
    return {
      hasData: false,
      retailLongPct: 50,
      retailShortPct: 50,
      retailSide: 'LONG',
      retailTrapped: false,
      smartMoneySide: htfSide === 'BUY' ? 'LONG' : 'SHORT',
      counterCrowdSide: htfSide,
      rsi14: 50,
      stopHuntTarget: roundTo(spot, prec),
      stopHuntKind: htfSide === 'SELL' ? 'SSL SWEEP' : 'BSL SWEEP',
      bayesianLiqPct: 34,
      bayesianFlowPct: 33,
      bayesianMomPct: 33,
      passedGates: 0,
      totalGates: 5,
      approved: false,
      vetoLabel: 'VETO: WAIT FOR SWEEP',
      hindiVerdict: 'लाइव कैंडल डेटा सिंक हो रहा है — स्वीप पुष्टि का इंतज़ार करें।',
    };
  }

  const tail = valid.slice(-80);
  const closes = tail.map((c) => c.close);
  const last = tail[tail.length - 1];
  const prev = tail[tail.length - 2];
  const spot =
    input.liveSpot !== null && Number.isFinite(input.liveSpot) && input.liveSpot > 0
      ? input.liveSpot
      : last.close;

  const atr = calcAtr14(tail);
  const rsi14 = computeRsi14(closes);
  const ema20 = computeEma(closes, 20);
  const lastEma20 = ema20[ema20.length - 1];

  // Bollinger Bands (20, 2σ)
  const bbSlice = closes.slice(-20);
  const bbMean = bbSlice.reduce((s, x) => s + x, 0) / bbSlice.length;
  const bbVar = bbSlice.reduce((s, x) => s + (x - bbMean) ** 2, 0) / bbSlice.length;
  const bbStd = Math.sqrt(bbVar);
  const bbUpper = bbMean + bbStd * 2;
  const bbLower = bbMean - bbStd * 2;
  const bbWidth = Math.max(1e-8, bbUpper - bbLower);
  const bbPos = clamp((spot - bbLower) / bbWidth, -0.25, 1.25); // >1 above upper, <0 below lower

  // Retail Crowd Trap Detector (chasing overbought/upper BB or panic selling oversold/lower BB)
  const recent4 = tail.slice(-4);
  const greenCount = recent4.filter((c) => c.close > c.open).length;
  const mom4Atr = (last.close - recent4[0].open) / Math.max(1e-8, atr);

  let fomoLongScore = 50;
  fomoLongScore += (rsi14 - 50) * 0.72; // RSI > 68 pushes +13..+28
  fomoLongScore += (bbPos - 0.5) * 28; // Upper BB chase pushes +14..+21
  fomoLongScore += (greenCount - 2) * 5;
  fomoLongScore += clamp(mom4Atr * 6, -12, 12);

  // Extra crowd chase penalty on extreme RSI > 68 / < 32
  if (rsi14 >= 68) fomoLongScore += 8;
  else if (rsi14 <= 32) fomoLongScore -= 8;

  const retailLongPct = Math.round(clamp(fomoLongScore, 14, 86));
  const retailShortPct = 100 - retailLongPct;
  const retailSide: 'LONG' | 'SHORT' = retailLongPct >= 50 ? 'LONG' : 'SHORT';

  // Candle wick rejection defense (last 2 bars)
  const barWickCheck = (b: QuantCandle) => {
    const rng = Math.max(1e-8, b.high - b.low);
    const uw = (b.high - Math.max(b.open, b.close)) / rng;
    const lw = (Math.min(b.open, b.close) - b.low) / rng;
    return { uw, lw };
  };
  const wLast = barWickCheck(last);
  const wPrev = barWickCheck(prev);
  const upperReject = Math.max(wLast.uw, wPrev.uw) >= 0.35;
  const lowerReject = Math.max(wLast.lw, wPrev.lw) >= 0.35;

  // Determine Smart Money side using HTF lock + live flow + rejection wicks
  const smartMoneyBiasScore =
    (input.htf1hBias === 'BEARISH' ? -2 : input.htf1hBias === 'BULLISH' ? 2 : 0) +
    (input.smartMoneyBuyPct >= 53 ? 1 : input.smartMoneyBuyPct <= 47 ? -1 : 0) +
    (upperReject && !lowerReject ? -1 : lowerReject && !upperReject ? 1 : 0);

  const smartMoneySide: 'LONG' | 'SHORT' =
    input.htf1hBias === 'BEARISH'
      ? 'SHORT'
      : input.htf1hBias === 'BULLISH'
        ? 'LONG'
        : smartMoneyBiasScore >= 0
          ? 'LONG'
          : 'SHORT';

  const counterCrowdSide: 'BUY' | 'SELL' = smartMoneySide === 'LONG' ? 'BUY' : 'SELL';

  // Retail is trapped when crowd heavily crowds opposite to Smart Money OR hits RSI/BB extreme with rejection wick
  const crowdedLong = retailLongPct >= 58 || rsi14 >= 66 || bbPos >= 0.92;
  const crowdedShort = retailShortPct >= 58 || rsi14 <= 34 || bbPos <= 0.08;
  const retailTrapped =
    (retailSide === 'LONG' && smartMoneySide === 'SHORT' && crowdedLong) ||
    (retailSide === 'SHORT' && smartMoneySide === 'LONG' && crowdedShort) ||
    (rsi14 >= 68 && upperReject) ||
    (rsi14 <= 32 && lowerReject);

  // Stop-Hunt Liquidity Magnet (recent swing high/low + 0.25x ATR sweep buffer)
  const swingWindow = tail.slice(-30, -1);
  const swingHigh = Math.max(...swingWindow.map((c) => c.high));
  const swingLow = Math.min(...swingWindow.map((c) => c.low));
  const sweepBuffer = atr * 0.25;

  const targetShortHunt = roundTo(Math.max(1e-4, swingLow - sweepBuffer), prec);
  const targetLongHunt = roundTo(swingHigh + sweepBuffer, prec);

  const stopHuntKind: 'BSL SWEEP' | 'SSL SWEEP' =
    retailSide === 'LONG' ? 'SSL SWEEP' : 'BSL SWEEP';
  const stopHuntTarget = stopHuntKind === 'SSL SWEEP' ? targetShortHunt : targetLongHunt;
  const magnetDistAtr = Math.abs(stopHuntTarget - spot) / Math.max(1e-8, atr);

  // Self-Evolving Bayesian Weighting from closed-candle hit accuracy (last ~50 bars)
  let liqW = 0, liqN = 0;
  let flowW = 0, flowN = 0;
  let momW = 0, momN = 0;

  const evalStart = Math.max(12, tail.length - 52);
  for (let i = evalStart; i < tail.length - 2; i += 1) {
    const bar = tail[i];
    const fut = tail[i + 2];
    const move = fut.close - bar.close;
    if (Math.abs(move) < atr * 0.04) continue;
    const up = move > 0;

    // Sub-engine 1: Liquidity Sweep mean-reversion (wick sweeps local 10-bar extreme)
    const locH = Math.max(...tail.slice(i - 10, i).map((x) => x.high));
    const locL = Math.min(...tail.slice(i - 10, i).map((x) => x.low));
    const rng = Math.max(1e-8, bar.high - bar.low);
    const barUw = (bar.high - Math.max(bar.open, bar.close)) / rng;
    const barLw = (Math.min(bar.open, bar.close) - bar.low) / rng;
    if (bar.high >= locH && barUw >= 0.35) {
      liqN += 1;
      if (!up) liqW += 1;
    } else if (bar.low <= locL && barLw >= 0.35) {
      liqN += 1;
      if (up) liqW += 1;
    }

    // Sub-engine 2: Orderflow close-location delta proxy
    const clv = (bar.close - bar.low) / rng;
    if (clv >= 0.62) {
      flowN += 1;
      if (up) flowW += 1;
    } else if (clv <= 0.38) {
      flowN += 1;
      if (!up) flowW += 1;
    }

    // Sub-engine 3: Momentum (close vs EMA20 + slope)
    const eSlope = ema20[i] - ema20[Math.max(0, i - 3)];
    if (bar.close > ema20[i] && eSlope > 0) {
      momN += 1;
      if (up) momW += 1;
    } else if (bar.close < ema20[i] && eSlope < 0) {
      momN += 1;
      if (!up) momW += 1;
    }
  }

  // Bayesian Beta(2, 2) posterior accuracy for smooth adaptation without overfitting
  const pLiq = (liqW + 2.4) / (liqN + 4);
  const pFlow = (flowW + 2.0) / (flowN + 4);
  const pMom = (momW + 1.6) / (momN + 4);

  // Sharpen relative weights slightly with squared odds ratio so stronger engine stands out cleanly
  const rawLiq = pLiq ** 2;
  const rawFlow = pFlow ** 2;
  const rawMom = pMom ** 2;
  const rawSum = rawLiq + rawFlow + rawMom;

  const bayesianLiqPct = Math.round((rawLiq / rawSum) * 100);
  const bayesianFlowPct = Math.round((rawFlow / rawSum) * 100);
  const bayesianMomPct = clamp(100 - bayesianLiqPct - bayesianFlowPct, 5, 80);

  const topWeight = Math.max(bayesianLiqPct, bayesianFlowPct, bayesianMomPct);

  // 5-Gate Consensus Veto
  const gate1Htf =
    input.htf1hBias === 'NEUTRAL' ||
    (counterCrowdSide === 'BUY' && input.htf1hBias === 'BULLISH') ||
    (counterCrowdSide === 'SELL' && input.htf1hBias === 'BEARISH');
  const gate2CrowdTrap =
    retailTrapped || retailLongPct >= 60 || retailShortPct >= 60 || rsi14 >= 66 || rsi14 <= 34;
  const gate3Rejection =
    counterCrowdSide === 'SELL' ? upperReject || last.close < lastEma20 : lowerReject || last.close > lastEma20;
  const gate4BayesEdge = topWeight >= 36;
  const gate5MagnetClear = magnetDistAtr >= 0.4;

  const passedGates =
    (gate1Htf ? 1 : 0) +
    (gate2CrowdTrap ? 1 : 0) +
    (gate3Rejection ? 1 : 0) +
    (gate4BayesEdge ? 1 : 0) +
    (gate5MagnetClear ? 1 : 0);

  const approved = passedGates >= 4 && gate1Htf;
  const vetoLabel = approved ? 'EXECUTE COUNTER-CROWD' : 'VETO: WAIT FOR SWEEP';

  // Crisp 1-line Hindi AI Verdict explaining the exact trap & counter-move
  const pctDom = retailSide === 'LONG' ? retailLongPct : retailShortPct;
  let hindiVerdict: string;
  if (approved && retailSide === 'LONG') {
    hindiVerdict = `रिटेल ${pctDom}% LONG फँसे हैं — स्मार्ट मनी ${stopHuntTarget.toFixed(prec)} (SSL) तक नीचे स्टॉप-हंट SELL चला सकती है।`;
  } else if (approved && retailSide === 'SHORT') {
    hindiVerdict = `रिटेल ${pctDom}% SHORT फँसे हैं — स्मार्ट मनी ${stopHuntTarget.toFixed(prec)} (BSL) तक ऊपर स्क्वीज़ BUY कर सकती है।`;
  } else if (retailTrapped) {
    hindiVerdict = `रिटेल ${pctDom}% ${retailSide} ट्रैप बन रहा है, लेकिन ${passedGates}/5 गेट्स — ${stopHuntTarget.toFixed(prec)} स्वीप का इंतज़ार करें।`;
  } else {
    hindiVerdict = `भीड़ संतुलित (${pctDom}% ${retailSide}) — 1H ट्रेंड के साथ ${stopHuntTarget.toFixed(prec)} लिक्विडिटी स्वीप की प्रतीक्षा करें।`;
  }

  return {
    hasData: true,
    retailLongPct,
    retailShortPct,
    retailSide,
    retailTrapped,
    smartMoneySide,
    counterCrowdSide,
    rsi14: Math.round(rsi14),
    stopHuntTarget,
    stopHuntKind,
    bayesianLiqPct,
    bayesianFlowPct,
    bayesianMomPct,
    passedGates,
    totalGates: 5,
    approved,
    vetoLabel,
    hindiVerdict,
  };
}
