import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { ThemeMode } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import {
  buildDefaultCalendarImpactPayload,
  buildDefaultUpcomingWeekEvents,
  loadCachedCalendarImpact,
  saveCachedCalendarImpact,
  type CalendarImpactResponse,
  type EnrichedCalendarEvent,
  type ExpectedPointsMove,
  type GoldCryptoPredictor,
} from '../utils/newsCalendarFallback';
import { apiUrl } from '../utils/apiConfig';

interface NewsTerminalViewProps {
  themeMode?: ThemeMode;
  livePrices?: Partial<Record<SmcSymbol, number>>;
}

interface QuoteEntry {
  price: number;
  changePct24h?: number;
}

const AUTO_CALENDAR_POLL_MS = 15_000;
const LIVE_QUOTES_POLL_MS = 3_000;
const UPCOMING_GRACE_MS = 15 * 60 * 1000;

const IST_OFFSET_MS = 330 * 60 * 1000;
const EST_OFFSET_MS = -300 * 60 * 1000;

function isSafeHttpUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatOffsetTime12h(ts: number, offsetMs: number, zoneLabel: string): string {
  const d = new Date(ts + offsetMs);
  const hrs24 = d.getUTCHours();
  const mins = String(d.getUTCMinutes()).padStart(2, '0');
  const suffix = hrs24 >= 12 ? 'PM' : 'AM';
  const hrs12 = hrs24 % 12 === 0 ? 12 : hrs24 % 12;
  return `${hrs12}:${mins} ${suffix} ${zoneLabel}`;
}

function formatCountdownBadge(
  ts: number,
  actual: string,
  kind: 'economic' | 'catalyst',
  nowMs: number
): { label: string; tone: 'urgent' | 'upcoming' | 'live' | 'released' } {
  if (kind === 'catalyst') {
    const agoMins = Math.max(1, Math.round((nowMs - ts) / 60_000));
    if (agoMins < 60) return { label: `${agoMins}m ago`, tone: 'live' };
    const agoHrs = Math.round(agoMins / 60);
    if (agoHrs < 24) return { label: `${agoHrs}h ago`, tone: 'released' };
    return { label: `${Math.round(agoHrs / 24)}d ago`, tone: 'released' };
  }

  const diffMs = ts - nowMs;
  if (diffMs > 0) {
    const mins = Math.ceil(diffMs / 60_000);
    if (mins <= 60) return { label: `${mins}m`, tone: 'urgent' };
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    if (hrs < 24) {
      return {
        label: remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`,
        tone: 'upcoming',
      };
    }
    const days = Math.floor(hrs / 24);
    return { label: `${days}d ${hrs % 24}h`, tone: 'upcoming' };
  }

  if (diffMs >= -UPCOMING_GRACE_MS) {
    return {
      label: actual && actual.trim() !== '' ? 'OUT' : 'LIVE',
      tone: 'live',
    };
  }

  return { label: 'DONE', tone: 'released' };
}

function computeGoldZones(
  xauSpot: number | null | undefined,
  volatility: 'High' | 'Moderate' | 'Low'
): { goldSupport: number | null; goldResistance: number | null } {
  if (typeof xauSpot !== 'number' || !Number.isFinite(xauSpot) || xauSpot <= 100) {
    return { goldSupport: null, goldResistance: null };
  }
  const pct = volatility === 'High' ? 0.0065 : volatility === 'Moderate' ? 0.0038 : 0.0022;
  const delta = Math.max(4, Math.round(xauSpot * pct));
  return {
    goldSupport: Math.round(xauSpot - delta),
    goldResistance: Math.round(xauSpot + delta),
  };
}

function computeBtcZones(
  btcSpot: number | null | undefined,
  volatility: 'High' | 'Moderate' | 'Low'
): { btcSupport: number | null; btcResistance: number | null } {
  if (typeof btcSpot !== 'number' || !Number.isFinite(btcSpot) || btcSpot <= 100) {
    return { btcSupport: null, btcResistance: null };
  }
  const pct = volatility === 'High' ? 0.0175 : volatility === 'Moderate' ? 0.0105 : 0.0055;
  const rawDelta = Math.max(150, btcSpot * pct);
  const delta = Math.round(rawDelta / 50) * 50;
  return {
    btcSupport: Math.round((btcSpot - delta) / 10) * 10,
    btcResistance: Math.round((btcSpot + delta) / 10) * 10,
  };
}

function fallbackBullishPct(
  dir: 'Bullish' | 'Bearish' | 'Neutral',
  vol: 'High' | 'Moderate' | 'Low',
  hasActual: boolean
): number {
  if (dir === 'Neutral') return 50;
  const delta = (vol === 'High' ? 18 : vol === 'Moderate' ? 13 : 9) + (hasActual ? 8 : 3);
  return dir === 'Bullish' ? Math.min(85, 50 + delta) : Math.max(15, 50 - delta);
}

function sanitizeConsensusField(raw: string | undefined, fallbackText: string): string {
  const val = (raw ?? '').trim();
  if (!val || val === 'N/A' || val === '—' || val === '-') {
    return fallbackText;
  }
  return val;
}

function computeDynamicPointsMove(
  ev: EnrichedCalendarEvent,
  vol: 'High' | 'Moderate' | 'Low',
  liveSpots: { xau: number | null; btc: number | null; xag: number | null; oil: number | null }
): ExpectedPointsMove {
  const xau = liveSpots.xau ?? 3700;
  const btc = liveSpots.btc ?? 45000;
  const xag = liveSpots.xag ?? 43;
  const oil = liveSpots.oil ?? 80;
  const isTier1 = /cpi|pce|fomc|interest\s*rate|payroll|nfp|retail\s*sales|gdp|pmi|ism|jobless/i.test(ev.title);
  const isOil = /crude|oil|opec|energy/i.test(ev.title);
  const isUsdCore = ev.currency === 'USD' || ev.currency === 'XAU' || ev.currency === 'BTC';
  const mult =
    vol === 'High'
      ? isTier1 && isUsdCore
        ? 1.0
        : 0.78
      : vol === 'Moderate'
        ? isUsdCore
          ? 0.48
          : 0.36
        : 0.22;

  const hasLiveSpot = Boolean(liveSpots.xau || liveSpots.btc || liveSpots.xag || liveSpots.oil);
  const existing = ev.goldCryptoPredictor?.expectedPointsMove;
  if (!hasLiveSpot && existing && typeof existing.xauPts === 'number') {
    return existing;
  }

  return {
    xauPts: Math.max(5, Math.round(xau * 0.0086 * mult)),
    btcPts: Math.max(150, Math.round((btc * 0.0245 * mult) / 25) * 25),
    xagPts: Number(Math.max(0.12, xag * 0.0145 * mult).toFixed(2)),
    oilPts: Number(Math.max(0.25, oil * (isOil ? 0.028 : 0.0135) * mult).toFixed(2)),
  };
}

function translateEventTitleHi(title: string, currency: string): string {
  const t = title.trim();
  if (/[\u0900-\u097F]/.test(t)) return t; // already in Hindi
  const rules: Array<[RegExp, string]> = [
    [/non[-\s]?farm payrolls|\bnfp\b/i, 'अमेरिकी नई नौकरियाँ (NFP)'],
    [/adp.*employment|adp.*non[-\s]?farm/i, 'प्राइवेट सेक्टर नौकरियाँ (ADP Jobs)'],
    [/core cpi/i, `${currency} मुख्य महंगाई दर (Core CPI)`],
    [/\bcpi\b|consumer price/i, `${currency} महंगाई दर (CPI)`],
    [/\bppi\b|producer price/i, `${currency} थोक महंगाई दर (PPI)`],
    [/\bpce\b/i, 'अमेरिकी पसंदीदा महंगाई (PCE)'],
    [/fomc|fed.*rate|federal funds/i, 'फेडरल रिज़र्व ब्याज दर फैसला (FOMC)'],
    [/ecb.*rate|ecb.*decision/i, 'यूरोपियन बैंक ब्याज दर (ECB)'],
    [/boe.*rate|boe.*decision|official bank rate/i, 'बैंक ऑफ इंग्लैंड ब्याज दर (BoE)'],
    [/boj.*rate|boj.*policy/i, 'बैंक ऑफ जापान पॉलिसी (BoJ)'],
    [/powell|fed.*speech|fed.*chair/i, 'फेड चेयर भाषण (Fed Speech)'],
    [/jobless claims|unemployment claims/i, `${currency} बेरोज़गारी दावे (Jobless Claims)`],
    [/unemployment rate/i, `${currency} बेरोज़गारी दर (Unemployment)`],
    [/ism.*manufacturing/i, 'US मैन्युफैक्चरिंग इंडेक्स (ISM Mfg)'],
    [/ism.*services|ism.*non[-\s]?manufacturing/i, 'US सर्विस इंडेक्स (ISM Services)'],
    [/\bmfg\b|\bmanufacturing pmi\b/i, `${currency} मैन्युफैक्चरिंग PMI`],
    [/\bservices pmi\b/i, `${currency} सर्विस PMI`],
    [/retail sales/i, `${currency} खुदरा बिक्री (Retail Sales)`],
    [/\bgdp\b/i, `${currency} आर्थिक विकास दर (GDP)`],
    [/crude oil|eia.*oil|inventories/i, 'कच्चा तेल भंडार रिपोर्ट (Crude Oil)'],
    [/jolts/i, 'US खाली नौकरियाँ (JOLTS Jobs)'],
    [/consumer confidence|sentiment/i, `${currency} उपभोक्ता भरोसा (Sentiment)`],
    [/trade balance/i, `${currency} व्यापार संतुलन (Trade Balance)`],
  ];
  for (const [rx, label] of rules) {
    if (rx.test(t)) return label;
  }
  return `${t} (${currency})`;
}

function resolveHindiPredictor(
  ev: EnrichedCalendarEvent,
  liveSpots: { xau: number | null; btc: number | null; xag: number | null; oil: number | null }
): Required<GoldCryptoPredictor> {
  const baseVol: 'High' | 'Moderate' | 'Low' =
    ev.goldCryptoPredictor?.volatility ??
    (ev.impact === 'High' ? 'High' : ev.impact === 'Medium' ? 'Moderate' : 'Low');
  const hasActual = Boolean(ev.actual && ev.actual.trim() !== '' && ev.actual !== 'Live');

  const liveGoldZones = computeGoldZones(liveSpots.xau, baseVol);
  const liveBtcZones = computeBtcZones(liveSpots.btc, baseVol);

  const goldSupport = liveGoldZones.goldSupport ?? ev.goldCryptoPredictor?.goldSupport ?? null;
  const goldResistance = liveGoldZones.goldResistance ?? ev.goldCryptoPredictor?.goldResistance ?? null;
  const btcSupport = liveBtcZones.btcSupport ?? ev.goldCryptoPredictor?.btcSupport ?? null;
  const btcResistance = liveBtcZones.btcResistance ?? ev.goldCryptoPredictor?.btcResistance ?? null;

  const existing = ev.goldCryptoPredictor;
  const xauSig = ev.pairSignals.find((p) => p.pair.includes('XAU'))?.direction;
  const btcSig = ev.pairSignals.find((p) => p.pair.includes('BTC'))?.direction;
  const usdSig = ev.pairSignals.find((p) => p.pair === 'USD')?.direction;
  const invUsd = usdSig === 'Bullish' ? 'Bearish' : usdSig === 'Bearish' ? 'Bullish' : 'Neutral';
  const cur = ev.currency.toUpperCase();
  const fallbackDir =
    cur === 'USD'
      ? invUsd
      : cur === 'EUR' || cur === 'GBP' || cur === 'AUD' || cur === 'NZD'
        ? ev.outcomeBias
        : 'Neutral';

  const goldDirection = existing?.goldDirection ?? xauSig ?? fallbackDir;
  const btcDirection = existing?.btcDirection ?? btcSig ?? fallbackDir;
  const goldBullishPct =
    typeof existing?.goldBullishPct === 'number' && Number.isFinite(existing.goldBullishPct)
      ? Math.max(15, Math.min(85, Math.round(existing.goldBullishPct)))
      : fallbackBullishPct(goldDirection, baseVol, hasActual);
  const btcBullishPct =
    typeof existing?.btcBullishPct === 'number' && Number.isFinite(existing.btcBullishPct)
      ? Math.max(15, Math.min(85, Math.round(existing.btcBullishPct)))
      : fallbackBullishPct(btcDirection, baseVol, hasActual);

  const cleanForecast = sanitizeConsensusField(ev.forecast, 'अनुमान स्थिर');
  const cleanPrev = sanitizeConsensusField(ev.previous, 'पिछला डेटा');

  const reason =
    existing?.reason ||
    (cur === 'USD'
      ? usdSig === 'Bullish'
        ? 'मज़बूत Dollar और ऊँची बॉन्ड यील्ड Gold (XAU/USD) व Bitcoin पर दबाव डालती है।'
        : usdSig === 'Bearish'
          ? 'कमज़ोर Dollar और गिरती यील्ड Gold (XAU/USD) व Bitcoin रैली को सहारा देती है।'
          : 'तटस्थ USD डेटा पर Gold और Bitcoin ब्रेकआउट पुष्टि का इंतज़ार कर रहे हैं।'
      : ev.aiAnalysis || 'वैश्विक Dollar लिक्विडिटी का सीधा असर Gold और Bitcoin पर पड़ रहा है।');

  const expectedOutcome =
    existing?.expectedOutcome ||
    (hasActual
      ? `जारी Actual ${ev.actual} बनाम अनुमान ${cleanForecast} (पिछला ${cleanPrev}) बाज़ार की चाल तय कर रहा है।`
      : `अनुमान ${cleanForecast} (पिछला ${cleanPrev}) — अंतर आने पर तेज़ ब्रेकआउट मूव संभव है।`);

  const newsMeaning =
    existing?.newsMeaning ||
    `${ev.title} (${cur}) बताता है कि अर्थव्यवस्था की रफ़्तार और मुद्रा की मांग कैसी है—Gold, Forex और Bitcoin में लिक्विडिटी इसी के आधार पर बदलती है।`;

  const crowdVsCentralBank =
    existing?.crowdVsCentralBank ||
    `आम ट्रेडर्स: रिटेल बाज़ार ${cleanForecast} देखकर शुरुआती चाल पकड़ने की कोशिश कर रहा है। US गवर्नमेंट/Fed: सेंट्रल बैंक महंगाई और ब्याज दरों को सख़्त नियंत्रण में रखना चाहता है।`;

  const isInverted = /unemployment|jobless\s*claims|claimant|deficit|inventories|stocks/i.test(ev.title);
  const ifActualAbove =
    existing?.ifActualAbove ||
    (cur === 'USD' && !isInverted
      ? `डेटा ${cleanForecast} से ज़्यादा आया तो: USD ▲ मज़बूत, Gold ▼ नीचे, Bitcoin ▼ नीचे।`
      : `डेटा ${cleanForecast} से ज़्यादा आया तो: USD ▼ कमज़ोर, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।`);
  const ifActualBelow =
    existing?.ifActualBelow ||
    (cur === 'USD' && !isInverted
      ? `डेटा ${cleanForecast} से कम आया तो: USD ▼ कमज़ोर, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।`
      : `डेटा ${cleanForecast} से कम आया तो: USD ▲ मज़बूत, Gold ▼ नीचे, Bitcoin ▼ नीचे।`);

  const expectedPointsMove = computeDynamicPointsMove(ev, baseVol, liveSpots);

  const zoneText =
    goldSupport !== null && goldResistance !== null
      ? `Gold स्तर: सपोर्ट $${goldSupport.toLocaleString('en-US')} · रेज़िस्टेंस $${goldResistance.toLocaleString('en-US')}`
      : 'Gold के इंट्राडे स्तरों पर नज़र रखें';
  const btcText =
    btcSupport !== null && btcResistance !== null
      ? `BTC स्तर: सपोर्ट $${btcSupport.toLocaleString('en-US')} / रेज़िस्टेंस $${btcResistance.toLocaleString('en-US')}`
      : 'BTC 15m क्लोज़िंग स्तर देखें';

  const trapAlert =
    existing?.trapAlert ||
    existing?.cautionNote ||
    (baseVol === 'High'
      ? `स्मार्ट मनी अलर्ट: ख़बर आते ही पहले 5–10 मिनट स्प्रेड चौड़ा और दोनों तरफ़ स्टॉप-हंट स्पाइक आ सकते हैं—कैंडल क्लोज़ का इंतज़ार करें। ${zoneText} | ${btcText}।`
      : `स्मार्ट एग्ज़िक्यूशन: शुरुआती झटके में FOMO से बचें; रीटेस्ट पुष्टि के बाद ट्रेड लें। ${zoneText}।`);

  return {
    goldDirection,
    btcDirection,
    goldBullishPct,
    btcBullishPct,
    goldSupport,
    goldResistance,
    btcSupport,
    btcResistance,
    volatility: baseVol,
    reason,
    expectedOutcome,
    guideBullets:
      Array.isArray(existing?.guideBullets) && existing.guideBullets.length > 0
        ? existing.guideBullets
        : [reason, zoneText, btcText],
    cautionNote: trapAlert,
    newsMeaning,
    crowdVsCentralBank,
    ifActualAbove,
    ifActualBelow,
    expectedPointsMove,
    trapAlert,
  };
}

const ImpactIndicator: React.FC<{ impact: EnrichedCalendarEvent['impact']; compact?: boolean }> = ({
  impact,
  compact = false,
}) => {
  const isHigh = impact === 'High';
  const isMed = impact === 'Medium';
  const color = isHigh ? '#DC2626' : isMed ? '#EA580C' : '#CA8A04';
  const label = isHigh ? 'ज़्यादा असर' : isMed ? 'मध्यम असर' : 'कम असर';
  const activeBars = isHigh ? 3 : isMed ? 2 : 1;

  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
      style={{ color }}
      title={`${impact} Impact`}
    >
      <svg width="11" height="10" viewBox="0 0 12 11" fill="none" aria-hidden="true" className="shrink-0">
        <rect x="0.5" y="6" width="2.5" height="4.5" rx="0.6" fill={color} />
        <rect x="4.5" y="3.5" width="2.5" height="7" rx="0.6" fill={activeBars >= 2 ? color : '#E2E8F0'} />
        <rect x="8.5" y="1" width="2.5" height="9.5" rx="0.6" fill={activeBars >= 3 ? color : '#E2E8F0'} />
      </svg>
      {!compact && <span>{label}</span>}
    </span>
  );
};

export const NewsTerminalView: React.FC<NewsTerminalViewProps> = ({ livePrices }) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [payload, setPayload] = useState<CalendarImpactResponse>(
    () => loadCachedCalendarImpact() ?? buildDefaultCalendarImpactPayload()
  );
  const [liveQuoteMap, setLiveQuoteMap] = useState<Record<string, QuoteEntry>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [currencyFilter, setCurrencyFilter] = useState<string>('ALL');

  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const lastFetchAtRef = useRef<number>(0);
  const rafQueueRef = useRef<number | null>(null);
  const pendingPayloadRef = useRef<CalendarImpactResponse | null>(null);
  const pendingQuotesRef = useRef<Record<string, QuoteEntry> | null>(null);
  const pendingNowRef = useRef<number | null>(null);

  const scheduleNewsRafFlush = useCallback(() => {
    if (rafQueueRef.current !== null) return;
    rafQueueRef.current = window.requestAnimationFrame(() => {
      rafQueueRef.current = null;
      if (pendingPayloadRef.current) {
        setPayload(pendingPayloadRef.current);
        pendingPayloadRef.current = null;
      }
      if (pendingQuotesRef.current) {
        setLiveQuoteMap(pendingQuotesRef.current);
        pendingQuotesRef.current = null;
      }
      if (pendingNowRef.current !== null) {
        setNowMs(pendingNowRef.current);
        pendingNowRef.current = null;
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafQueueRef.current !== null) {
        window.cancelAnimationFrame(rafQueueRef.current);
        rafQueueRef.current = null;
      }
    };
  }, []);

  const fetchCalendarImpact = useCallback(async (force = false, _silent = false) => {
    try {
      const endpoint = apiUrl(force ? '/api/calendar-impact?refresh=1' : '/api/calendar-impact');
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as CalendarImpactResponse;
      if (json && Array.isArray(json.events) && json.events.length > 0) {
        saveCachedCalendarImpact(json);
        const ts = Date.now();
        lastFetchAtRef.current = ts;
        pendingPayloadRef.current = json;
        pendingNowRef.current = ts;
        scheduleNewsRafFlush();
      }
    } catch {
      // silent automatic background retry
    }
  }, [scheduleNewsRafFlush]);

  const fetchLiveQuotes = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/markets/quotes'), { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { quotes?: Record<string, QuoteEntry> };
      if (json && json.quotes) {
        pendingQuotesRef.current = json.quotes;
        scheduleNewsRafFlush();
      }
    } catch {
      // silent fallback to parent livePrices & calendar payload
    }
  }, [scheduleNewsRafFlush]);

  useEffect(() => {
    void fetchCalendarImpact(false, Boolean(payload?.events?.length));
    void fetchLiveQuotes();

    const calTimer = window.setInterval(() => {
      void fetchCalendarImpact(false, true);
    }, AUTO_CALENDAR_POLL_MS);

    const quoteTimer = window.setInterval(() => {
      void fetchLiveQuotes();
    }, LIVE_QUOTES_POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchLiveQuotes();
        if (Date.now() - lastFetchAtRef.current >= 12_000) {
          void fetchCalendarImpact(false, true);
        }
      }
    };
    const onGlobalRefresh = () => {
      void fetchLiveQuotes();
      void fetchCalendarImpact(true, true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('tredaura-refresh-charts', onGlobalRefresh);
    return () => {
      window.clearInterval(calTimer);
      window.clearInterval(quoteTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('tredaura-refresh-charts', onGlobalRefresh);
    };
  }, [fetchCalendarImpact, fetchLiveQuotes]);

  useEffect(() => {
    const clockTimer = window.setInterval(() => {
      pendingNowRef.current = Date.now();
      scheduleNewsRafFlush();
    }, 1000);
    return () => window.clearInterval(clockTimer);
  }, [scheduleNewsRafFlush]);

  // Real-time live market spots used dynamically inside Hindi AI impact calculations
  const liveSpots = useMemo(() => {
    const pick = (...candidates: Array<number | null | undefined>): number | null => {
      for (const c of candidates) {
        if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
      }
      return null;
    };
    return {
      xau: pick(liveQuoteMap.XAUUSD?.price, livePrices?.XAUUSD, payload?.xauSpotPrice),
      btc: pick(liveQuoteMap.BTCUSDT?.price, livePrices?.BTCUSDT, payload?.btcSpotPrice),
      xag: pick(liveQuoteMap.XAGUSD?.price, livePrices?.XAGUSD, payload?.xagSpotPrice),
      oil: pick(liveQuoteMap.USOIL?.price, livePrices?.USOIL, payload?.oilSpotPrice),
    };
  }, [liveQuoteMap, livePrices, payload]);

  // Full weekly HIGH & MEDIUM impact events across USD, EUR, GBP, JPY, XAU, OIL & CRYPTO
  const upcomingEvents = useMemo(() => {
    const allowedCurrencies = new Set(['USD', 'EUR', 'GBP', 'JPY', 'XAU', 'OIL', 'CRYPTO', 'CAD', 'AUD', 'ALL']);
    const relevantRegex = /\b(USD|EUR|GBP|JPY|XAU|GOLD|OIL|CRUDE|BTC|ETH|CRYPTO|CPI|FOMC|ECB|BOE|BOJ|NFP|PAYROLL|POWELL|FED|GDP|PPI|INTEREST RATE|RATE DECISION|PCE|JOBLESS|RETAIL SALES|ISM|PMI|JOLTS|ETF|EXPIRY)\b/i;

    const rawEvents = payload?.events ?? [];
    const liveFiltered = rawEvents.filter((ev) => {
      if (ev.kind !== 'economic') return false;
      if (ev.impact !== 'High' && ev.impact !== 'Medium') return false;
      if (ev.timestampMs < nowMs - UPCOMING_GRACE_MS) return false;
      const ccy = String((ev as { currency?: string; country?: string }).currency ?? (ev as { country?: string }).country ?? '').toUpperCase();
      const title = String(ev.title ?? '');
      return allowedCurrencies.has(ccy) || relevantRegex.test(title);
    });

    // Merge curated weekly multi-asset events (EUR/GBP/JPY/OIL/CRYPTO/USD) when missing from live feed
    const defaults = buildDefaultUpcomingWeekEvents(nowMs);
    const seenKeys = new Set(
      liveFiltered.map((e) => `${e.currency.toUpperCase()}_${e.title.toLowerCase().slice(0, 12)}`)
    );
    const merged = [...liveFiltered];
    for (const def of defaults) {
      const k = `${def.currency.toUpperCase()}_${def.title.toLowerCase().slice(0, 12)}`;
      const alreadyHasSameCcyMacro =
        def.currency === 'USD'
          ? liveFiltered.some(
              (l) => l.currency.toUpperCase() === 'USD' && l.title.toLowerCase().includes(def.title.split(' ')[1]?.toLowerCase() ?? '')
            )
          : seenKeys.has(k);
      if (!alreadyHasSameCcyMacro) {
        merged.push(def);
      }
    }

    const sorted = merged.sort((a, b) => a.timestampMs - b.timestampMs);
    if (currencyFilter === 'ALL') return sorted;
    return sorted.filter((e) => {
      const c = e.currency.toUpperCase();
      if (currencyFilter === 'OIL') return c === 'OIL' || /crude|oil|opec|eia/i.test(e.title);
      if (currencyFilter === 'XAU') return c === 'XAU' || /gold|xau|spdr/i.test(e.title);
      if (currencyFilter === 'CRYPTO') return c === 'CRYPTO' || /btc|eth|crypto|etf|expiry/i.test(e.title);
      return c === currencyFilter;
    });
  }, [payload?.events, nowMs, currencyFilter]);

  const renderEventCard = (ev: EnrichedCalendarEvent) => {
    const isExpanded = expandedIds.has(ev.id);
    const hasActual = Boolean(ev.actual && ev.actual.trim() !== '');
    const timeStr = formatOffsetTime12h(ev.timestampMs, IST_OFFSET_MS, 'IST');
    const estStr = formatOffsetTime12h(ev.timestampMs, EST_OFFSET_MS, 'EST');
    const countdown = formatCountdownBadge(ev.timestampMs, ev.actual, ev.kind, nowMs);
    const hasUrl = isSafeHttpUrl(ev.url);
    const forecastLabel = sanitizeConsensusField(ev.forecast, 'अनुमान स्थिर');
    const prevLabel = sanitizeConsensusField(ev.previous, 'पिछला स्तर');

    const actualColorClass = !hasActual
      ? 'text-slate-400'
      : ev.outcomeBias === 'Bullish'
        ? 'text-[#15803D]'
        : ev.outcomeBias === 'Bearish'
          ? 'text-[#B91C1C]'
          : 'text-[#0F172A]';

    const predictor = isExpanded ? resolveHindiPredictor(ev, liveSpots) : null;
    const goldBearishPct = predictor ? 100 - predictor.goldBullishPct : 50;
    const btcBearishPct = predictor ? 100 - predictor.btcBullishPct : 50;

    const countdownClass =
      countdown.tone === 'urgent'
        ? 'bg-red-50 text-[#DC2626] border border-red-200'
        : countdown.tone === 'live'
          ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
          : 'bg-slate-100 text-[#0F172A] border border-slate-200';

    return (
      <article
        key={ev.id}
        className={`rounded-xl border bg-[#FFFFFF] overflow-hidden transition-colors ${
          isExpanded ? 'border-slate-300' : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        {/* Compact 1-Line Collapsed Accordion Header */}
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => toggleExpanded(ev.id)}
          className="w-full px-2.5 py-2 flex items-center gap-1.5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer min-w-0"
        >
          <span
            className={`inline-flex items-center justify-center rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold leading-none whitespace-nowrap shrink-0 ${countdownClass}`}
          >
            {countdown.label}
          </span>

          <span className="font-mono-tabular text-[10px] font-semibold text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
            {timeStr}
          </span>

          <ImpactIndicator impact={ev.impact} compact />

          <span className="font-mono-tabular text-[10px] font-bold text-[#0F172A] whitespace-nowrap shrink-0">
            {ev.currency}
          </span>

          <span className="flex-1 min-w-0 text-[12px] font-semibold text-[#0F172A] leading-tight">
            {translateEventTitleHi(ev.title, ev.currency)}
          </span>

          <span className="hidden md:inline-flex items-center gap-2 font-mono-tabular text-[11px] text-slate-500 whitespace-nowrap shrink-0">
            <span>
              Fcst <strong className="text-[#0F172A]">{forecastLabel}</strong>
            </span>
            <span>
              Prev <strong>{prevLabel}</strong>
            </span>
            {hasActual && (
              <span className={actualColorClass}>
                Act <strong>{ev.actual}</strong>
              </span>
            )}
          </span>

          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 shrink-0 transition-colors"
          >
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </span>
        </button>

        {/* Expanded Full Hindi AI Breakdown */}
        {isExpanded && predictor && (
          <div className="border-t border-slate-100 px-3.5 py-3 space-y-3 bg-[#FFFFFF]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                <span className="font-mono-tabular font-semibold text-[#0F172A]">{timeStr}</span>
                <span className="font-mono-tabular text-slate-400">({estStr})</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <ImpactIndicator impact={ev.impact} />
                {hasUrl && (
                  <a
                    href={ev.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open source link for ${ev.title}`}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-[#0F172A]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3 font-mono-tabular text-xs">
                <div className="flex flex-col">
                  <span className="text-[10px] font-medium text-slate-400 leading-none">Actual</span>
                  <span className={`mt-1 font-bold whitespace-nowrap ${actualColorClass}`}>
                    {hasActual ? ev.actual : 'प्रतीक्षित'}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] font-medium text-slate-400 leading-none">Forecast</span>
                  <span className="mt-1 font-semibold text-[#0F172A] whitespace-nowrap">
                    {forecastLabel}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] font-medium text-slate-400 leading-none">Previous</span>
                  <span className="mt-1 font-medium text-slate-500 whitespace-nowrap">
                    {prevLabel}
                  </span>
                </div>
              </div>
            </div>

        {/* Section 1 & 2: न्यूज़ का असली मतलब + भीड़ बनाम फेड */}
        <div className="border-t border-slate-100 pt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="text-xs font-bold text-[#0F172A]">
              न्यूज़ का असली मतलब
            </div>
            <p className="text-[13px] text-slate-700 leading-relaxed">{predictor.newsMeaning}</p>
          </div>
          <div className="space-y-1 md:border-l md:border-slate-100 md:pl-3">
            <div className="text-xs font-bold text-[#0F172A]">
              भीड़ बनाम फेड
            </div>
            <p className="text-[13px] text-slate-700 leading-relaxed">
              {predictor.crowdVsCentralBank}
            </p>
          </div>
        </div>

        {/* Section 3: दिशा और चांस (%) + दो साफ़ ट्रिगर लाइनें */}
        <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
          <div className="text-xs font-bold text-[#0F172A]">दिशा और चांस (%)</div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Gold Probability Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono-tabular">
                <span className="font-bold text-[#0F172A]">Gold (XAU/USD)</span>
                <span className="inline-flex items-center gap-2 font-semibold">
                  <span className="text-[#15803D] inline-flex items-center gap-0.5">
                    <TrendingUp className="h-3 w-3 shrink-0" />
                    ▲ तेज़ी {predictor.goldBullishPct}%
                  </span>
                  <span className="text-slate-300">/</span>
                  <span className="text-[#B91C1C] inline-flex items-center gap-0.5">
                    ▼ गिरावट {goldBearishPct}%
                    <TrendingDown className="h-3 w-3 shrink-0" />
                  </span>
                </span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden bg-slate-100 flex">
                <div
                  className="h-full bg-[#16A34A] transition-all duration-300"
                  style={{ width: `${predictor.goldBullishPct}%` }}
                />
                <div
                  className="h-full bg-[#DC2626] transition-all duration-300"
                  style={{ width: `${goldBearishPct}%` }}
                />
              </div>
            </div>

            {/* Bitcoin Probability Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono-tabular">
                <span className="font-bold text-[#0F172A]">Bitcoin (BTC/USD)</span>
                <span className="inline-flex items-center gap-2 font-semibold">
                  <span className="text-[#15803D] inline-flex items-center gap-0.5">
                    <TrendingUp className="h-3 w-3 shrink-0" />
                    ▲ तेज़ी {predictor.btcBullishPct}%
                  </span>
                  <span className="text-slate-300">/</span>
                  <span className="text-[#B91C1C] inline-flex items-center gap-0.5">
                    ▼ गिरावट {btcBearishPct}%
                    <TrendingDown className="h-3 w-3 shrink-0" />
                  </span>
                </span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden bg-slate-100 flex">
                <div
                  className="h-full bg-[#16A34A] transition-all duration-300"
                  style={{ width: `${predictor.btcBullishPct}%` }}
                />
                <div
                  className="h-full bg-[#DC2626] transition-all duration-300"
                  style={{ width: `${btcBearishPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* दो साफ़ अगर / तो ट्रिगर लाइनें */}
          <div className="space-y-1 pt-0.5">
            <div className="text-xs font-bold text-[#0F172A]">अगर / तो ट्रिगर</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[12.5px] leading-relaxed">
              <p className="text-slate-800">
                <span className="font-bold text-[#15803D]">▲ </span>
                {predictor.ifActualAbove}
              </p>
              <p className="text-slate-800">
                <span className="font-bold text-[#B91C1C]">▼ </span>
                {predictor.ifActualBelow}
              </p>
            </div>
          </div>
        </div>

        {/* Section 4: अनुमानित प्वाइंट्स मूव */}
        <div className="border-t border-slate-100 pt-2.5 space-y-2">
          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-[#0F172A]">
              अनुमानित प्वाइंट्स मूव
            </span>

            <div className="grid grid-cols-4 gap-1.5 font-mono-tabular text-center">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[9.5px] font-semibold uppercase text-slate-500">GOLD</span>
                <span className="block mt-0.5 text-[11px] sm:text-xs font-bold text-[#0F172A]">
                  ±{predictor.expectedPointsMove.xauPts} pts
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[9.5px] font-semibold uppercase text-slate-500">BTC</span>
                <span className="block mt-0.5 text-[11px] sm:text-xs font-bold text-[#0F172A]">
                  ±{predictor.expectedPointsMove.btcPts} pts
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[9.5px] font-semibold uppercase text-slate-500">SILVER</span>
                <span className="block mt-0.5 text-[11px] sm:text-xs font-bold text-[#0F172A]">
                  ±{predictor.expectedPointsMove.xagPts} pts
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[9.5px] font-semibold uppercase text-slate-500">OIL</span>
                <span className="block mt-0.5 text-[11px] sm:text-xs font-bold text-[#0F172A]">
                  ±{predictor.expectedPointsMove.oilPts} pts
                </span>
              </div>
            </div>
          </div>

          <p className="flex items-start gap-1.5 text-xs text-slate-600 leading-relaxed">
            <ShieldAlert className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
            <span>{predictor.trapAlert}</span>
          </p>
        </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="h-full flex-1 min-h-0 w-full bg-[#FFFFFF] text-[#0F172A] flex flex-col overflow-hidden">
      {/* Slim, Auto-Synced Top Bar (No Manual Refresh Button) */}
      <div className="shrink-0 bg-[#FFFFFF] border-b border-slate-200">
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-6 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-sm font-bold tracking-tight text-[#0F172A] whitespace-nowrap truncate">
              लाइव AI न्यूज़ टर्मिनल
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono-tabular font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" />
              ज़्यादा
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#EA580C]" />
              मध्यम
            </span>
            <span className="text-slate-700">{upcomingEvents.length}</span>
          </div>
        </div>
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-6 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(['ALL', 'USD', 'EUR', 'GBP', 'JPY', 'XAU', 'OIL', 'CRYPTO'] as const).map((ccy) => {
            const active = currencyFilter === ccy;
            return (
              <button
                key={ccy}
                type="button"
                onClick={() => setCurrencyFilter(ccy)}
                className={`min-h-[28px] px-2.5 rounded-md text-[10.5px] font-bold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#111827] text-white border-[#111827]'
                    : 'bg-[#FFFFFF] text-[#475569] border-[#E5E7EB] hover:bg-slate-50'
                }`}
              >
                {ccy === 'ALL' ? 'सभी' : ccy}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Pure-White Collapsible Hindi AI News Stream */}
      <div className="vp-touch-scroll flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF]">
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-6 py-2.5 pb-32 space-y-1.5">
          <section aria-label="Live and Upcoming Events" className="space-y-1.5">
            {upcomingEvents.map((ev) => renderEventCard(ev))}
          </section>
        </div>
      </div>
    </div>
  );
};
