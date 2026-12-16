// Live Market & Shorts APIs

export interface XauSpotResult {
  priceUsd: number;
  source: 'live' | 'snapshot';
  provider: string;
  updatedAt: string;
}

let lastKnownXauSpot: { priceUsd: number; provider: string } | null = null;
let lastKnownBtcSpot: { priceUsd: number; provider: string } | null = null;
let lastKnownMarketsSnapshot: LiveMarketsSnapshot | null = null;

/**
 * Fetches real live XAU/USD spot gold price from public CORS-friendly APIs.
 * Uses last verified live quote if upstream is temporarily unavailable.
 */
export async function fetchRealXauGoldPrice(): Promise<XauSpotResult> {
  const nowLabel = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Primary: Same-origin real-time Spot FX proxy (Swissquote elite BBO / OANDA:XAUUSD)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const res = await fetch('/api/gold/spot', {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { mid?: number; bid?: number; ask?: number; provider?: string };
      const px =
        typeof data?.mid === 'number'
          ? data.mid
          : typeof data?.bid === 'number' && typeof data?.ask === 'number'
            ? (data.bid + data.ask) * 0.5
            : NaN;
      if (Number.isFinite(px) && px > 500 && px < 15000) {
        const rounded = Number(px.toFixed(2));
        const prov = data.provider || 'Spot FX Feed';
        lastKnownXauSpot = { priceUsd: rounded, provider: prov };
        return {
          priceUsd: rounded,
          source: 'live',
          provider: prov,
          updatedAt: nowLabel,
        };
      }
    }
  } catch {
    // Try direct public spot endpoints
  }

  // Secondary: Swissquote live Spot FX XAU/USD BBO
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as Array<{
        spreadProfilePrices?: Array<{ bid?: number; ask?: number }>;
      }>;
      const profiles = data?.[0]?.spreadProfilePrices ?? [];
      let bestMid: number | null = null;
      let bestSpread = Infinity;
      for (const p of profiles) {
        if (typeof p.bid === 'number' && typeof p.ask === 'number' && p.bid > 500 && p.ask >= p.bid) {
          const sp = p.ask - p.bid;
          if (sp < bestSpread) {
            bestSpread = sp;
            bestMid = (p.bid + p.ask) * 0.5;
          }
        }
      }
      if (bestMid !== null && Number.isFinite(bestMid)) {
        const rounded = Number(bestMid.toFixed(2));
        lastKnownXauSpot = { priceUsd: rounded, provider: 'Swissquote Spot' };
        return {
          priceUsd: rounded,
          source: 'live',
          provider: 'Swissquote Spot',
          updatedAt: nowLabel,
        };
      }
    }
  } catch {
    // Try tertiary live endpoint
  }

  // Tertiary: gold-api.com (live XAU spot in USD)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://api.gold-api.com/price/XAU', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { price?: number };
      if (typeof data?.price === 'number' && data.price > 500 && data.price < 15000) {
        const rounded = Number(data.price.toFixed(2));
        lastKnownXauSpot = { priceUsd: rounded, provider: 'Gold-API Spot' };
        return {
          priceUsd: rounded,
          source: 'live',
          provider: 'Gold-API Spot',
          updatedAt: nowLabel,
        };
      }
    }
  } catch {
    // Try fallback live endpoint
  }

  // Quaternary: fawazahmed0 currency-api (XAU -> USD)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/xau.json',
      { signal: controller.signal }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { xau?: { usd?: number } };
      const usdVal = data?.xau?.usd;
      if (typeof usdVal === 'number' && usdVal > 500 && usdVal < 15000) {
        const rounded = Number(usdVal.toFixed(2));
        lastKnownXauSpot = { priceUsd: rounded, provider: 'Global Bullion Feed' };
        return {
          priceUsd: rounded,
          source: 'live',
          provider: 'Global Bullion Feed',
          updatedAt: nowLabel,
        };
      }
    }
  } catch {
    // Fall back to last cached live quote
  }

  return {
    priceUsd: lastKnownXauSpot?.priceUsd ?? 0,
    source: 'snapshot',
    provider: lastKnownXauSpot ? lastKnownXauSpot.provider : 'Feed Syncing',
    updatedAt: nowLabel,
  };
}

export interface BtcSpotResult {
  priceUsd: number;
  source: 'live' | 'snapshot';
  provider: string;
  updatedAt: string;
}

/**
 * Fetches live BTC/USD spot price from Binance/Bybit/Coinbase with last-verified cache.
 */
export async function fetchRealBtcPrice(): Promise<BtcSpotResult> {
  const nowLabel = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  // Primary: Binance Spot bookTicker
  for (const url of [
    'https://api.binance.com/api/v3/ticker/bookTicker?symbol=BTCUSDT',
    'https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=BTCUSDT',
  ]) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3200);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { bidPrice?: string; askPrice?: string };
        const bid = Number(json?.bidPrice);
        const ask = Number(json?.askPrice);
        if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 100 && ask >= bid) {
          const rounded = Number(((bid + ask) * 0.5).toFixed(2));
          lastKnownBtcSpot = { priceUsd: rounded, provider: 'Binance Spot' };
          return {
            priceUsd: rounded,
            source: 'live',
            provider: 'Binance Spot',
            updatedAt: nowLabel,
          };
        }
      }
    } catch {
      // try next
    }
  }

  // Secondary: Bybit Spot v5 Ticker
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const res = await fetch('https://api.bybit.com/v5/market/tickers?category=spot&symbol=BTCUSDT', {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        retCode?: number;
        result?: { list?: Array<{ lastPrice?: string; bid1Price?: string; ask1Price?: string }> };
      };
      const row = json?.retCode === 0 ? json.result?.list?.[0] : undefined;
      if (row) {
        const bid = Number(row.bid1Price);
        const ask = Number(row.ask1Price);
        const last = Number(row.lastPrice);
        const px =
          Number.isFinite(bid) && Number.isFinite(ask) && bid > 100 && ask >= bid
            ? (bid + ask) * 0.5
            : last;
        if (Number.isFinite(px) && px > 100) {
          const rounded = Number(px.toFixed(2));
          lastKnownBtcSpot = { priceUsd: rounded, provider: 'Bybit Spot' };
          return {
            priceUsd: rounded,
            source: 'live',
            provider: 'Bybit Spot',
            updatedAt: nowLabel,
          };
        }
      }
    }
  } catch {
    // try Coinbase
  }

  // Tertiary: Coinbase public spot endpoint
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://api.coinbase.com/v2/prices/BTC-USD/spot', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as { data?: { amount?: string } };
      const parsed = Number(json?.data?.amount);
      if (Number.isFinite(parsed) && parsed > 100) {
        const rounded = Number(parsed.toFixed(2));
        lastKnownBtcSpot = { priceUsd: rounded, provider: 'Coinbase Spot' };
        return {
          priceUsd: rounded,
          source: 'live',
          provider: 'Coinbase Spot',
          updatedAt: nowLabel,
        };
      }
    }
  } catch {
    // Try secondary BTC endpoint
  }

  // Secondary: fawazahmed0 currency-api (BTC -> USD)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/btc.json',
      { signal: controller.signal }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { btc?: { usd?: number } };
      const usdVal = data?.btc?.usd;
      if (typeof usdVal === 'number' && usdVal > 1000) {
        const rounded = Number(usdVal.toFixed(2));
        lastKnownBtcSpot = { priceUsd: rounded, provider: 'Global Crypto Feed' };
        return {
          priceUsd: rounded,
          source: 'live',
          provider: 'Global Crypto Feed',
          updatedAt: nowLabel,
        };
      }
    }
  } catch {
    // Fallback to last cached live quote
  }

  return {
    priceUsd: lastKnownBtcSpot?.priceUsd ?? 0,
    source: 'snapshot',
    provider: lastKnownBtcSpot ? lastKnownBtcSpot.provider : 'Feed Syncing',
    updatedAt: nowLabel,
  };
}

export interface LiveCandleBar {
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
}

const TV_TO_BINANCE_INTERVAL: Record<string, string> = {
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '60': '1h',
  '240': '4h',
  D: '1d',
  W: '1w',
};

const TV_TO_BYBIT_INTERVAL: Record<string, string> = {
  '1': '1',
  '5': '5',
  '15': '15',
  '60': '60',
  '240': '240',
  D: 'D',
  W: 'W',
};

/**
 * Fetches live OHLCV candlesticks from Binance public REST API (with Bybit Spot fallback) for any BINANCE:* pair.
 */
export async function fetchBinanceKlines(
  tvSymbol: string,
  tvInterval = '15',
  limit = 60
): Promise<LiveCandleBar[] | null> {
  if (!tvSymbol.startsWith('BINANCE:')) return null;
  const pair = tvSymbol.replace('BINANCE:', '').trim().toUpperCase();
  const binanceInterval = TV_TO_BINANCE_INTERVAL[tvInterval] ?? '15m';

  for (const endpoint of [
    `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${binanceInterval}&limit=${limit}`,
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${binanceInterval}&limit=${limit}`,
  ]) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) continue;
      const raw = (await res.json()) as [number, string, string, string, string, string][];
      if (!Array.isArray(raw) || raw.length < 15) continue;

      return raw.map((row) => ({
        timeLabel: new Date(row[0]).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        vol: Math.max(10, Math.min(100, Number(row[5]) * 4)),
      }));
    } catch {
      // try next
    }
  }

  const bybitIv = TV_TO_BYBIT_INTERVAL[tvInterval] ?? '15';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(pair)}&interval=${bybitIv}&limit=${limit}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      retCode?: number;
      result?: { list?: Array<[string, string, string, string, string, string]> };
    };
    const rows = json?.retCode === 0 && Array.isArray(json.result?.list) ? [...json.result.list].reverse() : [];
    if (rows.length < 15) return null;
    return rows.map((row) => ({
      timeLabel: new Date(Number(row[0])).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      vol: Math.max(10, Math.min(100, Number(row[5]) * 4)),
    }));
  } catch {
    return null;
  }
}

/**
 * Fetches live 1m BTCUSDT candlesticks from Binance public REST API when available.
 */
export async function fetchBtc1mCandles(limit = 40): Promise<LiveCandleBar[] | null> {
  return fetchBinanceKlines('BINANCE:BTCUSDT', '1', limit);
}

export interface CityInfo {
  name: string;
  hiName: string;
  lat: number;
  lon: number;
}

export const INDIAN_CITIES: CityInfo[] = [
  { name: 'New Delhi', hiName: 'नई दिल्ली', lat: 28.6139, lon: 77.209 },
  { name: 'Mumbai', hiName: 'मुंबई', lat: 19.076, lon: 72.8777 },
  { name: 'Lucknow', hiName: 'लखनऊ', lat: 26.8467, lon: 80.9462 },
  { name: 'Patna', hiName: 'पटना', lat: 25.5941, lon: 85.1376 },
  { name: 'Jaipur', hiName: 'जयपुर', lat: 26.9124, lon: 75.7873 },
  { name: 'Bengaluru', hiName: 'बेंगलुरु', lat: 12.9716, lon: 77.5946 },
  { name: 'Hyderabad', hiName: 'हैदराबाद', lat: 17.385, lon: 78.4867 },
  { name: 'Kolkata', hiName: 'कोलकाता', lat: 22.5726, lon: 88.3639 },
  { name: 'Pune', hiName: 'पुणे', lat: 18.5204, lon: 73.8567 },
  { name: 'Ahmedabad', hiName: 'अहमदाबाद', lat: 23.0225, lon: 72.5714 },
];

export interface CityWeatherResult {
  city: string;
  tempC: number;
  condition: string;
}

function decodeWeatherCode(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Haze / Fog';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Thunderstorm';
}

export async function fetchCityWeather(cityName: string): Promise<CityWeatherResult> {
  const target = INDIAN_CITIES.find((c) => c.name === cityName) ?? INDIAN_CITIES[0];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${target.lat}&longitude=${target.lon}&current=temperature_2m,weather_code`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      if (typeof json.current?.temperature_2m === 'number') {
        return {
          city: target.name,
          tempC: Math.round(json.current.temperature_2m),
          condition: decodeWeatherCode(Number(json.current.weather_code ?? 0)),
        };
      }
    }
  } catch {
    // fallback below
  }
  return {
    city: target.name,
    tempC: 25,
    condition: 'Clear',
  };
}

export interface LiveMarketsSnapshot {
  updatedAt: string;
  source: 'live' | 'snapshot';
  xauUsd: number;
  xagUsd: number;
  btcUsd: number;
  assets: Array<{
    id: string;
    tvSymbol: string;
    displayPair: string;
    name: string;
    category: 'Metals' | 'Crypto' | 'Indices' | 'Commodities';
    livePrice: number;
    changePct24h: number;
    provider: string;
    unitLabel?: string;
  }>;
}

export async function fetchAllLiveMarkets(): Promise<LiveMarketsSnapshot> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch('/api/markets/live', {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as LiveMarketsSnapshot;
      if (Array.isArray(json.assets) && json.assets.length > 0) {
        lastKnownMarketsSnapshot = json;
        return json;
      }
    }
  } catch {
    // Fallback to direct client-side public endpoints
  }

  const fetchCrypto24h = async (): Promise<Record<string, { price: number; pct: number }>> => {
    const syms = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'];
    const param = encodeURIComponent(JSON.stringify(syms));
    for (const url of [
      `https://api.binance.com/api/v3/ticker/24hr?symbols=${param}`,
      `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${param}`,
    ]) {
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 3200);
        const r = await fetch(url, { signal: controller.signal });
        clearTimeout(t);
        if (!r.ok) continue;
        const rows = (await r.json()) as Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>;
        if (Array.isArray(rows) && rows.length > 0) {
          const map: Record<string, { price: number; pct: number }> = {};
          for (const row of rows) {
            const p = Number(row.lastPrice);
            const pct = Number(row.priceChangePercent);
            if (row.symbol && Number.isFinite(p) && p > 0) {
              map[row.symbol] = { price: Number(p.toFixed(2)), pct: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0 };
            }
          }
          if (Object.keys(map).length > 0) return map;
        }
      } catch {
        // try next
      }
    }
    return {};
  };

  const fetchXagDirect = async (): Promise<number> => {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3200);
      const r = await fetch('https://api.gold-api.com/price/XAG', { signal: controller.signal });
      clearTimeout(t);
      if (r.ok) {
        const j = (await r.json()) as { price?: number };
        if (typeof j?.price === 'number' && j.price > 5) return Number(j.price.toFixed(2));
      }
    } catch {
      // ignore
    }
    return 0;
  };

  const [xau, btc, cryptoMap, xagPrice] = await Promise.all([
    fetchRealXauGoldPrice(),
    fetchRealBtcPrice(),
    fetchCrypto24h(),
    fetchXagDirect(),
  ]);

  const prevPx = (id: string) =>
    lastKnownMarketsSnapshot?.assets.find((a) => a.id === id)?.livePrice ?? 0;
  const prevPct = (id: string) =>
    lastKnownMarketsSnapshot?.assets.find((a) => a.id === id)?.changePct24h ?? 0;

  const resolvedXau = xau.priceUsd > 0 ? xau.priceUsd : prevPx('xauusd');
  const resolvedXag = xagPrice > 0 ? xagPrice : prevPx('xagusd');
  const resolvedBtc = cryptoMap.BTCUSDT?.price ?? (btc.priceUsd > 0 ? btc.priceUsd : prevPx('btcusd'));
  const resolvedEth = cryptoMap.ETHUSDT?.price ?? prevPx('ethusd');
  const resolvedSol = cryptoMap.SOLUSDT?.price ?? prevPx('solusd');
  const resolvedBnb = cryptoMap.BNBUSDT?.price ?? prevPx('bnbusd');

  const snapshot: LiveMarketsSnapshot = {
    updatedAt: new Date().toISOString(),
    source: xau.source === 'live' || btc.source === 'live' || Object.keys(cryptoMap).length > 0 ? 'live' : 'snapshot',
    xauUsd: resolvedXau,
    xagUsd: resolvedXag,
    btcUsd: resolvedBtc,
    assets: [
      {
        id: 'xauusd',
        tvSymbol: 'OANDA:XAUUSD',
        displayPair: 'XAU/USD',
        name: 'Gold Spot (Troy Oz)',
        category: 'Metals',
        livePrice: resolvedXau,
        changePct24h: prevPct('xauusd'),
        provider: xau.provider,
        unitLabel: 'oz',
      },
      {
        id: 'xagusd',
        tvSymbol: 'OANDA:XAGUSD',
        displayPair: 'XAG/USD',
        name: 'Silver Spot (Troy Oz)',
        category: 'Metals',
        livePrice: resolvedXag,
        changePct24h: prevPct('xagusd'),
        provider: xagPrice > 0 ? 'Gold-API Spot' : 'Feed Syncing',
        unitLabel: 'oz',
      },
      {
        id: 'btcusd',
        tvSymbol: 'BINANCE:BTCUSDT',
        displayPair: 'BTC/USD',
        name: 'Bitcoin',
        category: 'Crypto',
        livePrice: resolvedBtc,
        changePct24h: cryptoMap.BTCUSDT?.pct ?? prevPct('btcusd'),
        provider: cryptoMap.BTCUSDT ? 'Binance Live' : btc.provider,
      },
      {
        id: 'ethusd',
        tvSymbol: 'BINANCE:ETHUSDT',
        displayPair: 'ETH/USD',
        name: 'Ethereum',
        category: 'Crypto',
        livePrice: resolvedEth,
        changePct24h: cryptoMap.ETHUSDT?.pct ?? prevPct('ethusd'),
        provider: cryptoMap.ETHUSDT ? 'Binance Live' : 'Feed Syncing',
      },
      {
        id: 'solusd',
        tvSymbol: 'BINANCE:SOLUSDT',
        displayPair: 'SOL/USD',
        name: 'Solana',
        category: 'Crypto',
        livePrice: resolvedSol,
        changePct24h: cryptoMap.SOLUSDT?.pct ?? prevPct('solusd'),
        provider: cryptoMap.SOLUSDT ? 'Binance Live' : 'Feed Syncing',
      },
      {
        id: 'bnbusd',
        tvSymbol: 'BINANCE:BNBUSDT',
        displayPair: 'BNB/USD',
        name: 'BNB',
        category: 'Crypto',
        livePrice: resolvedBnb,
        changePct24h: cryptoMap.BNBUSDT?.pct ?? prevPct('bnbusd'),
        provider: cryptoMap.BNBUSDT ? 'Binance Live' : 'Feed Syncing',
      },
    ],
  };

  if (snapshot.source === 'live') {
    lastKnownMarketsSnapshot = snapshot;
  }

  return snapshot;
}


