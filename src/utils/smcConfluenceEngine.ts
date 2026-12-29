import type { QuantCandle } from './apexQuantEngine';
import type { SmcSymbol } from '../components/ProSmcTerminal';

export interface RetailTrapSignal {
  active: boolean;
  type: 'BULL_TRAP_SELL' | 'BEAR_TRAP_BUY' | 'NONE';
  title: string;
  levelLabel: string;
  sweepLevel: number;
  detailHi: string;
}

export interface SmartMoneyAbsorptionSignal {
  active: boolean;
  side: 'BULLISH' | 'BEARISH' | 'NONE';
  title: string;
  volMultiplier: number;
  bodyRatioPct: number;
  detailHi: string;
}

export interface SmtDivergenceSignal {
  available: boolean;
  correlatedSymbol: SmcSymbol | null;
  correlatedLabel: string;
  type: 'BULLISH_SMT' | 'BEARISH_SMT' | 'NONE';
  title: string;
  detailHi: string;
}

export interface DxyFilterResult {
  dxyPrice: number | null;
  dxyChangePct: number;
  supportsSide: 'BUY' | 'SELL' | 'NEUTRAL';
  okForTradeSide: boolean;
  labelHi: string;
}

export interface KeySessionLevels {
  pdh: number | null;
  pdl: number | null;
  nyMidnightOpen: number | null;
  sessionHigh: number | null;
  sessionLow: number | null;
  activeSessionName: 'Asia' | 'London' | 'NY';
}

export function getCorrelatedSymbol(sym: SmcSymbol): { symbol: SmcSymbol; label: string } | null {
  if (sym === 'BTCUSDT') return { symbol: 'ETHUSDT', label: 'ETH/USDT' };
  if (sym === 'ETHUSDT') return { symbol: 'BTCUSDT', label: 'BTC/USDT' };
  if (sym === 'SOLUSDT') return { symbol: 'BTCUSDT', label: 'BTC/USDT' };
  if (sym === 'XAUUSD') return { symbol: 'XAGUSD', label: 'XAG/USD' };
  if (sym === 'XAGUSD') return { symbol: 'XAUUSD', label: 'XAU/USD' };
  if (sym === 'EURUSD') return { symbol: 'GBPUSD', label: 'GBP/USD' };
  if (sym === 'GBPUSD') return { symbol: 'EURUSD', label: 'EUR/USD' };
  return null;
}

function getBarTimeSec(b: QuantCandle): number {
  const raw = Number((b as { time?: number }).time ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw > 10_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
}

export function computeKeySessionLevels(
  candles15m: QuantCandle[],
  candles1h: QuantCandle[]
): KeySessionLevels {
  const nowSec = Math.floor(Date.now() / 1000);
  const nowDate = new Date(nowSec * 1000);
  const hourUtc = nowDate.getUTCHours();
  const activeSessionName: 'Asia' | 'London' | 'NY' =
    hourUtc < 7 ? 'Asia' : hourUtc < 13 ? 'London' : 'NY';

  const startOfTodayUtc =
    Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()) / 1000;
  const startOfYesterdayUtc = startOfTodayUtc - 86_400;

  // PDH / PDL from prior UTC day using 1h (fallback to 15m)
  const srcForDaily = candles1h.length >= 24 ? candles1h : candles15m;
  const prevDayBars = srcForDaily.filter((b) => {
    const t = getBarTimeSec(b);
    return t >= startOfYesterdayUtc && t < startOfTodayUtc;
  });
  let pdh: number | null = null;
  let pdl: number | null = null;
  if (prevDayBars.length >= 4) {
    pdh = Math.max(...prevDayBars.map((b) => b.high));
    pdl = Math.min(...prevDayBars.map((b) => b.low));
  } else if (srcForDaily.length >= 20) {
    const fallbackPrev = srcForDaily.slice(-48, -12);
    if (fallbackPrev.length >= 4) {
      pdh = Math.max(...fallbackPrev.map((b) => b.high));
      pdl = Math.min(...fallbackPrev.map((b) => b.low));
    }
  }

  // NY Midnight Open (00:00 America/New_York ~ 05:00 UTC in winter / 04:00 UTC in summer)
  const todayBars15 = candles15m.filter((b) => getBarTimeSec(b) >= startOfTodayUtc);
  const nyMidnightBar =
    todayBars15.find((b) => {
      const h = new Date(getBarTimeSec(b) * 1000).getUTCHours();
      return h === 5;
    }) ?? todayBars15[0];
  const nyMidnightOpen = nyMidnightBar ? nyMidnightBar.open : null;

  // Rolling active session High/Low excluding the last 3 bars (so sweep detection is clean)
  const priorSessionBars = candles15m.slice(-36, -3);
  let sessionHigh: number | null = null;
  let sessionLow: number | null = null;
  if (priorSessionBars.length >= 6) {
    sessionHigh = Math.max(...priorSessionBars.map((b) => b.high));
    sessionLow = Math.min(...priorSessionBars.map((b) => b.low));
  }

  return {
    pdh,
    pdl,
    nyMidnightOpen,
    sessionHigh,
    sessionLow,
    activeSessionName,
  };
}

export function detectRetailTrap(
  candles15m: QuantCandle[],
  candles1h: QuantCandle[],
  prec: number
): RetailTrapSignal {
  const levels = computeKeySessionLevels(candles15m, candles1h);
  const recent = candles15m.slice(-3);
  const fmt = (v: number) => v.toFixed(prec);

  const highCandidates: Array<{ label: string; price: number }> = [];
  if (levels.pdh !== null && levels.pdh > 0) highCandidates.push({ label: 'PDH', price: levels.pdh });
  if (levels.sessionHigh !== null && levels.sessionHigh > 0) {
    highCandidates.push({ label: `${levels.activeSessionName} High`, price: levels.sessionHigh });
  }

  const lowCandidates: Array<{ label: string; price: number }> = [];
  if (levels.pdl !== null && levels.pdl > 0) lowCandidates.push({ label: 'PDL', price: levels.pdl });
  if (levels.sessionLow !== null && levels.sessionLow > 0) {
    lowCandidates.push({ label: `${levels.activeSessionName} Low`, price: levels.sessionLow });
  }

  // Check newest bar backward so latest sweep wins
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const bar = recent[i];
    for (const lvl of highCandidates) {
      if (bar.high > lvl.price && bar.close < lvl.price) {
        return {
          active: true,
          type: 'BULL_TRAP_SELL',
          title: 'RETAIL BULL TRAP (SELL)',
          levelLabel: lvl.label,
          sweepLevel: Number(lvl.price.toFixed(prec)),
          detailHi: `${lvl.label} (${fmt(lvl.price)}) के ऊपर विक मारकर स्टॉप-हंट हुआ और कैंडल वापस अंदर बंद हुई — यह रिटेल खरीदारों का फंदा है!`,
        };
      }
    }
    for (const lvl of lowCandidates) {
      if (bar.low < lvl.price && bar.close > lvl.price) {
        return {
          active: true,
          type: 'BEAR_TRAP_BUY',
          title: 'RETAIL BEAR TRAP (BUY)',
          levelLabel: lvl.label,
          sweepLevel: Number(lvl.price.toFixed(prec)),
          detailHi: `${lvl.label} (${fmt(lvl.price)}) के नीचे विक मारकर स्टॉप-लॉस उड़ाए गए और कैंडल वापस ऊपर बंद हुई — यह रिटेल बिकवालों का फंदा है!`,
        };
      }
    }
  }

  return {
    active: false,
    type: 'NONE',
    title: 'अभी कोई स्टॉप-हंट फंदा नहीं',
    levelLabel: levels.pdh ? `PDH ${fmt(levels.pdh)}` : `${levels.activeSessionName} ज़ोन`,
    sweepLevel: levels.pdh ?? levels.sessionHigh ?? 0,
    detailHi:
      levels.pdh && levels.pdl
        ? `नज़र रखें: PDH ${fmt(levels.pdh)} और PDL ${fmt(levels.pdl)} पर लिक्विडिटी स्वीप होने का इंतज़ार करें।`
        : 'PDH/PDL और सेशन हाई-लो पर असली लिक्विडिटी स्वीप दिखते ही अलर्ट आएगा।',
  };
}

export function detectSmartMoneyAbsorption(candles15m: QuantCandle[]): SmartMoneyAbsorptionSignal {
  if (candles15m.length < 15) {
    return {
      active: false,
      side: 'NONE',
      title: 'डेटा जुड़ रहा है',
      volMultiplier: 1,
      bodyRatioPct: 0,
      detailHi: 'असली वॉल्यूम एब्ज़ॉर्प्शन जाँचने के लिए 15+ कैंडल्स लोड हो रही हैं।',
    };
  }

  const baseSlice = candles15m.slice(-23, -3);
  const vols = (baseSlice.length >= 6 ? baseSlice : candles15m.slice(-20)).map((b) =>
    Math.max(1, b.volume ?? 0)
  );
  const avgVol = vols.reduce((s, v) => s + v, 0) / Math.max(1, vols.length);
  const recent = candles15m.slice(-3);

  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const bar = recent[i];
    const range = Math.max(1e-8, bar.high - bar.low);
    const body = Math.abs(bar.close - bar.open);
    const bodyRatio = body / range;
    const vol = Math.max(1, bar.volume ?? 0);
    const volMult = avgVol > 0 ? vol / avgVol : 1;

    if (volMult >= 1.8 && bodyRatio <= 0.35) {
      const closePos = (bar.close - bar.low) / range;
      const isBullish = closePos >= 0.5;
      return {
        active: true,
        side: isBullish ? 'BULLISH' : 'BEARISH',
        title: 'SMART MONEY ABSORPTION',
        volMultiplier: Number(volMult.toFixed(2)),
        bodyRatioPct: Math.round(bodyRatio * 100),
        detailHi: isBullish
          ? `${volMult.toFixed(2)}x भारी वॉल्यूम पर छोटी बॉडी (${Math.round(bodyRatio * 100)}%) — बड़े खरीदार (Smart Money) रिटेल बिकवाली को चुपचाप सोख रहे हैं।`
          : `${volMult.toFixed(2)}x भारी वॉल्यूम पर छोटी बॉडी (${Math.round(bodyRatio * 100)}%) — बड़े बिकवाल (Smart Money) रिटेल खरीदारी को ऊपर रोककर सोख रहे हैं।`,
      };
    }
  }

  const last = candles15m[candles15m.length - 1];
  const lastRange = Math.max(1e-8, last.high - last.low);
  const lastBodyPct = Math.round((Math.abs(last.close - last.open) / lastRange) * 100);
  const lastVolMult = avgVol > 0 ? Number((Math.max(1, last.volume ?? 0) / avgVol).toFixed(2)) : 1;

  return {
    active: false,
    side: 'NONE',
    title: 'सामान्य ऑर्डर एब्ज़ॉर्प्शन',
    volMultiplier: lastVolMult,
    bodyRatioPct: lastBodyPct,
    detailHi: `वॉल्यूम ${lastVolMult.toFixed(2)}x · बॉडी ${lastBodyPct}% — जब वॉल्यूम 1.8x से ज़्यादा और बॉडी 35% से छोटी हो तब स्मार्ट मनी एब्ज़ॉर्प्शन सक्रिय होगा।`,
  };
}

export function detectSmtDivergence(
  symbol: SmcSymbol,
  candles15m: QuantCandle[],
  correlatedCandles15m: QuantCandle[] | undefined
): SmtDivergenceSignal {
  const corr = getCorrelatedSymbol(symbol);
  if (!corr) {
    return {
      available: false,
      correlatedSymbol: null,
      correlatedLabel: 'N/A',
      type: 'NONE',
      title: 'SMT लागू नहीं',
      detailHi: 'इस एसेट के लिए कोई सीधा कोरिलेटेड पेयर तय नहीं है।',
    };
  }
  if (!correlatedCandles15m || candles15m.length < 24 || correlatedCandles15m.length < 24) {
    return {
      available: false,
      correlatedSymbol: corr.symbol,
      correlatedLabel: corr.label,
      type: 'NONE',
      title: `${corr.label} जुड़ रहा है...`,
      detailHi: `असली SMT डाइवर्जेंस जाँचने के लिए ${corr.label} की 15M कैंडल्स लोड हो रही हैं।`,
    };
  }

  const aPrev = candles15m.slice(-36, -10);
  const aRec = candles15m.slice(-10);
  const bPrev = correlatedCandles15m.slice(-36, -10);
  const bRec = correlatedCandles15m.slice(-10);

  const aPrevHigh = Math.max(...aPrev.map((c) => c.high));
  const aRecHigh = Math.max(...aRec.map((c) => c.high));
  const aPrevLow = Math.min(...aPrev.map((c) => c.low));
  const aRecLow = Math.min(...aRec.map((c) => c.low));

  const bPrevHigh = Math.max(...bPrev.map((c) => c.high));
  const bRecHigh = Math.max(...bRec.map((c) => c.high));
  const bPrevLow = Math.min(...bPrev.map((c) => c.low));
  const bRecLow = Math.min(...bRec.map((c) => c.low));

  const aHH = aRecHigh > aPrevHigh;
  const bHH = bRecHigh > bPrevHigh;
  const aLL = aRecLow < aPrevLow;
  const bLL = bRecLow < bPrevLow;

  if (aLL !== bLL) {
    const sweeper = aLL ? symbol : corr.label;
    const stronger = aLL ? corr.label : symbol;
    return {
      available: true,
      correlatedSymbol: corr.symbol,
      correlatedLabel: corr.label,
      type: 'BULLISH_SMT',
      title: 'BULLISH SMT',
      detailHi: `${sweeper} ने नया लो (LL) मारा, पर ${stronger} ने नया लो नहीं तोड़ा (HL) — स्मार्ट मनी ऊपर जाने की तैयारी में है।`,
    };
  }

  if (aHH !== bHH) {
    const sweeper = aHH ? symbol : corr.label;
    const weaker = aHH ? corr.label : symbol;
    return {
      available: true,
      correlatedSymbol: corr.symbol,
      correlatedLabel: corr.label,
      type: 'BEARISH_SMT',
      title: 'BEARISH SMT',
      detailHi: `${sweeper} ने नया हाई (HH) बनाया, पर ${weaker} ने साथ नहीं दिया (LH) — ऊपर कमज़ोरी और गिरावट का संकेत है।`,
    };
  }

  return {
    available: true,
    correlatedSymbol: corr.symbol,
    correlatedLabel: corr.label,
    type: 'NONE',
    title: 'NO SMT — दोनों एक दिशा में',
    detailHi: `इस समय ${symbol} और ${corr.label} एक साथ स्विंग बना रहे हैं — अभी कोई SMT डाइवर्जेंस नहीं है।`,
  };
}

export function evalDxyFilter(
  dxyPrice: number | null,
  dxyChangePct: number,
  tradeSide: 'BUY' | 'SELL'
): DxyFilterResult {
  const safePct = Number.isFinite(dxyChangePct) ? dxyChangePct : 0;
  let supportsSide: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  // Dollar Index moves inversely to Gold, Silver, EUR, GBP, Oil & Crypto
  if (safePct <= -0.05) supportsSide = 'BUY';
  else if (safePct >= 0.05) supportsSide = 'SELL';

  const okForTradeSide = supportsSide === 'NEUTRAL' || supportsSide === tradeSide;
  const priceStr = dxyPrice && Number.isFinite(dxyPrice) ? dxyPrice.toFixed(2) : '--';
  const pctStr = `${safePct >= 0 ? '+' : ''}${safePct.toFixed(2)}%`;

  const labelHi =
    supportsSide === 'BUY'
      ? `DXY ${priceStr} (${pctStr}) कमज़ोर है — BUY के लिए अनुकूल`
      : supportsSide === 'SELL'
        ? `DXY ${priceStr} (${pctStr}) मज़बूत है — SELL के लिए अनुकूल`
        : `DXY ${priceStr} (${pctStr}) शांत / संतुलित है`;

  return {
    dxyPrice,
    dxyChangePct: safePct,
    supportsSide,
    okForTradeSide,
    labelHi,
  };
}
