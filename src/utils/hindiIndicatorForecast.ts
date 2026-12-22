import type { CandleXrayOutput } from './candleXrayEngine';
import type { ApexTone } from './algoApexEngine';

export interface IndicatorStatusPillHi {
  id: 'zlema-hma' | 'avwap' | 'fvg-ob' | 'rsi-stoch' | 'volume-poc' | 'htf';
  label: string;
  statusHi: string;
  tone: ApexTone;
}

export interface HindiIndicatorForecast {
  headlineTone: ApexTone;
  verdictPillHi: string;
  currentRealityHi: string;
  nextMoveHi: string;
  actionRuleHi: string;
  statusPills: IndicatorStatusPillHi[];
}

export type SimpleTrendBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

function fmt(val: number, prec: number): string {
  return Number.isFinite(val) && val > 0 ? val.toFixed(prec) : '--';
}

/**
 * Synthesizes all active technical & sniper indicators together into a
 * 3-part natural everyday spoken Devanagari Hindi forecast plus plain Hindi status pills.
 * Zero mock or frozen numbers — computed directly from live OHLCV indicator outputs.
 */
export function buildHindiIndicatorForecast(params: {
  xRay: CandleXrayOutput;
  precision: number;
  liveSpot: number | null;
  tradeSide: 'BUY' | 'SELL';
  masterAction: 'BUY' | 'SELL' | 'WAIT';
  sniperEntry: number;
  sl: number;
  tp1: number;
  tf1h: SimpleTrendBias;
  tf4h: SimpleTrendBias;
  support?: number | null;
  resistance?: number | null;
  isWeekendClosed?: boolean;
}): HindiIndicatorForecast {
  const {
    xRay,
    precision: prec,
    liveSpot,
    tradeSide,
    masterAction,
    sniperEntry,
    sl,
    tp1,
    tf1h,
    tf4h,
    support,
    resistance,
    isWeekendClosed = xRay.isWeekendClosed,
  } = params;

  const spot =
    liveSpot !== null && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : xRay.volumeProfile.poc > 0
        ? xRay.volumeProfile.poc
        : sniperEntry;

  const zlemaInd = xRay.zeroLagIndicators.find((i) => i.id === 'zlema-hma');
  const avwapInd = xRay.zeroLagIndicators.find((i) => i.id === 'avwap');
  const fvgInd = xRay.zeroLagIndicators.find((i) => i.id === 'fvg-ob');
  const rsiInd = xRay.zeroLagIndicators.find((i) => i.id === 'rsi-stoch');

  const zlemaSig = zlemaInd?.signal ?? 'FLAT';
  const avwapSig = avwapInd?.signal ?? 'FLAT';
  const fvgSig = fvgInd?.signal ?? 'FLAT';
  const rsiSig = rsiInd?.signal ?? 'FLAT';
  const { poc, vah, val } = xRay.volumeProfile;

  // Individual plain-Hindi status pills
  const zlemaPill: IndicatorStatusPillHi = {
    id: 'zlema-hma',
    label: 'Hull MA & Zero-Lag EMA',
    statusHi:
      zlemaSig === 'BULL'
        ? 'तेज़ी का क्रॉस (ऊपर)'
        : zlemaSig === 'BEAR'
          ? 'मंदी का क्रॉस (नीचे)'
          : 'क्रॉस का इंतज़ार',
    tone: zlemaSig === 'BULL' ? 'emerald' : zlemaSig === 'BEAR' ? 'rose' : 'slate',
  };

  const avwapPill: IndicatorStatusPillHi = {
    id: 'avwap',
    label: 'Anchored VWAP',
    statusHi:
      avwapSig === 'BULL'
        ? 'कीमत ऊपर (मज़बूत)'
        : avwapSig === 'BEAR'
          ? 'कीमत नीचे (कमज़ोर)'
          : 'कीमत लाइन पर',
    tone: avwapSig === 'BULL' ? 'emerald' : avwapSig === 'BEAR' ? 'rose' : 'slate',
  };

  const fvgPill: IndicatorStatusPillHi = {
    id: 'fvg-ob',
    label: 'FVG & Order Block',
    statusHi:
      fvgSig === 'BULL'
        ? 'खरीद ज़ोन सक्रिय'
        : fvgSig === 'BEAR'
          ? 'बिक्री ज़ोन सक्रिय'
          : 'ज़ोन का इंतज़ार',
    tone: fvgSig === 'BULL' ? 'emerald' : fvgSig === 'BEAR' ? 'rose' : 'amber',
  };

  let rsiStatusHi = 'सामान्य चाल';
  let rsiTone: ApexTone = 'slate';
  if (xRay.rsi14 >= 68) {
    rsiStatusHi = 'ज़्यादा खरीदा जा चुका (रुको)';
    rsiTone = 'amber';
  } else if (xRay.rsi14 <= 32) {
    rsiStatusHi = 'ज़्यादा बेचा जा चुका (रुको)';
    rsiTone = 'amber';
  } else if (rsiSig === 'BULL') {
    rsiStatusHi = 'खरीद का मौका (Hook)';
    rsiTone = 'emerald';
  } else if (rsiSig === 'BEAR') {
    rsiStatusHi = 'बिक्री का मौका (Hook)';
    rsiTone = 'rose';
  } else if (xRay.stochRsiK >= 80) {
    rsiStatusHi = 'ज़्यादा खरीदा जा चुका (रुको)';
    rsiTone = 'amber';
  } else if (xRay.stochRsiK <= 20) {
    rsiStatusHi = 'ज़्यादा बेचा जा चुका (रुको)';
    rsiTone = 'amber';
  }

  const rsiPill: IndicatorStatusPillHi = {
    id: 'rsi-stoch',
    label: 'RSI & StochRSI',
    statusHi: rsiStatusHi,
    tone: rsiTone,
  };

  const pocDist = poc > 0 ? Math.abs(spot - poc) : 0;
  const bandSpan = Math.max(1e-6, vah - val);
  const nearPoc = poc > 0 && bandSpan > 0 && pocDist <= bandSpan * 0.08;
  const abovePoc = poc > 0 && spot > poc;

  const pocPill: IndicatorStatusPillHi = {
    id: 'volume-poc',
    label: 'Volume Profile (POC)',
    statusHi: nearPoc
      ? 'मुख्य स्तर पर टकराव'
      : abovePoc
        ? 'बड़े खरीदारों का सपोर्ट'
        : 'ऊपर भारी बिक्री दीवार',
    tone: nearPoc ? 'amber' : abovePoc ? 'emerald' : 'rose',
  };

  const htfBull = tf1h === 'BULLISH' && tf4h === 'BULLISH';
  const htfBear = tf1h === 'BEARISH' && tf4h === 'BEARISH';
  const htfMixed =
    (tf1h === 'BULLISH' && tf4h === 'BEARISH') ||
    (tf1h === 'BEARISH' && tf4h === 'BULLISH');

  const htfPill: IndicatorStatusPillHi = {
    id: 'htf',
    label: '1H / 4H ट्रेंड',
    statusHi: htfBull
      ? 'दोनों ऊपर (मज़बूत तेज़ी)'
      : htfBear
        ? 'दोनों नीचे (मज़बूत मंदी)'
        : htfMixed
          ? 'दिशा अलग-अलग (सावधान)'
          : tf1h === 'BULLISH' || tf4h === 'BULLISH'
            ? 'हल्की तेज़ी'
            : tf1h === 'BEARISH' || tf4h === 'BEARISH'
              ? 'हल्की मंदी'
              : 'साइडवेज़ (रुको)',
    tone: htfBull ? 'emerald' : htfBear ? 'rose' : htfMixed ? 'amber' : 'slate',
  };

  // Determine overall spoken Hindi tone from live confluence
  const bullCount = [zlemaSig, avwapSig, fvgSig, rsiSig].filter((s) => s === 'BULL').length + (abovePoc ? 1 : 0) + (htfBull ? 1 : 0);
  const bearCount = [zlemaSig, avwapSig, fvgSig, rsiSig].filter((s) => s === 'BEAR').length + (!abovePoc && poc > 0 ? 1 : 0) + (htfBear ? 1 : 0);

  let headlineTone: ApexTone = 'amber';
  let verdictPillHi = 'रुकने की सलाह';
  if (isWeekendClosed) {
    headlineTone = 'amber';
    verdictPillHi = 'बाज़ार बंद';
  } else if (masterAction === 'BUY' || (xRay.entryConfirmed && tradeSide === 'BUY')) {
    headlineTone = 'emerald';
    verdictPillHi = 'तेज़ी का इशारा';
  } else if (masterAction === 'SELL' || (xRay.entryConfirmed && tradeSide === 'SELL')) {
    headlineTone = 'rose';
    verdictPillHi = 'मंदी का इशारा';
  } else if (bullCount >= bearCount + 2) {
    headlineTone = 'emerald';
    verdictPillHi = 'खरीदारों का पलड़ा भारी';
  } else if (bearCount >= bullCount + 2) {
    headlineTone = 'rose';
    verdictPillHi = 'बिकवालों का पलड़ा भारी';
  }

  // Dynamic concrete breakout & breakdown levels from live OHLCV
  const resCandidates = [vah, resistance ?? 0, tradeSide === 'BUY' ? tp1 : sl].filter(
    (p) => Number.isFinite(p) && p > spot
  );
  const supCandidates = [val, support ?? 0, tradeSide === 'BUY' ? sl : tp1].filter(
    (p) => Number.isFinite(p) && p > 0 && p < spot
  );

  const nearUp =
    resCandidates.length > 0
      ? Math.min(...resCandidates)
      : Math.max(spot, vah > 0 ? vah : sniperEntry);
  const farUp =
    resCandidates.length > 1
      ? Math.max(...resCandidates)
      : tradeSide === 'BUY' && tp1 > nearUp
        ? tp1
        : nearUp + Math.max(0.0001, Math.abs(nearUp - spot) * 0.9);

  const nearDown =
    supCandidates.length > 0
      ? Math.max(...supCandidates)
      : Math.max(0.0001, val > 0 && val < spot ? val : spot * 0.998);
  const farDown =
    supCandidates.length > 1
      ? Math.min(...supCandidates)
      : tradeSide === 'SELL' && tp1 > 0 && tp1 < nearDown
        ? tp1
        : Math.max(0.0001, nearDown - Math.max(0.0001, Math.abs(spot - nearDown) * 0.9));

  const pocText = fmt(poc, prec);
  const nearUpText = fmt(nearUp, prec);
  const farUpText = fmt(farUp, prec);
  const nearDownText = fmt(nearDown, prec);
  const farDownText = fmt(farDown, prec);
  const entryText = fmt(sniperEntry > 0 ? sniperEntry : spot, prec);
  const volText = `${xRay.volRatio.toFixed(2)}x`;

  // ① अभी बाज़ार में क्या हो रहा है (Current Live Reality)
  let currentRealityHi: string;
  if (isWeekendClosed) {
    currentRealityHi = `शनिवार/रविवार होने से यह बाज़ार अभी बंद है। आखिरी भाव ${fmt(spot, prec)} के पास रुका है और Volume Profile का मुख्य स्तर ${pocText} पर बना है।`;
  } else if (avwapSig === 'BULL' && zlemaSig === 'BULL') {
    currentRealityHi = `अभी कीमत Anchored VWAP और Hull MA दोनों के ऊपर टिकी है। ${abovePoc ? `नीचे ${pocText} पर बड़े खरीदारों का मज़बूत सपोर्ट है` : `ऊपर ${pocText} के पास थोड़ा दबाव है`} और अभी ${xRay.buyersPct}% खरीदार (${volText} वॉल्यूम) धीरे-धीरे ताकत बढ़ा रहे हैं।`;
  } else if (avwapSig === 'BEAR' && zlemaSig === 'BEAR') {
    currentRealityHi = `अभी कीमत Anchored VWAP और Hull MA दोनों के नीचे चल रही है। ${!abovePoc ? `ऊपर ${pocText} पर भारी बिक्री दीवार बनी हुई है` : `नीचे ${pocText} का सपोर्ट संभाल रहा है`} और अभी ${xRay.sellersPct}% बिकवाल (${volText} वॉल्यूम) दबाव बनाए हुए हैं।`;
  } else {
    const posPhrase = avwapSig === 'BULL' ? 'Anchored VWAP के ऊपर' : 'Anchored VWAP के नीचे';
    const maPhrase = zlemaSig === 'BULL' ? 'Hull MA ऊपर की ओर' : zlemaSig === 'BEAR' ? 'Hull MA नीचे की ओर' : 'Hull MA बराबर';
    currentRealityHi = `अभी कीमत ${posPhrase} है, लेकिन ${maPhrase} दिखा रहा है — यानी दोनों तरफ से खींचतान चल रही है। मुख्य स्तर ${pocText} है और इस कैंडल में ${xRay.buyersPct}% खरीदार बनाम ${xRay.sellersPct}% बिकवाल (${volText} वॉल्यूम) सक्रिय हैं।`;
  }

  // ② आगे क्या होने वाला है (Next Expected Move)
  let nextMoveHi: string;
  if (isWeekendClosed) {
    nextMoveHi = `सोमवार बाज़ार खुलते ही अगर कीमत ${nearUpText} के ऊपर टिकती है तो ${farUpText} तक चाल दिख सकती है; वरना ${nearDownText} की तरफ गिरावट का खतरा रहेगा।`;
  } else if (xRay.rsi14 >= 68) {
    nextMoveHi = `RSI ज़्यादा खरीदे ज़ोन (${Math.round(xRay.rsi14)}) में है, इसलिए अचानक ऊपर भागने से पहले कीमत थोड़ा नीचे ${nearDownText} तक ठंडी हो सकती है। अगर फिर भी ${nearUpText} के ऊपर 15M कैंडल बंद होती है, तो अगला रास्ता ${farUpText} तक खुलेगा।`;
  } else if (xRay.rsi14 <= 32) {
    nextMoveHi = `RSI ज़्यादा बेचे ज़ोन (${Math.round(xRay.rsi14)}) में है, इसलिए कीमत नीचे से उछलकर ${nearUpText} तक जा सकती है। लेकिन अगर ${nearDownText} भी टूटा तो नीचे स्टॉप-लॉस खाने ${farDownText} तक गिर सकती है।`;
  } else if (bullCount >= bearCount) {
    nextMoveHi = `अगर कीमत ${nearUpText} के ऊपर 15M कैंडल बंद करती है, तो अगला रास्ता सीधे ${farUpText} के बड़े रेजिस्टेंस तक खुल जाएगा; लेकिन अगर ${nearDownText} टूटा तो नीचे स्टॉप-लॉस खाने ${farDownText} तक गिर सकती है।`;
  } else {
    nextMoveHi = `अगर कीमत ${nearDownText} के नीचे 15M कैंडल बंद करती है, तो तेज़ गिरावट सीधे ${farDownText} तक आ सकती है; लेकिन अगर ${nearUpText} पार हुआ तो बिकवाल फँसेंगे और भाव ${farUpText} तक उछल सकता है।`;
  }

  // ③ अब क्या करना चाहिए (Exact Action Rule)
  let actionRuleHi: string;
  if (isWeekendClosed) {
    actionRuleHi = 'आज यह बाज़ार बंद है — कोई नया सौदा न लगाएं, अभी सिर्फ़ लाइव Crypto (BTC, ETH, SOL) देखें।';
  } else if (xRay.entryConfirmed && tradeSide === 'BUY') {
    actionRuleHi = `तीनों शर्तें पूरी हैं — अब सुरक्षित लॉट से ${entryText} के पास BUY ले सकते हैं, लेकिन ${fmt(sl, prec)} के नीचे स्टॉप-लॉस ज़रूर लगाएं।`;
  } else if (xRay.entryConfirmed && tradeSide === 'SELL') {
    actionRuleHi = `तीनों शर्तें पूरी हैं — अब सुरक्षित लॉट से ${entryText} के पास SELL ले सकते हैं, लेकिन ${fmt(sl, prec)} के ऊपर स्टॉप-लॉस ज़रूर लगाएं।`;
  } else if (masterAction === 'BUY') {
    actionRuleHi = `दिशा ऊपर की है, फिर भी भागती कीमत के पीछे न दौड़ें — ${entryText} पर वापस आने और 15M कैंडल बंद होने पर ही BUY लें।`;
  } else if (masterAction === 'SELL') {
    actionRuleHi = `दिशा नीचे की है, फिर भी जल्दबाज़ी में न बेचें — ${entryText} के पास उछाल आकर 15M कैंडल नीचे बंद हो तभी SELL लें।`;
  } else if (xRay.rsi14 >= 68 || xRay.rsi14 <= 32) {
    actionRuleHi = 'अभी बाज़ार बहुत खिंच चुका है — चुपचाप इंतज़ार करें, कीमत वापस सही ज़ोन पर लौटे तभी एंट्री सोचें।';
  } else if (htfMixed) {
    actionRuleHi = '1H और 4H अलग-अलग दिशा दिखा रहे हैं — अभी बाहर बैठें, दोनों एक ही तरफ होने पर ही सुरक्षित ट्रेड लें।';
  } else {
    actionRuleHi = `अभी सब इंडिकेटर एक साथ नहीं हैं — ${tradeSide === 'BUY' ? `${nearUpText} के ऊपर` : `${nearDownText} के नीचे`} साफ़ 15M कैंडल क्लोज़ और 1.2x+ वॉल्यूम आने तक इंतज़ार करें।`;
  }

  return {
    headlineTone,
    verdictPillHi,
    currentRealityHi,
    nextMoveHi,
    actionRuleHi,
    statusPills: [zlemaPill, avwapPill, fvgPill, rsiPill, pocPill, htfPill],
  };
}
