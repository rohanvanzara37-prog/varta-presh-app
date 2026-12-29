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
      title: 'US ISM Mfg PMI',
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
      title: 'US JOLTS Jobs',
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
      title: 'ADP Non-Farm Jobs',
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
      title: 'EIA Crude Oil',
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
      title: 'US Core CPI',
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
      title: 'US Jobless Claims',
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
      title: 'US Non-Farm Payrolls',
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
      title: 'FOMC / फेड चेयर भाषण (Fed Speech)',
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
    {
      id: 'wk_eur_cpi',
      dow: 2,
      istHour: 15,
      istMin: 30,
      currency: 'EUR',
      assetTag: 'EUR/USD · GOLD',
      title: 'यूरो ज़ोन महंगाई दर (Eurozone CPI)',
      impact: 'High',
      forecast: '2.3%',
      previous: '2.2%',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Neutral',
      goldBullPct: 54,
      btcBullPct: 51,
      volatility: 'High',
      newsMeaning:
        'यूरोप की महंगाई बढ़ने पर ECB ब्याज दरें जल्दी नहीं घटाता, जिससे EUR मज़बूत होता है और Dollar पर दबाव आता है।',
      crowdVsCentralBank:
        'EUR मज़बूत होने से DXY गिरता है, जो अक्सर Gold (XAU/USD) को हल्का सहारा देता है।',
      ifActualAbove: 'डेटा 2.3% से ज़्यादा आया तो: EUR/USD ▲ ऊपर, USD ▼ थोड़ा नरम, Gold ▲ ऊपर।',
      ifActualBelow: 'डेटा 2.3% से कम आया तो: EUR/USD ▼ नीचे, USD ▲ मज़बूत, Gold ▼ हल्का दबाव।',
      trapAlert: 'लंदन सेशन के बीच तेज़ स्पाइक के बाद रीटेस्ट देखकर ही एंट्री लें।',
    },
    {
      id: 'wk_gbp_cpi',
      dow: 3,
      istHour: 12,
      istMin: 30,
      currency: 'GBP',
      assetTag: 'GBP/USD · EUR',
      title: 'ब्रिटेन महंगाई व BoE संकेत (UK CPI)',
      impact: 'High',
      forecast: '2.5%',
      previous: '2.6%',
      outcomeBias: 'Neutral',
      goldDir: 'Neutral',
      btcDir: 'Neutral',
      goldBullPct: 51,
      btcBullPct: 50,
      volatility: 'High',
      newsMeaning:
        'UK की महंगाई दर से तय होता है कि Bank of England ब्याज दरों में कटौती करेगा या रोककर रखेगा।',
      crowdVsCentralBank:
        'GBP/USD में खबर आते ही 30–60 pips का तेज़ दोनों तरफ़ झटका आम है।',
      ifActualAbove: 'डेटा 2.5% से ज़्यादा आया तो: GBP/USD ▲ मज़बूत, USD ▼ हल्का नरम।',
      ifActualBelow: 'डेटा 2.5% से कम आया तो: GBP/USD ▼ नीचे, USD ▲ मज़बूत।',
      trapAlert: 'पहले 5 मिनट के हाई-लो स्वीप का इंतज़ार करें; स्प्रेड चौड़ा हो सकता है।',
    },
    {
      id: 'wk_jpy_boj',
      dow: 4,
      istHour: 8,
      istMin: 30,
      currency: 'JPY',
      assetTag: 'USD/JPY · GOLD · BTC',
      title: 'जापान BoJ पॉलिसी व महंगाई (Japan CPI)',
      impact: 'Medium',
      forecast: '2.4%',
      previous: '2.3%',
      outcomeBias: 'Neutral',
      goldDir: 'Bullish',
      btcDir: 'Neutral',
      goldBullPct: 53,
      btcBullPct: 50,
      volatility: 'Moderate',
      newsMeaning:
        'जापान के सख़्त रुख़ से कैरी-ट्रेड (Carry Trade) में उतार-चढ़ाव आता है, जिससे Global Risk व Gold/BTC प्रभावित होते हैं।',
      crowdVsCentralBank:
        'BoJ द्वारा दर बढ़ाने या सख़्त बयान पर येन मज़बूत होता है और शेयर/क्रिप्टो में थोड़ी सतर्कता रहती है।',
      ifActualAbove: 'आंकड़ा 2.4% से ज़्यादा आया तो: JPY ▲ मज़बूत, USD/JPY ▼ नीचे, BTC में हल्का दबाव।',
      ifActualBelow: 'आंकड़ा 2.4% से कम आया तो: JPY ▼ कमज़ोर, USD/JPY ▲ ऊपर, रिस्क मार्केट को सहारा।',
      trapAlert: 'एशिया सेशन में कम लिक्विडिटी के कारण अचानक विक बन सकती है।',
    },
    {
      id: 'wk_crypto_expiry',
      dow: 5,
      istHour: 13,
      istMin: 30,
      currency: 'CRYPTO',
      assetTag: 'BTC · ETH · SOL',
      title: 'बिटकॉइन व क्रिप्टो ऑप्शंस एक्सपायरी (Options Expiry)',
      impact: 'High',
      forecast: 'High Vol',
      previous: 'Normal',
      outcomeBias: 'Neutral',
      goldDir: 'Neutral',
      btcDir: 'Bullish',
      goldBullPct: 50,
      btcBullPct: 55,
      volatility: 'High',
      newsMeaning:
        'साप्ताहिक BTC/ETH ऑप्शंस एक्सपायरी पर बड़े खिलाड़ी Max Pain लेवल के आसपास भाव खींचकर स्टॉप-हंट करते हैं।',
      crowdVsCentralBank:
        'स्पॉट ETF इनफ्लो मज़बूत रहने पर एक्सपायरी के बाद तेज़ ब्रेकआउट आता है।',
      ifActualAbove: 'ETF खरीदारी व इनफ्लो बढ़ा तो: BTC ▲ ऊपर, ETH ▲ तेज़, SOL ▲ ऊपर।',
      ifActualBelow: 'भारी ETF आउटफ्लो आया तो: BTC ▼ नीचे, ETH/SOL ▼ गिरावट।',
      trapAlert: 'एक्सपायरी के ठीक पहले फेक ब्रेकआउट से बचें और टाइट SL रखें।',
    },
    {
      id: 'wk_oil_eia',
      dow: 3,
      istHour: 21,
      istMin: 0,
      currency: 'OIL',
      assetTag: 'USOIL · XAU',
      title: 'US कच्चा तेल भंडार रिपोर्ट (EIA Crude Oil Inventories)',
      impact: 'High',
      forecast: '-1.4M',
      previous: '-0.9M',
      outcomeBias: 'Neutral',
      goldDir: 'Neutral',
      btcDir: 'Neutral',
      goldBullPct: 52,
      btcBullPct: 50,
      volatility: 'High',
      newsMeaning:
        'यह बताती है कि अमेरिका के पास कच्चे तेल का स्टॉक घटा है या बढ़ा है। स्टॉक घटने पर तेल की कीमत ऊपर भागती है।',
      crowdVsCentralBank:
        'ऊँचे तेल दाम महंगाई बढ़ाते हैं, जिससे ब्याज दरों में कटौती धीमी पड़ सकती है।',
      ifActualAbove: 'स्टॉक अनुमान (-1.4M) से ज़्यादा बढ़ा तो: USOIL ▼ नीचे, महंगाई दबाव कम।',
      ifActualBelow: 'स्टॉक अनुमान (-1.4M) से ज़्यादा घटा तो: USOIL ▲ तेज़ी से ऊपर।',
      trapAlert: 'रिपोर्ट आने के पहले 3 मिनट तेज़ दोनों-तरफ़ स्पाइक से बचें।',
    },
    {
      id: 'wk_xau_etf_flow',
      dow: 4,
      istHour: 19,
      istMin: 0,
      currency: 'XAU',
      assetTag: 'XAU/USD · XAG/USD',
      title: 'गोल्ड सेंट्रल बैंक व SPDR ETF खरीद रिपोर्ट',
      impact: 'Medium',
      forecast: 'Steady Inflow',
      previous: '+4.2T',
      outcomeBias: 'Bullish',
      goldDir: 'Bullish',
      btcDir: 'Neutral',
      goldBullPct: 62,
      btcBullPct: 52,
      volatility: 'Moderate',
      newsMeaning:
        'जब केंद्रीय बैंक और बड़े गोल्ड ETF लगातार सोना खरीदते हैं तो गिरावट में नीचे से पक्का सपोर्ट मिलता है।',
      crowdVsCentralBank:
        'रिटेल विक्रेता डरकर बेचते हैं जबकि सेंट्रल बैंक चुपचाप सस्ते में सोना जोड़ते हैं।',
      ifActualAbove: 'नई खरीद रिपोर्ट बढ़कर आई तो: XAU/USD ▲ मज़बूत, XAG/USD ▲ ऊपर।',
      ifActualBelow: 'ETF आउटफ्लो बढ़ने पर: XAU/USD ▼ हल्का पुलबैक संभव।',
      trapAlert: 'सपोर्ट पर 5M हरी रिजेक्शन कैंडल क्लोज़ देखकर ही एंट्री लें।',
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
