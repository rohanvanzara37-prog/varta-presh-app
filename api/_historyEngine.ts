import WebSocket from 'ws';

export interface OhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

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

export const FRIDAY_REAL_CLOSE_GOLD = 3729.28;

export interface KlineSymbolSpec {
  source: 'binance' | 'primexbt' | 'yahoo';
  ticker: string;
  primeTicker?: string;
  yahooTicker?: string;
  dailyTicker?: string;
  category: 'Metals' | 'Forex' | 'Crypto' | 'Indices' | 'Commodities' | 'US Stocks' | 'Indian Stocks';
  precision: number;
  inceptionLabel: string;
}

export const KLINE_SYMBOL_MAP: Record<string, KlineSymbolSpec> = {
  XAUUSD: { source: 'primexbt', ticker: 'XAU/USD', primeTicker: 'XAU/USD', yahooTicker: 'GC=F', category: 'Metals', precision: 2, inceptionLabel: 'Aug 2000' },
  XAGUSD: { source: 'primexbt', ticker: 'XAG/USD', primeTicker: 'XAG/USD', yahooTicker: 'SI=F', category: 'Metals', precision: 2, inceptionLabel: 'Aug 2000' },
  USOIL: { source: 'primexbt', ticker: 'CRUDE', primeTicker: 'CRUDE', yahooTicker: 'CL=F', category: 'Commodities', precision: 2, inceptionLabel: 'Aug 2000' },
  EURUSD: { source: 'primexbt', ticker: 'EUR/USD', primeTicker: 'EUR/USD', yahooTicker: 'EURUSD=X', category: 'Forex', precision: 4, inceptionLabel: 'Dec 2003' },
  GBPUSD: { source: 'primexbt', ticker: 'GBP/USD', primeTicker: 'GBP/USD', yahooTicker: 'GBPUSD=X', category: 'Forex', precision: 4, inceptionLabel: 'Dec 2003' },
  USDJPY: { source: 'primexbt', ticker: 'USD/JPY', primeTicker: 'USD/JPY', yahooTicker: 'USDJPY=X', category: 'Forex', precision: 2, inceptionLabel: 'Dec 2003' },
  AUDUSD: { source: 'primexbt', ticker: 'AUD/USD', primeTicker: 'AUD/USD', yahooTicker: 'AUDUSD=X', category: 'Forex', precision: 4, inceptionLabel: 'Dec 2003' },
  USDCAD: { source: 'primexbt', ticker: 'USD/CAD', primeTicker: 'USD/CAD', yahooTicker: 'USDCAD=X', category: 'Forex', precision: 4, inceptionLabel: 'Dec 2003' },
  US500: { source: 'primexbt', ticker: 'US500', primeTicker: 'US500', yahooTicker: '^GSPC', category: 'Indices', precision: 2, inceptionLabel: 'Dec 1927' },
  US30: { source: 'primexbt', ticker: 'US30', primeTicker: 'US30', yahooTicker: '^DJI', category: 'Indices', precision: 2, inceptionLabel: 'Jan 1985' },
  BTCUSDT: { source: 'binance', ticker: 'BTCUSDT', primeTicker: 'BTC/USD', yahooTicker: 'BTC-USD', category: 'Crypto', precision: 2, inceptionLabel: 'Aug 2017' },
  ETHUSDT: { source: 'binance', ticker: 'ETHUSDT', primeTicker: 'ETH/USD', yahooTicker: 'ETH-USD', category: 'Crypto', precision: 2, inceptionLabel: 'Aug 2017' },
  SOLUSDT: { source: 'binance', ticker: 'SOLUSDT', primeTicker: 'SOL/USD', yahooTicker: 'SOL-USD', category: 'Crypto', precision: 2, inceptionLabel: 'Aug 2020' },
  BNBUSDT: { source: 'binance', ticker: 'BNBUSDT', primeTicker: 'BNB/USD', yahooTicker: 'BNB-USD', category: 'Crypto', precision: 2, inceptionLabel: 'Nov 2017' },
  XRPUSDT: { source: 'binance', ticker: 'XRPUSDT', primeTicker: 'XRP/USD', yahooTicker: 'XRP-USD', category: 'Crypto', precision: 4, inceptionLabel: 'May 2018' },
  NAS100: { source: 'yahoo', ticker: 'NQ=F', dailyTicker: '^NDX', category: 'Indices', precision: 2, inceptionLabel: 'Feb 1985' },
  NIFTY50: { source: 'yahoo', ticker: '^NSEI', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Sep 2007' },
  BANKNIFTY: { source: 'yahoo', ticker: '^NSEBANK', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Sep 2007' },
  AAPL: { source: 'yahoo', ticker: 'AAPL', category: 'US Stocks', precision: 2, inceptionLabel: 'Dec 1980' },
  TSLA: { source: 'yahoo', ticker: 'TSLA', category: 'US Stocks', precision: 2, inceptionLabel: 'Jun 2010' },
  NVDA: { source: 'yahoo', ticker: 'NVDA', category: 'US Stocks', precision: 2, inceptionLabel: 'Jan 1999' },
  MSFT: { source: 'yahoo', ticker: 'MSFT', category: 'US Stocks', precision: 2, inceptionLabel: 'Mar 1986' },
  AMZN: { source: 'yahoo', ticker: 'AMZN', category: 'US Stocks', precision: 2, inceptionLabel: 'May 1997' },
  META: { source: 'yahoo', ticker: 'META', category: 'US Stocks', precision: 2, inceptionLabel: 'May 2012' },
  RELIANCE: { source: 'yahoo', ticker: 'RELIANCE.NS', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Jan 1996' },
  TCS: { source: 'yahoo', ticker: 'TCS.NS', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Aug 2004' },
  HDFCBANK: { source: 'yahoo', ticker: 'HDFCBANK.NS', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Jan 1996' },
  INFY: { source: 'yahoo', ticker: 'INFY.NS', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Jan 1996' },
  TATAMOTORS: { source: 'yahoo', ticker: 'TATAMOTORS.NS', category: 'Indian Stocks', precision: 2, inceptionLabel: 'Jan 1996' },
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

const PRIMEXBT_BAR_SIZE: Record<string, string> = {
  '1m': '1M',
  '5m': '5M',
  '15m': '15M',
  '30m': '30M',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
  '1w': '1W',
};

interface PrimeXbtBarsResponse {
  symbol?: string;
  barSize?: string;
  bars?: Array<{
    time?: number;
    open?: number;
    high?: number;
    low?: number;
    close?: number;
    volume?: number;
  }>;
}

const BYBIT_INTERVAL_MAP: Record<string, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
  '1w': 'W',
};

export async function fetchBinanceKlines(
  symbol: string,
  iv: string,
  precision: number,
  opts?: { beforeSec?: number; limit?: number }
): Promise<OhlcBar[]> {
  const limit = Math.min(1000, Math.max(1, opts?.limit ?? 500));
  const endQs =
    opts?.beforeSec && Number.isFinite(opts.beforeSec) && opts.beforeSec > 0
      ? `&endTime=${(Math.floor(opts.beforeSec) - 1) * 1000}`
      : '';
  const urls = [
    `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(iv)}&limit=${limit}${endQs}`,
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(iv)}&limit=${limit}${endQs}`,
  ];
  for (const url of urls) {
    const raw = await fetchJsonTimeout<Array<[number, string, string, string, string, string]>>(url, 4200);
    if (!Array.isArray(raw) || raw.length === 0) continue;
    const byTime = new Map<number, OhlcBar>();
    for (const d of raw) {
      const tSec = Math.floor(Number(d[0]) / 1000);
      const open = Number(d[1]);
      const high = Number(d[2]);
      const low = Number(d[3]);
      const close = Number(d[4]);
      const volume = Number(d[5]);
      if (![tSec, open, high, low, close].every(Number.isFinite) || close <= 0) continue;
      if (opts?.beforeSec && tSec >= opts.beforeSec) continue;
      byTime.set(tSec, {
        time: tSec,
        open: Number(open.toFixed(precision)),
        high: Number(Math.max(high, open, close).toFixed(precision)),
        low: Number(Math.min(low, open, close).toFixed(precision)),
        close: Number(close.toFixed(precision)),
        ...(Number.isFinite(volume) ? { volume } : {}),
      });
    }
    const out = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    if (out.length > 0) return out;
  }
  return [];
}

export async function fetchBybitKlines(
  symbol: string,
  iv: string,
  precision: number,
  opts?: { beforeSec?: number; limit?: number }
): Promise<OhlcBar[]> {
  const bybitIv = BYBIT_INTERVAL_MAP[iv];
  if (!bybitIv) return [];
  const limit = Math.min(1000, Math.max(1, opts?.limit ?? 500));
  const endQs =
    opts?.beforeSec && Number.isFinite(opts.beforeSec) && opts.beforeSec > 0
      ? `&end=${(Math.floor(opts.beforeSec) - 1) * 1000}`
      : '';
  const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(bybitIv)}&limit=${limit}${endQs}`;
  const res = await fetchJsonTimeout<{
    retCode?: number;
    result?: { list?: Array<[string, string, string, string, string, string, string?]> };
  }>(url, 4200);
  const rows = res?.retCode === 0 && Array.isArray(res?.result?.list) ? res.result.list : [];
  if (rows.length === 0) return [];
  const byTime = new Map<number, OhlcBar>();
  for (const r of rows) {
    const tSec = Math.floor(Number(r[0]) / 1000);
    const open = Number(r[1]);
    const high = Number(r[2]);
    const low = Number(r[3]);
    const close = Number(r[4]);
    const volume = Number(r[5]);
    if (![tSec, open, high, low, close].every(Number.isFinite) || close <= 0) continue;
    if (opts?.beforeSec && tSec >= opts.beforeSec) continue;
    byTime.set(tSec, {
      time: tSec,
      open: Number(open.toFixed(precision)),
      high: Number(Math.max(high, open, close).toFixed(precision)),
      low: Number(Math.min(low, open, close).toFixed(precision)),
      close: Number(close.toFixed(precision)),
      ...(Number.isFinite(volume) ? { volume } : {}),
    });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export async function fetchBinanceSpotPrice(symbol: string, precision: number): Promise<number | null> {
  const urls = [
    `https://api.binance.com/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(symbol)}`,
    `https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(symbol)}`,
  ];
  for (const url of urls) {
    const data = await fetchJsonTimeout<{ bidPrice?: string; askPrice?: string }>(url, 2200);
    const bid = Number(data?.bidPrice);
    const ask = Number(data?.askPrice);
    if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid) {
      return Number((((bid + ask) * 0.5)).toFixed(precision));
    }
  }
  const bybit = await fetchJsonTimeout<{
    retCode?: number;
    result?: { list?: Array<{ lastPrice?: string; bid1Price?: string; ask1Price?: string }> };
  }>(`https://api.bybit.com/v5/market/tickers?category=spot&symbol=${encodeURIComponent(symbol)}`, 2200);
  const item = bybit?.retCode === 0 ? bybit.result?.list?.[0] : undefined;
  if (item) {
    const bid = Number(item.bid1Price);
    const ask = Number(item.ask1Price);
    const last = Number(item.lastPrice);
    const px =
      Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid
        ? (bid + ask) * 0.5
        : last;
    if (Number.isFinite(px) && px > 0) return Number(px.toFixed(precision));
  }
  return null;
}

export async function fetchPrimeXbtBars(
  rawSym: string,
  rawIv: string,
  opts?: { beforeSec?: number; limit?: number }
): Promise<OhlcBar[]> {
  const sym = rawSym.trim().toUpperCase();
  const iv = rawIv.trim().toLowerCase() === '60m' ? '1h' : rawIv.trim().toLowerCase();
  const spec = KLINE_SYMBOL_MAP[sym];
  const barSize = PRIMEXBT_BAR_SIZE[iv];
  const primeSym = spec?.primeTicker ?? spec?.ticker;
  if (!spec || !primeSym || !barSize) return [];

  const desiredTotal = Math.min(2000, Math.max(1, opts?.limit ?? 500));
  let toMs =
    opts?.beforeSec && Number.isFinite(opts.beforeSec) && opts.beforeSec > 0
      ? (Math.floor(opts.beforeSec) - 1) * 1000
      : undefined;

  const byTime = new Map<number, OhlcBar>();
  const maxPages = Math.min(4, Math.ceil(desiredTotal / 500));

  for (let page = 0; page < maxPages; page += 1) {
    const remaining = desiredTotal - byTime.size;
    if (remaining <= 0) break;
    const pageLimit = Math.min(500, Math.max(1, remaining));
    const toQs = toMs !== undefined ? `&to=${toMs}` : '';
    const url = `https://api.primexbt.com/v3/trading/bars?symbol=${encodeURIComponent(
      primeSym
    )}&barSize=${encodeURIComponent(barSize)}&limit=${pageLimit}${toQs}`;

    const res = await fetchJsonTimeout<PrimeXbtBarsResponse>(url, 4500, {
      Accept: 'application/json',
    });
    const rows = Array.isArray(res?.bars) ? res.bars : [];
    if (rows.length === 0) break;

    let earliestMs = Number.MAX_SAFE_INTEGER;
    for (const row of rows) {
      const tMs = Number(row?.time);
      const open = Number(row?.open);
      const high = Number(row?.high);
      const low = Number(row?.low);
      const close = Number(row?.close);
      const volume = typeof row?.volume === 'number' && Number.isFinite(row.volume) ? row.volume : undefined;
      if (![tMs, open, high, low, close].every(Number.isFinite) || close <= 0) continue;
      if (tMs < earliestMs) earliestMs = tMs;
      const tSec = Math.floor(tMs / 1000);
      if (opts?.beforeSec && tSec >= opts.beforeSec) continue;
      byTime.set(tSec, {
        time: tSec,
        open: Number(open.toFixed(spec.precision)),
        high: Number(Math.max(high, open, close).toFixed(spec.precision)),
        low: Number(Math.min(low, open, close).toFixed(spec.precision)),
        close: Number(close.toFixed(spec.precision)),
        ...(volume !== undefined ? { volume } : {}),
      });
    }

    if (rows.length < pageLimit || earliestMs === Number.MAX_SAFE_INTEGER) break;
    toMs = earliestMs - 1;
  }

  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export async function fetchPrimeXbtQuoteWithChange(
  rawSym: string
): Promise<{ price: number; changePct24h: number; bar: OhlcBar } | null> {
  const sym = rawSym.trim().toUpperCase();
  const spec = KLINE_SYMBOL_MAP[sym];
  if (!spec || !spec.primeTicker) return null;

  const [bars1m, bars1d] = await Promise.all([
    fetchPrimeXbtBars(sym, '1m', { limit: 2 }),
    fetchPrimeXbtBars(sym, '1d', { limit: 2 }),
  ]);

  const latestBar = bars1m[bars1m.length - 1] ?? bars1d[bars1d.length - 1];
  if (!latestBar || !Number.isFinite(latestBar.close) || latestBar.close <= 0) return null;

  const prevClose =
    bars1d.length >= 2 && bars1d[bars1d.length - 2].close > 0
      ? bars1d[bars1d.length - 2].close
      : bars1d.length >= 1 && bars1d[0].open > 0
        ? bars1d[0].open
        : latestBar.open;

  const changePct24h =
    prevClose > 0 ? Number((((latestBar.close - prevClose) / prevClose) * 100).toFixed(2)) : 0;

  if (sym === 'XAUUSD') {
    recordKnownGoldSpotPrice(latestBar.close);
  }

  return {
    price: Number(latestBar.close.toFixed(spec.precision)),
    changePct24h,
    bar: latestBar,
  };
}

let liveGoldSpotCache: {
  expiresAt: number;
  staleUntil: number;
  value: { price: number; provider: string; bid?: number; ask?: number; spread?: number };
} | null = null;
let liveGoldSpotInFlight: Promise<{ price: number; provider: string; bid?: number; ask?: number; spread?: number } | null> | null = null;

const PRIMEXBT_CORE_SYMBOLS = new Set([
  'XAUUSD',
  'BTCUSDT',
  'XAGUSD',
  'USOIL',
  'EURUSD',
  'GBPUSD',
  'ETHUSDT',
  'SOLUSDT',
]);
const primeSpotCache = new Map<string, { expiresAt: number; lastOkAt: number; price: number }>();

async function fetchPrimeXbtSpotCached(sym: string, precision: number): Promise<number | null> {
  const now = Date.now();
  const cached = primeSpotCache.get(sym);
  if (cached && cached.expiresAt > now) return cached.price;
  const bars = await fetchPrimeXbtBars(sym, '1m', { limit: 2 });
  const latest = bars[bars.length - 1];
  if (latest && Number.isFinite(latest.close) && latest.close > 0) {
    const px = Number(latest.close.toFixed(precision));
    primeSpotCache.set(sym, { expiresAt: now + 350, lastOkAt: now, price: px });
    if (sym === 'XAUUSD') recordKnownGoldSpotPrice(px);
    return px;
  }
  // Hold last known PrimeXBT price for up to 15s to prevent cross-broker candle jumping on transient timeouts
  if (cached && now - cached.lastOkAt < 15_000) {
    primeSpotCache.set(sym, { expiresAt: now + 600, lastOkAt: cached.lastOkAt, price: cached.price });
    return cached.price;
  }
  return null;
}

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
      // 1. Primary authoritative PrimeXBT spot feed (exact 0.28 spread calibration)
      const primePx = await fetchPrimeXbtSpotCached('XAUUSD', 2);
      if (primePx !== null && primePx > 500) {
        const resolved = {
          price: primePx,
          provider: 'primexbt',
          bid: Number((primePx - 0.14).toFixed(2)),
          ask: Number((primePx + 0.14).toFixed(2)),
          spread: 0.28,
        };
        recordKnownGoldSpotPrice(primePx);
        const ts = Date.now();
        liveGoldSpotCache = { expiresAt: ts + 300, staleUntil: ts + 15_000, value: resolved };
        return resolved;
      }

      // 2. Fallback: Swissquote -> OANDA -> gold-api
      const sq = await fetchSwissquoteXauBidAsk();
      if (sq && Number.isFinite(sq.mid) && sq.mid > 500) {
        const resolved = {
          price: sq.mid,
          provider: 'swissquote',
          bid: sq.bid,
          ask: sq.ask,
          spread: sq.spread,
        };
        recordKnownGoldSpotPrice(sq.mid);
        const ts = Date.now();
        liveGoldSpotCache = { expiresAt: ts + 300, staleUntil: ts + 15_000, value: resolved };
        return resolved;
      }

      const tv = await fetchTradingViewCfdGoldSpot();
      if (tv && Number.isFinite(tv) && tv > 500) {
        const resolved = {
          price: tv,
          provider: 'oanda',
          bid: Number((tv - 0.14).toFixed(2)),
          ask: Number((tv + 0.14).toFixed(2)),
          spread: 0.28,
        };
        recordKnownGoldSpotPrice(tv);
        const ts = Date.now();
        liveGoldSpotCache = { expiresAt: ts + 300, staleUntil: ts + 15_000, value: resolved };
        return resolved;
      }

      const goldApi = await fetchJsonTimeout<{ price?: number }>('https://api.gold-api.com/price/XAU', 2200);
      const goldApiPx =
        typeof goldApi?.price === 'number' && Number.isFinite(goldApi.price) && goldApi.price > 500
          ? Number(goldApi.price.toFixed(2))
          : null;
      if (goldApiPx !== null) {
        const resolved = {
          price: goldApiPx,
          provider: 'gold-api',
          bid: Number((goldApiPx - 0.14).toFixed(2)),
          ask: Number((goldApiPx + 0.14).toFixed(2)),
          spread: 0.28,
        };
        recordKnownGoldSpotPrice(goldApiPx);
        const ts = Date.now();
        liveGoldSpotCache = { expiresAt: ts + 300, staleUntil: ts + 15_000, value: resolved };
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
  const sym = rawSym.trim().toUpperCase();
  const spec = KLINE_SYMBOL_MAP[sym];
  if (!spec) return null;

  // 1. Primary PrimeXBT calibration for all 8 core pairs (Metals, Oil, Forex, Crypto)
  if (PRIMEXBT_CORE_SYMBOLS.has(sym) || spec.source === 'primexbt') {
    const primePx = await fetchPrimeXbtSpotCached(sym, spec.precision);
    if (primePx !== null) return primePx;
  }

  // 2. Fallbacks when PrimeXBT is temporarily unreachable
  if (spec.source === 'binance') {
    const binPx = await fetchBinanceSpotPrice(spec.ticker, spec.precision);
    if (binPx !== null) return binPx;
  }

  if (sym === 'XAUUSD') {
    const spot = await fetchLiveGoldCfdPriceWithProvider();
    if (spot && Number.isFinite(spot.price)) return spot.price;
  }
  if (sym === 'XAGUSD') {
    const sq = await fetchSwissquoteMidPrice('XAG', spec.precision, 'USD');
    if (sq !== null) return sq;
  }
  if (sym === 'EURUSD') {
    const sq = await fetchSwissquoteMidPrice('EUR', spec.precision, 'USD');
    if (sq !== null) return sq;
  }
  if (sym === 'GBPUSD') {
    const sq = await fetchSwissquoteMidPrice('GBP', spec.precision, 'USD');
    if (sq !== null) return sq;
  }
  if (sym === 'AUDUSD') {
    const sq = await fetchSwissquoteMidPrice('AUD', spec.precision, 'USD');
    if (sq !== null) return sq;
  }
  if (sym === 'USDJPY') {
    const sq = await fetchSwissquoteMidPrice('USD', spec.precision, 'JPY');
    if (sq !== null) return sq;
  }
  if (sym === 'USDCAD') {
    const sq = await fetchSwissquoteMidPrice('USD', spec.precision, 'CAD');
    if (sq !== null) return sq;
  }

  if (spec.yahooTicker) {
    return fetchYahooQuotePrice(spec.yahooTicker, spec.precision);
  }
  if (spec.source === 'yahoo') {
    return fetchYahooQuotePrice(spec.dailyTicker ?? spec.ticker, spec.precision);
  }
  return null;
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
  const limit = Math.min(2000, Math.max(1, opts?.limit ?? 500));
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
        expiresAt: Date.now() + (before ? 300_000 : 800),
        ...result,
      });
    }
    return result;
  };

  // =========================================================================
  // 1. Primary Authoritative PrimeXBT Candles for ALL 8 Core Global Pairs
  // =========================================================================
  if (PRIMEXBT_CORE_SYMBOLS.has(sym)) {
    const primeBars = await fetchPrimeXbtBars(sym, iv, {
      beforeSec: before,
      limit,
    });
    if (primeBars.length > 0) {
      if (sym === 'XAUUSD' && !before) {
        recordKnownGoldSpotPrice(primeBars[primeBars.length - 1].close);
      }
      return storeAndReturn({
        source: 'primexbt',
        candles: primeBars,
        hasMore: primeBars.length >= Math.min(20, limit),
        inceptionDate: spec.inceptionLabel,
      });
    }
  }

  // =========================================================================
  // 2. Direct Binance Spot + Bybit Spot Fallback for 24/7 Crypto Pairs
  // =========================================================================
  if (spec.source === 'binance') {
    const binanceBars = await fetchBinanceKlines(spec.ticker, iv, spec.precision, {
      beforeSec: before,
      limit,
    });
    if (binanceBars.length > 0) {
      return storeAndReturn({
        source: 'binance',
        candles: binanceBars,
        hasMore: binanceBars.length >= Math.min(20, limit),
        inceptionDate: spec.inceptionLabel,
      });
    }
    const bybitBars = await fetchBybitKlines(spec.ticker, iv, spec.precision, {
      beforeSec: before,
      limit,
    });
    if (bybitBars.length > 0) {
      return storeAndReturn({
        source: 'bybit',
        candles: bybitBars,
        hasMore: bybitBars.length >= Math.min(20, limit),
        inceptionDate: spec.inceptionLabel,
      });
    }
  }

  // =========================================================================
  // 3. Spot Metals, Forex, Commodities & Major Indices Fallbacks
  //    PrimeXBT -> Finnhub/TwelveData (when keys set) -> TradingView OANDA -> Yahoo
  // =========================================================================
  if (spec.source === 'primexbt') {
    const primeBars = await fetchPrimeXbtBars(sym, iv, {
      beforeSec: before,
      limit,
    });
    if (primeBars.length > 0) {
      if (sym === 'XAUUSD' && !before) {
        recordKnownGoldSpotPrice(primeBars[primeBars.length - 1].close);
      }
      return storeAndReturn({
        source: 'primexbt',
        candles: primeBars,
        hasMore: primeBars.length >= Math.min(20, limit),
        inceptionDate: spec.inceptionLabel,
      });
    }

    if (TD_SYMBOL_MAP[sym] || FH_SYMBOL_MAP[sym]) {
      const tdForex = await fetchTwelveDataBars(sym, iv, spec.precision, limit, before);
      if (tdForex && tdForex.length >= 10) {
        if (sym === 'XAUUSD' && !before) recordKnownGoldSpotPrice(tdForex[tdForex.length - 1].close);
        return storeAndReturn({
          source: 'twelvedata-fx',
          candles: tdForex.slice(-limit),
          hasMore: true,
          inceptionDate: spec.inceptionLabel,
        });
      }
      const fhForex = await fetchFinnhubForexBars(sym, iv, spec.precision, before);
      if (fhForex && fhForex.length >= 10) {
        if (sym === 'XAUUSD' && !before) recordKnownGoldSpotPrice(fhForex[fhForex.length - 1].close);
        return storeAndReturn({
          source: 'finnhub-oanda-fx',
          candles: fhForex.slice(-limit),
          hasMore: true,
          inceptionDate: spec.inceptionLabel,
        });
      }
    }

    if (sym === 'XAUUSD' && iv !== '1d' && iv !== '1w') {
      const tvXau = await fetchTradingViewGoldSpotBars(iv, limit, before, 'OANDA:XAUUSD');
      if (tvXau && tvXau.length >= 20) {
        if (!before) {
          recordKnownGoldSpotPrice(tvXau[tvXau.length - 1].close);
        }
        return storeAndReturn({
          source: 'oanda-ws',
          candles: tvXau.slice(-limit),
          hasMore: true,
          inceptionDate: spec.inceptionLabel,
        });
      }
    }
  }

  // =========================================================================
  // 3. Yahoo Stocks / Additional Indices / Last-Resort Spot-Calibrated Fallback
  // =========================================================================
  const dailyTicker = spec.dailyTicker ?? spec.yahooTicker ?? spec.ticker;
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
      fetchYahooBars(spec.yahooTicker ?? spec.ticker, iv, spec.precision),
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
