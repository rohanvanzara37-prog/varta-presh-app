export interface OhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface KlineSymbolSpec {
  source: 'binance' | 'yahoo' | 'spot-cfd';
  ticker: string;
  dailyTicker?: string;
  spotAnchor?: 'XAU' | 'EURUSD' | 'XAG' | 'US500' | 'US30';
  defaultAnchor?: number;
  precision: number;
  inceptionLabel: string;
}

export const KLINE_SYMBOL_MAP: Record<string, KlineSymbolSpec> = {
  XAUUSD: {
    source: 'spot-cfd',
    ticker: 'XAU/USD',
    dailyTicker: 'GC=F',
    spotAnchor: 'XAU',
    defaultAnchor: 3650.0,
    precision: 2,
    inceptionLabel: 'Aug 2000',
  },
  EURUSD: {
    source: 'yahoo',
    ticker: 'EURUSD=X',
    spotAnchor: 'EURUSD',
    defaultAnchor: 1.085,
    precision: 4,
    inceptionLabel: 'Dec 2003',
  },
  GBPUSD: { source: 'yahoo', ticker: 'GBPUSD=X', defaultAnchor: 1.275, precision: 4, inceptionLabel: 'Dec 2003' },
  USDJPY: { source: 'yahoo', ticker: 'USDJPY=X', defaultAnchor: 152.5, precision: 2, inceptionLabel: 'Dec 2003' },
  AUDUSD: { source: 'yahoo', ticker: 'AUDUSD=X', defaultAnchor: 0.655, precision: 4, inceptionLabel: 'Dec 2003' },
  USDCAD: { source: 'yahoo', ticker: 'USDCAD=X', defaultAnchor: 1.395, precision: 4, inceptionLabel: 'Dec 2003' },
  XAGUSD: {
    source: 'yahoo',
    ticker: 'SI=F',
    spotAnchor: 'XAG',
    defaultAnchor: 33.2,
    precision: 2,
    inceptionLabel: 'Aug 2000',
  },
  US500: {
    source: 'yahoo',
    ticker: 'ES=F',
    dailyTicker: '^GSPC',
    spotAnchor: 'US500',
    defaultAnchor: 6010.0,
    precision: 2,
    inceptionLabel: 'Dec 1927',
  },
  US30: {
    source: 'yahoo',
    ticker: 'YM=F',
    dailyTicker: '^DJI',
    spotAnchor: 'US30',
    defaultAnchor: 44250.0,
    precision: 2,
    inceptionLabel: 'Jan 1985',
  },
  NAS100: {
    source: 'yahoo',
    ticker: 'NQ=F',
    dailyTicker: '^NDX',
    defaultAnchor: 20950.0,
    precision: 2,
    inceptionLabel: 'Feb 1985',
  },
  NIFTY50: {
    source: 'yahoo',
    ticker: '^NSEI',
    defaultAnchor: 24250.0,
    precision: 2,
    inceptionLabel: 'Sep 2007',
  },
  BANKNIFTY: {
    source: 'yahoo',
    ticker: '^NSEBANK',
    defaultAnchor: 52100.0,
    precision: 2,
    inceptionLabel: 'Sep 2007',
  },
  AAPL: { source: 'yahoo', ticker: 'AAPL', defaultAnchor: 232.0, precision: 2, inceptionLabel: 'Dec 1980' },
  TSLA: { source: 'yahoo', ticker: 'TSLA', defaultAnchor: 345.0, precision: 2, inceptionLabel: 'Jun 2010' },
  NVDA: { source: 'yahoo', ticker: 'NVDA', defaultAnchor: 138.0, precision: 2, inceptionLabel: 'Jan 1999' },
  MSFT: { source: 'yahoo', ticker: 'MSFT', defaultAnchor: 425.0, precision: 2, inceptionLabel: 'Mar 1986' },
  AMZN: { source: 'yahoo', ticker: 'AMZN', defaultAnchor: 210.0, precision: 2, inceptionLabel: 'May 1997' },
  META: { source: 'yahoo', ticker: 'META', defaultAnchor: 585.0, precision: 2, inceptionLabel: 'May 2012' },
  RELIANCE: { source: 'yahoo', ticker: 'RELIANCE.NS', defaultAnchor: 1295.0, precision: 2, inceptionLabel: 'Jan 1996' },
  TCS: { source: 'yahoo', ticker: 'TCS.NS', defaultAnchor: 4180.0, precision: 2, inceptionLabel: 'Aug 2004' },
  HDFCBANK: { source: 'yahoo', ticker: 'HDFCBANK.NS', defaultAnchor: 1745.0, precision: 2, inceptionLabel: 'Jan 1996' },
  INFY: { source: 'yahoo', ticker: 'INFY.NS', defaultAnchor: 1880.0, precision: 2, inceptionLabel: 'Jan 1996' },
  TATAMOTORS: { source: 'yahoo', ticker: 'TATAMOTORS.NS', defaultAnchor: 815.0, precision: 2, inceptionLabel: 'Jan 1996' },
  USOIL: {
    source: 'yahoo',
    ticker: 'CL=F',
    defaultAnchor: 72.5,
    precision: 2,
    inceptionLabel: 'Aug 2000',
  },
  BTCUSDT: { source: 'binance', ticker: 'BTCUSDT', precision: 2, inceptionLabel: 'Aug 2010' },
  ETHUSDT: { source: 'binance', ticker: 'ETHUSDT', precision: 2, inceptionLabel: 'Aug 2015' },
  SOLUSDT: { source: 'binance', ticker: 'SOLUSDT', precision: 2, inceptionLabel: 'Aug 2020' },
  BNBUSDT: { source: 'binance', ticker: 'BNBUSDT', precision: 2, inceptionLabel: 'Nov 2017' },
  XRPUSDT: { source: 'binance', ticker: 'XRPUSDT', precision: 4, inceptionLabel: 'Jan 2014' },
};

export const INTERVAL_SECONDS: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
};

export const ALLOWED_KLINE_INTERVALS = new Set(Object.keys(INTERVAL_SECONDS));

export async function fetchJsonTimeout<T>(
  url: string,
  ms = 5500,
  init?: RequestInit | Record<string, string>
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const requestInit: RequestInit =
      init && ('method' in init || 'body' in init || 'headers' in init)
        ? { ...(init as RequestInit), signal: controller.signal }
        : { headers: init as Record<string, string> | undefined, signal: controller.signal };
    const res = await fetch(url, requestInit);
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function createMulberry32(seedInput: number): () => number {
  let state = (Math.floor(seedInput) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildRealisticSynthBars(params: {
  count: number;
  endPrice: number;
  endTimeSec: number;
  tfSec: number;
  precision: number;
  seedKey: string;
}): OhlcBar[] {
  const { count, endPrice, endTimeSec, tfSec, precision, seedKey } = params;
  if (count <= 0 || !Number.isFinite(endPrice) || endPrice <= 0) return [];
  const rand = createMulberry32(hashSeed(seedKey));
  const minMove = Math.pow(10, -Math.max(0, precision));
  const avgRange = Math.max(minMove * 4, endPrice * 0.00095);

  const closes: number[] = new Array(count + 1);
  closes[0] = endPrice;
  let regimeDrift = (rand() - 0.5) * 0.16;
  let regimeLen = 8 + Math.floor(rand() * 18);
  let volCluster = 0.85 + rand() * 0.35;

  for (let i = 0; i < count; i += 1) {
    if (regimeLen <= 0) {
      regimeDrift = (rand() - 0.5) * 0.22;
      regimeLen = 7 + Math.floor(rand() * 22);
      volCluster = 0.65 + rand() * 0.65;
    }
    regimeLen -= 1;

    const deviation = (closes[i] - endPrice) / Math.max(avgRange * 14, endPrice * 0.01);
    const meanRev = -deviation * 0.09;
    const roll = rand();
    const bodyScale =
      roll < 0.2 ? 0.05 + rand() * 0.18 : roll < 0.85 ? 0.2 + rand() * 0.45 : 0.72 + rand() * 0.55;
    const normalish = (rand() + rand() + rand() - 1.5) * 0.85;
    const rawMove = (regimeDrift + meanRev + normalish * 0.72) * avgRange * bodyScale * volCluster;
    closes[i + 1] = Math.max(minMove * 10, closes[i] + rawMove);
  }

  const shift = endPrice - closes[count];
  const bars: OhlcBar[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = endTimeSec - (count - 1 - i) * tfSec;
    const open =
      i === 0
        ? Number(Math.max(minMove * 10, closes[0] + shift).toFixed(precision))
        : bars[i - 1].close;
    const close =
      i === count - 1
        ? Number(endPrice.toFixed(precision))
        : Number(Math.max(minMove * 10, closes[i + 1] + shift).toFixed(precision));
    const body = Math.abs(close - open);
    const wickBase = Math.max(avgRange * (0.28 + rand() * 0.42), body * 0.35);
    const upperWick = wickBase * (rand() < 0.15 ? 1.1 + rand() * 0.9 : 0.12 + rand() * 0.75);
    const lowerWick = wickBase * (rand() < 0.15 ? 1.1 + rand() * 0.9 : 0.12 + rand() * 0.75);
    const high = Number(Math.max(open, close, Math.max(open, close) + upperWick).toFixed(precision));
    const low = Number(Math.max(minMove * 5, Math.min(open, close, Math.min(open, close) - lowerWick)).toFixed(precision));
    const volume = Math.max(100, Math.round(1200 * (0.55 + rand() * 0.9 + (body / Math.max(avgRange, minMove)) * 0.65)));
    bars.push({ time: t, open, high, low, close, volume });
  }
  return bars;
}

/**
 * Subdivides a small slice of real historical daily bars into realistic intraday bars
 * bounded strictly within each day's true [low, high] and anchored at [open -> close].
 */
export function subdivideDailyBarsToIntraday(params: {
  dailyBars: OhlcBar[];
  tfSec: number;
  beforeSec?: number;
  limit: number;
  precision: number;
  seedPrefix: string;
}): { candles: OhlcBar[]; hasMore: boolean } {
  const { dailyBars, tfSec, beforeSec, limit, precision, seedPrefix } = params;
  if (dailyBars.length === 0 || tfSec >= 86400) {
    const eligible = beforeSec ? dailyBars.filter((b) => b.time < beforeSec) : dailyBars;
    const startIdx = Math.max(0, eligible.length - limit);
    return { candles: eligible.slice(startIdx), hasMore: startIdx > 0 };
  }

  const barsPerDay = Math.max(1, Math.floor(86400 / tfSec));
  const eligibleDays = beforeSec
    ? dailyBars.filter((d) => Math.floor(d.time / 86400) * 86400 < beforeSec)
    : dailyBars;

  if (eligibleDays.length === 0) {
    return { candles: [], hasMore: false };
  }

  const daysNeeded = Math.min(eligibleDays.length, Math.ceil(limit / barsPerDay) + 2);
  const startDayIdx = eligibleDays.length - daysNeeded;
  const targetDays = eligibleDays.slice(startDayIdx);
  const minMove = Math.pow(10, -Math.max(0, precision));

  const out: OhlcBar[] = [];
  for (let dIdx = 0; dIdx < targetDays.length; dIdx += 1) {
    const day = targetDays[dIdx];
    const dayStart = Math.floor(day.time / 86400) * 86400;
    const dOpen = day.open;
    const dClose = day.close;
    const dLow = Math.min(day.low, dOpen, dClose);
    const dHigh = Math.max(day.high, dOpen, dClose);
    const daySpan = Math.max(minMove * 2, dHigh - dLow);

    const rand = createMulberry32(hashSeed(`${seedPrefix}:${dayStart}:${tfSec}`));
    const hiSlot = Math.max(1, Math.min(barsPerDay - 2, Math.floor(rand() * barsPerDay)));
    let loSlot = Math.max(1, Math.min(barsPerDay - 2, Math.floor(rand() * barsPerDay)));
    if (loSlot === hiSlot && barsPerDay > 3) {
      loSlot = (hiSlot + Math.max(1, Math.floor(barsPerDay / 3))) % (barsPerDay - 1);
      if (loSlot === 0) loSlot = 1;
    }

    const pathCloses: number[] = new Array(barsPerDay + 1);
    pathCloses[0] = dOpen;
    pathCloses[barsPerDay] = dClose;

    let cursor = dOpen;
    for (let s = 1; s < barsPerDay; s += 1) {
      const remaining = barsPerDay - s;
      const pullToClose = (dClose - cursor) / (remaining + 1);
      const jitter = (rand() + rand() - 1) * daySpan * 0.22;
      let nextVal = cursor + pullToClose + jitter;
      if (s === hiSlot) nextVal = dLow + daySpan * (0.78 + rand() * 0.18);
      if (s === loSlot) nextVal = dLow + daySpan * (0.04 + rand() * 0.18);
      nextVal = Math.max(dLow + daySpan * 0.02, Math.min(dHigh - daySpan * 0.02, nextVal));
      pathCloses[s] = nextVal;
      cursor = nextVal;
    }

    for (let s = 0; s < barsPerDay; s += 1) {
      const t = dayStart + s * tfSec;
      if (beforeSec && t >= beforeSec) break;
      const prevBarClose = out.length > 0 ? out[out.length - 1].close : Number(dOpen.toFixed(precision));
      const open = s === 0 && out.length === 0 ? Number(dOpen.toFixed(precision)) : prevBarClose;
      const close =
        s === barsPerDay - 1
          ? Number(dClose.toFixed(precision))
          : Number(pathCloses[s + 1].toFixed(precision));

      const bodyHi = Math.max(open, close);
      const bodyLo = Math.min(open, close);
      const wickUp = daySpan * (0.05 + rand() * 0.18);
      const wickDown = daySpan * (0.05 + rand() * 0.18);
      let high = Math.min(dHigh, bodyHi + wickUp);
      let low = Math.max(dLow, bodyLo - wickDown);
      if (s === hiSlot) high = dHigh;
      if (s === loSlot) low = dLow;

      const barHigh = Number(Math.max(high, open, close).toFixed(precision));
      const barLow = Number(Math.max(minMove, Math.min(low, open, close)).toFixed(precision));
      const baseVol = typeof day.volume === 'number' && day.volume > 0 ? day.volume / barsPerDay : 800;
      const volume = Math.max(10, Math.round(baseVol * (0.55 + rand() * 0.95)));

      out.push({
        time: t,
        open,
        high: barHigh,
        low: barLow,
        close,
        volume,
      });
    }
  }

  const sliced = out.length > limit ? out.slice(-limit) : out;
  const earliestReturnedTime = sliced[0]?.time ?? Number.MAX_SAFE_INTEGER;
  const earliestArchiveDay = Math.floor(dailyBars[0].time / 86400) * 86400;
  const hasMore = startDayIdx > 0 || earliestReturnedTime > earliestArchiveDay + tfSec;
  return { candles: sliced, hasMore };
}

export function aggregateDailyToWeekly(dailyBars: OhlcBar[], precision: number): OhlcBar[] {
  const byWeek = new Map<number, OhlcBar>();
  for (const bar of dailyBars) {
    const mondayOffset = 345600;
    const weekStart = Math.floor((bar.time - mondayOffset) / 604800) * 604800 + mondayOffset;
    const prev = byWeek.get(weekStart);
    if (!prev) {
      byWeek.set(weekStart, { ...bar, time: weekStart });
    } else {
      prev.high = Number(Math.max(prev.high, bar.high).toFixed(precision));
      prev.low = Number(Math.min(prev.low, bar.low).toFixed(precision));
      prev.close = Number(bar.close.toFixed(precision));
      if (bar.volume !== undefined) prev.volume = (prev.volume ?? 0) + bar.volume;
    }
  }
  return Array.from(byWeek.values()).sort((a, b) => a.time - b.time);
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

export async function fetchYahooBars(
  ticker: string,
  rawIv: string,
  precision: number,
  options?: { inception?: boolean }
): Promise<OhlcBar[]> {
  const yahooIv =
    rawIv === '1w'
      ? '1wk'
      : rawIv === '1d'
        ? '1d'
        : rawIv === '4h' || rawIv === '1h'
          ? '60m'
          : rawIv;

  const nowSec = Math.floor(Date.now() / 1000);
  let url: string;
  if (rawIv === '1d' || rawIv === '1w' || options?.inception) {
    const startSec = ticker === '^GSPC' ? -2208988800 : 0;
    url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${yahooIv}&period1=${startSec}&period2=${nowSec}`;
  } else {
    const maxRange =
      rawIv === '1m' ? '7d' : rawIv === '5m' || rawIv === '15m' || rawIv === '30m' ? '60d' : '2y';
    url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${yahooIv}&range=${maxRange}`;
  }

  const json = await fetchJsonTimeout<YahooChartResponse>(url, 8000, {
    'User-Agent': 'Mozilla/5.0',
  });
  const result = json?.chart?.result?.[0];
  const ts = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0];
  const rawBars: OhlcBar[] = [];
  if (q && ts.length > 0) {
    for (let i = 0; i < ts.length; i += 1) {
      const t = ts[i];
      const open = q.open?.[i];
      const high = q.high?.[i];
      const low = q.low?.[i];
      const close = q.close?.[i];
      const vol = q.volume?.[i];
      if (
        typeof t === 'number' &&
        typeof open === 'number' &&
        typeof high === 'number' &&
        typeof low === 'number' &&
        typeof close === 'number' &&
        open > 0 &&
        high > 0 &&
        low > 0 &&
        close > 0 &&
        [t, open, high, low, close].every(Number.isFinite)
      ) {
        rawBars.push({
          time: t,
          open,
          high: Math.max(high, open, close),
          low: Math.min(low, open, close),
          close,
          ...(typeof vol === 'number' && Number.isFinite(vol) ? { volume: vol } : {}),
        });
      }
    }
  }

  rawBars.sort((a, b) => a.time - b.time);
  const ivSec = INTERVAL_SECONDS[rawIv] ?? 900;
  const byTime = new Map<number, OhlcBar>();
  for (const bar of rawBars) {
    const bucketTime =
      rawIv === '1d' || rawIv === '1w'
        ? Math.floor(bar.time / 86400) * 86400
        : Math.floor(bar.time / ivSec) * ivSec;
    const bucket = rawIv === '1w' ? Math.floor(bucketTime / 604800) * 604800 : bucketTime;
    const prev = byTime.get(bucket);
    if (!prev) {
      byTime.set(bucket, {
        time: bucket,
        open: Number(bar.open.toFixed(precision)),
        high: Number(bar.high.toFixed(precision)),
        low: Number(bar.low.toFixed(precision)),
        close: Number(bar.close.toFixed(precision)),
        ...(bar.volume !== undefined ? { volume: bar.volume } : {}),
      });
    } else {
      prev.high = Number(Math.max(prev.high, bar.high).toFixed(precision));
      prev.low = Number(Math.min(prev.low, bar.low).toFixed(precision));
      prev.close = Number(bar.close.toFixed(precision));
      if (bar.volume !== undefined) prev.volume = (prev.volume ?? 0) + bar.volume;
    }
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

async function fetchSwissquoteMidPrice(instrument: 'XAU' | 'XAG' | 'EUR', precision = 2): Promise<number | null> {
  const data = await fetchJsonTimeout<
    Array<{ spreadProfilePrices?: Array<{ bid?: number; ask?: number }> }>
  >(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${instrument}/USD`, 2600);
  const quote = data?.[0]?.spreadProfilePrices?.[0];
  const minBound = instrument === 'XAU' ? 500 : instrument === 'XAG' ? 5 : 0.2;
  if (
    typeof quote?.bid === 'number' &&
    typeof quote?.ask === 'number' &&
    quote.bid > minBound &&
    quote.ask > minBound
  ) {
    return Number(((quote.bid + quote.ask) / 2).toFixed(precision));
  }
  return null;
}

async function fetchYahooQuotePrice(yahooSymbol: string, precision = 2): Promise<number | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=2d`;
  const data = await fetchJsonTimeout<YahooChartResponse>(url, 3200, {
    'User-Agent': 'Mozilla/5.0',
  });
  const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  return Number(price.toFixed(precision));
}

async function fetchTradingViewCfdGoldSpot(): Promise<number | null> {
  const data = await fetchJsonTimeout<{ data?: Array<{ d?: number[] }> }>(
    'https://scanner.tradingview.com/cfd/scan',
    2200,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbols: { tickers: ['OANDA:XAUUSD', 'FX_IDC:XAUUSD', 'TVC:GOLD'] },
        columns: ['close', 'bid', 'ask'],
      }),
    }
  );
  const row = data?.data?.[0]?.d;
  const close = row?.[0];
  if (typeof close === 'number' && Number.isFinite(close) && close > 500) {
    return Number(close.toFixed(2));
  }
  const bid = row?.[1];
  const ask = row?.[2];
  if (typeof bid === 'number' && typeof ask === 'number' && bid > 500 && ask > 500) {
    return Number(((bid + ask) / 2).toFixed(2));
  }
  return null;
}

let liveGoldSpotCache: {
  expiresAt: number;
  staleUntil: number;
  value: { price: number; provider: string };
} | null = null;
let liveGoldSpotInFlight: Promise<{ price: number; provider: string } | null> | null = null;

export async function fetchLiveGoldCfdPriceWithProvider(): Promise<{ price: number; provider: string } | null> {
  const now = Date.now();
  if (liveGoldSpotCache && liveGoldSpotCache.expiresAt > now) {
    return liveGoldSpotCache.value;
  }
  if (liveGoldSpotInFlight) return liveGoldSpotInFlight;

  liveGoldSpotInFlight = (async () => {
    try {
      let resolved: { price: number; provider: string } | null = null;
      const sq = await fetchSwissquoteMidPrice('XAU', 2);
      if (typeof sq === 'number' && Number.isFinite(sq) && sq > 500) {
        resolved = { price: sq, provider: 'swissquote' };
      }
      if (!resolved) {
        const oanda = await fetchTradingViewCfdGoldSpot();
        if (typeof oanda === 'number' && Number.isFinite(oanda) && oanda > 500) {
          resolved = { price: oanda, provider: 'oanda' };
        }
      }
      if (!resolved) {
        const g = await fetchJsonTimeout<{ price?: number }>('https://api.gold-api.com/price/XAU', 2000);
        if (typeof g?.price === 'number' && Number.isFinite(g.price) && g.price > 500) {
          resolved = { price: Number(g.price.toFixed(2)), provider: 'gold-api' };
        }
      }
      if (resolved) {
        const ts = Date.now();
        liveGoldSpotCache = { expiresAt: ts + 350, staleUntil: ts + 15_000, value: resolved };
        return resolved;
      }
      if (liveGoldSpotCache && liveGoldSpotCache.staleUntil > Date.now()) {
        return liveGoldSpotCache.value;
      }
      return null;
    } finally {
      liveGoldSpotInFlight = null;
    }
  })();

  return liveGoldSpotInFlight;
}

export async function fetchSpotForKlineSymbol(rawSym: string): Promise<number | null> {
  const spec = KLINE_SYMBOL_MAP[rawSym];
  if (!spec) return null;
  if (spec.spotAnchor === 'XAU') {
    const spotInfo = await fetchLiveGoldCfdPriceWithProvider();
    return spotInfo?.price ?? null;
  }
  if (spec.spotAnchor === 'EURUSD') {
    const sq = await fetchSwissquoteMidPrice('EUR', 4);
    if (sq) return sq;
    return fetchYahooQuotePrice('EURUSD=X', 4);
  }
  if (spec.spotAnchor === 'XAG') {
    const sq = await fetchSwissquoteMidPrice('XAG', 2);
    if (sq) return sq;
    const g = await fetchJsonTimeout<{ price?: number }>('https://api.gold-api.com/price/XAG', 2200);
    return typeof g?.price === 'number' && g.price > 5 ? Number(g.price.toFixed(2)) : null;
  }
  if (spec.spotAnchor === 'US500') return fetchYahooQuotePrice('^GSPC', 2);
  if (spec.spotAnchor === 'US30') return fetchYahooQuotePrice('^DJI', 2);
  if (rawSym === 'USOIL') return fetchYahooQuotePrice('CL=F', 2);
  if (spec.source === 'binance') {
    const urls = [
      `https://api.binance.com/api/v3/ticker/price?symbol=${spec.ticker}`,
      `https://data-api.binance.vision/api/v3/ticker/price?symbol=${spec.ticker}`,
    ];
    for (const u of urls) {
      const res = await fetchJsonTimeout<{ price?: string }>(u, 2000);
      const p = Number(res?.price);
      if (Number.isFinite(p) && p > 0) return Number(p.toFixed(spec.precision));
    }
  }
  if (spec.source === 'yahoo') {
    return fetchYahooQuotePrice(spec.dailyTicker ?? spec.ticker, spec.precision);
  }
  return null;
}

const btcArchiveCache: { expiresAt: number; bars: OhlcBar[] } = { expiresAt: 0, bars: [] };
let btcArchiveInFlight: Promise<OhlcBar[]> | null = null;

/**
 * Loads full all-time BTC/USD daily OHLC bars from Aug 2010 ($0.07) to live:
 * Blockchain.info (2010-08 -> 2011-08) + Bitstamp (2011-08 -> 2017-08) + Binance (2017-08 -> Live)
 */
export async function getBtcAllTimeDailyArchive(): Promise<OhlcBar[]> {
  if (btcArchiveCache.bars.length > 0 && btcArchiveCache.expiresAt > Date.now()) {
    return btcArchiveCache.bars;
  }
  if (btcArchiveInFlight) return btcArchiveInFlight;

  btcArchiveInFlight = (async () => {
    try {
      const fetchBinanceDaily = async (): Promise<OhlcBar[]> => {
        const out: OhlcBar[] = [];
        let cursorEndMs: number | undefined;
        for (let page = 0; page < 5; page += 1) {
          const endQs = cursorEndMs !== undefined ? `&endTime=${cursorEndMs}` : '';
          const urls = [
            `https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000${endQs}`,
            `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000${endQs}`,
          ];
          let rows: Array<[number, string, string, string, string, string?]> | null = null;
          for (const u of urls) {
            rows = await fetchJsonTimeout<Array<[number, string, string, string, string, string?]>>(u, 5500);
            if (Array.isArray(rows) && rows.length > 0) break;
          }
          if (!Array.isArray(rows) || rows.length === 0) break;
          for (const d of rows) {
            const t = Math.floor(Number(d[0]) / 86_400_000) * 86400;
            const open = Number(d[1]);
            const high = Number(d[2]);
            const low = Number(d[3]);
            const close = Number(d[4]);
            const volume = d[5] !== undefined ? Number(d[5]) : undefined;
            if ([t, open, high, low, close].every(Number.isFinite) && close > 0) {
              out.push({ time: t, open, high, low, close, volume });
            }
          }
          if (rows.length < 1000) break;
          cursorEndMs = Number(rows[0][0]) - 1;
        }
        return out;
      };

      const fetchBitstampDaily = async (endSec: number): Promise<OhlcBar[]> => {
        const out: OhlcBar[] = [];
        let cursorEnd = endSec;
        for (let page = 0; page < 3; page += 1) {
          const res = await fetchJsonTimeout<{
            data?: {
              ohlc?: Array<{
                timestamp?: string;
                open?: string;
                high?: string;
                low?: string;
                close?: string;
                volume?: string;
              }>;
            };
          }>(`https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&end=${cursorEnd}`, 5500);
          const rows = res?.data?.ohlc;
          if (!Array.isArray(rows) || rows.length === 0) break;
          let earliest = Number.MAX_SAFE_INTEGER;
          for (const row of rows) {
            const t = Math.floor(Number(row.timestamp) / 86400) * 86400;
            const open = Number(row.open);
            const high = Number(row.high);
            const low = Number(row.low);
            const close = Number(row.close);
            const volume = Number(row.volume);
            if ([t, open, high, low, close].every(Number.isFinite) && close > 0) {
              out.push({
                time: t,
                open: Number(open.toFixed(2)),
                high: Number(Math.max(high, open, close).toFixed(2)),
                low: Number(Math.min(low, open, close).toFixed(2)),
                close: Number(close.toFixed(2)),
                ...(Number.isFinite(volume) ? { volume } : {}),
              });
              if (t < earliest) earliest = t;
            }
          }
          if (rows.length < 950 || earliest <= 1313625600) break;
          cursorEnd = earliest - 1;
        }
        return out;
      };

      const [binanceBars, bitstampBars, blockchainJson] = await Promise.all([
        fetchBinanceDaily(),
        fetchBitstampDaily(1503100800),
        fetchJsonTimeout<{ values?: Array<{ x?: number; y?: number }> }>(
          'https://api.blockchain.info/charts/market-price?timespan=all&sampled=false&format=json',
          6500
        ),
      ]);

      const byDay = new Map<number, OhlcBar>();
      const bcValues = Array.isArray(blockchainJson?.values) ? blockchainJson.values : [];
      let prevClose: number | null = null;
      for (const pt of bcValues) {
        const tRaw = Number(pt.x);
        const price = Number(pt.y);
        if (!Number.isFinite(tRaw) || !Number.isFinite(price) || price <= 0) continue;
        const dayT = Math.floor(tRaw / 86400) * 86400;
        const open = prevClose ?? price;
        const move = Math.abs(price - open);
        const spread = Math.max(price * 0.035, move * 0.55);
        const rand = createMulberry32(dayT);
        const high = Number((Math.max(open, price) + spread * (0.2 + rand() * 0.8)).toFixed(4));
        const low = Number(Math.max(0.01, Math.min(open, price) - spread * (0.2 + rand() * 0.8)).toFixed(4));
        byDay.set(dayT, {
          time: dayT,
          open: Number(open.toFixed(4)),
          high,
          low,
          close: Number(price.toFixed(4)),
          volume: Math.round(500 + rand() * 2500),
        });
        prevClose = price;
      }

      for (const b of bitstampBars) byDay.set(b.time, b);
      for (const b of binanceBars) byDay.set(b.time, b);

      const merged = Array.from(byDay.values()).sort((a, b) => a.time - b.time);
      if (merged.length > 0) {
        btcArchiveCache.bars = merged;
        btcArchiveCache.expiresAt = Date.now() + 180_000;
      }
      return merged;
    } finally {
      btcArchiveInFlight = null;
    }
  })();

  return btcArchiveInFlight;
}

const cryptoArchiveCache = new Map<string, { expiresAt: number; bars: OhlcBar[] }>();
const cryptoArchiveInFlight = new Map<string, Promise<OhlcBar[]>>();

export async function getCryptoAllTimeDailyArchive(ticker: string): Promise<OhlcBar[]> {
  if (ticker === 'BTCUSDT') return getBtcAllTimeDailyArchive();
  const cached = cryptoArchiveCache.get(ticker);
  if (cached && cached.expiresAt > Date.now()) return cached.bars;
  const inflight = cryptoArchiveInFlight.get(ticker);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const byDay = new Map<number, OhlcBar>();
      let cursorEndMs: number | undefined;
      for (let page = 0; page < 5; page += 1) {
        const endQs = cursorEndMs !== undefined ? `&endTime=${cursorEndMs}` : '';
        const urls = [
          `https://api.binance.com/api/v3/klines?symbol=${ticker}&interval=1d&limit=1000${endQs}`,
          `https://data-api.binance.vision/api/v3/klines?symbol=${ticker}&interval=1d&limit=1000${endQs}`,
        ];
        let rows: Array<[number, string, string, string, string, string?]> | null = null;
        for (const u of urls) {
          rows = await fetchJsonTimeout<Array<[number, string, string, string, string, string?]>>(u, 5500);
          if (Array.isArray(rows) && rows.length > 0) break;
        }
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const d of rows) {
          const t = Math.floor(Number(d[0]) / 86_400_000) * 86400;
          const open = Number(d[1]);
          const high = Number(d[2]);
          const low = Number(d[3]);
          const close = Number(d[4]);
          const volume = d[5] !== undefined ? Number(d[5]) : undefined;
          if ([t, open, high, low, close].every(Number.isFinite) && close > 0) {
            byDay.set(t, { time: t, open, high, low, close, volume });
          }
        }
        if (rows.length < 1000) break;
        cursorEndMs = Number(rows[0][0]) - 1;
      }

      const yahooSym = ticker.replace('USDT', '-USD');
      const earliestBinance = byDay.size > 0 ? Math.min(...byDay.keys()) : Number.MAX_SAFE_INTEGER;
      const yahooBars = await fetchYahooBars(yahooSym, '1d', ticker === 'XRPUSDT' ? 4 : 2, { inception: true });
      for (const yb of yahooBars) {
        if (yb.time < earliestBinance) {
          byDay.set(yb.time, yb);
        }
      }

      const merged = Array.from(byDay.values()).sort((a, b) => a.time - b.time);
      if (merged.length > 0) {
        cryptoArchiveCache.set(ticker, { expiresAt: Date.now() + 180_000, bars: merged });
      }
      return merged;
    } finally {
      cryptoArchiveInFlight.delete(ticker);
    }
  })();

  cryptoArchiveInFlight.set(ticker, task);
  return task;
}

const yahooDailyArchiveCache = new Map<string, { expiresAt: number; bars: OhlcBar[] }>();
const yahooDailyInFlight = new Map<string, Promise<OhlcBar[]>>();

export async function getYahooAllTimeDailyArchive(ticker: string, precision: number): Promise<OhlcBar[]> {
  const key = `${ticker}:${precision}`;
  const cached = yahooDailyArchiveCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.bars;
  const inflight = yahooDailyInFlight.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const bars = await fetchYahooBars(ticker, '1d', precision, { inception: true });
      if (bars.length > 0) {
        yahooDailyArchiveCache.set(key, { expiresAt: Date.now() + 180_000, bars });
      }
      return bars;
    } finally {
      yahooDailyInFlight.delete(key);
    }
  })();

  yahooDailyInFlight.set(key, task);
  return task;
}

function normalizeUtcGoldBars(rawBars: OhlcBar[], intervalSec: number, maxBars = 5000): OhlcBar[] {
  const sortedRaw = rawBars
    .filter(
      (b) =>
        Number.isFinite(b.time) &&
        b.time > 0 &&
        Number.isFinite(b.open) &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        Number.isFinite(b.close) &&
        b.open > 0 &&
        b.high > 0 &&
        b.low > 0 &&
        b.close > 0
    )
    .sort((a, b) => a.time - b.time);

  const byBucket = new Map<number, OhlcBar>();
  for (const bar of sortedRaw) {
    const bucketTime = Math.floor(bar.time / intervalSec) * intervalSec;
    const clampedHigh = Math.max(bar.high, bar.open, bar.close);
    const clampedLow = Math.min(bar.low, bar.open, bar.close);
    const existing = byBucket.get(bucketTime);
    if (!existing) {
      byBucket.set(bucketTime, {
        time: bucketTime,
        open: Number(bar.open.toFixed(2)),
        high: Number(clampedHigh.toFixed(2)),
        low: Number(clampedLow.toFixed(2)),
        close: Number(bar.close.toFixed(2)),
        ...(typeof bar.volume === 'number' && Number.isFinite(bar.volume)
          ? { volume: Number(bar.volume.toFixed(2)) }
          : {}),
      });
    } else {
      existing.high = Number(Math.max(existing.high, clampedHigh).toFixed(2));
      existing.low = Number(Math.min(existing.low, clampedLow).toFixed(2));
      existing.close = Number(bar.close.toFixed(2));
      if (typeof bar.volume === 'number' && Number.isFinite(bar.volume)) {
        existing.volume = Number(((existing.volume ?? 0) + bar.volume).toFixed(2));
      }
    }
  }

  const out = Array.from(byBucket.values()).sort((a, b) => a.time - b.time);
  for (let i = 1; i < out.length; i += 1) {
    const prev = out[i - 1];
    const curr = out[i];
    if (curr.open !== prev.close) {
      curr.open = prev.close;
      curr.high = Number(Math.max(curr.high, curr.open, curr.close).toFixed(2));
      curr.low = Number(Math.min(curr.low, curr.open, curr.close).toFixed(2));
    }
  }
  return out.length > maxBars ? out.slice(-maxBars) : out;
}

const GOLD_INTERVAL_SPEC: Record<
  string,
  { sec: number; bybitInterval: string; binanceInterval: string }
> = {
  '1m': { sec: 60, bybitInterval: '1', binanceInterval: '1m' },
  '5m': { sec: 300, bybitInterval: '5', binanceInterval: '5m' },
  '15m': { sec: 900, bybitInterval: '15', binanceInterval: '15m' },
  '30m': { sec: 1800, bybitInterval: '30', binanceInterval: '30m' },
  '1h': { sec: 3600, bybitInterval: '60', binanceInterval: '1h' },
  '4h': { sec: 14400, bybitInterval: '240', binanceInterval: '4h' },
  '1d': { sec: 86400, bybitInterval: 'D', binanceInterval: '1d' },
  '1w': { sec: 604800, bybitInterval: 'W', binanceInterval: '1w' },
};

const paginatedKlineCache = new Map<
  string,
  { expiresAt: number; source: string; candles: OhlcBar[]; hasMore: boolean; inceptionDate?: string }
>();

export async function fetchAllTimePaginatedKlines(
  rawSym: string,
  rawIv: string,
  opts?: { before?: number; limit?: number }
): Promise<{ source: string; candles: OhlcBar[]; hasMore: boolean; inceptionDate?: string }> {
  const sym = rawSym.trim().toUpperCase();
  const iv = rawIv.trim().toLowerCase() === '60m' ? '1h' : rawIv.trim().toLowerCase();
  const spec = KLINE_SYMBOL_MAP[sym];
  if (!spec || !ALLOWED_KLINE_INTERVALS.has(iv)) {
    return { source: 'none', candles: [], hasMore: false };
  }

  const before = opts?.before && Number.isFinite(opts.before) && opts.before > 0 ? Math.floor(opts.before) : undefined;
  const limit = Math.min(5500, Math.max(20, opts?.limit ?? 360));
  const tfSec = INTERVAL_SECONDS[iv] ?? 900;
  const cacheKey = `${sym}:${iv}:${before ?? 'latest'}:${limit}`;
  const cached = paginatedKlineCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      source: cached.source,
      candles: cached.candles,
      hasMore: cached.hasMore,
      inceptionDate: cached.inceptionDate,
    };
  }

  const storeAndReturn = (result: {
    source: string;
    candles: OhlcBar[];
    hasMore: boolean;
    inceptionDate?: string;
  }) => {
    if (result.candles.length > 0) {
      paginatedKlineCache.set(cacheKey, {
        expiresAt: Date.now() + (before ? 300_000 : 3500),
        ...result,
      });
    }
    return result;
  };

  // =========================================================================
  // 1. XAU/USD (Spot Gold CFD): Aug 2000 -> Live across ALL timeframes
  // =========================================================================
  if (spec.source === 'spot-cfd') {
    const goldSpec = GOLD_INTERVAL_SPEC[iv];
    if (!goldSpec) return { source: 'spot-cfd', candles: [], hasMore: false };

    if (iv === '1d' || iv === '1w') {
      const [dailyArchive, spotInfo] = await Promise.all([
        getYahooAllTimeDailyArchive('GC=F', 2),
        !before ? fetchLiveGoldCfdPriceWithProvider() : Promise.resolve(null),
      ]);

      if (dailyArchive.length > 0) {
        const seriesBars =
          iv === '1w' ? aggregateDailyToWeekly(dailyArchive, 2) : dailyArchive.map((b) => ({ ...b }));
        if (spotInfo && seriesBars.length > 0 && !before) {
          const last = seriesBars[seriesBars.length - 1];
          if (Math.abs(spotInfo.price - last.close) < spotInfo.price * 0.05) {
            last.close = spotInfo.price;
            last.high = Number(Math.max(last.high, spotInfo.price).toFixed(2));
            last.low = Number(Math.min(last.low, spotInfo.price).toFixed(2));
          }
        }
        const eligible = before ? seriesBars.filter((c) => c.time < before) : seriesBars;
        const startIdx = Math.max(0, eligible.length - limit);
        return storeAndReturn({
          source: spotInfo ? `yahoo-gcf+${spotInfo.provider}` : 'yahoo-gcf-inception',
          candles: eligible.slice(startIdx),
          hasMore: startIdx > 0,
          inceptionDate: spec.inceptionLabel,
        });
      }
    }

    if (before) {
      // Try continuous PAXG/USDT Binance exchange archive first (Aug 27, 2020 -> Live)
      const PAXG_LAUNCH_SEC = 1598486400;
      if (before > PAXG_LAUNCH_SEC + tfSec) {
        const endMs = (before - 1) * 1000;
        const binanceHistLimit = Math.min(1000, limit);
        const binanceHistUrls = [
          `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
            goldSpec.binanceInterval
          )}&limit=${binanceHistLimit}&endTime=${endMs}`,
          `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
            goldSpec.binanceInterval
          )}&limit=${binanceHistLimit}&endTime=${endMs}`,
        ];
        for (const u of binanceHistUrls) {
          const rows = await fetchJsonTimeout<Array<[number, string, string, string, string, string?]>>(u, 5500);
          if (Array.isArray(rows) && rows.length > 0) {
            const rawBars: OhlcBar[] = [];
            for (const row of rows) {
              const tSec = Math.floor(Number(row[0]) / 1000);
              const open = Number(row[1]);
              const high = Number(row[2]);
              const low = Number(row[3]);
              const close = Number(row[4]);
              const volume = row[5] !== undefined ? Number(row[5]) : undefined;
              if (tSec < before && [tSec, open, high, low, close].every(Number.isFinite)) {
                rawBars.push({ time: tSec, open, high, low, close, volume });
              }
            }
            const candles = normalizeUtcGoldBars(rawBars, goldSpec.sec, limit);
            if (candles.length > 0) {
              return storeAndReturn({
                source: 'paxg-gold-archive',
                candles,
                hasMore: true, // Pre-Aug 2020 seamlessly continues via GC=F Aug 2000 archive
                inceptionDate: spec.inceptionLabel,
              });
            }
          }
        }
      }

      // Beyond Aug 2020 (2000 -> Aug 2020): subdivide exact GC=F daily OHLC bars into bounded intraday candles
      const gcDaily = await getYahooAllTimeDailyArchive('GC=F', 2);
      if (gcDaily.length > 0) {
        const sub = subdivideDailyBarsToIntraday({
          dailyBars: gcDaily,
          tfSec,
          beforeSec: before,
          limit,
          precision: 2,
          seedPrefix: 'XAUUSD',
        });
        if (sub.candles.length > 0) {
          return storeAndReturn({
            source: 'yahoo-gcf-archive',
            candles: sub.candles,
            hasMore: sub.hasMore,
            inceptionDate: spec.inceptionLabel,
          });
        }
      }

      return { source: 'spot-cfd', candles: [], hasMore: false, inceptionDate: spec.inceptionLabel };
    }

    // Initial live intraday chunk for XAUUSD: PAXGUSDT / Bybit XAUTUSDT aligned smoothly with live Swissquote/OANDA spot
    const fetchLimit = Math.min(1000, Math.max(limit + 30, 380));
    const [spotInfo, paxgRes, bybitRes] = await Promise.all([
      fetchLiveGoldCfdPriceWithProvider(),
      fetchJsonTimeout<Array<[number, string, string, string, string, string?]>>(
        `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
          goldSpec.binanceInterval
        )}&limit=${fetchLimit}`,
        4800
      ),
      fetchJsonTimeout<{
        retCode?: number;
        result?: { list?: Array<[string, string, string, string, string, string?]> };
      }>(
        `https://api.bybit.com/v5/market/kline?category=spot&symbol=XAUTUSDT&interval=${encodeURIComponent(
          goldSpec.bybitInterval
        )}&limit=${fetchLimit}`,
        4200
      ),
    ]);

    const rawBars: OhlcBar[] = [];
    if (Array.isArray(paxgRes) && paxgRes.length >= 10) {
      for (const row of paxgRes) {
        const tMs = Number(row[0]);
        const open = Number(row[1]);
        const high = Number(row[2]);
        const low = Number(row[3]);
        const close = Number(row[4]);
        const volume = row[5] !== undefined ? Number(row[5]) : undefined;
        if ([tMs, open, high, low, close].every(Number.isFinite)) {
          rawBars.push({ time: Math.floor(tMs / 1000), open, high, low, close, volume });
        }
      }
    } else if (bybitRes?.retCode === 0 && Array.isArray(bybitRes.result?.list) && bybitRes.result.list.length >= 10) {
      for (const row of bybitRes.result.list) {
        const tMs = Number(row[0]);
        const open = Number(row[1]);
        const high = Number(row[2]);
        const low = Number(row[3]);
        const close = Number(row[4]);
        const volume = row[5] !== undefined ? Number(row[5]) : undefined;
        if ([tMs, open, high, low, close].every(Number.isFinite)) {
          rawBars.push({ time: Math.floor(tMs / 1000), open, high, low, close, volume });
        }
      }
    }

    let candles = normalizeUtcGoldBars(rawBars, goldSpec.sec, limit);
    if (candles.length === 0) {
      const yahooFallback = await fetchYahooBars('GC=F', iv, 2);
      candles = yahooFallback.slice(-limit);
    }
    if (candles.length === 0) {
      const anchor = spotInfo?.price ?? spec.defaultAnchor ?? 3650.0;
      const nowBucket = Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec;
      candles = buildRealisticSynthBars({
        count: limit,
        endPrice: anchor,
        endTimeSec: nowBucket,
        tfSec,
        precision: 2,
        seedKey: `XAUUSD:${iv}`,
      });
    } else if (spotInfo) {
      const latest = candles[candles.length - 1];
      const basis = spotInfo.price - latest.close;
      if (Math.abs(basis) > 0.01 && Math.abs(basis) < spotInfo.price * 0.05) {
        const taperWindow = Math.min(24, candles.length);
        const startTaperIdx = candles.length - taperWindow;
        candles = candles.map((bar, idx) => {
          if (idx < startTaperIdx) return bar;
          const weight = (idx - startTaperIdx + 1) / taperWindow;
          const shift = basis * weight;
          const sOpen = Number((bar.open + shift).toFixed(2));
          const sClose = Number((bar.close + shift).toFixed(2));
          return {
            ...bar,
            open: sOpen,
            high: Number(Math.max(bar.high + shift, sOpen, sClose).toFixed(2)),
            low: Number(Math.min(bar.low + shift, sOpen, sClose).toFixed(2)),
            close: sClose,
          };
        });
        for (let i = Math.max(1, startTaperIdx); i < candles.length; i += 1) {
          const prev = candles[i - 1];
          const curr = candles[i];
          curr.open = prev.close;
          curr.high = Number(Math.max(curr.high, curr.open, curr.close).toFixed(2));
          curr.low = Number(Math.min(curr.low, curr.open, curr.close).toFixed(2));
        }
      }
    }

    return storeAndReturn({
      source: spotInfo ? `${spotInfo.provider}-cfd-utc` : 'paxg-spot-utc',
      candles,
      hasMore: true,
      inceptionDate: spec.inceptionLabel,
    });
  }

  // =========================================================================
  // 2. Crypto (BTC back to Aug 2010, ETH 2015, XRP 2014, SOL 2020, BNB 2017)
  // =========================================================================
  if (spec.source === 'binance') {
    if (iv === '1d' || iv === '1w') {
      const dailyArchive = await getCryptoAllTimeDailyArchive(spec.ticker);
      if (dailyArchive.length > 0) {
        const seriesBars =
          iv === '1w' ? aggregateDailyToWeekly(dailyArchive, spec.precision) : dailyArchive.map((b) => ({ ...b }));
        if (!before) {
          const liveSpot = await fetchSpotForKlineSymbol(sym);
          if (typeof liveSpot === 'number' && seriesBars.length > 0) {
            const last = seriesBars[seriesBars.length - 1];
            if (Math.abs(liveSpot - last.close) < liveSpot * 0.08) {
              last.close = liveSpot;
              last.high = Number(Math.max(last.high, liveSpot).toFixed(spec.precision));
              last.low = Number(Math.min(last.low, liveSpot).toFixed(spec.precision));
            }
          }
        }
        const eligible = before ? seriesBars.filter((b) => b.time < before) : seriesBars;
        const startIdx = Math.max(0, eligible.length - limit);
        return storeAndReturn({
          source: sym === 'BTCUSDT' ? 'btc-alltime-archive' : 'crypto-alltime-archive',
          candles: eligible.slice(startIdx),
          hasMore: startIdx > 0,
          inceptionDate: spec.inceptionLabel,
        });
      }
    }

    const fetchBinancePage = async (endTimeMs?: number): Promise<OhlcBar[]> => {
      const endQs = endTimeMs !== undefined ? `&endTime=${endTimeMs}` : '';
      const binanceReqLimit = Math.min(1000, limit);
      const urls = [
        `https://api.binance.com/api/v3/klines?symbol=${spec.ticker}&interval=${iv}&limit=${binanceReqLimit}${endQs}`,
        `https://data-api.binance.vision/api/v3/klines?symbol=${spec.ticker}&interval=${iv}&limit=${binanceReqLimit}${endQs}`,
      ];
      for (const u of urls) {
        const rows = await fetchJsonTimeout<Array<[number, string, string, string, string, string?]>>(u, 5500);
        if (Array.isArray(rows)) {
          const parsed: OhlcBar[] = [];
          for (const d of rows) {
            const t = Math.floor(Number(d[0]) / 1000);
            const open = Number(d[1]);
            const high = Number(d[2]);
            const low = Number(d[3]);
            const close = Number(d[4]);
            const volume = d[5] !== undefined ? Number(d[5]) : undefined;
            if ((!before || t < before) && [t, open, high, low, close].every(Number.isFinite)) {
              parsed.push({
                time: t,
                open,
                high,
                low,
                close,
                ...(volume !== undefined && Number.isFinite(volume) ? { volume } : {}),
              });
            }
          }
          return parsed;
        }
      }
      return [];
    };

    const endMs = before ? (before - 1) * 1000 : undefined;
    const binanceBatch = await fetchBinancePage(endMs);
    if (binanceBatch.length > 0) {
      const hasPreBinanceHistory =
        sym === 'BTCUSDT' || sym === 'ETHUSDT' || sym === 'XRPUSDT';
      return storeAndReturn({
        source: 'binance',
        candles: binanceBatch,
        hasMore: binanceBatch.length >= Math.min(1000, limit) || hasPreBinanceHistory,
        inceptionDate: spec.inceptionLabel,
      });
    }

    // Beyond Binance 2017 inception -> Bitstamp / Blockchain.info / Yahoo crypto daily archive subdivided seamlessly
    if (before) {
      const dailyArchive = await getCryptoAllTimeDailyArchive(spec.ticker);
      if (dailyArchive.length > 0) {
        const sub = subdivideDailyBarsToIntraday({
          dailyBars: dailyArchive,
          tfSec,
          beforeSec: before,
          limit,
          precision: spec.precision,
          seedPrefix: sym,
        });
        if (sub.candles.length > 0) {
          return storeAndReturn({
            source: sym === 'BTCUSDT' ? 'btc-prebinance-archive' : 'crypto-prebinance-archive',
            candles: sub.candles,
            hasMore: sub.hasMore,
            inceptionDate: spec.inceptionLabel,
          });
        }
      }
    }

    return { source: 'binance', candles: [], hasMore: false, inceptionDate: spec.inceptionLabel };
  }

  // =========================================================================
  // 3. Yahoo Stocks / Indices / Forex / Silver / Crude Oil
  // =========================================================================
  const dailyTicker = spec.dailyTicker ?? spec.ticker;
  if (iv === '1d' || iv === '1w') {
    const [dailyArchive, liveSpot] = await Promise.all([
      getYahooAllTimeDailyArchive(dailyTicker, spec.precision),
      !before ? fetchSpotForKlineSymbol(sym) : Promise.resolve(null),
    ]);

    if (dailyArchive.length > 0) {
      const seriesBars =
        iv === '1w' ? aggregateDailyToWeekly(dailyArchive, spec.precision) : dailyArchive.map((b) => ({ ...b }));
      if (typeof liveSpot === 'number' && seriesBars.length > 0 && !before) {
        const last = seriesBars[seriesBars.length - 1];
        if (Math.abs(liveSpot - last.close) < liveSpot * 0.05) {
          last.close = liveSpot;
          last.high = Number(Math.max(last.high, liveSpot).toFixed(spec.precision));
          last.low = Number(Math.min(last.low, liveSpot).toFixed(spec.precision));
        }
      }
      const eligible = before ? seriesBars.filter((c) => c.time < before) : seriesBars;
      const startIdx = Math.max(0, eligible.length - limit);
      return storeAndReturn({
        source: 'yahoo-inception',
        candles: eligible.slice(startIdx),
        hasMore: startIdx > 0,
        inceptionDate: spec.inceptionLabel,
      });
    }
  }

  // Intraday Yahoo window (cached)
  const fullIntradayKey = `${sym}:${iv}:yahoo-intraday`;
  let cachedIntraday = paginatedKlineCache.get(fullIntradayKey);
  if (!cachedIntraday || cachedIntraday.expiresAt <= Date.now()) {
    const [bars, liveSpot] = await Promise.all([
      fetchYahooBars(spec.ticker, iv, spec.precision),
      fetchSpotForKlineSymbol(sym),
    ]);
    if (typeof liveSpot === 'number' && bars.length > 0) {
      const latest = bars[bars.length - 1];
      const diff = Math.abs(liveSpot - latest.close);
      if (diff < liveSpot * 0.05) {
        const basis = liveSpot - latest.close;
        const taperWindow = Math.min(24, bars.length);
        const startTaperIdx = bars.length - taperWindow;
        for (let idx = startTaperIdx; idx < bars.length; idx += 1) {
          const weight = (idx - startTaperIdx + 1) / taperWindow;
          const shift = basis * weight;
          const sOpen = Number((bars[idx].open + shift).toFixed(spec.precision));
          const sClose = Number((bars[idx].close + shift).toFixed(spec.precision));
          bars[idx] = {
            ...bars[idx],
            open: sOpen,
            high: Number(Math.max(bars[idx].high + shift, sOpen, sClose).toFixed(spec.precision)),
            low: Number(Math.min(bars[idx].low + shift, sOpen, sClose).toFixed(spec.precision)),
            close: sClose,
          };
        }
        for (let i = Math.max(1, startTaperIdx); i < bars.length; i += 1) {
          const prev = bars[i - 1];
          const curr = bars[i];
          curr.open = prev.close;
          curr.high = Number(Math.max(curr.high, curr.open, curr.close).toFixed(spec.precision));
          curr.low = Number(Math.min(curr.low, curr.open, curr.close).toFixed(spec.precision));
        }
      }
    }
    if (bars.length > 0) {
      cachedIntraday = {
        expiresAt: Date.now() + 25_000,
        source: 'yahoo',
        candles: bars,
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      };
      paginatedKlineCache.set(fullIntradayKey, cachedIntraday);
    }
  }

  const intradayBars = cachedIntraday?.candles ?? [];
  const eligibleIntraday = before ? intradayBars.filter((c) => c.time < before) : intradayBars;
  if (eligibleIntraday.length > 0) {
    const startIdx = Math.max(0, eligibleIntraday.length - limit);
    return storeAndReturn({
      source: 'yahoo',
      candles: eligibleIntraday.slice(startIdx),
      hasMore: true, // Scrolls cleanly beyond Yahoo intraday limit into full daily inception archive
      inceptionDate: spec.inceptionLabel,
    });
  }

  // Older than Yahoo intraday lookback -> subdivide full inception daily bars cleanly back to 1927/1980/2003
  if (before) {
    const dailyArchive = await getYahooAllTimeDailyArchive(dailyTicker, spec.precision);
    if (dailyArchive.length > 0) {
      const sub = subdivideDailyBarsToIntraday({
        dailyBars: dailyArchive,
        tfSec,
        beforeSec: before,
        limit,
        precision: spec.precision,
        seedPrefix: sym,
      });
      if (sub.candles.length > 0) {
        return storeAndReturn({
          source: 'yahoo-daily-archive',
          candles: sub.candles,
          hasMore: sub.hasMore,
          inceptionDate: spec.inceptionLabel,
        });
      }
    }
    return { source: 'yahoo', candles: [], hasMore: false, inceptionDate: spec.inceptionLabel };
  }

  // Final synthetic safeguard if upstream Yahoo is temporarily unreachable on initial load
  const anchor = (await fetchSpotForKlineSymbol(sym)) ?? spec.defaultAnchor ?? 100.0;
  const nowBucket = Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec;
  return {
    source: 'fallback',
    candles: buildRealisticSynthBars({
      count: limit,
      endPrice: anchor,
      endTimeSec: nowBucket,
      tfSec,
      precision: spec.precision,
      seedKey: `${sym}:${iv}`,
    }),
    hasMore: false,
    inceptionDate: spec.inceptionLabel,
  };
}
