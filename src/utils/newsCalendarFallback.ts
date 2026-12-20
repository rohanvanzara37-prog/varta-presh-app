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

function nextWeekdaySlotUtcMs(
  nowMs: number,
  targetDow: number, // 1=Mon .. 5=Fri
  istHour: number,
  istMinute: number
): number {
  const IST_OFFSET_MS = 330 * 60 * 1000;
  const nowIst = new Date(nowMs + IST_OFFSET_MS);
  const curDow = nowIst.getUTCDay(); // 0=Sun .. 6=Sat
  let daysAhead = (targetDow - curDow + 7) % 7;

  const candidateIstMs =
    Date.UTC(
      nowIst.getUTCFullYear(),
      nowIst.getUTCMonth(),
      nowIst.getUTCDate() + daysAhead,
      istHour,
      istMinute,
      0,
      0
    );
  let candidateUtcMs = candidateIstMs - IST_OFFSET_MS;
  if (candidateUtcMs <= nowMs - 10 * 60 * 1000) {
    candidateUtcMs += 7 * 24 * 60 * 60 * 1000;
  }
  return candidateUtcMs;
}

export function buildDefaultUpcomingWeekEvents(nowMs = Date.now()): EnrichedCalendarEvent[] {
  const specs: Array<{
    id: string;
    dow: number;
    istHour: number;
    istMin: number;
    currency: string;
    assetTag: string;
    title: string;
    impact: 'High' | 'Medium';
    forecast: string;
    previous: string;
    outcomeBias: 'Bullish' | 'Bearish' | 'Neutral';
    goldDir: 'Bullish' | 'Bearish' | 'Neutral';
    btcDir: 'Bullish' | 'Bearish' | 'Neutral';
    goldBullPct: number;
    btcBullPct: number;
    volatility: 'High' | 'Moderate';
    newsMeaning: string;
    crowdVsCentralBank: string;
    ifActualAbove: string;
    ifActualBelow: string;
    trapAlert: string;
  }> = [
    {
      id: 'wk_ism_mfg',
      dow: 1,
      istHour: 20,
      istMin: 30,
      currency: 'USD',
      assetTag: 'GOLD · BTC · USD',
      title: 'US ISM Manufacturing PMI',
      impact: 'High',
      forecast: '48.8',
      previous: '48.4',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Neutral',
      goldBullPct: 58,
      btcBullPct: 52,
      volatility: 'High',
      newsMeaning:
        'यह डेटा बताता है कि अमेरिका की फैक्ट्री और मैन्युफैक्चरिंग सेक्टर में तेज़ी है या मंदी। 50 से नीचे का आंकड़ा कमज़ोर इकॉनमी दिखाता है।',
      crowdVsCentralBank:
        'आम ट्रेडर्स: 48.8 के ऊपर रिकवरी देख रहे हैं। Fed: कमज़ोर डेटा ब्याज दरों में कटौती की उम्मीद बढ़ाता है, जिससे Gold को सहारा मिलता है।',
      ifActualAbove: 'डेटा 48.8 से ज़्यादा आया तो: USD ▲ मज़बूत, Gold ▼ नीचे, Silver ▼ नीचे।',
      ifActualBelow: 'डेटा 48.8 से कम आया तो: USD ▼ कमज़ोर, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।',
      trapAlert:
        'पहले 5 मिनट दोनों तरफ़ स्टॉप-हंट स्पाइक आ सकते हैं—5m कैंडल क्लोज़ और रीटेस्ट के बाद ही एंट्री लें।',
    },
    {
      id: 'wk_jolts',
      dow: 2,
      istHour: 20,
      istMin: 30,
      currency: 'USD',
      assetTag: 'GOLD · USD',
      title: 'US JOLTS Job Openings',
      impact: 'High',
      forecast: '7.62M',
      previous: '7.74M',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Bullish',
      goldBullPct: 60,
      btcBullPct: 55,
      volatility: 'High',
      newsMeaning:
        'यह अमेरिका में खाली पड़ी नौकरियों की संख्या दिखाता है। नौकरी घटने का मतलब है लेबर मार्केट ठंडा हो रहा है।',
      crowdVsCentralBank:
        'आम ट्रेडर्स: हेडलाइन नंबर पर तुरंत रिएक्ट करते हैं। Fed: शांत लेबर मार्केट का अर्थ है महंगाई का दबाव कम होना।',
      ifActualAbove: 'डेटा 7.62M से ज़्यादा आया तो: USD ▲ मज़बूत, Gold ▼ नीचे, Bitcoin ▼ नीचे।',
      ifActualBelow: 'डेटा 7.62M से कम आया तो: USD ▼ कमज़ोर, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।',
      trapAlert:
        'पिछले महीने के रिविज़न पर ध्यान रखें—अक्सर पहला स्पाइक फ़ेक होता है।',
    },
    {
      id: 'wk_adp_nfp',
      dow: 3,
      istHour: 18,
      istMin: 45,
      currency: 'USD',
      assetTag: 'GOLD · BTC',
      title: 'ADP Non-Farm Employment Change',
      impact: 'High',
      forecast: '158K',
      previous: '146K',
      outcomeBias: 'Neutral',
      goldDir: 'Neutral',
      btcDir: 'Bullish',
      goldBullPct: 54,
      btcBullPct: 56,
      volatility: 'High',
      newsMeaning:
        'यह प्राइवेट सेक्टर की नई नौकरियों की रिपोर्ट है और शुक्रवार की मुख्य NFP रिपोर्ट का संकेत देती है।',
      crowdVsCentralBank:
        'रिटेल ट्रेडर्स NFP से पहले पोज़िशन बनाते हैं; स्मार्ट मनी लिक्विडिटी स्वीप के बाद दिशा चुनती है।',
      ifActualAbove: 'डेटा 158K से ज़्यादा आया तो: USD ▲ मज़बूत, Gold ▼ नीचे, Silver ▼ नीचे।',
      ifActualBelow: 'डेटा 158K से कम आया तो: USD ▼ कमज़ोर, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।',
      trapAlert: 'स्प्रेड चौड़ा हो सकता है—लिमिट ऑर्डर या कैंडल क्लोज़ पुष्टि का इंतज़ार करें।',
    },
    {
      id: 'wk_crude_inv',
      dow: 3,
      istHour: 21,
      istMin: 0,
      currency: 'USD',
      assetTag: 'OIL · GOLD',
      title: 'EIA Crude Oil Inventories',
      impact: 'Medium',
      forecast: '-1.4M',
      previous: '-0.9M',
      outcomeBias: 'Bullish',
      goldDir: 'Neutral',
      btcDir: 'Neutral',
      goldBullPct: 52,
      btcBullPct: 50,
      volatility: 'Moderate',
      newsMeaning:
        'अमेरिकी कच्चे तेल के भंडार में बदलाव बताता है। भंडार घटने से डिमांड मज़बूत मानी जाती है।',
      crowdVsCentralBank:
        'तेल महंगा होने पर महंगाई का डर बढ़ता है, जिससे Fed सख़्त रुख़ रख सकता है।',
      ifActualAbove: 'भंडार -1.4M से ज़्यादा (बढ़त) आया तो: Oil ▼ नीचे, USD थोड़ा नरम।',
      ifActualBelow: 'भंडार -1.4M से कम (गिरावट) आया तो: Oil ▲ ऊपर, Gold हल्का सहारा।',
      trapAlert: 'USOIL में 9:00 PM IST पर तेज़ 60–120 pts की दोनों तरफ़ विक बन सकती है।',
    },
    {
      id: 'wk_cpi_core',
      dow: 4,
      istHour: 19,
      istMin: 0,
      currency: 'USD',
      assetTag: 'GOLD · BTC · SILVER',
      title: 'US Core CPI (m/m) Inflation',
      impact: 'High',
      forecast: '0.3%',
      previous: '0.3%',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Bullish',
      goldBullPct: 62,
      btcBullPct: 59,
      volatility: 'High',
      newsMeaning:
        'यह अमेरिका की मुख्य महंगाई दर (खाना और ऊर्जा छोड़कर) है—ब्याज दर और Gold/BTC की सबसे बड़ी ड्राइवर ख़बर।',
      crowdVsCentralBank:
        'Fed की नज़र 2% सालाना लक्ष्य पर है। कोर CPI नरम आया तो बाज़ार तेज़ रैली दे सकता है।',
      ifActualAbove: 'डेटा 0.3% से ज़्यादा आया तो: USD ▲ तेज़, Gold ▼ तेज़ गिरावट, Bitcoin ▼ नीचे।',
      ifActualBelow: 'डेटा 0.3% से कम आया तो: USD ▼ गिरावट, Gold ▲ बड़ा उछाल, Bitcoin ▲ ऊपर।',
      trapAlert: 'CPI के पहले 10 मिनट सबसे खतरनाक होते हैं—FOMO में मार्केट ऑर्डर न दबाएं।',
    },
    {
      id: 'wk_jobless',
      dow: 4,
      istHour: 19,
      istMin: 0,
      currency: 'USD',
      assetTag: 'GOLD · USD',
      title: 'US Initial Jobless Claims',
      impact: 'High',
      forecast: '222K',
      previous: '219K',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Neutral',
      goldBullPct: 56,
      btcBullPct: 53,
      volatility: 'Moderate',
      newsMeaning:
        'हर सप्ताह पहली बार बेरोज़गारी भत्ता मांगने वाले लोगों की संख्या—नौकरी बाज़ार की ताज़ा नब्ज़।',
      crowdVsCentralBank:
        'CPI के साथ आने पर बाज़ार दोनों रिपोर्टों का मिलाजुला असर देखकर दिशा तय करता है।',
      ifActualAbove: 'डेटा 222K से ज़्यादा आया तो: USD ▼ कमज़ोर, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।',
      ifActualBelow: 'डेटा 222K से कम आया तो: USD ▲ मज़बूत, Gold ▼ नीचे, Silver ▼ नीचे।',
      trapAlert: 'सिंगल कैंडल पर निर्णय न लें; 15m क्लोज़ और OB/FVG रीटेस्ट देखें।',
    },
    {
      id: 'wk_nfp',
      dow: 5,
      istHour: 19,
      istMin: 0,
      currency: 'USD',
      assetTag: 'GOLD · BTC · SILVER · OIL',
      title: 'US Non-Farm Payrolls (NFP)',
      impact: 'High',
      forecast: '175K',
      previous: '182K',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Bullish',
      goldBullPct: 61,
      btcBullPct: 57,
      volatility: 'High',
      newsMeaning:
        'महीने की सबसे बड़ी रोजगार रिपोर्ट—अमेरिका में कुल कितनी नई नौकरियां बनीं। Gold और BTC में भारी मूव आता है।',
      crowdVsCentralBank:
        'बैंक्स अक्सर NFP पर पहले BSL/SSL लिक्विडिटी स्वीप करते हैं, फिर असली ट्रेंड शुरू होता है।',
      ifActualAbove: 'डेटा 175K से ज़्यादा आया तो: USD ▲ तेज़, Gold ▼ नीचे, Bitcoin ▼ नीचे।',
      ifActualBelow: 'डेटा 175K से कम आया तो: USD ▼ कमज़ोर, Gold ▲ तेज़ रैली, Silver ▲ ऊपर।',
      trapAlert: 'NFP में पहले 15 मिनट वोलैटिलिटी और स्लिपेज बहुत ज़्यादा रहता है—सख़्त SL रखें।',
    },
    {
      id: 'wk_fed_speech',
      dow: 5,
      istHour: 21,
      istMin: 30,
      currency: 'USD',
      assetTag: 'GOLD · BTC · USD',
      title: 'FOMC / Fed Chair Policy Remarks',
      impact: 'High',
      forecast: 'Rate Tone',
      previous: 'Neutral',
      outcomeBias: 'Neutral',
      goldDir: 'Neutral',
      btcDir: 'Neutral',
      goldBullPct: 52,
      btcBullPct: 51,
      volatility: 'High',
      newsMeaning:
        'Fed चेयर के भाषण से पता चलता है कि आगे ब्याज दरें घटेंगी (Dovish) या स्थिर/सख़्त रहेंगी (Hawkish)।',
      crowdVsCentralBank:
        'बाज़ार एक-एक शब्द (inflation, cuts, patience) पर तेज़ झटके देता है।',
      ifActualAbove: 'Hawkish (सख़्त) बयान आया तो: USD ▲ ऊपर, Gold ▼ नीचे, Bitcoin ▼ नीचे।',
      ifActualBelow: 'Dovish (नरम) बयान आया तो: USD ▼ नीचे, Gold ▲ ऊपर, Bitcoin ▲ ऊपर।',
      trapAlert: 'भाषण के दौरान ट्रेंड अचानक पलट सकता है—छोटी लॉट साइज़ का इस्तेमाल करें।',
    },
  ];

  return specs
    .map((s) => {
      const timestampMs = nextWeekdaySlotUtcMs(nowMs, s.dow, s.istHour, s.istMin);
      return {
        id: s.id,
        kind: 'economic' as const,
        title: s.title,
        currency: s.currency,
        assetTag: s.assetTag,
        dateIso: new Date(timestampMs).toISOString(),
        timestampMs,
        impact: s.impact,
        actual: '',
        forecast: s.forecast,
        previous: s.previous,
        status: 'upcoming' as const,
        outcomeBias: s.outcomeBias,
        pairSignals: [
          { pair: 'XAU/USD', direction: s.goldDir },
          { pair: 'BTC/USDT', direction: s.btcDir },
        ],
        aiAnalysis: s.newsMeaning,
        goldCryptoPredictor: {
          goldDirection: s.goldDir,
          btcDirection: s.btcDir,
          goldBullishPct: s.goldBullPct,
          btcBullishPct: s.btcBullPct,
          goldSupport: null,
          goldResistance: null,
          volatility: s.volatility,
          reason: s.newsMeaning,
          expectedOutcome: `${s.ifActualAbove} | ${s.ifActualBelow}`,
          cautionNote: s.trapAlert,
          newsMeaning: s.newsMeaning,
          crowdVsCentralBank: s.crowdVsCentralBank,
          ifActualAbove: s.ifActualAbove,
          ifActualBelow: s.ifActualBelow,
          trapAlert: s.trapAlert,
        },
        source: 'TREDAURA Macro Calendar',
        aiPowered: true,
      };
    })
    .sort((a, b) => a.timestampMs - b.timestampMs);
}

export function buildDefaultCalendarImpactPayload(nowMs = Date.now()): CalendarImpactResponse {
  return {
    updatedAt: new Date(nowMs).toISOString(),
    source: 'TREDAURA Macro Calendar',
    aiPowered: true,
    todayStartIso: new Date(nowMs).toISOString(),
    xauSpotPrice: null,
    btcSpotPrice: null,
    xagSpotPrice: null,
    oilSpotPrice: null,
    dxySpotPrice: null,
    events: buildDefaultUpcomingWeekEvents(nowMs),
  };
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
