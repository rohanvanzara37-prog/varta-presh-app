import WebSocket from 'ws';

export interface OhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export const FRIDAY_REAL_CLOSE_GOLD = 3794.76;
let lastKnownGoldSpotPrice: { price: number; updatedAt: number } | null = null;

export function recordKnownGoldSpotPrice(price: number | null | undefined): void {
  if (typeof price === 'number' && Number.isFinite(price) && price > 500 && price < 25000) {
    lastKnownGoldSpotPrice = { price: Number(price.toFixed(2)), updatedAt: Date.now() };
  }
}

export function getKnownGoldSpotCloseFallback(): number | null {
  return lastKnownGoldSpotPrice?.price ?? null;
}

export function isServerXauMarketOpen(nowMs = Date.now()): boolean {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (day === 6) return false;
  if (day === 0) return mins >= 22 * 60;
  if (day === 5) return mins < 22 * 60;
  return true;
}

function shiftBarsUniformly(bars: OhlcBar[], offset: number, precision = 2): OhlcBar[] {
  if (!Number.isFinite(offset) || Math.abs(offset) <= 0.0001) return bars;
  return bars.map((bar) => ({
    ...bar,
    open: Number((bar.open + offset).toFixed(precision)),
    high: Number((bar.high + offset).toFixed(precision)),
    low: Number((bar.low + offset).toFixed(precision)),
    close: Number((bar.close + offset).toFixed(precision)),
  }));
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

function resolveApiKey(envName: string): string | null {
  const raw = process.env[envName]?.trim();
  if (!raw || raw === 'YOUR_API_KEY_HERE' || raw === 'MY_API_KEY') return null;
  return raw;
}

const TD_SYMBOL_MAP: Record<string, string> = {
  XAUUSD: 'XAU/USD',
  XAGUSD: 'XAG/USD',
  EURUSD: 'EUR/USD',
  GBPUSD: 'GBP/USD',
  USDJPY: 'USD/JPY',
  AUDUSD: 'AUD/USD',
  USDCAD: 'USD/CAD',
};

const FH_SYMBOL_MAP: Record<string, string> = {
  XAUUSD: 'OANDA:XAU_USD',
  XAGUSD: 'OANDA:XAG_USD',
  EURUSD: 'OANDA:EUR_USD',
  GBPUSD: 'OANDA:GBP_USD',
  USDJPY: 'OANDA:USD_JPY',
  AUDUSD: 'OANDA:AUD_USD',
  USDCAD: 'OANDA:USD_CAD',
};

const TD_INTERVAL_MAP: Record<string, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1d': '1day',
  '1w': '1week',
};

const FH_RES_MAP: Record<string, { res: string; lookbackSec: number }> = {
  '1m': { res: '1', lookbackSec: 2 * 86400 },
  '5m': { res: '5', lookbackSec: 5 * 86400 },
  '15m': { res: '15', lookbackSec: 12 * 86400 },
  '30m': { res: '30', lookbackSec: 24 * 86400 },
  '1h': { res: '60', lookbackSec: 45 * 86400 },
  '4h': { res: '60', lookbackSec: 160 * 86400 },
  '1d': { res: 'D', lookbackSec: 750 * 86400 },
  '1w': { res: 'W', lookbackSec: 3650 * 86400 },
};

function parseUtcDatetimeSec(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isoUtc = trimmed.includes('T')
    ? trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? trimmed
      : `${trimmed}Z`
    : trimmed.includes(' ')
      ? `${trimmed.replace(' ', 'T')}Z`
      : `${trimmed}T00:00:00Z`;
  const ms = Date.parse(isoUtc);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

async function fetchTwelveDataBars(
  sym: string,
  iv: string,
  precision: number,
  limit = 500,
  beforeSec?: number
): Promise<OhlcBar[] | null> {
  const apiKey = resolveApiKey('TWELVEDATA_API_KEY');
  const tdSym = TD_SYMBOL_MAP[sym];
  const tdIv = TD_INTERVAL_MAP[iv];
  if (!apiKey || !tdSym || !tdIv) return null;
  const tfSec = INTERVAL_SECONDS[iv] ?? 900;
  const endQs = beforeSec
    ? `&end_date=${encodeURIComponent(new Date((beforeSec - 1) * 1000).toISOString().replace('T', ' ').slice(0, 19))}`
    : '';
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSym)}&interval=${encodeURIComponent(tdIv)}&outputsize=${Math.min(1000, Math.max(50, limit))}&timezone=UTC${endQs}&apikey=${encodeURIComponent(apiKey)}`;
  const data = await fetchJsonTimeout<{
    status?: string;
    values?: Array<{ datetime?: string; open?: string; high?: string; low?: string; close?: string; volume?: string }>;
  }>(url, 4800);
  if (data?.status === 'error' || !Array.isArray(data?.values) || data.values.length < 10) return null;

  const byTime = new Map<number, OhlcBar>();
  for (const row of data.values) {
    const tRaw = parseUtcDatetimeSec(row.datetime);
    const open = Number(row.open);
    const high = Number(row.high);
    const low = Number(row.low);
    const close = Number(row.close);
    if (tRaw === null || ![open, high, low, close].every(Number.isFinite) || close <= 0) continue;
    const bucket = Math.floor(tRaw / tfSec) * tfSec;
    if (beforeSec && bucket >= beforeSec) continue;
    byTime.set(bucket, {
      time: bucket,
      open: Number(open.toFixed(precision)),
      high: Number(Math.max(high, open, close).toFixed(precision)),
      low: Number(Math.min(low, open, close).toFixed(precision)),
      close: Number(close.toFixed(precision)),
    });
  }
  const bars = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  return bars.length >= 10 ? bars : null;
}

async function fetchFinnhubForexBars(
  sym: string,
  iv: string,
  precision: number,
  beforeSec?: number
): Promise<OhlcBar[] | null> {
  const apiKey = resolveApiKey('FINNHUB_API_KEY');
  const fhSym = FH_SYMBOL_MAP[sym];
  const fhSpec = FH_RES_MAP[iv];
  if (!apiKey || !fhSym || !fhSpec) return null;
  const tfSec = INTERVAL_SECONDS[iv] ?? 900;
  const toSec = beforeSec ? Math.max(0, beforeSec - 1) : Math.floor(Date.now() / 1000);
  const fromSec = toSec - fhSpec.lookbackSec;
  const url = `https://finnhub.io/api/v1/forex/candle?symbol=${encodeURIComponent(fhSym)}&resolution=${encodeURIComponent(fhSpec.res)}&from=${fromSec}&to=${toSec}&token=${encodeURIComponent(apiKey)}`;
  const data = await fetchJsonTimeout<{
    s?: string;
    t?: number[];
    o?: number[];
    h?: number[];
    l?: number[];
    c?: number[];
  }>(url, 4800);
  if (data?.s !== 'ok' || !Array.isArray(data.t) || data.t.length < 10) return null;

  const byTime = new Map<number, OhlcBar>();
  for (let i = 0; i < data.t.length; i += 1) {
    const t = data.t[i];
    const o = data.o?.[i];
    const h = data.h?.[i];
    const l = data.l?.[i];
    const c = data.c?.[i];
    if (typeof t !== 'number' || typeof o !== 'number' || typeof h !== 'number' || typeof l !== 'number' || typeof c !== 'number') continue;
    const bucket = Math.floor(t / tfSec) * tfSec;
    if (beforeSec && bucket >= beforeSec) continue;
    byTime.set(bucket, {
      time: bucket,
      open: Number(o.toFixed(precision)),
      high: Number(Math.max(h, o, c).toFixed(precision)),
      low: Number(Math.min(l, o, c).toFixed(precision)),
      close: Number(c.toFixed(precision)),
    });
  }
  const bars = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  return bars.length >= 10 ? bars : null;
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

function pickTightestSwissquoteProfile(
  profiles: Array<{ bid?: number; ask?: number; spreadProfile?: string }> | undefined,
  minBound: number
): { bid: number; ask: number } | null {
  if (!Array.isArray(profiles) || profiles.length === 0) return null;
  let best: { bid: number; ask: number; spread: number } | null = null;
  for (const p of profiles) {
    if (
      typeof p?.bid === 'number' &&
      typeof p?.ask === 'number' &&
      Number.isFinite(p.bid) &&
      Number.isFinite(p.ask) &&
      p.bid > minBound &&
      p.ask >= p.bid
    ) {
      const spread = p.ask - p.bid;
      if (!best || spread < best.spread) {
        best = { bid: p.bid, ask: p.ask, spread };
      }
    }
  }
  return best ? { bid: best.bid, ask: best.ask } : null;
}

async function fetchSwissquoteMidPrice(
  instrument: 'XAU' | 'XAG' | 'EUR' | 'GBP' | 'USD' | 'AUD',
  precision = 2,
  quoteCurrency: 'USD' | 'JPY' | 'CAD' = 'USD'
): Promise<number | null> {
  const data = await fetchJsonTimeout<
    Array<{ spreadProfilePrices?: Array<{ bid?: number; ask?: number; spreadProfile?: string }> }>
  >(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${instrument}/${quoteCurrency}`, 2600);
  const minBound =
    instrument === 'XAU'
      ? 500
      : instrument === 'XAG'
        ? 5
        : quoteCurrency === 'JPY'
          ? 40
          : 0.2;
  const quote = pickTightestSwissquoteProfile(data?.[0]?.spreadProfilePrices, minBound);
  if (quote) {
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
  const data = await fetchJsonTimeout<{ data?: Array<{ s?: string; d?: number[] }> }>(
    'https://scanner.tradingview.com/cfd/scan',
    2200,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbols: { tickers: ['OANDA:XAUUSD', 'FX_IDC:XAUUSD', 'PEPPERSTONE:XAUUSD'] },
        columns: ['close', 'bid', 'ask'],
      }),
    }
  );
  for (const item of data?.data ?? []) {
    const close = item?.d?.[0];
    if (typeof close === 'number' && Number.isFinite(close) && close > 500) {
      return Number(close.toFixed(2));
    }
  }
  return null;
}

export interface GoldBidAskQuote {
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  provider: string;
}

async function fetchSwissquoteXauBidAsk(): Promise<GoldBidAskQuote | null> {
  const data = await fetchJsonTimeout<
    Array<{ spreadProfilePrices?: Array<{ bid?: number; ask?: number; spreadProfile?: string }> }>
  >('https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD', 2600);
  const quote = pickTightestSwissquoteProfile(data?.[0]?.spreadProfilePrices, 500);
  if (quote) {
    const bid = Number(quote.bid.toFixed(2));
    const ask = Number(quote.ask.toFixed(2));
    const mid = Number(((bid + ask) / 2).toFixed(2));
    const spread = Number((ask - bid).toFixed(2));
    return { bid, ask, mid, spread, provider: 'swissquote' };
  }
  return null;
}

const TV_SPOT_INTERVAL_MAP: Record<string, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '4h': '240',
  '1d': '1D',
  '1w': '1W',
};

function tvWsPacket(m: string, p: unknown[]): string {
  const s = JSON.stringify({ m, p });
  return `~m~${s.length}~m~${s}`;
}

export async function fetchTradingViewGoldSpotBars(
  iv: string,
  desiredCount = 500,
  beforeSec?: number,
  tvSymbol = 'OANDA:XAUUSD'
): Promise<OhlcBar[] | null> {
  const tvTf = TV_SPOT_INTERVAL_MAP[iv];
  if (!tvTf) return null;
  const tfSec = INTERVAL_SECONDS[iv] ?? 900;
  const targetCount = Math.min(2400, Math.max(120, desiredCount));

  return new Promise<OhlcBar[] | null>((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;
    const barMap = new Map<number, OhlcBar>();
    const cs = `cs_${Math.random().toString(36).slice(2, 10)}`;
    let seriesSteps = 0;

    const finish = (result: OhlcBar[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore close error
        }
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      const partial = Array.from(barMap.values()).sort((a, b) => a.time - b.time);
      finish(partial.length >= 20 ? partial : null);
    }, 3800);

    try {
      ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket', {
        origin: 'https://www.tradingview.com',
      });
    } catch {
      finish(null);
      return;
    }

    ws.on('open', () => {
      if (!ws || settled) return;
      try {
        ws.send(tvWsPacket('set_auth_token', ['unauthorized_user_token']));
        ws.send(tvWsPacket('chart_create_session', [cs, '']));
        ws.send(
          tvWsPacket('resolve_symbol', [
            cs,
            'sds_sym_1',
            `=${JSON.stringify({ symbol: tvSymbol, adjustment: 'splits' })}`,
          ])
        );
        ws.send(tvWsPacket('create_series', [cs, 'sds_1', 's1', 'sds_sym_1', tvTf, Math.min(1200, targetCount), '']));
      } catch {
        finish(null);
      }
    });

    ws.on('message', (buf) => {
      if (settled) return;
      const raw = buf.toString();
      if (raw.startsWith('~m~') && raw.includes('~h~')) {
        try {
          ws?.send(raw);
        } catch {
          // ignore pong error
        }
        return;
      }
      const parts = raw.split(/~m~\d+~m~/).filter(Boolean);
      for (const part of parts) {
        try {
          const msg = JSON.parse(part) as {
            m?: string;
            p?: Array<Record<string, { s?: Array<{ v?: number[] }> }>>;
          };
          if (msg.m === 'timescale_update' || msg.m === 'du') {
            const rows = msg.p?.[1]?.sds_1?.s;
            if (Array.isArray(rows)) {
              for (const entry of rows) {
                const v = entry?.v;
                if (!Array.isArray(v) || v.length < 5) continue;
                const tRaw = Number(v[0]);
                const open = Number(v[1]);
                const high = Number(v[2]);
                const low = Number(v[3]);
                const close = Number(v[4]);
                const volume = v.length > 5 && Number.isFinite(Number(v[5])) ? Number(v[5]) : undefined;
                if (
                  !Number.isFinite(tRaw) ||
                  tRaw <= 0 ||
                  ![open, high, low, close].every(Number.isFinite) ||
                  close <= 500
                ) {
                  continue;
                }
                const bucket = Math.floor(tRaw / tfSec) * tfSec;
                const clampedHigh = Number(Math.max(high, open, close).toFixed(2));
                const clampedLow = Number(Math.min(low, open, close).toFixed(2));
                const existing = barMap.get(bucket);
                if (!existing) {
                  barMap.set(bucket, {
                    time: bucket,
                    open: Number(open.toFixed(2)),
                    high: clampedHigh,
                    low: clampedLow,
                    close: Number(close.toFixed(2)),
                    ...(volume !== undefined ? { volume } : {}),
                  });
                } else {
                  existing.high = Number(Math.max(existing.high, clampedHigh).toFixed(2));
                  existing.low = Number(Math.min(existing.low, clampedLow).toFixed(2));
                  existing.close = Number(close.toFixed(2));
                  if (volume !== undefined) {
                    existing.volume = volume;
                  }
                }
              }
            }
          }
          if (msg.m === 'series_completed') {
            seriesSteps += 1;
            const sorted = Array.from(barMap.values()).sort((a, b) => a.time - b.time);
            const needMoreForBefore =
              Boolean(beforeSec) &&
              seriesSteps < 3 &&
              (sorted.length === 0 || sorted[0].time >= beforeSec!);
            const needMoreForCount = !beforeSec && seriesSteps === 1 && targetCount > 1200 && sorted.length < targetCount;
            if ((needMoreForBefore || needMoreForCount) && ws?.readyState === WebSocket.OPEN) {
              try {
                ws.send(tvWsPacket('request_more_data', [cs, 'sds_1', 800]));
                continue;
              } catch {
                // fall through and finish
              }
            }
            const finalBars = beforeSec ? sorted.filter((b) => b.time < beforeSec) : sorted;
            finish(finalBars.length > 0 ? finalBars.slice(-targetCount) : null);
            return;
          }
          if (msg.m === 'symbol_error' || msg.m === 'critical_error') {
            finish(null);
            return;
          }
        } catch {
          // ignore non-json segments
        }
      }
    });

    ws.on('error', () => finish(null));
    ws.on('close', () => {
      if (!settled) {
        const sorted = Array.from(barMap.values()).sort((a, b) => a.time - b.time);
        const filtered = beforeSec ? sorted.filter((b) => b.time < beforeSec) : sorted;
        finish(filtered.length >= 20 ? filtered.slice(-targetCount) : null);
      }
    });
  });
}

let liveGoldSpotCache: {
  expiresAt: number;
  staleUntil: number;
  value: { price: number; provider: string; bid?: number; ask?: number; spread?: number };
} | null = null;
let liveGoldSpotInFlight: Promise<{ price: number; provider: string; bid?: number; ask?: number; spread?: number } | null> | null = null;

export async function fetchLiveGoldCfdPriceWithProvider(): Promise<{
  price: number;
  provider: string;
  bid?: number;
  ask?: number;
  spread?: number;
} | null> {
  const now = Date.now();
  if (liveGoldSpotCache && liveGoldSpotCache.expiresAt > now) {
    return liveGoldSpotCache.value;
  }
  if (liveGoldSpotInFlight) return liveGoldSpotInFlight;

  liveGoldSpotInFlight = (async () => {
    try {
      let resolved: { price: number; provider: string; bid?: number; ask?: number; spread?: number } | null = null;
      const [sqRes, tvRes] = await Promise.allSettled([
        fetchSwissquoteXauBidAsk(),
        fetchTradingViewCfdGoldSpot(),
      ]);
      const sq = sqRes.status === 'fulfilled' ? sqRes.value : null;
      const oanda = tvRes.status === 'fulfilled' ? tvRes.value : null;

      if (sq && Number.isFinite(sq.mid) && sq.mid > 500) {
        resolved = {
          price: sq.mid,
          provider: sq.provider,
          bid: sq.bid,
          ask: sq.ask,
          spread: sq.spread,
        };
      } else if (typeof oanda === 'number' && Number.isFinite(oanda) && oanda > 500) {
        resolved = { price: oanda, provider: 'oanda' };
      }

      if (!resolved) {
        const g = await fetchJsonTimeout<{ price?: number }>('https://api.gold-api.com/price/XAU', 2000);
        if (typeof g?.price === 'number' && Number.isFinite(g.price) && g.price > 500) {
          resolved = { price: Number(g.price.toFixed(2)), provider: 'gold-api' };
        }
      }
      if (resolved) {
        recordKnownGoldSpotPrice(resolved.price);
        const ts = Date.now();
        liveGoldSpotCache = { expiresAt: ts + 150, staleUntil: ts + 15_000, value: resolved };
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
    const sq = await fetchSwissquoteMidPrice('EUR', 4, 'USD');
    if (sq) return sq;
    return fetchYahooQuotePrice('EURUSD=X', 4);
  }
  if (rawSym === 'GBPUSD') {
    const sq = await fetchSwissquoteMidPrice('GBP', 4, 'USD');
    if (sq) return sq;
  }
  if (rawSym === 'USDJPY') {
    const sq = await fetchSwissquoteMidPrice('USD', 2, 'JPY');
    if (sq) return sq;
  }
  if (rawSym === 'AUDUSD') {
    const sq = await fetchSwissquoteMidPrice('AUD', 4, 'USD');
    if (sq) return sq;
  }
  if (rawSym === 'USDCAD') {
    const sq = await fetchSwissquoteMidPrice('USD', 4, 'CAD');
    if (sq) return sq;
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
        byDay.set(dayT, {
          time: dayT,
          open: Number(open.toFixed(4)),
          high: Number(Math.max(open, price).toFixed(4)),
          low: Number(Math.min(open, price).toFixed(4)),
          close: Number(price.toFixed(4)),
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
        b.close > 0 &&
        Math.abs(b.high - b.low) <= b.close * 0.08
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
    const gap = Math.abs(curr.open - prev.close);
    if (
      curr.open !== prev.close &&
      curr.time - prev.time <= intervalSec * 2 &&
      gap <= curr.close * 0.0025
    ) {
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
  { expiresAt: number; source: string; candles: OhlcBar[]; hasMore: boolean; inceptionDate?: string; paxgBasis?: number }
>();

let lastPaxgSpotBasisCache: { offset: number; updatedAt: number } = { offset: 0, updatedAt: 0 };

export async function fetchAllTimePaginatedKlines(
  rawSym: string,
  rawIv: string,
  opts?: { before?: number; limit?: number }
): Promise<{ source: string; candles: OhlcBar[]; hasMore: boolean; inceptionDate?: string; paxgBasis?: number }> {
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
      ...(cached.paxgBasis !== undefined ? { paxgBasis: cached.paxgBasis } : {}),
    };
  }

  const storeAndReturn = (result: {
    source: string;
    candles: OhlcBar[];
    hasMore: boolean;
    inceptionDate?: string;
    paxgBasis?: number;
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
    const xauOpen = isServerXauMarketOpen();

    if (iv === '1d' || iv === '1w') {
      const [dailyArchive, tvSpotDaily, spotInfo] = await Promise.all([
        getYahooAllTimeDailyArchive('GC=F', 2),
        !before ? fetchTradingViewGoldSpotBars(iv, 320) : Promise.resolve(null),
        !before && xauOpen ? fetchLiveGoldCfdPriceWithProvider() : Promise.resolve(null),
      ]);

      if (dailyArchive.length > 0 || (tvSpotDaily && tvSpotDaily.length > 0)) {
        let seriesBars =
          dailyArchive.length > 0
            ? iv === '1w'
              ? aggregateDailyToWeekly(dailyArchive, 2)
              : dailyArchive.map((b) => ({ ...b }))
            : [];
        if (tvSpotDaily && tvSpotDaily.length > 0) {
          const tvEarliest = tvSpotDaily[0].time;
          const olderArchive = seriesBars.filter((b) => b.time < tvEarliest);
          if (olderArchive.length > 0) {
            const seamDelta = Number((tvSpotDaily[0].open - olderArchive[olderArchive.length - 1].close).toFixed(2));
            const alignedOlder =
              Math.abs(seamDelta) > 0.01 && Math.abs(seamDelta) < tvSpotDaily[0].open * 0.25
                ? shiftBarsUniformly(olderArchive, seamDelta, 2)
                : olderArchive;
            seriesBars = [...alignedOlder, ...tvSpotDaily];
          } else {
            seriesBars = tvSpotDaily.map((b) => ({ ...b }));
          }
          recordKnownGoldSpotPrice(seriesBars[seriesBars.length - 1]?.close);
        } else if (!before && seriesBars.length > 0) {
          const targetPrice = xauOpen
            ? spotInfo?.price ?? null
            : getKnownGoldSpotCloseFallback() ?? FRIDAY_REAL_CLOSE_GOLD;
          if (targetPrice !== null) {
            const last = seriesBars[seriesBars.length - 1];
            const delta = Number((targetPrice - last.close).toFixed(2));
            if (Math.abs(delta) > 0.005 && Math.abs(delta) < targetPrice * 0.15) {
              seriesBars = shiftBarsUniformly(seriesBars, delta, 2);
            }
          }
        }
        const eligible = before ? seriesBars.filter((c) => c.time < before) : seriesBars;
        const startIdx = Math.max(0, eligible.length - limit);
        return storeAndReturn({
          source:
            tvSpotDaily && tvSpotDaily.length > 0
              ? 'oanda-xauusd-spot'
              : !xauOpen
                ? 'yahoo-gcf-fri-close'
                : spotInfo
                  ? `yahoo-gcf+${spotInfo.provider}`
                  : 'yahoo-gcf-inception',
          candles: eligible.slice(startIdx),
          hasMore: startIdx > 0,
          inceptionDate: spec.inceptionLabel,
        });
      }
    }

    if (before) {
      // First try recent real OANDA:XAUUSD Spot bars when paginating within recent intraday window
      const recentWindowCutoffSec = Math.floor(Date.now() / 1000) - tfSec * 2200;
      if (before >= recentWindowCutoffSec) {
        const tvOlder = await fetchTradingViewGoldSpotBars(iv, Math.min(1200, limit), before);
        if (tvOlder && tvOlder.length >= 10) {
          return storeAndReturn({
            source: 'oanda-xauusd-spot',
            candles: tvOlder,
            hasMore: true,
            inceptionDate: spec.inceptionLabel,
          });
        }
      }

      // Try continuous PAXG/USDT Binance exchange archive (Aug 27, 2020 -> Live) calibrated to Spot Gold
      const PAXG_LAUNCH_SEC = 1598486400;
      if (before > PAXG_LAUNCH_SEC + tfSec) {
        const endMs = (before - 1) * 1000;
        const binanceHistLimit = Math.min(1000, limit);
        const binanceHistUrls = [
          `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
            goldSpec.binanceInterval
          )}&limit=${binanceHistLimit}&endTime=${endMs}`,
          `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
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
            let candles = normalizeUtcGoldBars(rawBars, goldSpec.sec, limit);
            if (candles.length > 0) {
              let shift =
                lastPaxgSpotBasisCache.updatedAt > Date.now() - 300_000
                  ? lastPaxgSpotBasisCache.offset
                  : 0;
              if (Math.abs(shift) <= 0.01) {
                const latestPaxgRows = await fetchJsonTimeout<Array<[number, string, string, string, string]>>(
                  'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=5m&limit=2',
                  3200
                );
                const latestPaxgClose =
                  Array.isArray(latestPaxgRows) && latestPaxgRows.length > 0
                    ? Number(latestPaxgRows[latestPaxgRows.length - 1][4])
                    : NaN;
                const spotTarget = xauOpen
                  ? (await fetchLiveGoldCfdPriceWithProvider())?.price ?? null
                  : getKnownGoldSpotCloseFallback() ?? FRIDAY_REAL_CLOSE_GOLD;
                if (spotTarget !== null && Number.isFinite(latestPaxgClose) && latestPaxgClose > 0) {
                  const calibrated = Number((spotTarget - latestPaxgClose).toFixed(2));
                  if (Math.abs(calibrated) > 0.01 && Math.abs(calibrated) < spotTarget * 0.25) {
                    shift = calibrated;
                    lastPaxgSpotBasisCache = { offset: shift, updatedAt: Date.now() };
                  }
                }
              }
              if (Math.abs(shift) > 0.01) {
                candles = shiftBarsUniformly(candles, shift, 2);
              }
              return storeAndReturn({
                source: 'paxg-gold-archive',
                candles,
                hasMore: true, // Pre-Aug 2020 seamlessly continues via GC=F Aug 2000 archive
                inceptionDate: spec.inceptionLabel,
                paxgBasis: shift,
              });
            }
          }
        }
      }

      const tdOlder = await fetchTwelveDataBars('XAUUSD', iv, 2, limit, before);
      if (tdOlder && tdOlder.length > 0) {
        return storeAndReturn({
          source: 'twelvedata-xauusd',
          candles: tdOlder,
          hasMore: true,
          inceptionDate: spec.inceptionLabel,
        });
      }
      const fhOlder = await fetchFinnhubForexBars('XAUUSD', iv, 2, before);
      if (fhOlder && fhOlder.length > 0) {
        return storeAndReturn({
          source: 'finnhub-oanda-xauusd',
          candles: fhOlder,
          hasMore: true,
          inceptionDate: spec.inceptionLabel,
        });
      }

      return { source: 'spot-cfd', candles: [], hasMore: false, inceptionDate: spec.inceptionLabel };
    }

    // Check TwelveData / Finnhub real XAU/USD OHLC feeds first when API keys are configured
    const tdLive = await fetchTwelveDataBars('XAUUSD', iv, 2, limit);
    if (tdLive && tdLive.length >= 10) {
      const alignedTd = tdLive.slice(-limit);
      recordKnownGoldSpotPrice(alignedTd[alignedTd.length - 1]?.close);
      return storeAndReturn({
        source: 'twelvedata-xauusd',
        candles: alignedTd,
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }
    const fhLive = await fetchFinnhubForexBars('XAUUSD', iv, 2);
    if (fhLive && fhLive.length >= 10) {
      const alignedFh = fhLive.slice(-limit);
      recordKnownGoldSpotPrice(alignedFh[alignedFh.length - 1]?.close);
      return storeAndReturn({
        source: 'finnhub-oanda-xauusd',
        candles: alignedFh,
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }

    // Primary keyless live Spot XAU/USD OHLC feed: OANDA:XAUUSD (authentic spot prices & wicks)
    const [tvSpotBars, spotInfo] = await Promise.all([
      fetchTradingViewGoldSpotBars(iv, Math.min(1200, Math.max(limit, 360))),
      xauOpen ? fetchLiveGoldCfdPriceWithProvider() : Promise.resolve(null),
    ]);

    if (tvSpotBars && tvSpotBars.length >= 15) {
      const candles = tvSpotBars.slice(-limit);
      const lastSpotBar = candles[candles.length - 1];
      if (lastSpotBar) {
        recordKnownGoldSpotPrice(lastSpotBar.close);
      }
      return storeAndReturn({
        source: xauOpen ? 'oanda-xauusd-spot' : 'oanda-xauusd-fri-close',
        candles,
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }

    // Fallback intraday chunk for XAUUSD: PAXGUSDT / Bybit XAUTUSDT / GC=F calibrated to live Spot FX quote
    const fetchLimit = Math.min(1000, Math.max(limit + 30, 380));
    const fetchPaxgLatest = async (): Promise<Array<[number, string, string, string, string, string?]> | null> => {
      const paxgUrls = [
        `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
          goldSpec.binanceInterval
        )}&limit=${fetchLimit}`,
        `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${encodeURIComponent(
          goldSpec.binanceInterval
        )}&limit=${fetchLimit}`,
      ];
      for (const u of paxgUrls) {
        const rows = await fetchJsonTimeout<Array<[number, string, string, string, string, string?]>>(u, 5200);
        if (Array.isArray(rows) && rows.length >= 10) return rows;
      }
      return null;
    };

    const paxgRes = await fetchPaxgLatest();
    const bybitRes =
      !paxgRes
        ? await fetchJsonTimeout<{
            retCode?: number;
            result?: { list?: Array<[string, string, string, string, string, string?]> };
          }>(
            `https://api.bybit.com/v5/market/kline?category=spot&symbol=XAUTUSDT&interval=${encodeURIComponent(
              goldSpec.bybitInterval
            )}&limit=${fetchLimit}`,
            4200
          )
        : null;

    const rawBars: OhlcBar[] = [];
    let usedPaxg = false;
    if (Array.isArray(paxgRes) && paxgRes.length >= 10) {
      usedPaxg = true;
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
    const rawLatestClose = candles.length > 0 ? candles[candles.length - 1].close : null;
    if (candles.length === 0) {
      const yahooFallback = await fetchYahooBars('GC=F', iv, 2);
      candles = yahooFallback.slice(-limit);
    }
    if (candles.length === 0) {
      return { source: 'spot-cfd', candles: [], hasMore: false, inceptionDate: spec.inceptionLabel };
    }

    const targetClose = xauOpen
      ? spotInfo?.price ?? null
      : getKnownGoldSpotCloseFallback() ?? FRIDAY_REAL_CLOSE_GOLD;
    if (targetClose !== null && candles.length > 0) {
      const latest = candles[candles.length - 1];
      const basis = Number((targetClose - latest.close).toFixed(2));
      if (Math.abs(basis) > 0.005 && Math.abs(basis) < targetClose * 0.25) {
        candles = shiftBarsUniformly(candles, basis, 2);
      }
    }

    const paxgBasis =
      usedPaxg && rawLatestClose !== null && candles.length > 0
        ? Number((candles[candles.length - 1].close - rawLatestClose).toFixed(2))
        : undefined;
    if (paxgBasis !== undefined) {
      lastPaxgSpotBasisCache = { offset: paxgBasis, updatedAt: Date.now() };
    }

    return storeAndReturn({
      source: !xauOpen ? 'binance-paxg-fri-close' : spotInfo ? `${spotInfo.provider}-cfd-utc` : 'paxg-spot-utc',
      candles,
      hasMore: true,
      inceptionDate: spec.inceptionLabel,
      ...(paxgBasis !== undefined ? { paxgBasis } : {}),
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

  // Real Finnhub / TwelveData intraday Forex & Silver OHLC when API keys are set
  if (!before && (TD_SYMBOL_MAP[sym] || FH_SYMBOL_MAP[sym])) {
    const tdForex = await fetchTwelveDataBars(sym, iv, spec.precision, limit);
    if (tdForex && tdForex.length >= 10) {
      return storeAndReturn({
        source: 'twelvedata-fx',
        candles: tdForex.slice(-limit),
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }
    const fhForex = await fetchFinnhubForexBars(sym, iv, spec.precision);
    if (fhForex && fhForex.length >= 10) {
      return storeAndReturn({
        source: 'finnhub-oanda-fx',
        candles: fhForex.slice(-limit),
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }
  }

  // Intraday Yahoo window (cached)
  const fullIntradayKey = `${sym}:${iv}:yahoo-intraday`;
  let cachedIntraday = paginatedKlineCache.get(fullIntradayKey);
  if (!cachedIntraday || cachedIntraday.expiresAt <= Date.now()) {
    const [rawBars, liveSpot] = await Promise.all([
      fetchYahooBars(spec.ticker, iv, spec.precision),
      fetchSpotForKlineSymbol(sym),
    ]);
    let bars = rawBars;
    if (typeof liveSpot === 'number' && bars.length > 0) {
      const latest = bars[bars.length - 1];
      const diff = Math.abs(liveSpot - latest.close);
      if (diff > 0 && diff < liveSpot * 0.05) {
        const basis = Number((liveSpot - latest.close).toFixed(spec.precision));
        bars = bars.map((b) => ({
          ...b,
          open: Number((b.open + basis).toFixed(spec.precision)),
          high: Number((b.high + basis).toFixed(spec.precision)),
          low: Number((b.low + basis).toFixed(spec.precision)),
          close: Number((b.close + basis).toFixed(spec.precision)),
        }));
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
      hasMore: Boolean(TD_SYMBOL_MAP[sym] || FH_SYMBOL_MAP[sym]),
      inceptionDate: spec.inceptionLabel,
    });
  }

  if (before && (TD_SYMBOL_MAP[sym] || FH_SYMBOL_MAP[sym])) {
    const tdOlder = await fetchTwelveDataBars(sym, iv, spec.precision, limit, before);
    if (tdOlder && tdOlder.length > 0) {
      return storeAndReturn({
        source: 'twelvedata-fx',
        candles: tdOlder,
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }
    const fhOlder = await fetchFinnhubForexBars(sym, iv, spec.precision, before);
    if (fhOlder && fhOlder.length > 0) {
      return storeAndReturn({
        source: 'finnhub-oanda-fx',
        candles: fhOlder,
        hasMore: true,
        inceptionDate: spec.inceptionLabel,
      });
    }
  }

  return { source: 'none', candles: [], hasMore: false, inceptionDate: spec.inceptionLabel };
}
