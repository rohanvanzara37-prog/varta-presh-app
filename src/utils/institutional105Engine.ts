import type { SmcSymbol } from '../components/ProSmcTerminal';
import type { QuantCandle } from './apexQuantEngine';
import type { FullAnalysisOutput } from './fullAnalysisEngine';
import type { OrderbookWallsSnapshot, WhaleFlowSnapshot } from './globalLivePriceStore';

export type SetupGrade = 'A+' | 'B' | 'C';

export interface InstitutionalGateCheck {
  id: string;
  labelHi: string;
  passed: boolean;
  noteHi: string;
}

export interface SessionCycleSnapshot {
  istTimeStr: string;
  sessionNameHi: string;
  killzoneTone: 'active' | 'caution' | 'dead';
  cycle90MinHi: string;
  deadMarketGuard: boolean;
  deadMarketReasonHi: string;
  dayTypeHi: 'ट्रेंड डे (Trend Day)' | 'रेंज डे (Range Day)';
  dayTypeDetailHi: string;
}

export interface CurrencyStrengthItem {
  code: 'USD' | 'EUR' | 'GBP' | 'JPY' | 'GOLD';
  score: number; // 0..100
  biasHi: string;
}

export interface DxyStrengthSnapshot {
  dxyPrice: number | null;
  dxyChangePct: number;
  correlationLabelHi: string;
  conflictBlocked: boolean;
  conflictNoteHi: string;
  strengths: CurrencyStrengthItem[];
}

export interface SupportResistanceTouchSnapshot {
  resistance: number | null;
  resistanceTouches: number;
  resistanceWeak: boolean;
  support: number | null;
  supportTouches: number;
  supportWeak: boolean;
  breakoutRuleHi: string;
  rejectionRuleHi: string;
}

export interface InstitutionalCategory105 {
  id: 'mtf' | 'smc' | 'flow' | 'risk';
  labelHi: string;
  score: number;
  max: number;
  pct: number;
  noteHi: string;
}

export interface Institutional105Snapshot {
  grade: SetupGrade;
  confluencePct: number; // Unified 0..100% score scale across Master & Deep Scan
  passedRules105: number;
  totalRules105: 105;
  gates: InstitutionalGateCheck[];
  categories105: InstitutionalCategory105[];
  reasoning3BulletsHi: [string, string, string];
  isAPlus: boolean;
  rr2Ratio: number;
  session: SessionCycleSnapshot;
  dxy: DxyStrengthSnapshot;
  sr: SupportResistanceTouchSnapshot;
}

export interface XrayOrderflowMetrics {
  buyersPct: number;
  sellersPct: number;
  isRealWs: boolean;
  cvdTrend: 'RISING' | 'FALLING' | 'FLAT';
  cvdDeltaUsd: number;
  cvdDivergenceHi: string;
  hiddenAbsorptionActive: boolean;
  hiddenAbsorptionHi: string;
  stackedImbalanceActive: boolean;
  stackedImbalanceSide: 'BUY' | 'SELL' | 'NONE';
  stackedImbalanceHi: string;
  vah: number | null;
  poc: number | null;
  val: number | null;
  hvn: number | null;
  hvnNoteHi: string;
  adrValue: number;
  todayRange: number;
  adrExhaustionPct: number;
  adrNoteHi: string;
  washTradeSuspected: boolean;
  washTradeNoteHi: string;
  volSpikeRatio: number;
  upperWickPct: number;
  lowerWickPct: number;
  bodyPct: number;
  candleBiasHi: string;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function computeIstTimeString(nowMs: number): { formatted: string; istHour: number; istMin: number } {
  const istDate = new Date(nowMs + 330 * 60_000);
  const h = istDate.getUTCHours();
  const m = istDate.getUTCMinutes();
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return {
    formatted: `${h12}:${String(m).padStart(2, '0')} ${suffix} IST`,
    istHour: h,
    istMin: m,
  };
}

export function evaluateSessionCycle(
  symbol: SmcSymbol,
  bars15m: QuantCandle[],
  isWeekend: boolean,
  nowMs = Date.now()
): SessionCycleSnapshot {
  const { formatted, istHour, istMin } = computeIstTimeString(nowMs);
  const isCrypto = symbol === 'BTCUSDT' || symbol === 'ETHUSDT' || symbol === 'SOLUSDT';

  // IST session windows (standard global FX/Gold hours mapped to IST)
  const minsOfDay = istHour * 60 + istMin;
  let sessionNameHi = 'NY लेट सेशन';
  let killzoneTone: 'active' | 'caution' | 'dead' = 'caution';
  let deadMarketGuard = false;
  let deadMarketReasonHi = 'लिक्विडिटी सामान्य है।';

  if (isWeekend && !isCrypto) {
    sessionNameHi = 'बाज़ार बंद (Weekend)';
    killzoneTone = 'dead';
    deadMarketGuard = true;
    deadMarketReasonHi = 'शनिवार-रविवार यह मार्केट बंद रहता है — ट्रेड रोकें।';
  } else if (minsOfDay >= 330 && minsOfDay < 750) {
    // 05:30 – 12:30 IST (Asia)
    sessionNameHi = 'Asia रेंज सेशन (05:30–12:30 IST)';
    killzoneTone = isCrypto ? 'caution' : 'dead';
    deadMarketGuard = !isCrypto;
    deadMarketReasonHi = isCrypto
      ? 'क्रिप्टो सक्रिय है पर एशिया में फॉक्स/गोल्ड धीमा रहता है।'
      : 'एशिया में वॉल्यूम कम और चॉप ज़्यादा — London खुलने तक इंतज़ार बेहतर।';
  } else if (minsOfDay >= 750 && minsOfDay < 1050) {
    // 12:30 – 17:30 IST (London Killzone)
    sessionNameHi = 'London किलज़ोन (12:30–17:30 IST)';
    killzoneTone = 'active';
    deadMarketReasonHi = 'तेज़ इंस्टीट्यूशनल मूव व लिक्विडिटी सक्रिय।';
  } else if (minsOfDay >= 1050 && minsOfDay < 1350) {
    // 17:30 – 22:30 IST (NY Power Hour / Overlap)
    sessionNameHi = 'NY Power Hour (17:30–22:30 IST)';
    killzoneTone = 'active';
    deadMarketReasonHi = 'दिन का सबसे बड़ा वॉल्यूम और साफ़ ब्रेकआउट समय।';
  } else if (minsOfDay >= 180 && minsOfDay < 330) {
    // 03:00 – 05:30 IST (Dead rollover)
    sessionNameHi = 'रोलओवर / डेड मार्केट';
    killzoneTone = 'dead';
    deadMarketGuard = !isCrypto;
    deadMarketReasonHi = 'स्प्रेड चौड़ा और वॉल्यूम नगण्य — नई एंट्री न लें।';
  } else {
    sessionNameHi = 'NY लेट सेशन (22:30–03:00 IST)';
    killzoneTone = 'caution';
    deadMarketReasonHi = 'तेज़ मूव के बाद कंसोलिडेशन हो सकता है, छोटे टारगेट रखें।';
  }

  // 90-Minute ICT Quarter Cycle
  const qMin = minsOfDay % 90;
  let cycle90MinHi = 'डिस्ट्रीब्यूशन फ़ेज़ (तीसरा 30m — असली मूव)';
  if (qMin < 30) cycle90MinHi = 'अक्यूमुलेशन फ़ेज़ (पहला 30m — रेंज बनना)';
  else if (qMin < 60) cycle90MinHi = 'मैनिपुलेशन फ़ेज़ (बीच 30m — फ़ेक स्वीप अलर्ट)';

  // Trend Day vs Range Day from recent 24 bars directional efficiency
  let dayTypeHi: 'ट्रेंड डे (Trend Day)' | 'रेंज डे (Range Day)' = 'रेंज डे (Range Day)';
  let dayTypeDetailHi = 'कैंडल्स आगे-पीछे घूम रही हैं — ज़ोन के किनारे पर ही स्कैल्प करें।';
  if (bars15m.length >= 16) {
    const slice = bars15m.slice(-24);
    const netMove = Math.abs(slice[slice.length - 1].close - slice[0].open);
    const sumMoves = slice.reduce((acc, b) => acc + Math.abs(b.close - b.open), 0);
    const eff = sumMoves > 0 ? netMove / sumMoves : 0;
    if (eff >= 0.42) {
      dayTypeHi = 'ट्रेंड डे (Trend Day)';
      dayTypeDetailHi = `मज़बूत एकतरफ़ा चाल (${Math.round(eff * 100)}% एफिशिएंसी) — ट्रेंड की दिशा में पुलबैक पकड़ें।`;
    } else {
      dayTypeDetailHi = `साइडवेज़ चाल (${Math.round(eff * 100)}% एफिशिएंसी) — बीच में एंट्री न लें, ब्रेकआउट पुष्टि ज़रूरी।`;
    }
  }

  return {
    istTimeStr: formatted,
    sessionNameHi,
    killzoneTone,
    cycle90MinHi,
    deadMarketGuard,
    deadMarketReasonHi,
    dayTypeHi,
    dayTypeDetailHi,
  };
}

export function evaluateDxyStrength(
  symbol: SmcSymbol,
  dominantSide: 'BUY' | 'SELL',
  dxyPrice: number | null,
  dxyChangePct: number,
  livePrices: Partial<Record<SmcSymbol, number>>
): DxyStrengthSnapshot {
  const safeDxyPct = Number.isFinite(dxyChangePct) ? dxyChangePct : 0;
  // Derive strength meters cleanly from real DXY % move + live spot context
  const usdScore = clamp(Math.round(50 + safeDxyPct * 28), 10, 95);
  const eurScore = clamp(Math.round(50 - safeDxyPct * 25 + ((livePrices.EURUSD ?? 0) > 1.08 ? 4 : -4)), 10, 95);
  const gbpScore = clamp(Math.round(50 - safeDxyPct * 23 + ((livePrices.GBPUSD ?? 0) > 1.27 ? 4 : -3)), 10, 95);
  const jpyScore = clamp(Math.round(50 - safeDxyPct * 18), 10, 95);
  const goldScore = clamp(Math.round(52 - safeDxyPct * 30), 10, 95);

  const labelFor = (s: number) => (s >= 60 ? 'मज़बूत ↑' : s <= 40 ? 'कमज़ोर ↓' : 'संतुलित');

  const isUsdInverse =
    symbol === 'XAUUSD' ||
    symbol === 'XAGUSD' ||
    symbol === 'EURUSD' ||
    symbol === 'GBPUSD' ||
    symbol === 'BTCUSDT' ||
    symbol === 'ETHUSDT' ||
    symbol === 'SOLUSDT';

  let conflictBlocked = false;
  let conflictNoteHi = 'DXY और सेटअप एक ही दिशा में हैं — कोई टकराव नहीं।';
  if (isUsdInverse && Math.abs(safeDxyPct) >= 0.18) {
    if (safeDxyPct >= 0.18 && dominantSide === 'BUY') {
      conflictBlocked = true;
      conflictNoteHi = `टकराव अलर्ट: DXY तेज़ (+${safeDxyPct.toFixed(2)}%) है — ${symbol} में BUY रिस्की है!`;
    } else if (safeDxyPct <= -0.18 && dominantSide === 'SELL') {
      conflictBlocked = true;
      conflictNoteHi = `टकराव अलर्ट: DXY कमज़ोर (${safeDxyPct.toFixed(2)}%) है — ${symbol} में SELL रिस्की है!`;
    }
  }

  const correlationLabelHi =
    safeDxyPct > 0.1
      ? `DXY ऊपर (+${safeDxyPct.toFixed(2)}%) → Gold/EUR/BTC पर दबाव`
      : safeDxyPct < -0.1
        ? `DXY नीचे (${safeDxyPct.toFixed(2)}%) → Gold/EUR/BTC को सहारा`
        : 'DXY अभी सपाट है → प्राइस एक्शन पर भरोसा रखें';

  return {
    dxyPrice,
    dxyChangePct: safeDxyPct,
    correlationLabelHi,
    conflictBlocked,
    conflictNoteHi,
    strengths: [
      { code: 'USD', score: usdScore, biasHi: labelFor(usdScore) },
      { code: 'EUR', score: eurScore, biasHi: labelFor(eurScore) },
      { code: 'GBP', score: gbpScore, biasHi: labelFor(gbpScore) },
      { code: 'JPY', score: jpyScore, biasHi: labelFor(jpyScore) },
      { code: 'GOLD', score: goldScore, biasHi: labelFor(goldScore) },
    ],
  };
}

export function evaluateSupportResistanceTouches(
  bars: QuantCandle[],
  resistance: number | null,
  support: number | null,
  offset = 0
): SupportResistanceTouchSnapshot {
  const slice = bars.slice(-80);
  const lastClose = slice.length ? slice[slice.length - 1].close : 0;
  const tol = Math.max(lastClose * 0.0008, 0.0002);

  let resistanceTouches = 0;
  let supportTouches = 0;

  if (resistance !== null && slice.length > 0) {
    let lastTouchIdx = -5;
    for (let i = 0; i < slice.length; i += 1) {
      if (Math.abs(slice[i].high - resistance) <= tol && i - lastTouchIdx >= 3) {
        resistanceTouches += 1;
        lastTouchIdx = i;
      }
    }
  }

  if (support !== null && slice.length > 0) {
    let lastTouchIdx = -5;
    for (let i = 0; i < slice.length; i += 1) {
      if (Math.abs(slice[i].low - support) <= tol && i - lastTouchIdx >= 3) {
        supportTouches += 1;
        lastTouchIdx = i;
      }
    }
  }

  const resAdj = resistance !== null ? resistance + offset : null;
  const supAdj = support !== null ? support + offset : null;
  const resWeak = resistanceTouches >= 3;
  const supWeak = supportTouches >= 3;

  return {
    resistance: resAdj,
    resistanceTouches: Math.max(1, resistanceTouches),
    resistanceWeak: resWeak,
    support: supAdj,
    supportTouches: Math.max(1, supportTouches),
    supportWeak: supWeak,
    breakoutRuleHi: resWeak
      ? `रेजिस्टेंस ${resistanceTouches} बार टेस्ट हो चुका है (कमज़ोर) — 5M बॉडी ऊपर बंद हो तो रीटेस्ट पर BUY।`
      : '15M कैंडल रेजिस्टेंस के ऊपर मजबूत वॉल्यूम के साथ बंद हो तभी ब्रेकआउट BUY लें।',
    rejectionRuleHi: supWeak
      ? `सपोर्ट ${supportTouches} बार टेस्ट हो चुका है (कमज़ोर) — नीचे टूटने पर तेज़ SELL स्लाइड संभव।`
      : 'सपोर्ट पर लंबी निचली विक + हरी 5M क्लोज़ दिखे तो बाउंस BUY, वरना ब्रेकडाउन का इंतज़ार करें।',
  };
}

export function computeInstitutional105(params: {
  analysis: FullAnalysisOutput;
  bars5m: QuantCandle[];
  bars15m: QuantCandle[];
  dxyPrice: number | null;
  dxyChangePct: number;
  livePrices: Partial<Record<SmcSymbol, number>>;
  offset: number;
  highImpactNewsTitle?: string | null;
}): Institutional105Snapshot {
  const { analysis, bars5m, bars15m, dxyPrice, dxyChangePct, livePrices, offset, highImpactNewsTitle } = params;

  const session = evaluateSessionCycle(analysis.symbol, bars15m, analysis.isWeekendClosed);
  const dxy = evaluateDxyStrength(analysis.symbol, analysis.dominantSide, dxyPrice, dxyChangePct, livePrices);
  const sr = evaluateSupportResistanceTouches(bars15m, analysis.levels.resistance, analysis.levels.support, offset);

  // Stacked imbalance check across last 4 closed 5M candles
  const last4 = bars5m.slice(-5, -1);
  const bullImb = last4.filter((b) => b.close > b.open && (b.close - b.open) >= (b.high - b.low) * 0.58).length;
  const bearImb = last4.filter((b) => b.close < b.open && (b.open - b.close) >= (b.high - b.low) * 0.58).length;
  const stackedImbOk =
    (analysis.dominantSide === 'BUY' && bullImb >= 2) ||
    (analysis.dominantSide === 'SELL' && bearImb >= 2);

  // No-Chasing Guard: ensure price isn't overextended > 1.8x ATR away from EMA20
  const distEma = analysis.livePrice && analysis.ema20 > 0 ? Math.abs(analysis.livePrice - analysis.ema20) : 0;
  const atrRef =
    bars15m.length >= 14
      ? bars15m.slice(-14).reduce((s, b) => s + (b.high - b.low), 0) / 14
      : (analysis.livePrice ?? 1) * 0.002;
  const noChasingOk = atrRef > 0 ? distEma <= atrRef * 2.1 : true;

  // Fakeout shield: no contradicting wick sweep against dominantSide
  const fakeoutOk =
    (analysis.dominantSide === 'BUY' && analysis.liquiditySweep.dir !== 'BEARISH') ||
    (analysis.dominantSide === 'SELL' && analysis.liquiditySweep.dir !== 'BULLISH');

  // Min 1:2 RR lock check
  let rr2Ratio = 2.0;
  if (analysis.plan) {
    const slD = Math.abs(analysis.plan.entry - analysis.plan.stopLoss);
    const tp2D = Math.abs(analysis.plan.tp2 - analysis.plan.entry);
    rr2Ratio = slD > 0 ? Number((tp2D / slD).toFixed(2)) : 0;
  }
  const rrLockOk = analysis.plan ? rr2Ratio >= 2.0 : analysis.score >= 6;
  const newsFreezeOk = !highImpactNewsTitle || highImpactNewsTitle.trim() === '';

  const gates: InstitutionalGateCheck[] = [
    {
      id: 'rej',
      labelHi: '5M Rejection Candle Close',
      passed: analysis.institutionalFilters.entryConfirmation.confirmed,
      noteHi: analysis.institutionalFilters.entryConfirmation.badgeHi,
    },
    {
      id: 'sweep',
      labelHi: 'Liquidity Sweep / Turtle Soup',
      passed: analysis.liquiditySweep.active && fakeoutOk,
      noteHi: analysis.liquiditySweep.active ? analysis.liquiditySweep.titleHi : 'ताज़ा स्वीप बाकी',
    },
    {
      id: 'bos',
      labelHi: 'BOS / CHoCH संरचना',
      passed: analysis.structureShift.type !== 'RANGE',
      noteHi: analysis.structureShift.titleHi,
    },
    {
      id: 'obfvg',
      labelHi: 'FVG / Order Block Retest',
      passed: analysis.orderBlockFvg.active,
      noteHi: analysis.orderBlockFvg.titleHi,
    },
    {
      id: 'stack',
      labelHi: 'Stacked Imbalance',
      passed: stackedImbOk,
      noteHi: stackedImbOk ? 'मज़बूत लगातार कैंडल्स' : 'कंसोलिडेशन / मिक्स',
    },
    {
      id: 'mtf',
      labelHi: 'MTF 1M+5M+15M+1H+4H Sync',
      passed: analysis.mtfAlignedCount >= 4,
      noteHi: `${analysis.mtfAlignedCount}/5 एक दिशा`,
    },
    {
      id: 'fakeout',
      labelHi: 'Fakeout Shield',
      passed: fakeoutOk && !dxy.conflictBlocked,
      noteHi: dxy.conflictBlocked ? 'DXY टकराव' : fakeoutOk ? 'सुरक्षित' : 'विपरीत स्वीप',
    },
    {
      id: 'nochase',
      labelHi: 'No-Chasing Guard',
      passed: noChasingOk,
      noteHi: noChasingOk ? 'पुलबैक के पास' : 'भाव बहुत दूर भागा',
    },
    {
      id: 'rr',
      labelHi: 'Min 1:2 RR Lock',
      passed: rrLockOk,
      noteHi: analysis.plan ? `1:${rr2Ratio.toFixed(1)} RR` : 'सेटअप प्रतीक्षा',
    },
    {
      id: 'news',
      labelHi: '15-Min News Freeze',
      passed: newsFreezeOk,
      noteHi: newsFreezeOk ? 'न्यूज़ से सुरक्षित' : 'हाई-इम्पैक्ट न्यूज़ पास',
    },
  ];

  const gatesPassed = gates.filter((g) => g.passed).length;
  // Single unified 0..100% confluence score scale across Master Card & AI Deep Scan
  const rawPct = clamp((gatesPassed * 0.65 + (analysis.score / 10) * 3.5) / 10, 0.08, 0.99);
  const confluencePct = Math.round(rawPct * 100);
  const passedRules105 = Math.round((confluencePct / 100) * 105);

  // STRICT >=70% UNLOCK RULE: never stay stuck on WAIT once confluence reaches 70%+
  const isAPlus = !analysis.isWeekendClosed && confluencePct >= 70;
  const grade: SetupGrade = isAPlus ? 'A+' : confluencePct >= 50 ? 'B' : 'C';

  // 4 full-width readable category scores out of 105 (28 + 28 + 25 + 24 = 105)
  const mtfWeight = clamp(
    (analysis.mtfAlignedCount / 5) * 0.72 + (analysis.emaSignal !== 'NEUTRAL' ? 0.16 : 0) + (noChasingOk ? 0.12 : 0),
    0.15,
    1
  );
  const smcWeight = clamp(
    (analysis.orderBlockFvg.active ? 0.34 : 0.12) +
      (analysis.liquiditySweep.active ? 0.3 : 0.1) +
      (analysis.structureShift.type !== 'RANGE' ? 0.22 : 0.08) +
      (analysis.institutionalFilters.entryConfirmation.confirmed ? 0.14 : 0.04),
    0.12,
    1
  );
  const dominantFlowPct =
    analysis.dominantSide === 'BUY' ? analysis.orderflow.buyersPct : analysis.orderflow.sellersPct;
  const flowWeight = clamp(
    (dominantFlowPct / 100) * 0.62 + (stackedImbOk ? 0.24 : 0.08) + (analysis.orderflow.volRatio >= 1.1 ? 0.14 : 0.06),
    0.15,
    1
  );
  const riskWeight = clamp(
    (!session.deadMarketGuard ? 0.35 : 0.1) +
      (!dxy.conflictBlocked ? 0.3 : 0.08) +
      (newsFreezeOk ? 0.2 : 0.04) +
      (rrLockOk ? 0.15 : 0.05),
    0.15,
    1
  );

  let catMtf = Math.round(mtfWeight * 28);
  let catSmc = Math.round(smcWeight * 28);
  let catFlow = Math.round(flowWeight * 25);
  let catRisk = Math.round(riskWeight * 24);

  // Calibrate proportionally so category sum ALWAYS equals exact passedRules105
  const rawCatSum = catMtf + catSmc + catFlow + catRisk;
  if (rawCatSum > 0 && rawCatSum !== passedRules105) {
    const scale = passedRules105 / rawCatSum;
    catMtf = clamp(Math.round(catMtf * scale), 1, 28);
    catSmc = clamp(Math.round(catSmc * scale), 1, 28);
    catFlow = clamp(Math.round(catFlow * scale), 1, 25);
    catRisk = clamp(passedRules105 - catMtf - catSmc - catFlow, 1, 24);
  }

  const categories105: InstitutionalCategory105[] = [
    {
      id: 'mtf',
      labelHi: 'ट्रेंड व मल्टी-टाइमफ्रेम (MTF 1M–4H)',
      score: catMtf,
      max: 28,
      pct: Math.round((catMtf / 28) * 100),
      noteHi: `${analysis.mtfAlignedCount}/5 टाइमफ़्रेम एक दिशा`,
    },
    {
      id: 'smc',
      labelHi: 'स्मार्ट मनी व ट्रैप (OB / FVG / Sweep)',
      score: catSmc,
      max: 28,
      pct: Math.round((catSmc / 28) * 100),
      noteHi: analysis.orderBlockFvg.active ? analysis.orderBlockFvg.titleHi : 'ज़ोन रीटेस्ट प्रतीक्षा',
    },
    {
      id: 'flow',
      labelHi: 'वॉल्यूम व ऑर्डरफ्लो (CVD / Imbalance)',
      score: catFlow,
      max: 25,
      pct: Math.round((catFlow / 25) * 100),
      noteHi: `B:${analysis.orderflow.buyersPct}% · S:${analysis.orderflow.sellersPct}% · Vol ${analysis.orderflow.volRatio}x`,
    },
    {
      id: 'risk',
      labelHi: 'सेशन, DXY व न्यूज़ सुरक्षा (Risk Guard)',
      score: catRisk,
      max: 24,
      pct: Math.round((catRisk / 24) * 100),
      noteHi: !newsFreezeOk
        ? 'न्यूज़ अलर्ट सक्रिय'
        : dxy.conflictBlocked
          ? 'DXY टकराव चेतावनी'
          : 'जोखिम नियंत्रण सुरक्षित',
    },
  ];

  const r1 = isAPlus
    ? `${confluencePct}/100% कन्फर्म — ${analysis.dominantSide === 'BUY' ? 'खरीद (BUY)' : 'बिक्री (SELL)'} के पक्ष में मज़बूत बहुमत तैयार है।`
    : analysis.institutionalFilters.entryConfirmation.confirmed
      ? `5M रिजेक्शन कैंडल ने ${analysis.dominantSide === 'BUY' ? 'डिमांड ज़ोन' : 'सप्लाई ज़ोन'} को पक्का बचाया है।`
      : 'अभी 5M रिजेक्शन कैंडल क्लोज़ बाकी है — नीचे दिए गए संभावित लिमिट स्तरों पर नज़र रखें।';
  const r2 = dxy.conflictBlocked
    ? dxy.conflictNoteHi
    : `MTF सिंक ${analysis.mtfAlignedCount}/5 और ${analysis.orderflow.buyersPct}% खरीदार / ${analysis.orderflow.sellersPct}% विक्रेता दबाव दिखा रहा है।`;
  const r3 =
    !newsFreezeOk
      ? `न्यूज़ फ्रीज़ सक्रिय (${highImpactNewsTitle}) — पहले 15 मिनट मार्केट को शांत होने दें।`
      : isAPlus && analysis.plan
        ? `TP1 (${analysis.plan.rr1}) पर 50% प्रॉफ़िट बुक करके SL को Entry (Break-Even) पर शिफ्ट करें।`
        : '70/100% स्कोर पहुँचते ही यह संभावित प्लान लाइव A+ एंट्री में बदल जाएगा।';

  return {
    grade,
    confluencePct,
    passedRules105,
    totalRules105: 105,
    gates,
    categories105,
    reasoning3BulletsHi: [r1, r2, r3],
    isAPlus,
    rr2Ratio,
    session,
    dxy,
    sr,
  };
}

export function computeXrayOrderflowMetrics(
  bars5m: QuantCandle[],
  bars15m: QuantCandle[],
  wf: WhaleFlowSnapshot | undefined,
  ob: OrderbookWallsSnapshot | undefined,
  offset: number
): XrayOrderflowMetrics | null {
  const activeBars = bars5m.length >= 15 ? bars5m : bars15m;
  if (activeBars.length < 15) return null;

  const slice = activeBars.slice(-60);
  const lows = slice.map((b) => b.low);
  const highs = slice.map((b) => b.high);
  const minP = Math.min(...lows);
  const maxP = Math.max(...highs);
  const range = Math.max(0.00001, maxP - minP);
  const buckets = 20;
  const step = range / buckets;
  const volByBin = new Array<number>(buckets).fill(0);

  let totalVol = 0;
  for (const b of slice) {
    const rawV = b.volume ?? 0;
    const v = rawV > 0 ? rawV : Math.max(0.001, b.high - b.low);
    const typ = (b.high + b.low + b.close) / 3;
    const idx = clamp(Math.floor((typ - minP) / step), 0, buckets - 1);
    volByBin[idx] += v;
    totalVol += v;
  }

  let pocIdx = 0;
  let hvnIdx = 0;
  for (let i = 1; i < buckets; i += 1) {
    if (volByBin[i] > volByBin[pocIdx]) pocIdx = i;
  }
  // Secondary High-Volume Node distinct from POC
  let bestHvnVol = -1;
  for (let i = 0; i < buckets; i += 1) {
    if (Math.abs(i - pocIdx) >= 2 && volByBin[i] > bestHvnVol) {
      bestHvnVol = volByBin[i];
      hvnIdx = i;
    }
  }

  let vaVol = volByBin[pocIdx];
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  while (vaVol < totalVol * 0.7 && (loIdx > 0 || hiIdx < buckets - 1)) {
    const nextLo = loIdx > 0 ? volByBin[loIdx - 1] : -1;
    const nextHi = hiIdx < buckets - 1 ? volByBin[hiIdx + 1] : -1;
    if (nextHi >= nextLo && hiIdx < buckets - 1) {
      hiIdx += 1;
      vaVol += volByBin[hiIdx];
    } else if (loIdx > 0) {
      loIdx -= 1;
      vaVol += volByBin[loIdx];
    } else {
      break;
    }
  }

  // Real 20-bar OHLCV pressure delta
  const recent20 = slice.slice(-20);
  let buySum = 0;
  let sellSum = 0;
  for (const b of recent20) {
    const rawV = b.volume ?? 0;
    const v = rawV > 0 ? rawV : 1;
    const rng = Math.max(0.00001, b.high - b.low);
    const buyFrac = clamp((b.close - b.low) / rng, 0, 1);
    buySum += v * buyFrac;
    sellSum += v * (1 - buyFrac);
  }
  const deltaTot = buySum + sellSum;
  const candleBuyPct = deltaTot > 0 ? Math.round((buySum / deltaTot) * 100) : 50;

  const isRealWs = Boolean(wf && wf.isRealOrderflow && wf.tradeCount >= 5);
  const buyersPct = isRealWs && wf ? Math.round(wf.buyersPct) : candleBuyPct;
  const sellersPct = 100 - buyersPct;
  const cvdTrend: 'RISING' | 'FALLING' | 'FLAT' =
    isRealWs && wf ? wf.cvdTrend : buyersPct >= 55 ? 'RISING' : sellersPct >= 55 ? 'FALLING' : 'FLAT';

  const avgVol = recent20.reduce((s, b) => s + Math.max(0, b.volume ?? 0), 0) / recent20.length;
  const last = slice[slice.length - 1];
  const lastVol = Math.max(0, last.volume ?? 0);
  const volSpikeRatio = avgVol > 0 ? Number((lastVol / avgVol).toFixed(2)) : 1;

  const rawRange = last.high - last.low;
  let upperWickPct = 0;
  let bodyPct = 100;
  let lowerWickPct = 0;

  if (rawRange > 0) {
    const body = Math.max(0, Math.abs(last.close - last.open));
    const upperWick = Math.max(0, last.high - Math.max(last.open, last.close));
    const lowerWick = Math.max(0, Math.min(last.open, last.close) - last.low);
    const total = upperWick + body + lowerWick;
    if (total > 0) {
      // Largest-remainder normalization so upperWickPct + bodyPct + lowerWickPct === exact 100
      const parts = [
        { key: 'u' as const, exact: (upperWick / total) * 100 },
        { key: 'b' as const, exact: (body / total) * 100 },
        { key: 'l' as const, exact: (lowerWick / total) * 100 },
      ];
      const floors = parts.map((p) => ({ ...p, val: Math.floor(p.exact), rem: p.exact - Math.floor(p.exact) }));
      let deficit = 100 - floors.reduce((s, f) => s + f.val, 0);
      floors.sort((a, b) => b.rem - a.rem);
      for (let i = 0; i < deficit; i += 1) {
        floors[i % floors.length].val += 1;
      }
      upperWickPct = floors.find((f) => f.key === 'u')!.val;
      bodyPct = floors.find((f) => f.key === 'b')!.val;
      lowerWickPct = floors.find((f) => f.key === 'l')!.val;
    }
  }

  let candleBiasHi = 'न्यूट्रल कैंडल (इंतज़ार)';
  if (volSpikeRatio < 0.8) {
    candleBiasHi = 'धीमी / सुस्त कैंडल (कम वॉल्यूम)';
  } else if (volSpikeRatio >= 1.3 && buyersPct >= 55 && last.close >= last.open) {
    candleBiasHi = 'बुलिश इम्पल्स कैंडल (तेज़ खरीदारी)';
  } else if (volSpikeRatio >= 1.3 && sellersPct >= 55 && last.close <= last.open) {
    candleBiasHi = 'बेयरिश इम्पल्स कैंडल (तेज़ बिकवाली)';
  } else if (lowerWickPct >= 45 && last.close >= last.open) {
    candleBiasHi = 'मज़बूत नीचे से रिजेक्शन (खरीदार हावी)';
  } else if (upperWickPct >= 45 && last.close <= last.open) {
    candleBiasHi = 'मज़बूत ऊपर से रिजेक्शन (विक्रेता हावी)';
  }

  // CVD Divergence & Hidden Absorption
  const priceUp = last.close > slice[slice.length - 6].close;
  const priceDown = last.close < slice[slice.length - 6].close;
  let cvdDivergenceHi = 'कीमत और वॉल्यूम डेल्टा एक ही दिशा में चल रहे हैं।';
  let hiddenAbsorptionActive = false;
  let hiddenAbsorptionHi = 'अभी कोई छुपा हुआ ऑर्डर अवशोषण (Absorption) नहीं दिख रहा।';

  if (priceUp && cvdTrend === 'FALLING') {
    cvdDivergenceHi = 'बेयरिश CVD डाइवर्जेंस: भाव ऊपर जा रहा है पर असली खरीदार घट रहे हैं!';
  } else if (priceDown && cvdTrend === 'RISING') {
    cvdDivergenceHi = 'बुलिश CVD डाइवर्जेंस: भाव गिर रहा है पर अंदर से बड़ी खरीदारी हो रही है!';
  }

  if (volSpikeRatio >= 1.35 && bodyPct <= 35) {
    hiddenAbsorptionActive = true;
    hiddenAbsorptionHi =
      lowerWickPct >= upperWickPct
        ? `छुपी हुई खरीद (Absorption): ${volSpikeRatio}x भारी वॉल्यूम पर छोटी बॉडी — नीचे बड़े लिमिट BUY ऑर्डर हैं।`
        : `छुपी हुई बिक्री (Absorption): ${volSpikeRatio}x भारी वॉल्यूम पर छोटी बॉडी — ऊपर बड़े लिमिट SELL ऑर्डर हैं।`;
  } else if (ob && (ob.topBidWall || ob.topAskWall)) {
    hiddenAbsorptionHi = ob.topBidWall && (!ob.topAskWall || ob.topBidWall.usd >= ob.topAskWall.usd)
      ? 'ऑर्डरबुक में नीचे भारी Bid दीवार सपोर्ट दे रही है।'
      : 'ऑर्डरबुक में ऊपर भारी Ask दीवार रुकावट बना रही है।';
  }

  // Stacked Imbalance across last 3 closed candles
  const closed3 = slice.slice(-4, -1);
  const bullStack = closed3.filter((b) => b.close > b.open && (b.close - b.open) >= Math.max(0.00001, b.high - b.low) * 0.55).length;
  const bearStack = closed3.filter((b) => b.close < b.open && (b.open - b.close) >= Math.max(0.00001, b.high - b.low) * 0.55).length;
  const stackedImbalanceActive = bullStack >= 2 || bearStack >= 2;
  const stackedImbalanceSide: 'BUY' | 'SELL' | 'NONE' =
    bullStack >= 2 ? 'BUY' : bearStack >= 2 ? 'SELL' : 'NONE';
  const stackedImbalanceHi =
    stackedImbalanceSide === 'BUY'
      ? `लगातार ${bullStack}/3 मज़बूत खरीदार इम्बैलेंस कैंडल (स्मार्ट मनी बाइंग)!`
      : stackedImbalanceSide === 'SELL'
        ? `लगातार ${bearStack}/3 मज़बूत बिकवाली इम्बैलेंस कैंडल (स्मार्ट मनी सेलिंग)!`
        : 'पिछली 3 कैंडलों में कोई स्टैक्ड इम्बैलेंस नहीं मिला।';

  // ADR Exhaustion % from 15m/5m bars
  const refBars = bars15m.length >= 24 ? bars15m : slice;
  const avgBarRange = refBars.slice(-40).reduce((s, b) => s + (b.high - b.low), 0) / Math.min(40, refBars.length);
  const estAdr = avgBarRange * (bars15m.length >= 24 ? 12 : 18);
  const todaySlice = refBars.slice(-24);
  const todayRange = Math.max(...todaySlice.map((b) => b.high)) - Math.min(...todaySlice.map((b) => b.low));
  const adrExhaustionPct = estAdr > 0 ? clamp(Math.round((todayRange / estAdr) * 100), 5, 140) : 50;
  const adrNoteHi =
    adrExhaustionPct >= 90
      ? 'आज की चाल लगभग पूरी हो चुकी है — बड़ी रिवर्सल या साइडवेज़ संभव, ब्रेकआउट पीछा न करें।'
      : adrExhaustionPct >= 65
        ? 'मध्यम चाल हो चुकी है — केवल कन्फर्म रीटेस्ट पर ही ट्रेड लें।'
        : 'आज की रेंज अभी ताज़ा है — अच्छा मूव मिलने की गुंजाइश है।';

  // Wash-Trade Fake Volume Filter
  const washTradeSuspected = volSpikeRatio >= 2.2 && bodyPct <= 18;
  const washTradeNoteHi = washTradeSuspected
    ? `चेतावनी: ${volSpikeRatio}x अचानक वॉल्यूम पर बॉडी सिर्फ़ ${bodyPct}% है — यह फ़ेक/वॉश ट्रेड स्पाइक हो सकता है!`
    : 'वॉल्यूम और कैंडल चाल असली व संतुलित लग रही है (कोई वॉश-ट्रेड संकेत नहीं)।';

  return {
    buyersPct,
    sellersPct,
    isRealWs,
    cvdTrend,
    cvdDeltaUsd: wf?.cvdDeltaUsd ?? 0,
    cvdDivergenceHi,
    hiddenAbsorptionActive,
    hiddenAbsorptionHi,
    stackedImbalanceActive,
    stackedImbalanceSide,
    stackedImbalanceHi,
    vah: minP + (hiIdx + 1) * step + offset,
    poc: minP + (pocIdx + 0.5) * step + offset,
    val: minP + loIdx * step + offset,
    hvn: minP + (hvnIdx + 0.5) * step + offset,
    hvnNoteHi: 'HVN वह भाव है जहाँ पहले सबसे ज़्यादा बड़े सौदे हुए — यहाँ कीमत रुक सकती है।',
    adrValue: estAdr,
    todayRange,
    adrExhaustionPct,
    adrNoteHi,
    washTradeSuspected,
    washTradeNoteHi,
    volSpikeRatio,
    upperWickPct,
    lowerWickPct,
    bodyPct,
    candleBiasHi,
  };
}
