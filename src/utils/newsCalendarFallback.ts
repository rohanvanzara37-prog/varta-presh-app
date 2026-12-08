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

const CAL_CACHE_KEY = 'vp_economic_calendar_cache_v3';
const NEWS_CACHE_KEY = 'vp_news_wire_cache_v3';

export function buildFallbackCalendarEvents(nowMs = Date.now()): FallbackCalendarEvent[] {
  const d = new Date(nowMs);
  const utcMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);
  const hour = 3600_000;
  const min = 60_000;

  const specs: Array<{
    slug: string;
    offsetMs: number;
    currency: string;
    impact: 'High' | 'Medium' | 'Low';
    title: string;
    forecast: string;
    previous: string;
    actualIfPast: string;
  }> = [
    {
      slug: 'usd-pce',
      offsetMs: -3 * hour,
      currency: 'USD',
      impact: 'High',
      title: 'US Core PCE Price Index m/m',
      forecast: '0.3%',
      previous: '0.2%',
      actualIfPast: '0.3%',
    },
    {
      slug: 'usd-claims',
      offsetMs: -75 * min,
      currency: 'USD',
      impact: 'High',
      title: 'US Initial Jobless Claims',
      forecast: '218K',
      previous: '213K',
      actualIfPast: '215K',
    },
    {
      slug: 'xau-lbma-fix',
      offsetMs: 40 * min,
      currency: 'XAU',
      impact: 'High',
      title: 'LBMA Gold Liquidity Fix',
      forecast: '4.28%',
      previous: '4.31%',
      actualIfPast: '4.27%',
    },
    {
      slug: 'fomc-rate',
      offsetMs: 2 * hour,
      currency: 'FOMC',
      impact: 'High',
      title: 'FOMC Federal Funds Rate Decision',
      forecast: '4.50%',
      previous: '4.50%',
      actualIfPast: '4.50%',
    },
    {
      slug: 'fed-powell',
      offsetMs: 2.5 * hour,
      currency: 'USD',
      impact: 'High',
      title: 'Fed Chair Powell Press Conference',
      forecast: 'Hold',
      previous: 'Hold',
      actualIfPast: 'Hold',
    },
    {
      slug: 'btc-etf-flows',
      offsetMs: 4 * hour,
      currency: 'BTC',
      impact: 'High',
      title: 'Spot Bitcoin ETF Net Flows',
      forecast: '+$340M',
      previous: '+$285M',
      actualIfPast: '+$362M',
    },
    {
      slug: 'ism-mfg',
      offsetMs: 6 * hour,
      currency: 'USD',
      impact: 'Medium',
      title: 'ISM Manufacturing PMI',
      forecast: '49.4',
      previous: '48.9',
      actualIfPast: '49.6',
    },
    {
      slug: 'eur-cpi',
      offsetMs: 12 * hour,
      currency: 'EUR',
      impact: 'Medium',
      title: 'Eurozone Core CPI Flash y/y',
      forecast: '2.7%',
      previous: '2.7%',
      actualIfPast: '2.6%',
    },
    {
      slug: 'us-cpi',
      offsetMs: 20 * hour,
      currency: 'USD',
      impact: 'High',
      title: 'US Consumer Price Index (CPI) m/m',
      forecast: '0.2%',
      previous: '0.3%',
      actualIfPast: '0.2%',
    },
    {
      slug: 'us-nfp',
      offsetMs: 28 * hour,
      currency: 'USD',
      impact: 'High',
      title: 'US Non-Farm Payrolls (NFP)',
      forecast: '185K',
      previous: '176K',
      actualIfPast: '192K',
    },
    {
      slug: 'us-unemp',
      offsetMs: 28 * hour,
      currency: 'USD',
      impact: 'High',
      title: 'US Unemployment Rate',
      forecast: '4.1%',
      previous: '4.1%',
      actualIfPast: '4.0%',
    },
    {
      slug: 'jpy-boj',
      offsetMs: 36 * hour,
      currency: 'JPY',
      impact: 'Low',
      title: 'BoJ Monetary Policy Summary',
      forecast: '0.25%',
      previous: '0.25%',
      actualIfPast: '0.25%',
    },
  ];

  const anchorHour = utcMidnight + new Date(nowMs).getUTCHours() * hour;

  return specs
    .map((s) => {
      const ts = anchorHour + s.offsetMs;
      const isPast = ts <= nowMs;
      return {
        id: `vp_cal_${s.slug}_${Math.floor(ts / hour)}`,
        title: s.title,
        currency: s.currency,
        dateIso: new Date(ts).toISOString(),
        timestampMs: ts,
        impact: s.impact,
        forecast: s.forecast,
        previous: s.previous,
        actual: isPast ? s.actualIfPast : '',
      };
    })
    .sort((a, b) => a.timestampMs - b.timestampMs);
}

export function buildFallbackNewsWire(nowMs = Date.now()): FallbackNewsPayload {
  const items: FallbackNewsItem[] = [
    {
      id: 'fb_btc_etf_1',
      headline: 'Spot Bitcoin ETF net inflows exceed $340M as institutional demand accelerates across US desks',
      category: 'CRYPTO',
      sentiment: 'Bullish',
      source: 'CoinDesk',
      url: 'https://www.coindesk.com/',
      publishedAt: '4m ago',
      publishedAtMs: nowMs - 4 * 60_000,
    },
    {
      id: 'fb_gold_2',
      headline: 'Spot Gold (XAU/USD) holds near session highs ahead of FOMC policy statement and Powell briefing',
      category: 'GOLD',
      sentiment: 'Bullish',
      source: 'Reuters',
      url: 'https://www.reuters.com/markets/commodities/',
      publishedAt: '11m ago',
      publishedAtMs: nowMs - 11 * 60_000,
    },
    {
      id: 'fb_fomc_3',
      headline: 'Fed policymakers signal data-dependent rate trajectory while Treasury yields consolidate ahead of CPI',
      category: 'FOMC',
      sentiment: 'Neutral',
      source: 'Federal Reserve',
      url: 'https://www.federalreserve.gov/newsevents.htm',
      publishedAt: '19m ago',
      publishedAtMs: nowMs - 19 * 60_000,
    },
    {
      id: 'fb_whale_4',
      headline: 'On-chain trackers flag 6,400 BTC withdrawn from major spot exchanges into cold custody wallets',
      category: 'CRYPTO',
      sentiment: 'Bullish',
      source: 'CryptoQuant',
      url: 'https://www.coindesk.com/',
      publishedAt: '27m ago',
      publishedAtMs: nowMs - 27 * 60_000,
    },
    {
      id: 'fb_sec_5',
      headline: 'SEC reviews digital asset custody framework alongside upcoming spot altcoin ETF filing deadlines',
      category: 'CRYPTO',
      sentiment: 'Neutral',
      source: 'Bloomberg',
      url: 'https://www.sec.gov/',
      publishedAt: '36m ago',
      publishedAtMs: nowMs - 36 * 60_000,
    },
    {
      id: 'fb_fx_6',
      headline: 'US Dollar Index tests key resistance as traders position for Non-Farm Payrolls and Core PCE data',
      category: 'ISM',
      sentiment: 'Bearish',
      source: 'FXStreet',
      url: 'https://www.fxstreet.com/',
      publishedAt: '48m ago',
      publishedAtMs: nowMs - 48 * 60_000,
    },
    {
      id: 'fb_gold_7',
      headline: 'Central bank bullion accumulation stays elevated as real Treasury yields ease from monthly highs',
      category: 'GOLD',
      sentiment: 'Bullish',
      source: 'World Gold Council',
      url: 'https://www.gold.org/',
      publishedAt: '58m ago',
      publishedAtMs: nowMs - 58 * 60_000,
    },
    {
      id: 'fb_cpi_8',
      headline: 'Softer US shelter inflation components reinforce expectations for gradual Fed easing cycle',
      category: 'CPI',
      sentiment: 'Bullish',
      source: 'BLS Wire',
      url: 'https://www.bls.gov/cpi/',
      publishedAt: '1h ago',
      publishedAtMs: nowMs - 74 * 60_000,
    },
  ];

  return {
    updatedAt: new Date(nowMs).toISOString(),
    filteredByGemini: false,
    globalSentiment: {
      label: 'Mixed',
      summary: 'Global Gold, USD Macro & Crypto Wire',
    },
    items,
  };
}

export function loadCachedCalendarEvents(): FallbackCalendarEvent[] {
  try {
    const raw = localStorage.getItem(CAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FallbackCalendarEvent[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return buildFallbackCalendarEvents();
}

export function saveCachedCalendarEvents(events: FallbackCalendarEvent[]): void {
  if (!Array.isArray(events) || events.length === 0) return;
  try {
    localStorage.setItem(CAL_CACHE_KEY, JSON.stringify(events.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedNewsWire(): FallbackNewsPayload {
  try {
    const raw = localStorage.getItem(NEWS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FallbackNewsPayload;
      if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return buildFallbackNewsWire();
}

export function saveCachedNewsWire(payload: FallbackNewsPayload): void {
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) return;
  try {
    localStorage.setItem(NEWS_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}
