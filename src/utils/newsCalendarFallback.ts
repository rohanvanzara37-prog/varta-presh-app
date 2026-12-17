import type { TickerTopic } from '../components/MarketNewsTicker';

export interface FallbackCalendarEvent {
  id: string;
  title: string;
  currency: string;
  dateIso: string;
  timestampMs: number;
  impact: 'High' | 'Medium' | 'Low' | 'Holiday';
  forecast: string;
  previous: string;
  actual: string;
}

export interface CalendarPairDirection {
  pair: string;
  direction: 'Bullish' | 'Bearish' | 'Neutral';
}

export interface ExpectedPointsMove {
  xauPts: number;
  btcPts: number;
  xagPts: number;
  oilPts: number;
}

export interface GoldCryptoPredictor {
  goldDirection: 'Bullish' | 'Bearish' | 'Neutral';
  btcDirection: 'Bullish' | 'Bearish' | 'Neutral';
  goldBullishPct?: number;
  btcBullishPct?: number;
  goldSupport: number | null;
  goldResistance: number | null;
  btcSupport?: number | null;
  btcResistance?: number | null;
  volatility: 'High' | 'Moderate' | 'Low';
  reason: string;
  expectedOutcome?: string;
  guideBullets?: string[];
  cautionNote?: string;
  newsMeaning?: string;
  crowdVsCentralBank?: string;
  ifActualAbove?: string;
  ifActualBelow?: string;
  expectedPointsMove?: ExpectedPointsMove;
  trapAlert?: string;
}

export interface EnrichedCalendarEvent {
  id: string;
  kind: 'economic' | 'catalyst';
  title: string;
  currency: string;
  assetTag: string;
  dateIso: string;
  timestampMs: number;
  impact: 'High' | 'Medium' | 'Low';
  actual: string;
  forecast: string;
  previous: string;
  status: 'released' | 'upcoming';
  outcomeBias: 'Bullish' | 'Bearish' | 'Neutral';
  pairSignals: CalendarPairDirection[];
  aiAnalysis: string;
  goldCryptoPredictor?: GoldCryptoPredictor;
  source: string;
  url?: string;
  aiPowered: boolean;
}

export interface CalendarImpactResponse {
  updatedAt: string;
  source: string;
  aiPowered: boolean;
  todayStartIso: string;
  xauSpotPrice?: number | null;
  btcSpotPrice?: number | null;
  xagSpotPrice?: number | null;
  oilSpotPrice?: number | null;
  dxySpotPrice?: number | null;
  events: EnrichedCalendarEvent[];
}

export interface FallbackNewsItem {
  id: string;
  headline: string;
  category: Exclude<TickerTopic, 'ALL'>;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  source: string;
  url: string;
  publishedAt: string;
  publishedAtMs?: number;
}

export interface FallbackNewsPayload {
  updatedAt: string;
  filteredByGemini: boolean;
  globalSentiment: {
    label: 'Risk-On' | 'Risk-Off' | 'Cautious' | 'Mixed';
    summary: string;
  };
  items: FallbackNewsItem[];
}

const CAL_CACHE_KEY = 'vp_economic_calendar_live_v4';
const CALENDAR_IMPACT_CACHE_KEY = 'tredaura_calendar_impact_live_v3';
const NEWS_CACHE_KEY = 'vp_news_wire_live_v4';

const LEGACY_KEYS_TO_PURGE = [
  'vp_economic_calendar_cache_v3',
  'vp_news_wire_cache_v3',
  'tredaura_calendar_impact_live_v1',
  'tredaura_calendar_impact_live_v2',
];

function purgeLegacyStaticCaches(): void {
  try {
    for (const k of LEGACY_KEYS_TO_PURGE) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export function buildFallbackCalendarEvents(): FallbackCalendarEvent[] {
  return [];
}

export function buildFallbackNewsWire(nowMs = Date.now()): FallbackNewsPayload {
  return {
    updatedAt: new Date(nowMs).toISOString(),
    filteredByGemini: false,
    globalSentiment: {
      label: 'Mixed',
      summary: 'Awaiting live market wire',
    },
    items: [],
  };
}

export function loadCachedCalendarEvents(): FallbackCalendarEvent[] {
  purgeLegacyStaticCaches();
  try {
    const raw = localStorage.getItem(CAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FallbackCalendarEvent[];
      if (Array.isArray(parsed)) {
        return parsed.filter((ev) => ev && !String(ev.id).startsWith('vp_cal_'));
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function saveCachedCalendarEvents(events: FallbackCalendarEvent[]): void {
  if (!Array.isArray(events) || events.length === 0) return;
  try {
    localStorage.setItem(CAL_CACHE_KEY, JSON.stringify(events.slice(0, 120)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedCalendarImpact(): CalendarImpactResponse | null {
  purgeLegacyStaticCaches();
  try {
    const raw = localStorage.getItem(CALENDAR_IMPACT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CalendarImpactResponse;
    if (parsed && Array.isArray(parsed.events) && parsed.events.length > 0) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveCachedCalendarImpact(payload: CalendarImpactResponse): void {
  if (!payload || !Array.isArray(payload.events) || payload.events.length === 0) return;
  try {
    localStorage.setItem(
      CALENDAR_IMPACT_CACHE_KEY,
      JSON.stringify({
        ...payload,
        events: payload.events.slice(0, 120),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedNewsWire(): FallbackNewsPayload {
  purgeLegacyStaticCaches();
  try {
    const raw = localStorage.getItem(NEWS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FallbackNewsPayload;
      if (parsed && Array.isArray(parsed.items)) {
        const cleanItems = parsed.items.filter(
          (item) =>
            item &&
            !String(item.id).startsWith('fb_') &&
            !String(item.id).startsWith('srv_news_')
        );
        if (cleanItems.length > 0) {
          return { ...parsed, items: cleanItems };
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return buildFallbackNewsWire();
}

export function saveCachedNewsWire(payload: FallbackNewsPayload): void {
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) return;
  const cleanItems = payload.items.filter(
    (item) =>
      item &&
      !String(item.id).startsWith('fb_') &&
      !String(item.id).startsWith('srv_news_')
  );
  if (cleanItems.length === 0) return;
  try {
    localStorage.setItem(
      NEWS_CACHE_KEY,
      JSON.stringify({
        ...payload,
        items: cleanItems,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}
