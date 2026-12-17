import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { ThemeMode } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import {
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

type CalendarFilter = 'ALL' | 'RED_IMPACT' | 'GOLD_USD' | 'CRYPTO';

const AUTO_CALENDAR_POLL_MS = 15_000;
const LIVE_QUOTES_POLL_MS = 3_000;
const UPCOMING_GRACE_MS = 15 * 60 * 1000;

const FILTER_TABS: { id: CalendarFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'RED_IMPACT', label: 'Red Impact' },
  { id: 'GOLD_USD', label: 'Gold / USD' },
  { id: 'CRYPTO', label: 'Crypto' },
];

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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

function getIstDayKey(ts: number): string {
  const d = new Date(ts + IST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayGroupLabel(dayKey: string, todayKey: string, tomorrowKey: string): string {
  const [yStr, mStr, dStr] = dayKey.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
  const dayName = DAYS_SHORT[d.getUTCDay()] ?? '';
  const monName = MONTHS_SHORT[d.getUTCMonth()] ?? '';
  const base = `${dayName}, ${monName} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  if (dayKey === todayKey) return `आज · ${base}`;
  if (dayKey === tomorrowKey) return `कल · ${base}`;
  return base;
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
    if (mins <= 60) return { label: `${mins}m left`, tone: 'urgent' };
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    if (hrs < 24) {
      return {
        label: remM > 0 ? `${hrs}h ${remM}m left` : `${hrs}h left`,
        tone: 'upcoming',
      };
    }
    const days = Math.floor(hrs / 24);
    return { label: `${days}d ${hrs % 24}h left`, tone: 'upcoming' };
  }

  if (diffMs >= -UPCOMING_GRACE_MS) {
    return {
      label: actual && actual.trim() !== '' ? 'अभी जारी' : 'LIVE विंडो',
      tone: 'live',
    };
  }

  return { label: 'जारी', tone: 'released' };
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

function matchesFilter(ev: EnrichedCalendarEvent, filter: CalendarFilter): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'RED_IMPACT') return ev.impact === 'High';
  if (filter === 'GOLD_USD') {
    return (
      ev.currency === 'USD' ||
      ev.currency === 'XAU' ||
      ev.assetTag.includes('XAU') ||
      ev.assetTag === 'USD' ||
      ev.pairSignals.some((p) => p.pair.includes('XAU') || p.pair === 'USD')
    );
  }
  if (filter === 'CRYPTO') {
    return (
      ev.currency === 'BTC' ||
      ev.currency === 'ETH' ||
      ev.assetTag.includes('BTC') ||
      ev.assetTag.includes('ETH') ||
      ev.pairSignals.some((p) => p.pair.includes('BTC') || p.pair.includes('ETH')) ||
      (ev.currency === 'USD' && ev.impact === 'High' && /cpi|pce|fomc|rate|retail|payroll/i.test(ev.title))
    );
  }
  return true;
}

const ImpactIndicator: React.FC<{ impact: EnrichedCalendarEvent['impact'] }> = ({ impact }) => {
  const isHigh = impact === 'High';
  const isMed = impact === 'Medium';
  const color = isHigh ? '#DC2626' : isMed ? '#EA580C' : '#CA8A04';
  const label = isHigh ? 'Red Impact' : isMed ? 'Med Impact' : 'Low Impact';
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
      <span>{label}</span>
    </span>
  );
};

export const NewsTerminalView: React.FC<NewsTerminalViewProps> = ({ livePrices }) => {
  const [filter, setFilter] = useState<CalendarFilter>('ALL');
  const [payload, setPayload] = useState<CalendarImpactResponse | null>(() => loadCachedCalendarImpact());
  const [liveQuoteMap, setLiveQuoteMap] = useState<Record<string, QuoteEntry>>({});
  const [loading, setLoading] = useState<boolean>(() => !loadCachedCalendarImpact());
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const lastFetchAtRef = useRef<number>(0);

  const fetchCalendarImpact = useCallback(async (force = false, silent = false) => {
    if (force) setRefreshing(true);
    else if (!silent) setLoading((prev) => prev || !loadCachedCalendarImpact());

    try {
      const endpoint = apiUrl(force ? '/api/calendar-impact?refresh=1' : '/api/calendar-impact');
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as CalendarImpactResponse;
      if (json && Array.isArray(json.events) && json.events.length > 0) {
        setPayload(json);
        saveCachedCalendarImpact(json);
        lastFetchAtRef.current = Date.now();
        setNowMs(Date.now());
      }
    } catch {
      // keep cached feed seamlessly
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchLiveQuotes = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/markets/quotes'), { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { quotes?: Record<string, QuoteEntry> };
      if (json && json.quotes) {
        setLiveQuoteMap(json.quotes);
      }
    } catch {
      // silent fallback to parent livePrices & calendar payload
    }
  }, []);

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
    const clockTimer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(clockTimer);
  }, []);

  const istTodayStartMs = useMemo(() => {
    const shifted = new Date(nowMs + IST_OFFSET_MS);
    return (
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0, 0) -
      IST_OFFSET_MS
    );
  }, [nowMs]);

  const todayKey = useMemo(() => getIstDayKey(istTodayStartMs), [istTodayStartMs]);
  const tomorrowKey = useMemo(
    () => getIstDayKey(istTodayStartMs + 24 * 60 * 60 * 1000),
    [istTodayStartMs]
  );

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

  // Show today's active/upcoming live events (eventTimestamp >= currentTime - 15m) right at the top, followed by earlier releases & future schedule
  const orderedFeed = useMemo(() => {
    const events = payload?.events ?? [];
    const matched = events.filter((ev) => {
      if (ev.kind === 'economic' && ev.timestampMs < istTodayStartMs) return false;
      return matchesFilter(ev, filter);
    });

    const activeWindow = matched
      .filter((ev) => ev.kind === 'economic' && ev.timestampMs >= nowMs - UPCOMING_GRACE_MS)
      .sort((a, b) => a.timestampMs - b.timestampMs);

    const earlierAndCatalysts = matched
      .filter((ev) => ev.kind === 'catalyst' || ev.timestampMs < nowMs - UPCOMING_GRACE_MS)
      .sort((a, b) => b.timestampMs - a.timestampMs);

    return {
      activeWindow,
      earlierAndCatalysts,
    };
  }, [payload?.events, filter, istTodayStartMs, nowMs]);

  const earlierDayGroups = useMemo(() => {
    const groups: Array<{ dayKey: string; label: string; items: EnrichedCalendarEvent[] }> = [];
    const map = new Map<string, EnrichedCalendarEvent[]>();

    for (const ev of orderedFeed.earlierAndCatalysts) {
      const k =
        ev.kind === 'catalyst' && ev.timestampMs < istTodayStartMs ? todayKey : getIstDayKey(ev.timestampMs);
      const list = map.get(k);
      if (list) list.push(ev);
      else map.set(k, [ev]);
    }

    const sortedKeys = Array.from(map.keys()).sort((a, b) => b.localeCompare(a));
    for (const k of sortedKeys) {
      groups.push({
        dayKey: k,
        label: formatDayGroupLabel(k, todayKey, tomorrowKey),
        items: map.get(k) ?? [],
      });
    }
    return groups;
  }, [orderedFeed.earlierAndCatalysts, istTodayStartMs, todayKey, tomorrowKey]);

  const renderEventCard = (ev: EnrichedCalendarEvent, isPriorityUpcoming: boolean) => {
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

    const predictor = resolveHindiPredictor(ev, liveSpots);
    const goldBearishPct = 100 - predictor.goldBullishPct;
    const btcBearishPct = 100 - predictor.btcBullishPct;

    const countdownClass =
      countdown.tone === 'urgent'
        ? 'bg-red-50 text-[#DC2626] border border-red-200'
        : countdown.tone === 'live'
          ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
          : countdown.tone === 'upcoming'
            ? 'bg-slate-100 text-[#0F172A] border border-slate-200'
            : 'bg-slate-50 text-slate-600 border border-slate-200';

    return (
      <article
        key={ev.id}
        className={`rounded-xl border bg-[#FFFFFF] px-4 py-3.5 space-y-3 transition-colors ${
          isPriorityUpcoming ? 'border-slate-300' : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        {/* Top Header: Countdown, Time, Impact, Title & Forecast/Previous/Actual */}
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono-tabular text-[11px] font-bold whitespace-nowrap ${countdownClass}`}
              >
                <Clock className="h-3 w-3 shrink-0" />
                <span>{countdown.label}</span>
              </span>

              <span className="font-mono-tabular text-xs font-semibold text-[#0F172A] whitespace-nowrap">
                {timeStr}
              </span>
              {ev.kind === 'economic' && (
                <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                  ({estStr})
                </span>
              )}

              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <ImpactIndicator impact={ev.impact} />

              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono-tabular text-xs font-bold text-[#0F172A] whitespace-nowrap">
                {ev.assetTag}
              </span>
            </div>

            <div className="flex items-start gap-1.5">
              <h3 className="text-[15px] font-bold leading-snug text-[#0F172A] break-words">
                {ev.title}
              </h3>
              {hasUrl && (
                <a
                  href={ev.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open source link for ${ev.title}`}
                  className="mt-0.5 text-slate-400 hover:text-[#0F172A] shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Forecast / Previous / Actual (Tabular Figures) */}
          <div className="grid grid-cols-3 gap-3 shrink-0 md:w-[270px] pt-2 md:pt-0 border-t border-slate-100 md:border-t-0 font-mono-tabular">
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-slate-400 leading-none">Actual</span>
              <span className={`mt-1 text-[13px] font-bold whitespace-nowrap ${actualColorClass}`}>
                {hasActual ? ev.actual : 'प्रतीक्षित'}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-slate-400 leading-none">Forecast</span>
              <span className="mt-1 text-[13px] font-semibold text-[#0F172A] whitespace-nowrap">
                {forecastLabel}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-slate-400 leading-none">Previous</span>
              <span className="mt-1 text-[13px] font-medium text-slate-500 whitespace-nowrap">
                {prevLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Section 1 & 2: Event Summary + Market vs Fed/Govt View (Clean Hairline Grid, Zero Nested Boxes) */}
        <div className="border-t border-slate-100 pt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="text-xs font-bold text-[#0F172A]">
              न्यूज़ का असली मतलब <span className="font-medium text-slate-400">(Event Summary)</span>
            </div>
            <p className="text-[13px] text-slate-700 leading-relaxed">{predictor.newsMeaning}</p>
          </div>
          <div className="space-y-1 md:border-l md:border-slate-100 md:pl-3">
            <div className="text-xs font-bold text-[#0F172A]">
              पब्लिक और गवर्नमेंट का रुख़{' '}
              <span className="font-medium text-slate-400">(Market vs. Fed/Govt View)</span>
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

          {/* Two Clean Trigger Lines */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-0.5 text-[12.5px] leading-relaxed">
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

        {/* Section 4: अनुमानित प्वाइंट्स मूव (Expected Impact) + Smart Money Alert */}
        <div className="border-t border-slate-100 pt-2.5 space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span className="text-xs font-bold text-[#0F172A] shrink-0">
              अनुमानित प्वाइंट्स मूव <span className="font-medium text-slate-400">(Expected Impact)</span>
            </span>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-5 gap-y-1.5 font-mono-tabular text-xs">
              <div className="flex items-center justify-between sm:justify-start gap-1.5">
                <span className="text-slate-500 font-medium">Gold:</span>
                <span className="font-bold text-[#0F172A]">±{predictor.expectedPointsMove.xauPts} pts</span>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-1.5">
                <span className="text-slate-500 font-medium">Bitcoin:</span>
                <span className="font-bold text-[#0F172A]">±{predictor.expectedPointsMove.btcPts} pts</span>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-1.5">
                <span className="text-slate-500 font-medium">Silver:</span>
                <span className="font-bold text-[#0F172A]">±{predictor.expectedPointsMove.xagPts} pts</span>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-1.5">
                <span className="text-slate-500 font-medium">Oil:</span>
                <span className="font-bold text-[#0F172A]">±{predictor.expectedPointsMove.oilPts} pts</span>
              </div>
            </div>
          </div>

          <p className="flex items-start gap-1.5 text-xs text-slate-600 leading-relaxed">
            <ShieldAlert className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
            <span>{predictor.trapAlert}</span>
          </p>
        </div>
      </article>
    );
  };

  const totalVisible = orderedFeed.activeWindow.length + orderedFeed.earlierAndCatalysts.length;

  return (
    <div className="h-full flex-1 min-h-0 w-full bg-[#FFFFFF] text-[#0F172A] flex flex-col overflow-hidden">
      {/* Slim, Ultra-Minimal Top Bar + 4-Tab Horizontal Filter Strip */}
      <div className="shrink-0 bg-[#FFFFFF] border-b border-slate-200">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm sm:text-[15px] font-bold tracking-tight text-[#0F172A] whitespace-nowrap truncate">
              AI News Terminal <span className="font-normal text-slate-400">·</span>{' '}
              <span className="font-semibold text-slate-600">Live IST</span>
            </h2>

            <button
              type="button"
              onClick={() => {
                void fetchLiveQuotes();
                void fetchCalendarImpact(true, true);
              }}
              disabled={refreshing}
              aria-label="Refresh AI News"
              title="ताज़ा डेटा और AI विश्लेषण रीफ़्रेश करें"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#0F172A] cursor-pointer transition-colors shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Clean Horizontal Filter Strip (padded on mobile so nothing clips on left/right edges) */}
          <div
            role="tablist"
            aria-label="News impact filters"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0"
          >
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              const isRed = tab.id === 'RED_IMPACT';
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? isRed
                        ? 'border-[#DC2626] bg-[#DC2626] text-white'
                        : 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#0F172A]'
                  }`}
                >
                  {isRed && (
                    <svg
                      width="10"
                      height="9"
                      viewBox="0 0 12 11"
                      fill="none"
                      aria-hidden="true"
                      className="shrink-0"
                    >
                      <rect x="0.5" y="6" width="2.5" height="4.5" rx="0.6" fill={active ? '#FFFFFF' : '#DC2626'} />
                      <rect x="4.5" y="3.5" width="2.5" height="7" rx="0.6" fill={active ? '#FFFFFF' : '#DC2626'} />
                      <rect x="8.5" y="1" width="2.5" height="9.5" rx="0.6" fill={active ? '#FFFFFF' : '#DC2626'} />
                    </svg>
                  )}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Pure-White AI News Intelligence Stream */}
      <div className="vp-touch-scroll flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF]">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-3 pb-24 space-y-4">
          {loading && totalVisible === 0 ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="rounded-xl border border-slate-200 bg-[#FFFFFF] p-4 space-y-3 animate-pulse"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-4 w-56 rounded bg-slate-100" />
                    <div className="h-4 w-36 rounded bg-slate-100" />
                  </div>
                  <div className="h-3.5 w-full rounded bg-slate-100" />
                  <div className="h-3.5 w-4/5 rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : totalVisible === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-[#FFFFFF] py-12 px-4 text-center space-y-3">
              <p className="text-sm font-semibold text-[#0F172A]">
                इस फ़िल्टर में अभी कोई लाइव आर्थिक ख़बर उपलब्ध नहीं है।
              </p>
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                सभी ख़बरें देखें (All)
              </button>
            </div>
          ) : (
            <>
              {/* Priority Section: Live & Upcoming Events Right at the Top */}
              {orderedFeed.activeWindow.length > 0 && (
                <section aria-label="Live and Upcoming Events" className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <h3 className="text-xs font-bold text-[#0F172A]">
                      लाइव और आगामी ख़बरें <span className="font-normal text-slate-400">· Live &amp; Upcoming</span>
                    </h3>
                    <span className="text-[11px] font-mono-tabular text-slate-500">
                      {orderedFeed.activeWindow.length} events
                    </span>
                  </div>
                  <div className="space-y-3">
                    {orderedFeed.activeWindow.map((ev) => renderEventCard(ev, true))}
                  </div>
                </section>
              )}

              {/* Earlier Prints Today & Live Market Catalysts */}
              {earlierDayGroups.map((group) => (
                <section key={group.dayKey} className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <h3 className="text-xs font-bold text-slate-700">{group.label}</h3>
                    <span className="text-[11px] font-mono-tabular text-slate-400">
                      {group.items.length} events
                    </span>
                  </div>
                  <div className="space-y-3">
                    {group.items.map((ev) => renderEventCard(ev, false))}
                  </div>
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
