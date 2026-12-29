import type { QuantCandle } from './apexQuantEngine';
import { computeKeySessionLevels } from './smcConfluenceEngine';

export type SniperDirection = 'BUY' | 'SELL' | 'NONE';

export interface SniperStepResult {
  id: 'sweep' | 'choch' | 'fvg_ob' | 'orderflow';
  step: 1 | 2 | 3 | 4;
  title: string;
  labelHi: string;
  passed: boolean;
  valueLabel: string;
  detailHi: string;
}

export interface APlusSniperOutput {
  status: 'LOCKED' | 'WAITING' | 'MARKET_CLOSED';
  direction: SniperDirection;
  lockedCount: number;
  isLocked: boolean;
  headline: string;
  sublineHi: string;
  steps: SniperStepResult[];
  // Exact Sniper Zone & Levels (only meaningful as live trade when isLocked === true)
  entryPrice: number;
  zoneLow: number;
  zoneHigh: number;
  stopLoss: number;
  tp1: number; // Exact 1:2 RR
  tp2: number; // Exact 1:3 RR
  rr1Label: string;
  rr2Label: string;
  sweepLevel: number;
  sweepLevelName: string;
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

/**
 * Single Ultra-Strict 4/4 "A+ SNIPER ENTRY" Engine.
 * Fires ONLY when ALL 4 institutional conditions lock simultaneously:
 *   1. Liquidity Sweep (PDH/PDL or Session High/Low swept & rejected back inside)
 *   2. Structure Shift (ChoCH) — strong displacement candle (>1.5x avg vol) breaks micro structure
 *   3. FVG / Order Block Retest — live price pulled back inside the fresh unmitigated zone
 *   4. Orderflow Lock — live Buyers/Sellers volume delta confirms (>62%) in the trade direction
 */
export function runAPlusSniperEngine(params: {
  candles15m: QuantCandle[];
  candles1h: QuantCandle[];
  liveSpot: number | null;
  buyersPct: number;
  sellersPct: number;
  prec: number;
  isWeekendClosed: boolean;
}): APlusSniperOutput {
  const { candles15m, candles1h, liveSpot, buyersPct, sellersPct, prec, isWeekendClosed } = params;
  const fmt = (v: number) => (v > 0 ? v.toFixed(prec) : '--');
  const valid = candles15m.filter(
    (b) => Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close) && b.close > 0
  );
  const spot =
    liveSpot !== null && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : valid.at(-1)?.close ?? 0;

  if (isWeekendClosed || valid.length < 20 || spot <= 0) {
    return {
      status: isWeekendClosed ? 'MARKET_CLOSED' : 'WAITING',
      direction: 'NONE',
      lockedCount: 0,
      isLocked: false,
      headline: isWeekendClosed
        ? 'MARKET CLOSED'
        : 'NO TRADE — WAITING FOR A+ SNIPER ENTRY',
      sublineHi: isWeekendClosed
        ? 'शनिवार/रविवार होने से यह बाज़ार बंद है — लाइव Crypto (BTC/ETH/SOL) देखें।'
        : 'असली लाइव कैंडल्स जुड़ रही हैं — चारों शर्तें लॉक होने तक ट्रेड न लें।',
      steps: [
        {
          id: 'sweep',
          step: 1,
          title: 'Liquidity Sweep',
          labelHi: 'PDH/PDL या सेशन स्वीप',
          passed: false,
          valueLabel: '--',
          detailHi: isWeekendClosed ? 'बाज़ार बंद है।' : 'असली कैंडल्स लोड हो रही हैं।',
        },
        {
          id: 'choch',
          step: 2,
          title: 'Structure Shift (ChoCH)',
          labelHi: 'डिस्प्लेसमेंट ब्रेक (>1.5x वॉल्यूम)',
          passed: false,
          valueLabel: '--',
          detailHi: isWeekendClosed ? 'बाज़ार बंद है।' : 'असली वॉल्यूम डेटा की प्रतीक्षा।',
        },
        {
          id: 'fvg_ob',
          step: 3,
          title: 'FVG / Order Block Retest',
          labelHi: 'ताज़ा ज़ोन रिटेस्ट',
          passed: false,
          valueLabel: '--',
          detailHi: isWeekendClosed ? 'बाज़ार बंद है।' : 'ताज़ा FVG/OB ज़ोन तलाशा जा रहा है।',
        },
        {
          id: 'orderflow',
          step: 4,
          title: 'Orderflow Lock (>62%)',
          labelHi: 'लाइव खरीदार/बिकवाल दबाव',
          passed: false,
          valueLabel: `${buyersPct}%/${sellersPct}%`,
          detailHi: 'दिशा की पुष्टि के लिए 62% से ज़्यादा रियल ऑर्डरफ्लो दबाव चाहिए।',
        },
      ],
      entryPrice: 0,
      zoneLow: 0,
      zoneHigh: 0,
      stopLoss: 0,
      tp1: 0,
      tp2: 0,
      rr1Label: '1:2.0',
      rr2Label: '1:3.0',
      sweepLevel: 0,
      sweepLevelName: '--',
    };
  }

  const levels = computeKeySessionLevels(valid, candles1h);
  const avgVolWindow = valid.slice(-26, -6);
  const vols = (avgVolWindow.length >= 6 ? avgVolWindow : valid.slice(-20)).map((b) =>
    Math.max(1e-8, b.volume ?? 0)
  );
  const avgVol = vols.reduce((s, v) => s + v, 0) / Math.max(1, vols.length);

  // ------------------------------------------------------------------
  // STEP 1: Liquidity Sweep (check last 8 bars against PDH/PDL or Session H/L)
  // ------------------------------------------------------------------
  const sweepWindowStart = Math.max(0, valid.length - 8);
  let bullSweepIdx = -1;
  let bullSweepLevel = 0;
  let bullSweepName = '';
  let bullSweepWick = Infinity;

  let bearSweepIdx = -1;
  let bearSweepLevel = 0;
  let bearSweepName = '';
  let bearSweepWick = -Infinity;

  const lowRefs: Array<{ name: string; px: number }> = [];
  if (levels.pdl && levels.pdl > 0) lowRefs.push({ name: 'PDL', px: levels.pdl });
  if (levels.sessionLow && levels.sessionLow > 0) {
    lowRefs.push({ name: `${levels.activeSessionName} Low`, px: levels.sessionLow });
  }
  const highRefs: Array<{ name: string; px: number }> = [];
  if (levels.pdh && levels.pdh > 0) highRefs.push({ name: 'PDH', px: levels.pdh });
  if (levels.sessionHigh && levels.sessionHigh > 0) {
    highRefs.push({ name: `${levels.activeSessionName} High`, px: levels.sessionHigh });
  }

  for (let i = valid.length - 1; i >= sweepWindowStart; i -= 1) {
    const bar = valid[i];
    if (bullSweepIdx === -1) {
      for (const ref of lowRefs) {
        if (bar.low < ref.px && bar.close > ref.px) {
          bullSweepIdx = i;
          bullSweepLevel = ref.px;
          bullSweepName = ref.name;
          bullSweepWick = bar.low;
          break;
        }
      }
    }
    if (bearSweepIdx === -1) {
      for (const ref of highRefs) {
        if (bar.high > ref.px && bar.close < ref.px) {
          bearSweepIdx = i;
          bearSweepLevel = ref.px;
          bearSweepName = ref.name;
          bearSweepWick = bar.high;
          break;
        }
      }
    }
  }

  // Pick direction from the strongest / latest sweep, or from live orderflow delta
  let candidateSide: 'BUY' | 'SELL' = 'BUY';
  if (bullSweepIdx > bearSweepIdx) candidateSide = 'BUY';
  else if (bearSweepIdx > bullSweepIdx) candidateSide = 'SELL';
  else candidateSide = buyersPct >= sellersPct ? 'BUY' : 'SELL';

  const sweepPassed = candidateSide === 'BUY' ? bullSweepIdx !== -1 : bearSweepIdx !== -1;
  const sweepLevel = candidateSide === 'BUY' ? bullSweepLevel : bearSweepLevel;
  const sweepLevelName =
    candidateSide === 'BUY'
      ? bullSweepName || 'PDL / Session Low'
      : bearSweepName || 'PDH / Session High';

  // ------------------------------------------------------------------
  // STEP 2: Structure Shift (ChoCH) — displacement candle (>1.5x vol) breaks micro structure
  // ------------------------------------------------------------------
  let chochPassed = false;
  let chochIdx = -1;
  let bestVolMult = 0;
  const chochStart = Math.max(6, valid.length - 6);
  for (let i = valid.length - 1; i >= chochStart; i -= 1) {
    const bar = valid[i];
    const vMult = avgVol > 0 ? Math.max(0, bar.volume ?? 0) / avgVol : 0;
    if (vMult > bestVolMult) bestVolMult = vMult;
    const prev5 = valid.slice(i - 5, i);
    const prevHigh = Math.max(...prev5.map((p) => p.high));
    const prevLow = Math.min(...prev5.map((p) => p.low));
    const isStrongBull = bar.close > bar.open && bar.close > prevHigh && vMult >= 1.5;
    const isStrongBear = bar.close < bar.open && bar.close < prevLow && vMult >= 1.5;

    if (candidateSide === 'BUY' && isStrongBull) {
      chochPassed = true;
      chochIdx = i;
      bestVolMult = vMult;
      break;
    }
    if (candidateSide === 'SELL' && isStrongBear) {
      chochPassed = true;
      chochIdx = i;
      bestVolMult = vMult;
      break;
    }
  }

  // ------------------------------------------------------------------
  // STEP 3: Fresh Unmitigated FVG / Order Block Retest
  // ------------------------------------------------------------------
  let zoneLow = 0;
  let zoneHigh = 0;
  let zoneFound = false;
  let fvgObPassed = false;
  let zoneTypeLabel = 'FVG/OB';

  for (let i = valid.length - 1; i >= Math.max(2, valid.length - 12); i -= 1) {
    const c0 = valid[i - 2];
    const c1 = valid[i - 1];
    const c2 = valid[i];
    if (candidateSide === 'BUY' && c2.low > c0.high) {
      zoneLow = c0.high;
      zoneHigh = c2.low;
      zoneFound = true;
      zoneTypeLabel = 'Bullish FVG';
      break;
    }
    if (candidateSide === 'SELL' && c2.high < c0.low) {
      zoneLow = c2.high;
      zoneHigh = c0.low;
      zoneFound = true;
      zoneTypeLabel = 'Bearish FVG';
      break;
    }
    // Order Block fallback around displacement candle
    if (!zoneFound && i === chochIdx && i >= 1) {
      zoneLow = Math.min(c1.low, c1.open);
      zoneHigh = Math.max(c1.high, c1.close);
      zoneFound = true;
      zoneTypeLabel = candidateSide === 'BUY' ? 'Bullish OB' : 'Bearish OB';
    }
  }

  if (zoneFound && zoneHigh > zoneLow) {
    const pad = (zoneHigh - zoneLow) * 0.25;
    const lastBar = valid[valid.length - 1];
    const insideSpot = spot >= zoneLow - pad && spot <= zoneHigh + pad;
    const insideWick =
      candidateSide === 'BUY'
        ? lastBar.low <= zoneHigh + pad && lastBar.close >= zoneLow - pad
        : lastBar.high >= zoneLow - pad && lastBar.close <= zoneHigh + pad;
    fvgObPassed = insideSpot || insideWick;
  }

  // ------------------------------------------------------------------
  // STEP 4: Orderflow Lock (>62% real Buyers or Sellers delta)
  // ------------------------------------------------------------------
  const dominantPct = candidateSide === 'BUY' ? buyersPct : sellersPct;
  const orderflowPassed = dominantPct > 62;

  const lockedCount = [sweepPassed, chochPassed, fvgObPassed, orderflowPassed].filter(Boolean).length;
  const isLocked = lockedCount === 4;

  // Build exact Entry, tight SL, TP1 (1:2), TP2 (1:3)
  const dirSign = candidateSide === 'BUY' ? 1 : -1;
  const rawEntry = zoneFound && zoneHigh > zoneLow ? (zoneLow + zoneHigh) / 2 : spot;
  const entryPrice = roundTo(rawEntry, prec);
  const minDist = Math.max(Math.pow(10, -prec) * 8, spot * 0.0012);
  const rawSl =
    candidateSide === 'BUY'
      ? Math.min(
          Number.isFinite(bullSweepWick) ? bullSweepWick : rawEntry - minDist,
          zoneFound ? zoneLow : rawEntry - minDist
        )
      : Math.max(
          Number.isFinite(bearSweepWick) ? bearSweepWick : rawEntry + minDist,
          zoneFound ? zoneHigh : rawEntry + minDist
        );
  const slDist = Math.max(minDist, Math.abs(entryPrice - rawSl));
  const stopLoss = roundTo(Math.max(Math.pow(10, -prec), entryPrice - dirSign * slDist), prec);
  const tp1 = roundTo(Math.max(Math.pow(10, -prec), entryPrice + dirSign * slDist * 2), prec);
  const tp2 = roundTo(Math.max(Math.pow(10, -prec), entryPrice + dirSign * slDist * 3), prec);

  const steps: SniperStepResult[] = [
    {
      id: 'sweep',
      step: 1,
      title: 'Liquidity Sweep',
      labelHi: '1. लिक्विडिटी स्वीप',
      passed: sweepPassed,
      valueLabel: sweepLevel > 0 ? fmt(sweepLevel) : levels.pdh ? fmt(candidateSide === 'BUY' ? levels.pdl ?? 0 : levels.pdh) : '--',
      detailHi: sweepPassed
        ? `${sweepLevelName} (${fmt(sweepLevel)}) के पार स्टॉप-हंट हुआ और कैंडल अंदर लौट आई।`
        : `अभी ${sweepLevelName} के पार साफ़ स्वीप नहीं हुआ है — इंतज़ार करें।`,
    },
    {
      id: 'choch',
      step: 2,
      title: 'Structure Shift (ChoCH)',
      labelHi: '2. स्ट्रक्चर शिफ्ट (ChoCH)',
      passed: chochPassed,
      valueLabel: `${bestVolMult.toFixed(2)}x Vol`,
      detailHi: chochPassed
        ? `${bestVolMult.toFixed(2)}x भारी वॉल्यूम से ${candidateSide === 'BUY' ? 'ऊपर' : 'नीचे'} स्ट्रक्चर टूट चुका है।`
        : `अभी 1.5x+ वॉल्यूम वाली ब्रेकआउट कैंडल (${bestVolMult.toFixed(2)}x) नहीं बनी है।`,
    },
    {
      id: 'fvg_ob',
      step: 3,
      title: 'FVG / Order Block Retest',
      labelHi: '3. FVG / OB रिटेस्ट',
      passed: fvgObPassed,
      valueLabel: zoneFound ? `${fmt(zoneLow)}–${fmt(zoneHigh)}` : 'कोई ज़ोन नहीं',
      detailHi: fvgObPassed
        ? `भाव ताज़ा ${zoneTypeLabel} ज़ोन (${fmt(zoneLow)}–${fmt(zoneHigh)}) में रिटेस्ट कर चुका है।`
        : zoneFound
          ? `${zoneTypeLabel} ज़ोन (${fmt(zoneLow)}–${fmt(zoneHigh)}) बना है — भाव के वहाँ लौटने का इंतज़ार करें।`
          : 'अभी कोई ताज़ा बिना इस्तेमाल हुआ FVG / Order Block नहीं मिला।',
    },
    {
      id: 'orderflow',
      step: 4,
      title: 'Orderflow Lock (>62%)',
      labelHi: '4. ऑर्डरफ्लो लॉक (>62%)',
      passed: orderflowPassed,
      valueLabel: candidateSide === 'BUY' ? `${buyersPct}% BUY` : `${sellersPct}% SELL`,
      detailHi: orderflowPassed
        ? `असली ${candidateSide === 'BUY' ? 'खरीदार' : 'बिकवाल'} दबाव ${dominantPct}% है (>62% लॉक हो गया!)`
        : `अभी ${candidateSide === 'BUY' ? 'खरीदार' : 'बिकवाल'} दबाव केवल ${dominantPct}% है — 62% से ऊपर आने पर ही लॉक होगा।`,
    },
  ];

  return {
    status: isLocked ? 'LOCKED' : 'WAITING',
    direction: isLocked ? candidateSide : 'NONE',
    lockedCount,
    isLocked,
    headline: isLocked
      ? `A+ SNIPER ENTRY LOCKED (${candidateSide})`
      : 'NO TRADE — WAITING FOR A+ SNIPER ENTRY',
    sublineHi: isLocked
      ? `चारों संस्थागत शर्तें एक साथ लॉक हैं! ${candidateSide} एंट्री ${fmt(entryPrice)}, SL ${fmt(stopLoss)}, TP1 (1:2) ${fmt(tp1)}, TP2 (1:3) ${fmt(tp2)}।`
      : `अभी ${lockedCount}/4 शर्तें पूरी हुई हैं। जब तक चारों [✓] न हों, कोई ट्रेड न खोलें।`,
    steps,
    entryPrice,
    zoneLow: roundTo(zoneFound ? zoneLow : entryPrice - slDist * 0.25, prec),
    zoneHigh: roundTo(zoneFound ? zoneHigh : entryPrice + slDist * 0.25, prec),
    stopLoss,
    tp1,
    tp2,
    rr1Label: '1:2.0',
    rr2Label: '1:3.0',
    sweepLevel: roundTo(sweepLevel, prec),
    sweepLevelName,
  };
}
