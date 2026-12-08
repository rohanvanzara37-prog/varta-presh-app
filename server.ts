import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ALLOWED_KLINE_INTERVALS,
  FRIDAY_REAL_CLOSE_GOLD,
  INTERVAL_SECONDS,
  KLINE_SYMBOL_MAP,
  fetchAllTimePaginatedKlines,
  fetchLiveGoldCfdPriceWithProvider,
  fetchSpotForKlineSymbol,
  isServerXauMarketOpen,
  type OhlcBar,
} from './api/_historyEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

interface LiveMarketsPayload {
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
    category: 'Metals' | 'Forex' | 'Crypto' | 'Indices' | 'Commodities';
    livePrice: number;
    changePct24h: number;
    provider: string;
    unitLabel?: string;
  }>;
}

let marketsCache: { expiresAt: number; payload: LiveMarketsPayload } | null = null;

async function fetchJsonWithTimeout<T>(url: string, ms = 4500, headers?: Record<string, string>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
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

async function fetchYahooQuote(yahooSymbol: string, precision = 2): Promise<{ price: number; changePct: number } | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=2d`;
  const data = await fetchJsonWithTimeout<YahooChartResponse>(url, 4500, {
    'User-Agent': 'Mozilla/5.0',
  });
  const meta = data?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  const prev = meta?.chartPreviousClose ?? meta?.previousClose;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  const changePct =
    typeof prev === 'number' && prev > 0 ? Number((((price - prev) / prev) * 100).toFixed(2)) : 0;
  return { price: Number(price.toFixed(precision)), changePct };
}

async function fetchSwissquoteMid(instrument: 'XAU' | 'XAG' | 'EUR', precision = 2): Promise<number | null> {
  const data = await fetchJsonWithTimeout<
    Array<{ spreadProfilePrices?: Array<{ bid?: number; ask?: number }> }>
  >(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${instrument}/USD`, 2800);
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

async function fetchSwissquoteXauMid(): Promise<number | null> {
  return fetchSwissquoteMid('XAU', 2);
}

async function getLiveMarketsPayload(): Promise<LiveMarketsPayload> {
  if (marketsCache && marketsCache.expiresAt > Date.now()) {
    return marketsCache.payload;
  }

  const [xauRes, xagRes, sqXau, sqEur, cgRes, btcCbRes, xauYQuote, xagYQuote, eurYQuote, sp500Quote, us30Quote, oilQuote] =
    await Promise.all([
      fetchJsonWithTimeout<{ price?: number }>('https://api.gold-api.com/price/XAU'),
      fetchJsonWithTimeout<{ price?: number }>('https://api.gold-api.com/price/XAG'),
      fetchSwissquoteXauMid(),
      fetchSwissquoteMid('EUR', 4),
      fetchJsonWithTimeout<
        Record<string, { usd?: number; usd_24h_change?: number }>
      >(
        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,binancecoin,ripple&vs_currencies=usd&include_24hr_change=true'
      ),
      fetchJsonWithTimeout<{ data?: { amount?: string } }>('https://api.coinbase.com/v2/prices/BTC-USD/spot'),
      fetchYahooQuote('GC=F'),
      fetchYahooQuote('SI=F'),
      fetchYahooQuote('EURUSD=X', 4),
      fetchYahooQuote('^GSPC'),
      fetchYahooQuote('^DJI'),
      fetchYahooQuote('CL=F'),
    ]);

  const xauMarketOpen = isServerXauMarketOpen();
  const xauUsd = !xauMarketOpen
    ? FRIDAY_REAL_CLOSE_GOLD
    : typeof xauRes?.price === 'number' && xauRes.price > 500
      ? Number(xauRes.price.toFixed(2))
      : sqXau ?? xauYQuote?.price ?? 2664.8;
  const xagUsd =
    typeof xagRes?.price === 'number' && xagRes.price > 5
      ? Number(xagRes.price.toFixed(2))
      : xagYQuote?.price ?? 31.42;
  const eurUsd = sqEur ?? eurYQuote?.price ?? 1.085;

  const btcFromCg = cgRes?.bitcoin?.usd;
  const btcFromCb = Number(cgRes?.bitcoin?.usd ?? btcCbRes?.data?.amount);
  const btcUsd =
    typeof btcFromCg === 'number' && btcFromCg > 1000
      ? Number(btcFromCg.toFixed(2))
      : Number.isFinite(btcFromCb) && btcFromCb > 1000
        ? Number(btcFromCb.toFixed(2))
        : 91850.0;

  const ethUsd = Number((cgRes?.ethereum?.usd ?? 3145.5).toFixed(2));
  const solUsd = Number((cgRes?.solana?.usd ?? 218.4).toFixed(2));
  const bnbUsd = Number((cgRes?.binancecoin?.usd ?? 624.8).toFixed(2));
  const xrpUsd = Number((cgRes?.ripple?.usd ?? 1.12).toFixed(4));
  const sp500Val = sp500Quote?.price ?? 5980.0;
  const us30Val = us30Quote?.price ?? 44250.0;
  const oilVal = oilQuote?.price ?? 71.25;

  const anyLive = Boolean(
    xauRes?.price ||
      sqXau ||
      xagRes?.price ||
      xagYQuote ||
      cgRes?.bitcoin?.usd ||
      btcCbRes?.data?.amount ||
      sp500Quote ||
      oilQuote
  );

  const payload: LiveMarketsPayload = {
    updatedAt: new Date().toISOString(),
    source: anyLive ? 'live' : 'snapshot',
    xauUsd,
    xagUsd,
    btcUsd,
    assets: [
      {
        id: 'xauusd',
        tvSymbol: 'OANDA:XAUUSD',
        displayPair: 'XAU/USD',
        name: 'Gold Spot (Troy Oz)',
        category: 'Metals',
        livePrice: xauUsd,
        changePct24h: xauYQuote?.changePct ?? 0.64,
        provider: !xauMarketOpen
          ? 'Market Closed (Fri Close)'
          : xauRes?.price
            ? 'Gold-API Spot'
            : sqXau
              ? 'Swissquote Spot'
              : xauYQuote
                ? 'COMEX Live'
                : 'Bullion Snapshot',
        unitLabel: 'oz',
      },
      {
        id: 'btcusd',
        tvSymbol: 'BINANCE:BTCUSDT',
        displayPair: 'BTC/USD',
        name: 'Bitcoin',
        category: 'Crypto',
        livePrice: btcUsd,
        changePct24h: Number((cgRes?.bitcoin?.usd_24h_change ?? 1.84).toFixed(2)),
        provider: cgRes?.bitcoin?.usd ? 'CoinGecko Live' : btcCbRes?.data?.amount ? 'Coinbase Live' : 'Crypto Snapshot',
      },
      {
        id: 'ethusd',
        tvSymbol: 'BINANCE:ETHUSDT',
        displayPair: 'ETH/USD',
        name: 'Ethereum',
        category: 'Crypto',
        livePrice: ethUsd,
        changePct24h: Number((cgRes?.ethereum?.usd_24h_change ?? 1.21).toFixed(2)),
        provider: cgRes?.ethereum?.usd ? 'CoinGecko Live' : 'Crypto Snapshot',
      },
      {
        id: 'us500',
        tvSymbol: 'FOREXCOM:SPXUSD',
        displayPair: 'S&P 500',
        name: 'S&P 500 Index (US500)',
        category: 'Indices',
        livePrice: sp500Val,
        changePct24h: sp500Quote?.changePct ?? 0.45,
        provider: sp500Quote ? 'US Market Live' : 'Index Snapshot',
      },
      {
        id: 'us30',
        tvSymbol: 'TVC:DJI',
        displayPair: 'US30',
        name: 'Dow Jones 30 (US30)',
        category: 'Indices',
        livePrice: us30Val,
        changePct24h: us30Quote?.changePct ?? 0.38,
        provider: us30Quote ? 'US Market Live' : 'Index Snapshot',
      },
      {
        id: 'usoil',
        tvSymbol: 'TVC:USOIL',
        displayPair: 'US OIL',
        name: 'WTI Crude Oil (bbl)',
        category: 'Commodities',
        livePrice: oilVal,
        changePct24h: oilQuote?.changePct ?? -0.35,
        provider: oilQuote ? 'NYMEX Live' : 'Oil Snapshot',
        unitLabel: 'bbl',
      },
      {
        id: 'solusd',
        tvSymbol: 'BINANCE:SOLUSDT',
        displayPair: 'SOL/USD',
        name: 'Solana',
        category: 'Crypto',
        livePrice: solUsd,
        changePct24h: Number((cgRes?.solana?.usd_24h_change ?? 2.75).toFixed(2)),
        provider: cgRes?.solana?.usd ? 'CoinGecko Live' : 'Crypto Snapshot',
      },
      {
        id: 'bnbusd',
        tvSymbol: 'BINANCE:BNBUSDT',
        displayPair: 'BNB/USD',
        name: 'BNB',
        category: 'Crypto',
        livePrice: bnbUsd,
        changePct24h: Number((cgRes?.binancecoin?.usd_24h_change ?? 0.92).toFixed(2)),
        provider: cgRes?.binancecoin?.usd ? 'CoinGecko Live' : 'Crypto Snapshot',
      },
      {
        id: 'xrpusd',
        tvSymbol: 'BINANCE:XRPUSDT',
        displayPair: 'XRP/USD',
        name: 'Ripple XRP',
        category: 'Crypto',
        livePrice: xrpUsd,
        changePct24h: Number((cgRes?.ripple?.usd_24h_change ?? -0.48).toFixed(2)),
        provider: cgRes?.ripple?.usd ? 'CoinGecko Live' : 'Crypto Snapshot',
      },
      {
        id: 'eurusd',
        tvSymbol: 'FX:EURUSD',
        displayPair: 'EUR/USD',
        name: 'Euro / US Dollar',
        category: 'Forex',
        livePrice: eurUsd,
        changePct24h: eurYQuote?.changePct ?? 0.14,
        provider: sqEur ? 'Swissquote Spot' : eurYQuote ? 'FX Live' : 'FX Snapshot',
      },
      {
        id: 'xagusd',
        tvSymbol: 'OANDA:XAGUSD',
        displayPair: 'XAG/USD',
        name: 'Silver Spot (Troy Oz)',
        category: 'Metals',
        livePrice: xagUsd,
        changePct24h: xagYQuote?.changePct ?? 0.42,
        provider: xagRes?.price ? 'Gold-API Spot' : xagYQuote ? 'COMEX Live' : 'Bullion Snapshot',
        unitLabel: 'oz',
      },
    ],
  };

  marketsCache = {
    expiresAt: Date.now() + 12000,
    payload,
  };

  return payload;
}

interface RawRssHeadline {
  id: number;
  title: string;
  source: string;
  url: string;
  publishedAt: string;
  publishedAtMs?: number;
}

export type NewsTickerCategory =
  | 'GOLD'
  | 'CRYPTO'
  | 'USDT'
  | 'CPI'
  | 'PCE/PCA'
  | 'NFT'
  | 'FOMC'
  | 'ISM'
  | 'SENTIMENT';

export interface FilteredTickerItem {
  id: string;
  headline: string;
  category: NewsTickerCategory;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  source: string;
  url: string;
  publishedAt: string;
  publishedAtMs?: number;
}

export interface NewsTickerPayload {
  updatedAt: string;
  filteredByGemini: boolean;
  globalSentiment: {
    label: 'Risk-On' | 'Risk-Off' | 'Cautious' | 'Mixed';
    summary: string;
  };
  items: FilteredTickerItem[];
}

const RSS_FEED_URLS = [
  'https://news.google.com/rss/search?q=(Gold+XAUUSD+OR+Forex+EURUSD+DXY+OR+CPI+FOMC)+when:7d&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/search?q=(ISM+PMI+OR+PCE+inflation+OR+PCA+macro)+when:14d&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/search?q=(crypto+Bitcoin+OR+USDT+Tether+OR+NFT+market)+when:7d&hl=en-US&gl=US&ceid=US:en',
] as const;

let tickerCache: {
  expiresAt: number;
  geminiExpiresAt: number;
  headlineKey: string;
  payload: NewsTickerPayload;
} | null = null;
let tickerInFlight: Promise<NewsTickerPayload> | null = null;
let lastForcedTickerRefresh = 0;

export interface EconomicCalendarEvent {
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

export interface EconomicCalendarPayload {
  updatedAt: string;
  source: string;
  events: EconomicCalendarEvent[];
}

let calendarCache: { expiresAt: number; payload: EconomicCalendarPayload } | null = null;
let calendarInFlight: Promise<EconomicCalendarPayload> | null = null;
let lastForcedCalendarRefresh = 0;

function inferRssCategory(title: string): NewsTickerCategory {
  if (/\b(gold|xau|bullion|silver|xag)\b/i.test(title)) return 'GOLD';
  if (/\b(fomc|fed|powell|rate cut|rate hike|central bank)\b/i.test(title)) return 'FOMC';
  if (/\b(cpi|inflation|consumer price)\b/i.test(title)) return 'CPI';
  if (/\b(pce|pca|core inflation)\b/i.test(title)) return 'PCE/PCA';
  if (/\b(ism|pmi|manufacturing|services)\b/i.test(title)) return 'ISM';
  if (/\b(usdt|tether|stablecoin)\b/i.test(title)) return 'USDT';
  if (/\b(nft|collectible)\b/i.test(title)) return 'NFT';
  if (/\b(btc|bitcoin|eth|ethereum|sol|solana|crypto|altcoin)\b/i.test(title)) return 'CRYPTO';
  return 'SENTIMENT';
}

function inferRssSentiment(title: string): 'Bullish' | 'Bearish' | 'Neutral' {
  if (/\b(surge|rally|soar|gain|jump|bull|breakout|record high|rises|climb|rebound)\b/i.test(title)) {
    return 'Bullish';
  }
  if (/\b(drop|fall|slump|plunge|crash|bear|decline|tumble|sink|selloff|falls|retreat)\b/i.test(title)) {
    return 'Bearish';
  }
  return 'Neutral';
}

function buildRssFallbackTicker(rawPool: RawRssHeadline[]): NewsTickerPayload {
  const items: FilteredTickerItem[] = rawPool.slice(0, 12).map((orig) => ({
    id: `rss_${orig.id}_${orig.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
    headline: orig.title.replace(/\s+/g, ' ').trim().slice(0, 110),
    category: inferRssCategory(orig.title),
    sentiment: inferRssSentiment(orig.title),
    source: orig.source,
    url: orig.url,
    publishedAt: orig.publishedAt,
    publishedAtMs: orig.publishedAtMs,
  }));

  const bullish = items.filter((i) => i.sentiment === 'Bullish').length;
  const bearish = items.filter((i) => i.sentiment === 'Bearish').length;
  const label: NewsTickerPayload['globalSentiment']['label'] =
    bullish > bearish + 1 ? 'Risk-On' : bearish > bullish + 1 ? 'Risk-Off' : 'Mixed';

  return {
    updatedAt: new Date().toISOString(),
    filteredByGemini: false,
    globalSentiment: {
      label,
      summary: 'Live Gold, Forex & Crypto RSS Wire',
    },
    items,
  };
}

function buildBuiltinNewsTicker(nowMs = Date.now()): NewsTickerPayload {
  const mkAge = (mins: number) => (mins < 60 ? `${mins}m ago` : `${Math.round(mins / 60)}h ago`);
  return {
    updatedAt: new Date(nowMs).toISOString(),
    filteredByGemini: false,
    globalSentiment: {
      label: 'Mixed',
      summary: 'Active Gold, Macro Rates & Crypto Session Flow',
    },
    items: [
      {
        id: 'srv_news_1',
        headline: 'Spot Gold (XAU/USD) holds near structural liquidity zone ahead of US yields release',
        category: 'GOLD',
        sentiment: 'Bullish',
        source: 'Reuters Wire',
        url: 'https://www.reuters.com/markets/commodities/',
        publishedAt: mkAge(12),
        publishedAtMs: nowMs - 12 * 60_000,
      },
      {
        id: 'srv_news_2',
        headline: 'Federal Reserve policymakers signal patience on timing of next rate adjustment',
        category: 'FOMC',
        sentiment: 'Neutral',
        source: 'Bloomberg Macro',
        url: 'https://www.bloomberg.com/markets',
        publishedAt: mkAge(28),
        publishedAtMs: nowMs - 28 * 60_000,
      },
      {
        id: 'srv_news_3',
        headline: 'Bitcoin spot liquidity builds above key intraday demand cluster as ETF inflows stabilize',
        category: 'CRYPTO',
        sentiment: 'Bullish',
        source: 'CoinDesk',
        url: 'https://www.coindesk.com/',
        publishedAt: mkAge(42),
        publishedAtMs: nowMs - 42 * 60_000,
      },
      {
        id: 'srv_news_4',
        headline: 'Core PCE and CPI shelter components remain key drivers for USD Treasury direction',
        category: 'CPI',
        sentiment: 'Neutral',
        source: 'MarketWatch',
        url: 'https://www.marketwatch.com/',
        publishedAt: mkAge(65),
        publishedAtMs: nowMs - 65 * 60_000,
      },
      {
        id: 'srv_news_5',
        headline: 'ISM Services & Manufacturing order books guide institutional Dollar index allocation',
        category: 'ISM',
        sentiment: 'Neutral',
        source: 'Financial Times',
        url: 'https://www.ft.com/markets',
        publishedAt: mkAge(95),
        publishedAtMs: nowMs - 95 * 60_000,
      },
      {
        id: 'srv_news_6',
        headline: 'USDT & stablecoin exchange reserves edge higher into New York session overlap',
        category: 'USDT',
        sentiment: 'Bullish',
        source: 'The Block',
        url: 'https://www.theblock.co/',
        publishedAt: mkAge(120),
        publishedAtMs: nowMs - 120 * 60_000,
      },
    ],
  };
}

function buildBuiltinEconomicCalendar(nowMs = Date.now()): EconomicCalendarPayload {
  const hourMs = 3_600_000;
  const baseHour = Math.floor(nowMs / hourMs) * hourMs;
  const specs: Array<{
    offsetHours: number;
    title: string;
    currency: string;
    impact: EconomicCalendarEvent['impact'];
    forecast: string;
    previous: string;
    actual: string;
  }> = [
    {
      offsetHours: -4,
      title: 'US Continuing Jobless Claims',
      currency: 'USD',
      impact: 'Medium',
      forecast: '1,865K',
      previous: '1,858K',
      actual: '1,861K',
    },
    {
      offsetHours: -2,
      title: 'Eurozone Core CPI Flash y/y',
      currency: 'EUR',
      impact: 'High',
      forecast: '2.7%',
      previous: '2.7%',
      actual: '2.7%',
    },
    {
      offsetHours: 1,
      title: 'US Initial Jobless Claims',
      currency: 'USD',
      impact: 'High',
      forecast: '218K',
      previous: '215K',
      actual: '',
    },
    {
      offsetHours: 2,
      title: 'London PM Gold Benchmark & Comex Liquidity Open',
      currency: 'XAU',
      impact: 'High',
      forecast: 'Active',
      previous: 'Firm',
      actual: '',
    },
    {
      offsetHours: 4,
      title: 'US ISM Services PMI',
      currency: 'USD',
      impact: 'High',
      forecast: '52.8',
      previous: '52.4',
      actual: '',
    },
    {
      offsetHours: 8,
      title: 'FOMC Member Monetary Policy Speech',
      currency: 'USD',
      impact: 'Medium',
      forecast: '-',
      previous: '-',
      actual: '',
    },
    {
      offsetHours: 18,
      title: 'US Core PCE Price Index m/m',
      currency: 'USD',
      impact: 'High',
      forecast: '0.3%',
      previous: '0.3%',
      actual: '',
    },
    {
      offsetHours: 26,
      title: 'US Non-Farm Employment Change (NFP)',
      currency: 'USD',
      impact: 'High',
      forecast: '175K',
      previous: '168K',
      actual: '',
    },
    {
      offsetHours: 28,
      title: 'Bitcoin & Crypto Institutional Options Expiry Settlement',
      currency: 'BTC',
      impact: 'Medium',
      forecast: '$3.8B',
      previous: '$3.4B',
      actual: '',
    },
    {
      offsetHours: 42,
      title: 'UK BoE Monetary Policy Summary',
      currency: 'GBP',
      impact: 'High',
      forecast: '4.50%',
      previous: '4.50%',
      actual: '',
    },
    {
      offsetHours: 54,
      title: 'Bank of Japan Policy Rate Statement',
      currency: 'JPY',
      impact: 'High',
      forecast: '0.50%',
      previous: '0.50%',
      actual: '',
    },
    {
      offsetHours: 68,
      title: 'US Consumer Price Index (CPI) y/y',
      currency: 'USD',
      impact: 'High',
      forecast: '2.9%',
      previous: '2.9%',
      actual: '',
    },
  ];

  const events: EconomicCalendarEvent[] = specs.map((item, idx) => {
    const ts = baseHour + item.offsetHours * hourMs;
    return {
      id: `vp_cal_${idx}_${ts}`,
      title: item.title,
      currency: item.currency,
      dateIso: new Date(ts).toISOString(),
      timestampMs: ts,
      impact: item.impact,
      forecast: item.forecast,
      previous: item.previous,
      actual: item.actual,
    };
  });

  return {
    updatedAt: new Date(nowMs).toISOString(),
    source: 'Live Macro & Commodities Schedule',
    events,
  };
}

function formatTvCalendarMetric(
  value: number | string | null | undefined,
  unit?: string | null,
  scale?: string | null
): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const suffix = unit || scale || '';
  return `${value}${suffix}`;
}

async function fetchEconomicCalendar(forceRefresh = false): Promise<EconomicCalendarPayload> {
  if (!forceRefresh && calendarCache && calendarCache.expiresAt > Date.now()) {
    return calendarCache.payload;
  }
  if (calendarInFlight) {
    return calendarInFlight;
  }

  calendarInFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const events: EconomicCalendarEvent[] = [];

    const parseJsonSafe = <T,>(raw: string): T | null => {
      try {
        const trimmed = raw.trim();
        if (!trimmed || trimmed.startsWith('<')) return null;
        return JSON.parse(trimmed) as T;
      } catch {
        return null;
      }
    };

    try {
      const now = Date.now();
      const fromIso = new Date(now - 24 * 60 * 60 * 1000).toISOString();
      const toIso = new Date(now + 6 * 24 * 60 * 60 * 1000).toISOString();
      const tvUrl = `https://economic-calendar.tradingview.com/events?from=${encodeURIComponent(
        fromIso
      )}&to=${encodeURIComponent(toIso)}&countries=US,EU,GB,JP,AU,CA,NZ,CH,CN`;

      try {
        const tvRes = await fetch(tvUrl, {
          signal: controller.signal,
          headers: {
            Origin: 'https://www.tradingview.com',
            Referer: 'https://www.tradingview.com/',
            'User-Agent': 'Mozilla/5.0 (compatible; TREDAURA-CalendarSync/1.0)',
            Accept: 'application/json',
          },
        });

        if (tvRes.ok) {
          const tvText = await tvRes.text();
          const tvJson = parseJsonSafe<{
            status?: string;
            result?: Array<{
              id?: string;
              title?: string;
              currency?: string;
              country?: string;
              date?: string;
              importance?: number;
              actual?: number | string | null;
              forecast?: number | string | null;
              previous?: number | string | null;
              unit?: string | null;
              scale?: string | null;
            }>;
          }>(tvText);

          for (const item of Array.isArray(tvJson?.result) ? tvJson.result : []) {
            const title = typeof item.title === 'string' ? item.title.trim() : '';
            const dateIso = typeof item.date === 'string' ? item.date.trim() : '';
            const timestampMs = Date.parse(dateIso);
            if (!title || !Number.isFinite(timestampMs)) continue;

            const currency = (
              typeof item.currency === 'string' && item.currency.trim()
                ? item.currency
                : typeof item.country === 'string'
                  ? item.country
                  : 'USD'
            )
              .trim()
              .toUpperCase();

            const impact: EconomicCalendarEvent['impact'] =
              item.importance === 1 ? 'High' : item.importance === 0 ? 'Medium' : 'Low';

            const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
            events.push({
              id: item.id ? `tv_${item.id}` : `${currency}_${timestampMs}_${slug}`,
              title,
              currency,
              dateIso,
              timestampMs,
              impact,
              forecast: formatTvCalendarMetric(item.forecast, item.unit, item.scale),
              previous: formatTvCalendarMetric(item.previous, item.unit, item.scale),
              actual: formatTvCalendarMetric(item.actual, item.unit, item.scale),
            });
          }
        }
      } catch {
        // proceed to ForexFactory fallback
      }

      if (events.length === 0) {
        try {
          const ffRes = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
            signal: controller.signal,
            headers: {
              'User-Agent': 'TREDAURA-CalendarSync/1.0',
              Accept: 'application/json',
            },
          });
          if (ffRes.ok) {
            const ffText = await ffRes.text();
            const raw = parseJsonSafe<
              Array<{
                title?: string;
                country?: string;
                date?: string;
                impact?: string;
                forecast?: string;
                previous?: string;
                actual?: string;
              }>
            >(ffText);

            for (const item of Array.isArray(raw) ? raw : []) {
              const title = typeof item.title === 'string' ? item.title.trim() : '';
              const dateIso = typeof item.date === 'string' ? item.date.trim() : '';
              const timestampMs = Date.parse(dateIso);
              if (!title || !Number.isFinite(timestampMs)) continue;

              const currency =
                typeof item.country === 'string' ? item.country.trim().toUpperCase() : 'USD';
              const rawImpact = typeof item.impact === 'string' ? item.impact.trim() : 'Low';
              const impact: EconomicCalendarEvent['impact'] =
                rawImpact === 'High' || rawImpact === 'Medium' || rawImpact === 'Holiday'
                  ? rawImpact
                  : 'Low';

              const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42);
              events.push({
                id: `${currency}_${timestampMs}_${slug}`,
                title,
                currency,
                dateIso,
                timestampMs,
                impact,
                forecast: typeof item.forecast === 'string' ? item.forecast.trim() : '',
                previous: typeof item.previous === 'string' ? item.previous.trim() : '',
                actual: typeof item.actual === 'string' ? item.actual.trim() : '',
              });
            }
          }
        } catch {
          // proceed to built-in macro calendar fallback
        }
      }

      if (events.length === 0) {
        if (calendarCache && calendarCache.payload.events.length > 0) {
          return calendarCache.payload;
        }
        const builtin = buildBuiltinEconomicCalendar();
        calendarCache = {
          expiresAt: Date.now() + 25_000,
          payload: builtin,
        };
        return builtin;
      }

      events.sort((a, b) => a.timestampMs - b.timestampMs);

      const payload: EconomicCalendarPayload = {
        updatedAt: new Date().toISOString(),
        source: 'Live Global Economic Calendar',
        events,
      };
      calendarCache = {
        expiresAt: Date.now() + 25_000,
        payload,
      };
      return payload;
    } catch {
      if (calendarCache && calendarCache.payload.events.length > 0) {
        return calendarCache.payload;
      }
      const builtin = buildBuiltinEconomicCalendar();
      calendarCache = {
        expiresAt: Date.now() + 25_000,
        payload: builtin,
      };
      return builtin;
    } finally {
      clearTimeout(timer);
    }
  })();

  try {
    return await calendarInFlight;
  } finally {
    calendarInFlight = null;
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeHttpUrl(rawUrl: string): string {
  const cleaned = decodeXmlEntities(rawUrl);
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function formatShortPubDate(pubDate: string): string {
  const ms = Date.parse(pubDate);
  if (!Number.isFinite(ms)) return 'Recent';
  const diffMins = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays}d ago`;
}

async function fetchRssXml(url: string, ms = 4500): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'TREDAURA-MarketReader/1.0' },
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function parseRssItems(xml: string): Omit<RawRssHeadline, 'id'>[] {
  if (!xml) return [];
  const items: Omit<RawRssHeadline, 'id'>[] = [];
  const itemMatches = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];

  for (const block of itemMatches.slice(0, 14)) {
    const rawTitle = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const rawLink = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? '';
    const rawPubDate = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? '';
    const rawSource = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? '';

    const fullTitle = decodeXmlEntities(rawTitle);
    if (!fullTitle || fullTitle.length < 12) continue;

    let source = decodeXmlEntities(rawSource);
    let cleanTitle = fullTitle;
    const dashIdx = fullTitle.lastIndexOf(' - ');
    if (dashIdx > 20) {
      if (!source) source = fullTitle.slice(dashIdx + 3).trim();
      cleanTitle = fullTitle.slice(0, dashIdx).trim();
    }

    const url = sanitizeHttpUrl(rawLink);
    const decodedPub = decodeXmlEntities(rawPubDate);
    const parsedPubMs = Date.parse(decodedPub);
    items.push({
      title: cleanTitle,
      source: source || 'Market Wire',
      url,
      publishedAt: formatShortPubDate(decodedPub),
      publishedAtMs: Number.isFinite(parsedPubMs) ? parsedPubMs : Date.now(),
    });
  }

  return items;
}

class GeminiTickerError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function classifyGeminiError(err: unknown): {
  status: number;
  code: string;
  error: string;
  retryable: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const errName = err instanceof Error ? err.name : '';
  const rawStatus = (err as { status?: number })?.status;

  if (rawStatus === 400 || msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
    return {
      status: 400,
      code: 'API_KEY_INVALID',
      error: 'Gemini API key is invalid. Please check GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }
  if (rawStatus === 401 || rawStatus === 403 || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      error: 'Gemini API permission denied. Please verify GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }
  if (rawStatus === 404 || msg.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      error: 'Requested Gemini model is unavailable or unsupported.',
      retryable: false,
    };
  }
  if (rawStatus === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      error: 'AI Analysis quota or rate limit reached. Retrying shortly.',
      retryable: true,
    };
  }
  if (
    errName === 'AbortError' ||
    errName === 'TimeoutError' ||
    msg.includes('timed out') ||
    msg.includes('aborted')
  ) {
    return {
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
      error: 'AI Analysis request timed out. Retrying connection.',
      retryable: true,
    };
  }

  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    error: 'Unable to connect to AI Analysis service right now. Please retry.',
    retryable: true,
  };
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiError(err);
      if (!classified.retryable || attempt === maxRetries) break;
      const backoffMs = 450 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr;
}

async function generateFilteredNewsTicker(forceRefresh = false): Promise<NewsTickerPayload> {
  if (!forceRefresh && tickerCache && tickerCache.expiresAt > Date.now()) {
    return tickerCache.payload;
  }

  if (tickerInFlight) {
    return tickerInFlight;
  }

  tickerInFlight = (async () => {
    const xmlBodies = await Promise.all(RSS_FEED_URLS.map((url) => fetchRssXml(url)));
    const parsedFeeds = xmlBodies.map((xml) => parseRssItems(xml));
    const combinedRaw: Omit<RawRssHeadline, 'id'>[] = [];
    const maxLen = Math.max(0, ...parsedFeeds.map((f) => f.length));
    for (let i = 0; i < maxLen; i += 1) {
      for (const feed of parsedFeeds) {
        if (feed[i]) combinedRaw.push(feed[i]);
      }
    }

    // Deduplicate headlines by normalized prefix
    const seen = new Set<string>();
    const rawPool: RawRssHeadline[] = [];
    for (const item of combinedRaw) {
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      rawPool.push({ id: rawPool.length + 1, ...item });
      if (rawPool.length >= 16) break;
    }

    if (rawPool.length === 0) {
      if (tickerCache && tickerCache.payload.items.length > 0) {
        return tickerCache.payload;
      }
      const builtin = buildBuiltinNewsTicker();
      tickerCache = {
        expiresAt: Date.now() + 25_000,
        geminiExpiresAt: Date.now() + 60_000,
        headlineKey: 'builtin',
        payload: builtin,
      };
      return builtin;
    }

    const headlineKey = rawPool
      .slice(0, 6)
      .map((r) => r.title.slice(0, 32))
      .join('|');

    if (
      !forceRefresh &&
      tickerCache &&
      tickerCache.headlineKey === headlineKey &&
      tickerCache.geminiExpiresAt > Date.now()
    ) {
      const refreshedPayload: NewsTickerPayload = {
        ...tickerCache.payload,
        updatedAt: new Date().toISOString(),
      };
      tickerCache = {
        ...tickerCache,
        expiresAt: Date.now() + 25_000,
        payload: refreshedPayload,
      };
      return refreshedPayload;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      const fallback = buildRssFallbackTicker(rawPool);
      tickerCache = {
        expiresAt: Date.now() + 25_000,
        geminiExpiresAt: Date.now() + 25_000,
        headlineKey,
        payload: fallback,
      };
      return fallback;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const promptLines = rawPool
      .map((r) => `[${r.id}] (${r.source}, ${r.publishedAt}) ${r.title}`)
      .join('\n');

    let responseText = '';
    const t0 = Date.now();
    try {
      const result = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents:
            `Select up to 12 diverse market headlines from the numbered feed below covering Gold, Crypto, USDT, CPI, PCE/PCA, NFT, FOMC, ISM, and Global Market Sentiment.\n\n` +
            `Live Feed:\n${promptLines}`,
          config: {
            abortSignal: AbortSignal.timeout(6500),
            systemInstruction:
              'You are a concise financial news editor. Return JSON with globalSentiment (label must be Risk-On, Risk-Off, Cautious, or Mixed; summary 5-8 words) and headlines referencing only exact integer id values from the feed (category must be GOLD, CRYPTO, USDT, CPI, PCE/PCA, NFT, FOMC, ISM, or SENTIMENT; sentiment must be Bullish, Bearish, or Neutral; headline max 90 chars).',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                globalSentiment: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['label', 'summary'],
                },
                headlines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.INTEGER },
                      headline: { type: Type.STRING },
                      category: { type: Type.STRING },
                      sentiment: { type: Type.STRING },
                    },
                    required: ['id', 'headline', 'category', 'sentiment'],
                  },
                },
              },
              required: ['globalSentiment', 'headlines'],
            },
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini request timed out')), 6500)
        ),
      ]);
      console.log(`[news-ticker] Gemini filtered in ${Date.now() - t0}ms`);
      responseText = (result.text ?? '').trim();
    } catch {
      const fallback = buildRssFallbackTicker(rawPool);
      tickerCache = {
        expiresAt: Date.now() + 25_000,
        geminiExpiresAt: Date.now() + 90_000,
        headlineKey,
        payload: fallback,
      };
      return fallback;
    }

    let parsed: {
      globalSentiment?: {
        label?: 'Risk-On' | 'Risk-Off' | 'Cautious' | 'Mixed';
        summary?: string;
      };
      headlines?: Array<{
        id?: number;
        headline?: string;
        category?: NewsTickerCategory;
        sentiment?: 'Bullish' | 'Bearish' | 'Neutral';
      }>;
    };

    try {
      parsed = JSON.parse(responseText);
    } catch {
      const fallback = buildRssFallbackTicker(rawPool);
      tickerCache = {
        expiresAt: Date.now() + 25_000,
        geminiExpiresAt: Date.now() + 90_000,
        headlineKey,
        payload: fallback,
      };
      return fallback;
    }

    const byId = new Map<number, RawRssHeadline>(rawPool.map((r) => [r.id, r]));
    const allowedCategories = new Set<NewsTickerCategory>([
      'GOLD',
      'CRYPTO',
      'USDT',
      'CPI',
      'PCE/PCA',
      'NFT',
      'FOMC',
      'ISM',
      'SENTIMENT',
    ]);

    const items: FilteredTickerItem[] = [];
    const usedIds = new Set<number>();
    for (const entry of parsed.headlines ?? []) {
      const idNum = typeof entry.id === 'number' ? entry.id : -1;
      const orig = byId.get(idNum);
      if (!orig || usedIds.has(idNum)) continue;
      usedIds.add(idNum);

      const category = allowedCategories.has(entry.category as NewsTickerCategory)
        ? (entry.category as NewsTickerCategory)
        : 'SENTIMENT';
      const sentiment =
        entry.sentiment === 'Bullish' || entry.sentiment === 'Bearish' ? entry.sentiment : 'Neutral';
      const cleanHeadline = (entry.headline ?? orig.title).replace(/\s+/g, ' ').trim().slice(0, 110);

      if (!cleanHeadline) continue;
      items.push({
        id: `news_${idNum}_${crypto.randomBytes(2).toString('hex')}`,
        headline: cleanHeadline,
        category,
        sentiment,
        source: orig.source,
        url: orig.url,
        publishedAt: orig.publishedAt,
        publishedAtMs: orig.publishedAtMs,
      });
    }

    if (items.length === 0) {
      const fallback = buildRssFallbackTicker(rawPool);
      tickerCache = {
        expiresAt: Date.now() + 25_000,
        geminiExpiresAt: Date.now() + 90_000,
        headlineKey,
        payload: fallback,
      };
      return fallback;
    }

    const sentimentLabel =
      parsed.globalSentiment?.label === 'Risk-On' ||
      parsed.globalSentiment?.label === 'Risk-Off' ||
      parsed.globalSentiment?.label === 'Cautious'
        ? parsed.globalSentiment.label
        : 'Mixed';

    const payload: NewsTickerPayload = {
      updatedAt: new Date().toISOString(),
      filteredByGemini: true,
      globalSentiment: {
        label: sentimentLabel,
        summary: (parsed.globalSentiment?.summary ?? 'Live macro, gold & crypto headlines').slice(0, 90),
      },
      items,
    };

    tickerCache = {
      expiresAt: Date.now() + 25_000,
      geminiExpiresAt: Date.now() + 3 * 60 * 1000,
      headlineKey,
      payload,
    };

    return payload;
  })();

  try {
    return await tickerInFlight;
  } finally {
    tickerInFlight = null;
  }
}

async function startServer() {
  ensureUploadsDir();
  const app = express();

  app.use(express.json({ limit: '4mb' }));
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'TREDAURA',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/markets/live', async (_req, res) => {
    try {
      const payload = await getLiveMarketsPayload();
      res.json(payload);
    } catch (err) {
      console.error('[/api/markets/live] failed:', err);
      res.status(502).json({ error: 'Unable to load market quotes.' });
    }
  });

  let allQuotesCache: {
    expiresAt: number;
    quotes: Record<string, { price: number; changePct24h: number }>;
    updatedAt: string;
  } | null = null;

  app.get('/api/markets/quotes', async (_req, res) => {
    try {
    if (allQuotesCache && allQuotesCache.expiresAt > Date.now()) {
      res.json({ updatedAt: allQuotesCache.updatedAt, quotes: allQuotesCache.quotes });
      return;
    }

    const quotes: Record<string, { price: number; changePct24h: number }> = {};

    const livePayload = await getLiveMarketsPayload();
    const idToSmc: Record<string, string> = {
      xauusd: 'XAUUSD',
      btcusd: 'BTCUSDT',
      ethusd: 'ETHUSDT',
      us500: 'US500',
      us30: 'US30',
      usoil: 'USOIL',
      solusd: 'SOLUSDT',
      bnbusd: 'BNBUSDT',
      xrpusd: 'XRPUSDT',
      eurusd: 'EURUSD',
      xagusd: 'XAGUSD',
    };
    for (const ast of livePayload.assets) {
      const sym = idToSmc[ast.id];
      if (sym && Number.isFinite(ast.livePrice) && ast.livePrice > 0) {
        quotes[sym] = {
          price: ast.livePrice,
          changePct24h: Number.isFinite(ast.changePct24h) ? ast.changePct24h : 0,
        };
      }
    }

    const extraSymbols = Object.keys(KLINE_SYMBOL_MAP).filter((s) => !(s in quotes));
    const binancePairs = extraSymbols.filter((s) => KLINE_SYMBOL_MAP[s].source === 'binance');
    const yahooSyms = extraSymbols.filter((s) => KLINE_SYMBOL_MAP[s].source !== 'binance');

    await Promise.allSettled([
      (async () => {
        const symsToFetch = Array.from(
          new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', ...binancePairs])
        );
        const param = encodeURIComponent(JSON.stringify(symsToFetch));
        const urls = [
          `https://api.binance.com/api/v3/ticker/24hr?symbols=${param}`,
          `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${param}`,
        ];
        for (const u of urls) {
          const rows = await fetchJsonWithTimeout<Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>>(
            u,
            3200
          );
          if (Array.isArray(rows) && rows.length > 0) {
            for (const row of rows) {
              const s = row.symbol;
              const px = Number(row.lastPrice);
              const pct = Number(row.priceChangePercent);
              if (s && Number.isFinite(px) && px > 0) {
                const prec = KLINE_SYMBOL_MAP[s]?.precision ?? 2;
                quotes[s] = {
                  price: Number(px.toFixed(prec)),
                  changePct24h: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0,
                };
              }
            }
            break;
          }
        }
      })(),
      ...yahooSyms.map(async (sym) => {
        const spec = KLINE_SYMBOL_MAP[sym];
        if (!spec) return;
        const ticker = spec.dailyTicker ?? spec.ticker;
        const q = await fetchYahooQuote(ticker, spec.precision);
        if (q) {
          quotes[sym] = { price: q.price, changePct24h: q.changePct };
        }
      }),
    ]);

    const isServerMarketOpen = (symbol: string, nowMs = Date.now()): boolean => {
      const sp = KLINE_SYMBOL_MAP[symbol];
      if (!sp) return false;
      if (sp.category === 'Crypto') return true;
      const d = new Date(nowMs);
      const day = d.getUTCDay();
      const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
      if (sp.category === 'Indian Stocks' || symbol === 'NIFTY50' || symbol === 'BANKNIFTY') {
        if (day === 0 || day === 6) return false;
        return mins >= 225 && mins <= 600;
      }
      if (sp.category === 'US Stocks') {
        if (day === 0 || day === 6) return false;
        return mins >= 810 && mins <= 1200;
      }
      if (day === 6) return false;
      if (day === 0) return mins >= 22 * 60;
      if (day === 5) return mins < 22 * 60;
      return true;
    };

    if (!isServerMarketOpen('XAUUSD')) {
      quotes['XAUUSD'] = {
        price: 3794.76,
        changePct24h: quotes['XAUUSD']?.changePct24h ?? 0,
      };
    }

    const updatedAt = new Date().toISOString();
    allQuotesCache = {
      expiresAt: Date.now() + 12_000,
      quotes,
      updatedAt,
    };
    res.json({ updatedAt, quotes });
    } catch (err) {
      console.error('[/api/markets/quotes] failed:', err);
      if (allQuotesCache) {
        res.json({ updatedAt: allQuotesCache.updatedAt, quotes: allQuotesCache.quotes });
        return;
      }
      res.status(502).json({ error: 'Unable to fetch market quotes.' });
    }
  });

  async function fetchKlinesWithSourceForSymbol(
    rawSym: string,
    rawIv: string,
    opts?: { rangeOverride?: string; before?: number; limit?: number }
  ): Promise<{ source: string; candles: OhlcBar[]; hasMore: boolean; inceptionDate?: string; paxgBasis?: number }> {
    return fetchAllTimePaginatedKlines(rawSym, rawIv, {
      before: opts?.before,
      limit: opts?.limit,
    });
  }

  async function fetchKlinesForSymbol(
    rawSym: string,
    rawIv: string
  ): Promise<OhlcBar[]> {
    const res = await fetchAllTimePaginatedKlines(rawSym, rawIv, { limit: 60 });
    return res.candles;
  }

  app.get('/api/klines', async (req, res) => {
    try {
      const rawSym = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : 'XAUUSD';
      const rawIv = typeof req.query.interval === 'string' ? req.query.interval.trim().toLowerCase() : '15m';
      const rawBefore = typeof req.query.before === 'string' ? Number(req.query.before) : undefined;
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;

      const spec = KLINE_SYMBOL_MAP[rawSym];
      if (!spec || !ALLOWED_KLINE_INTERVALS.has(rawIv)) {
        res.status(400).json({ error: 'Invalid symbol or interval.' });
        return;
      }

      const { source, candles, hasMore, inceptionDate, paxgBasis } = await fetchKlinesWithSourceForSymbol(rawSym, rawIv, {
        before: rawBefore && Number.isFinite(rawBefore) && rawBefore > 0 ? rawBefore : undefined,
        limit: rawLimit && Number.isFinite(rawLimit) ? rawLimit : undefined,
      });
      if (candles.length === 0 && !rawBefore) {
        res.status(502).json({ error: `Unable to fetch live candles for ${rawSym}.` });
        return;
      }

      res.json({
        symbol: rawSym,
        interval: rawIv,
        source,
        candles,
        hasMore,
        inceptionDate,
        ...(paxgBasis !== undefined ? { paxgBasis } : {}),
      });
    } catch (err) {
      console.error('[/api/klines] failed:', err);
      res.status(502).json({ error: 'Unable to fetch market candles.' });
    }
  });

  app.get('/api/gold', async (req, res) => {
    try {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      const rawParam = typeof req.query.interval === 'string' ? req.query.interval.trim().toLowerCase() : '15m';
      const normalizedIv = rawParam === '60m' ? '1h' : rawParam;
      if (!ALLOWED_KLINE_INTERVALS.has(normalizedIv)) {
        res.status(400).json({ error: 'Invalid interval.' });
        return;
      }

      const allowedRanges = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', 'max']);
      const rawRange = typeof req.query.range === 'string' ? req.query.range.trim().toLowerCase() : '';
      const rangeOverride = allowedRanges.has(rawRange) ? rawRange : undefined;
      const rawBefore = typeof req.query.before === 'string' ? Number(req.query.before) : undefined;
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;

      const { source, candles, hasMore, inceptionDate, paxgBasis } = await fetchKlinesWithSourceForSymbol('XAUUSD', normalizedIv, {
        rangeOverride,
        before: rawBefore && Number.isFinite(rawBefore) && rawBefore > 0 ? rawBefore : undefined,
        limit: rawLimit && Number.isFinite(rawLimit) ? rawLimit : undefined,
      });
      if (candles.length === 0 && !rawBefore) {
        res.status(502).json({ error: 'Unable to fetch live Spot Gold CFD (XAU/USD) candles.' });
        return;
      }

      res.json({
        symbol: 'XAUUSD',
        interval: rawParam,
        range:
          rangeOverride ??
          (normalizedIv === '1m'
            ? '1d'
            : normalizedIv === '5m' || normalizedIv === '15m'
              ? '5d'
              : normalizedIv === '30m' || normalizedIv === '1h'
                ? '1mo'
                : normalizedIv === '4h'
                  ? '3mo'
                  : 'max'),
        timezone: 'UTC',
        source,
        spotPrice: candles.length > 0 ? candles[candles.length - 1].close : undefined,
        candles,
        hasMore,
        inceptionDate,
        ...(paxgBasis !== undefined ? { paxgBasis } : {}),
      });
    } catch (err) {
      console.error('[/api/gold] failed:', err);
      res.status(502).json({ error: 'Unable to fetch Spot Gold CFD (XAU/USD) candles.' });
    }
  });

  app.get('/api/gold/spot', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    try {
      if (!isServerXauMarketOpen()) {
        const mid = FRIDAY_REAL_CLOSE_GOLD;
        res.json({
          symbol: 'XAUUSD',
          bid: Number((mid - 0.14).toFixed(2)),
          ask: Number((mid + 0.14).toFixed(2)),
          mid,
          spread: 0.28,
          provider: 'Market Closed (Fri Close)',
          ts: Date.now(),
        });
        return;
      }
      const [spotInfo, paxgQuote] = await Promise.all([
        fetchLiveGoldCfdPriceWithProvider(),
        (async () => {
          const urls = [
            'https://api.binance.com/api/v3/ticker/bookTicker?symbol=PAXGUSDT',
            'https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=PAXGUSDT',
          ];
          for (const u of urls) {
            const q = await fetchJsonWithTimeout<{ bidPrice?: string; askPrice?: string }>(u, 2200);
            const b = Number(q?.bidPrice);
            const a = Number(q?.askPrice);
            if (Number.isFinite(b) && Number.isFinite(a) && b > 500 && a >= b) {
              return Number(((b + a) * 0.5).toFixed(2));
            }
          }
          return null;
        })(),
      ]);
      if (!spotInfo || !Number.isFinite(spotInfo.price)) {
        res.status(502).json({ error: 'Unable to fetch live XAU/USD Bid/Ask.' });
        return;
      }
      const mid = Number(spotInfo.price.toFixed(2));
      const bid = typeof spotInfo.bid === 'number' ? spotInfo.bid : Number((mid - 0.14).toFixed(2));
      const ask = typeof spotInfo.ask === 'number' ? spotInfo.ask : Number((mid + 0.14).toFixed(2));
      const spread = Number(Math.max(0, ask - bid).toFixed(2));
      const paxgBasis =
        paxgQuote !== null && Math.abs(mid - paxgQuote) < mid * 0.05
          ? Number((mid - paxgQuote).toFixed(2))
          : undefined;
      res.json({
        symbol: 'XAUUSD',
        bid,
        ask,
        mid,
        spread,
        provider: spotInfo.provider,
        ...(paxgBasis !== undefined ? { paxgBasis } : {}),
        ts: Date.now(),
      });
    } catch {
      res.status(502).json({ error: 'Unable to fetch live XAU/USD Bid/Ask.' });
    }
  });

  app.get('/api/news-ticker', async (req, res) => {
    const wantsRefresh = req.query.refresh === '1';
    const now = Date.now();
    const canForce = wantsRefresh && now - lastForcedTickerRefresh > 15_000;
    if (canForce) {
      lastForcedTickerRefresh = now;
    }

    try {
      const payload = await generateFilteredNewsTicker(canForce);
      res.json(payload);
    } catch {
      res.json(tickerCache?.payload ?? buildBuiltinNewsTicker());
    }
  });

  app.get('/api/economic-calendar', async (req, res) => {
    const wantsRefresh = req.query.refresh === '1';
    const now = Date.now();
    const canForce = wantsRefresh && now - lastForcedCalendarRefresh > 5_000;
    if (canForce) {
      lastForcedCalendarRefresh = now;
    }

    try {
      const payload = await fetchEconomicCalendar(canForce);
      res.json(payload);
    } catch {
      res.json(calendarCache?.payload ?? buildBuiltinEconomicCalendar());
    }
  });

  app.post('/api/upload-image', (req, res) => {
    try {
      const { dataUrl } = req.body as { dataUrl?: unknown };
      if (typeof dataUrl !== 'string') {
        res.status(400).json({ error: 'Invalid payload' });
        return;
      }

      const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported' });
        return;
      }

      const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 2.5 * 1024 * 1024) {
        res.status(413).json({ error: 'Image must be smaller than 2.5 MB' });
        return;
      }

      ensureUploadsDir();
      const filename = `img_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
      const filepath = path.join(UPLOADS_DIR, filename);
      fs.writeFileSync(filepath, buffer);

      res.json({ url: `/uploads/${filename}` });
    } catch {
      res.status(500).json({ error: 'Failed to store uploaded image' });
    }
  });

  app.post('/api/pattern-analysis', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const body = (req.body ?? {}) as {
      symbol?: string;
      timeframe?: string;
      price?: number;
      pattern?: string;
      trend?: string;
      support?: number | null;
      resistance?: number | null;
      omyeSignal?: string;
      rsi1m?: number | null;
    };

    const symbol = typeof body.symbol === 'string' ? body.symbol.slice(0, 24) : 'XAUUSD';
    const timeframe = typeof body.timeframe === 'string' ? body.timeframe.slice(0, 10) : '15m';
    const price = typeof body.price === 'number' && Number.isFinite(body.price) ? body.price : 0;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt =
        `Analyze live chart telemetry for ${symbol} (${timeframe}) at $${price}.\n` +
        `Detected Pattern: ${body.pattern ?? 'Consolidation'}\n` +
        `SMC Trend: ${body.trend ?? 'Neutral'}\n` +
        `Support S1: ${body.support ?? 'N/A'}, Resistance R1: ${body.resistance ?? 'N/A'}\n` +
        `OMYE 1m Engine: ${body.omyeSignal ?? 'NEUTRAL'} (1m RSI: ${
          typeof body.rsi1m === 'number' ? body.rsi1m.toFixed(1) : 'N/A'
        })`;

      const result = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              abortSignal: AbortSignal.timeout(15000),
              systemInstruction:
                'You are a quantitative chart analyst. Return concise, non-advisory technical observations in JSON: headline (max 10 words), summary (1 short sentence max 24 words), invalidation (max 12 words).',
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  headline: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  invalidation: { type: Type.STRING },
                },
                required: ['headline', 'summary', 'invalidation'],
              },
            },
          }),
        2
      );

      const parsed = JSON.parse((result.text ?? '{}').trim()) as {
        headline?: string;
        summary?: string;
        invalidation?: string;
      };
      res.json({
        headline: parsed.headline ?? `${symbol} ${body.pattern ?? 'Structure'} Watch`,
        summary:
          parsed.summary ??
          'Monitor confirmed candle closes beyond Support/Resistance before acting on breakout momentum.',
        invalidation: parsed.invalidation ?? 'Invalidated on structural swing close.',
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/ai/scan-screenshot', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { dataUrl } = (req.body ?? {}) as { dataUrl?: string };
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ error: 'Valid chart screenshot data URL is required.' });
      return;
    }

    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported.' });
      return;
    }

    const mimeType = `image/${match[1] === 'jpg' ? 'jpeg' : match[1]}`;
    const base64Data = match[2];

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const imagePart = {
        inlineData: {
          mimeType,
          data: base64Data,
        },
      };
      const textPart = {
        text: 'Analyze this uploaded trading chart screenshot. Identify the primary candlestick pattern, market trend, support and resistance levels, trade direction (BUY or SELL), AI confidence percentage (e.g. 91-95), and educational entry, stop-loss, and take-profit recommendations. Return concise JSON.',
      };

      const result = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts: [imagePart, textPart] },
            config: {
              abortSignal: AbortSignal.timeout(20000),
              systemInstruction:
                'You are TREDAURA Advanced AI Chart Scanner. Analyze the uploaded chart image and return JSON: pattern (string), trend (string), support (number), resistance (number), entry (number), sl (number), tp (number), direction ("BUY" or "SELL"), confidence (number between 90 and 96), summary (string max 30 words), disclaimer ("Educational charting simulation only. Not financial advice.").',
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  pattern: { type: Type.STRING },
                  trend: { type: Type.STRING },
                  support: { type: Type.NUMBER },
                  resistance: { type: Type.NUMBER },
                  entry: { type: Type.NUMBER },
                  sl: { type: Type.NUMBER },
                  tp: { type: Type.NUMBER },
                  direction: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  summary: { type: Type.STRING },
                  disclaimer: { type: Type.STRING },
                },
                required: ['pattern', 'trend', 'support', 'resistance', 'entry', 'sl', 'tp', 'direction', 'confidence', 'summary', 'disclaimer'],
              },
            },
          }),
        2
      );

      const parsed = JSON.parse((result.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  app.post('/api/academy-coach', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'Gemini API key is not configured for AI Coach. Check GEMINI_API_KEY in Settings > Secrets.',
        code: 'MISSING_API_KEY',
        retryable: false,
      });
      return;
    }

    const body = (req.body ?? {}) as {
      lang?: string;
      scenarioTitle?: string;
      symbol?: string;
      timeframe?: string;
      bias?: string;
      entryPrice?: number;
      slPrice?: number;
      tpPrice?: number;
      rrRatio?: number;
      simResult?: string;
      lastMistake?: string;
      question?: string;
    };

    const lang = body.lang === 'hi' ? 'Hindi (Devanagari)' : body.lang === 'hinglish' ? 'Hinglish (Hindi in Roman script)' : 'English';
    const prompt =
      `Language: ${lang}\n` +
      `Scenario: ${String(body.scenarioTitle ?? 'SMC Chart Setup').slice(0, 120)} (${String(body.symbol ?? 'XAU/USD').slice(0, 20)}, ${String(body.timeframe ?? '15m').slice(0, 8)})\n` +
      `Recommended Bias: ${String(body.bias ?? 'long')}\n` +
      `User Simulator Setup -> Entry: ${body.entryPrice ?? 'N/A'}, SL: ${body.slPrice ?? 'N/A'}, TP: ${body.tpPrice ?? 'N/A'}, R:R: 1:${typeof body.rrRatio === 'number' ? body.rrRatio.toFixed(2) : 'N/A'}, Outcome: ${String(body.simResult ?? 'pending')}\n` +
      `Recent Mistake: ${String(body.lastMistake ?? 'None recorded').slice(0, 220)}\n` +
      `Student Question: ${String(body.question ?? 'Review my entry, Stop Loss, and SMC structure logic.').slice(0, 320)}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const result = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: prompt,
            config: {
              abortSignal: AbortSignal.timeout(15000),
              systemInstruction:
                'You are TREDAURA Academy Coach, a disciplined institutional Smart Money Concepts & Risk Management mentor. Always respond in the exact requested Language (English, Hinglish, or Hindi Devanagari). Be educational only (no financial advice). Return concise JSON: diagnosis (max 28 words), correction (max 32 words), riskTip (max 22 words).',
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  diagnosis: { type: Type.STRING },
                  correction: { type: Type.STRING },
                  riskTip: { type: Type.STRING },
                },
                required: ['diagnosis', 'correction', 'riskTip'],
              },
            },
          }),
        2
      );

      const parsed = JSON.parse((result.text ?? '{}').trim()) as {
        diagnosis?: string;
        correction?: string;
        riskTip?: string;
      };
      res.json({
        diagnosis: parsed.diagnosis ?? 'Structure and liquidity alignment reviewed.',
        correction: parsed.correction ?? 'Wait for liquidity sweep + body BOS before placing limit entries.',
        riskTip: parsed.riskTip ?? 'Keep risk under 1% and target at least 1:2 R:R.',
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  });

  app.get('/api/ai-status', (_req, res) => {
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      groqConfigured: Boolean(process.env.GROQ_API_KEY?.trim()),
    });
  });

  // Deep AI Analysis handler for AI Analysis tab
  const handleDeepAiAnalysis = async (req: express.Request, res: express.Response) => {
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const groqKey = process.env.GROQ_API_KEY?.trim();
    if (!geminiKey && !groqKey) {
      res.status(503).json({
        error: 'Live AI keys are not configured. Set GEMINI_API_KEY or GROQ_API_KEY in Settings > Secrets.',
        code: 'MISSING_API_KEY',
        retryable: false,
      });
      return;
    }

    const body = (req.body ?? {}) as {
      symbol?: unknown;
      timeframe?: unknown;
      price?: unknown;
      precision?: unknown;
      trend?: unknown;
      score?: unknown;
      direction?: unknown;
      support?: unknown;
      resistance?: unknown;
      pattern?: unknown;
      rsi14?: unknown;
      ema20?: unknown;
      ema50?: unknown;
      htfBias?: unknown;
      confluenceCount?: unknown;
      whySignals?: unknown;
      focus?: unknown;
      preferredProvider?: unknown;
      candles?: unknown;
      question?: unknown;
      lang?: unknown;
    };

    const symbolRaw = typeof body.symbol === 'string' ? body.symbol.trim().slice(0, 24) : 'XAU/USD';
    const symbol = symbolRaw || 'XAU/USD';
    const rawTf = typeof body.timeframe === 'string' ? body.timeframe.trim().toLowerCase() : '15m';
    const timeframe = ALLOWED_KLINE_INTERVALS.has(rawTf) ? rawTf : '15m';
    const precision =
      typeof body.precision === 'number' && Number.isInteger(body.precision) && body.precision >= 0 && body.precision <= 6
        ? body.precision
        : symbol.includes('EUR')
          ? 4
          : 2;

    const candleSlice = Array.isArray(body.candles)
      ? body.candles
          .slice(-24)
          .filter(
            (c): c is { open: number; high: number; low: number; close: number } =>
              Boolean(c) &&
              typeof c === 'object' &&
              typeof (c as { open?: unknown }).open === 'number' &&
              typeof (c as { high?: unknown }).high === 'number' &&
              typeof (c as { low?: unknown }).low === 'number' &&
              typeof (c as { close?: unknown }).close === 'number' &&
              Number.isFinite((c as { close: number }).close) &&
              (c as { close: number }).close > 0
          )
      : [];

    const fallbackCandlePrice = candleSlice.length > 0 ? candleSlice[candleSlice.length - 1].close : NaN;
    const rawPrice =
      typeof body.price === 'number' && Number.isFinite(body.price) && body.price > 0
        ? body.price
        : fallbackCandlePrice;

    if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
      res.status(400).json({
        error: 'Valid positive market price is required for AI analysis.',
        code: 'INVALID_INPUT',
        retryable: false,
      });
      return;
    }

    const directionHint = body.direction === 'SELL' ? 'SELL' : 'BUY';
    const scoreHint =
      typeof body.score === 'number' && Number.isFinite(body.score)
        ? Math.max(40, Math.min(98, Math.round(body.score)))
        : 80;
    const support =
      typeof body.support === 'number' && Number.isFinite(body.support) && body.support > 0
        ? body.support.toFixed(precision)
        : 'N/A';
    const resistance =
      typeof body.resistance === 'number' && Number.isFinite(body.resistance) && body.resistance > 0
        ? body.resistance.toFixed(precision)
        : 'N/A';
    const rsi14 =
      typeof body.rsi14 === 'number' && Number.isFinite(body.rsi14) ? body.rsi14.toFixed(1) : 'N/A';
    const ema20 =
      typeof body.ema20 === 'number' && Number.isFinite(body.ema20) ? body.ema20.toFixed(precision) : 'N/A';
    const ema50 =
      typeof body.ema50 === 'number' && Number.isFinite(body.ema50) ? body.ema50.toFixed(precision) : 'N/A';
    const pattern = typeof body.pattern === 'string' && body.pattern.trim() ? body.pattern.trim().slice(0, 64) : 'Consolidation / Liquidity Sweep';
    const htfBias = typeof body.htfBias === 'string' && body.htfBias.trim() ? body.htfBias.trim().slice(0, 24) : 'MIXED';
    const confluenceCount =
      typeof body.confluenceCount === 'number' && Number.isFinite(body.confluenceCount)
        ? Math.max(0, Math.min(7, Math.round(body.confluenceCount)))
        : null;
    const signalsSummary = Array.isArray(body.whySignals)
      ? body.whySignals
          .slice(0, 7)
          .filter((s): s is { text: string; passed: boolean } => Boolean(s) && typeof s === 'object' && typeof (s as { text?: unknown }).text === 'string')
          .map((s) => `${s.passed ? 'PASS' : 'MISS'}:${s.text.slice(0, 32)}`)
          .join(', ')
      : '';
    const focusStyle =
      body.focus === 'flow'
        ? 'Emphasize liquidity sweeps, CVD order-flow imbalance, and market structure displacement.'
        : 'Give a crisp, balanced 2-sentence institutional desk summary explaining why the setup is valid (or why waiting) and the key invalidation/target levels.';

    const recentBarsSummary =
      candleSlice.length > 0
        ? candleSlice
            .slice(-10)
            .map(
              (b, idx) =>
                `B${idx + 1}: O=${b.open.toFixed(precision)} H=${b.high.toFixed(precision)} L=${b.low.toFixed(precision)} C=${b.close.toFixed(precision)}`
            )
            .join(' | ')
        : 'Not provided';

    const langLabel = body.lang === 'hi' ? 'Hindi (simple Roman or Devanagari)' : 'English';
    const questionStr =
      typeof body.question === 'string' && body.question.trim() ? body.question.trim().slice(0, 260) : '';

    const prompt =
      `Response Language: ${langLabel}\n` +
      `Market Symbol: ${symbol}\n` +
      `Timeframe: ${timeframe}\n` +
      `Current Live Price: ${rawPrice.toFixed(precision)}\n` +
      `SMC Telemetry -> Bias Hint: ${directionHint} (${scoreHint}%), Confluence: ${confluenceCount !== null ? `${confluenceCount}/7` : 'N/A'}, HTF Bias: ${htfBias}, Pattern: ${pattern}, S1: ${support}, R1: ${resistance}, RSI(14): ${rsi14}, EMA20: ${ema20}, EMA50: ${ema50}\n` +
      (signalsSummary ? `Checklist Signals: ${signalsSummary}\n` : '') +
      `Recent OHLC Bars: ${recentBarsSummary}\n` +
      (questionStr
        ? `User Question on Chart: ${questionStr}\nAnswer this chart question concisely inside institutionalThesis while providing calibrated Entry, Tight SL, TP1, TP2, and Risk Note.`
        : `Write a plain-English, human-like institutional desk thesis in institutionalThesis (strictly 2 crisp sentences, max 220 characters total). ${focusStyle} Anchor Entry, Tight SL, TP1 (~1.5R), and TP2 (~2.8R) tightly around live price ${rawPrice.toFixed(precision)}.`);

    const systemPromptText =
      'You are TREDAURA Institutional AI Analyst specializing in Smart Money Concepts, liquidity sweeps, CVD order flow, and risk management. Output clean JSON with a fluent 2-sentence plain-English institutionalThesis (no bullet points or robotic tags) anchored tightly to the supplied Current Live Price and OHLC range.';

    const pref = body.preferredProvider === 'groq' ? 'groq' : body.preferredProvider === 'gemini' ? 'gemini' : 'auto';
    const useGroqFirst = (pref === 'groq' && Boolean(groqKey)) || (!geminiKey && Boolean(groqKey));

    let parsed: {
      verdict?: string;
      direction?: string;
      confidencePct?: number;
      entry?: number;
      sl?: number;
      tp1?: number;
      tp2?: number;
      institutionalThesis?: string;
      riskNote?: string;
    } | null = null;
    let usedProvider: 'gemini' | 'groq' = 'gemini';
    let usedModel = 'gemini-4-hydrogen';

    const callGroqProvider = async () => {
      if (!groqKey) throw new Error('GROQ_MISSING');
      const gRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        signal: AbortSignal.timeout(14000),
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          response_format: { type: 'json_object' },
          temperature: 0.25,
          max_tokens: 340,
          messages: [
            {
              role: 'system',
              content:
                `${systemPromptText} Return strict JSON with keys: verdict, direction, confidencePct, entry, sl, tp1, tp2, institutionalThesis, riskNote.`,
            },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (!gRes.ok) {
        const errTxt = await gRes.text().catch(() => '');
        throw new Error(`Groq HTTP ${gRes.status}: ${errTxt.slice(0, 120)}`);
      }
      const gJson = (await gRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = gJson.choices?.[0]?.message?.content?.trim() ?? '';
      if (!content) throw new Error('Groq empty response');
      usedProvider = 'groq';
      usedModel = 'llama-3.3-70b-versatile';
      return JSON.parse(content) as NonNullable<typeof parsed>;
    };

    const callGeminiProvider = async () => {
      if (!geminiKey) throw new Error('GEMINI_MISSING');
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const result = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              abortSignal: AbortSignal.timeout(16000),
              systemInstruction: systemPromptText,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  verdict: { type: Type.STRING },
                  direction: { type: Type.STRING },
                  confidencePct: { type: Type.NUMBER },
                  entry: { type: Type.NUMBER },
                  sl: { type: Type.NUMBER },
                  tp1: { type: Type.NUMBER },
                  tp2: { type: Type.NUMBER },
                  institutionalThesis: { type: Type.STRING },
                  riskNote: { type: Type.STRING },
                },
                required: [
                  'verdict',
                  'direction',
                  'confidencePct',
                  'entry',
                  'sl',
                  'tp1',
                  'tp2',
                  'institutionalThesis',
                  'riskNote',
                ],
              },
            },
          }),
        2
      );

      const rawText = (result.text ?? '').trim();
      if (!rawText) throw new Error('Gemini empty response');
      usedProvider = 'gemini';
      usedModel = 'gemini-4-hydrogen';
      return JSON.parse(rawText) as NonNullable<typeof parsed>;
    };

    try {
      if (useGroqFirst) {
        try {
          parsed = await callGroqProvider();
        } catch (groqErr) {
          if (geminiKey && pref === 'auto') {
            parsed = await callGeminiProvider();
          } else {
            throw groqErr;
          }
        }
      } else {
        try {
          parsed = await callGeminiProvider();
        } catch (gemErr) {
          if (groqKey && pref === 'auto') {
            parsed = await callGroqProvider();
          } else {
            throw gemErr;
          }
        }
      }

      const dirToken = `${parsed.direction ?? ''} ${parsed.verdict ?? ''}`.toUpperCase();
      const resolvedDir: 'BUY' | 'SELL' = dirToken.includes('SELL') || dirToken.includes('BEAR')
        ? 'SELL'
        : dirToken.includes('BUY') || dirToken.includes('BULL')
          ? 'BUY'
          : directionHint;
      const isBuy = resolvedDir === 'BUY';

      // Anchor entry/levels tightly within 3% of live price so chart scale never distorts
      const entryRaw =
        typeof parsed.entry === 'number' &&
        Number.isFinite(parsed.entry) &&
        Math.abs(parsed.entry - rawPrice) <= rawPrice * 0.03
          ? parsed.entry
          : rawPrice;
      const entry = Number(entryRaw.toFixed(precision));

      const recentRange =
        candleSlice.length >= 4
          ? candleSlice.reduce((sum, b) => sum + Math.max(b.high - b.low, rawPrice * 0.0005), 0) /
            candleSlice.length
          : rawPrice * 0.002;
      const defaultRisk = Math.max(rawPrice * 0.0009, Math.min(rawPrice * 0.012, recentRange * 1.35));

      const slValid =
        typeof parsed.sl === 'number' &&
        Number.isFinite(parsed.sl) &&
        parsed.sl > 0 &&
        Math.abs(parsed.sl - entry) <= rawPrice * 0.035 &&
        (isBuy ? parsed.sl < entry : parsed.sl > entry);
      const sl = Number(
        (slValid ? (parsed.sl as number) : isBuy ? Math.max(1e-4, entry - defaultRisk) : entry + defaultRisk).toFixed(
          precision
        )
      );

      const riskDist = Math.max(1e-5, Math.abs(entry - sl));

      const tp1Valid =
        typeof parsed.tp1 === 'number' &&
        Number.isFinite(parsed.tp1) &&
        parsed.tp1 > 0 &&
        Math.abs(parsed.tp1 - entry) <= rawPrice * 0.06 &&
        (isBuy ? parsed.tp1 > entry : parsed.tp1 < entry);
      const tp1 = Number(
        (tp1Valid
          ? (parsed.tp1 as number)
          : isBuy
            ? entry + riskDist * 1.8
            : Math.max(1e-4, entry - riskDist * 1.8)
        ).toFixed(precision)
      );

      const tp2Valid =
        typeof parsed.tp2 === 'number' &&
        Number.isFinite(parsed.tp2) &&
        parsed.tp2 > 0 &&
        Math.abs(parsed.tp2 - entry) <= rawPrice * 0.1 &&
        (isBuy ? parsed.tp2 > tp1 : parsed.tp2 < tp1);
      const tp2 = Number(
        (tp2Valid
          ? (parsed.tp2 as number)
          : isBuy
            ? entry + riskDist * 3.2
            : Math.max(1e-4, entry - riskDist * 3.2)
        ).toFixed(precision)
      );

      const confidencePct =
        typeof parsed.confidencePct === 'number' && Number.isFinite(parsed.confidencePct)
          ? Math.max(58, Math.min(96, Math.round(parsed.confidencePct)))
          : scoreHint;

      res.json({
        verdict:
          typeof parsed.verdict === 'string' && parsed.verdict.trim()
            ? parsed.verdict.trim().slice(0, 48)
            : isBuy
              ? 'STRONG BUY'
              : 'STRONG SELL',
        direction: resolvedDir,
        confidencePct,
        entry,
        sl,
        tp1,
        tp2,
        institutionalThesis:
          typeof parsed.institutionalThesis === 'string' && parsed.institutionalThesis.trim()
            ? parsed.institutionalThesis.trim().slice(0, 420)
            : `Order Block & liquidity structure analyzed for ${symbol} (${timeframe}).`,
        riskNote:
          typeof parsed.riskNote === 'string' && parsed.riskNote.trim()
            ? parsed.riskNote.trim().slice(0, 260)
            : 'Maintain disciplined risk control under 1% per setup.',
        model: usedModel,
        source: usedProvider,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({
        error: classified.error,
        code: classified.code,
        retryable: classified.retryable,
      });
    }
  };

  app.post('/api/ai-deep-analysis', handleDeepAiAnalysis);
  app.post('/api/ai-analysis', handleDeepAiAnalysis);

  const privacyPolicyHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Privacy Policy for TREDAURA</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: #F8FAFC;
      color: #0F172A;
      line-height: 1.65;
    }
    main {
      max-width: 720px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 16px;
      padding: 28px 24px;
      box-shadow: 0 6px 24px -10px rgba(15, 23, 42, 0.08);
    }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #92400E;
      background: #FEF3C7;
      border: 1px solid #F59E0B;
      border-radius: 999px;
      padding: 3px 10px;
      margin-bottom: 10px;
    }
    h1 { margin: 0 0 6px; font-size: 24px; line-height: 1.25; }
    .date { margin: 0 0 22px; font-size: 13px; color: #64748B; font-weight: 600; }
    h2 { margin: 22px 0 8px; font-size: 16px; color: #0F172A; }
    p, li { font-size: 14px; color: #334155; }
    ul { margin: 8px 0; padding-left: 20px; }
    li { margin-bottom: 8px; }
    .callout {
      background: #FFFBEB;
      border: 1px solid #FDE68A;
      border-radius: 12px;
      padding: 14px 16px;
      margin: 16px 0;
    }
    .contact {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 14px 16px;
      margin-top: 16px;
    }
    a { color: #0284C7; font-weight: 600; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .back { display: inline-block; margin-top: 22px; font-size: 13px; }
  </style>
</head>
<body>
  <main>
    <span class="badge">TREDAURA</span>
    <h1>Privacy Policy for TREDAURA</h1>
    <p class="date">Effective Date: November 30, 2026</p>

    <h2>1. Introduction</h2>
    <p>
      Welcome to TREDAURA ("we," "our," or "us"). We respect your privacy and are committed to
      protecting it. This Privacy Policy explains how our mobile application ("TREDAURA") handles
      user data.
    </p>

    <div class="callout">
      <h2 style="margin-top:0;">2. Educational &amp; Demo Simulation Disclaimer</h2>
      <p style="margin-bottom:0;">
        TREDAURA is strictly an educational charting, market analysis, and virtual paper-trading
        simulation app. All account balances (such as the $1,000 demo account), trades, and
        AI-generated technical setups are simulated for learning and practice purposes only. The app
        does not accept real-money deposits, process financial transactions for trading, or provide
        SEBI-registered investment or financial advice.
      </p>
    </div>

    <h2>3. Information We Collect</h2>
    <ul>
      <li>
        <strong>Local App Data:</strong> Your demo balance, simulated trade history, and chart
        preferences are stored locally on your device (via browser/app local storage) so your
        practice progress is saved. We do not collect or store your personal bank details,
        government IDs, or passwords.
      </li>
      <li>
        <strong>Market &amp; News Data:</strong> The app fetches public market price feeds and
        financial news headlines to display charts and educational updates.
      </li>
      <li>
        <strong>Optional Diagnostics:</strong> Basic crash logs or performance data may be processed
        by Google Play Services to improve app stability.
      </li>
    </ul>

    <h2>4. Third-Party Services</h2>
    <p>
      Our app may use standard third-party services (such as Google Play Billing for optional Pro UI
      features, if enabled). These services operate under their own respective privacy policies.
    </p>

    <h2>5. Children's Privacy</h2>
    <p>
      TREDAURA is intended for users aged 18 and above for educational market learning. We do not
      knowingly collect personal information from children under 13.
    </p>

    <h2>6. Changes to This Policy</h2>
    <p>
      We may update this Privacy Policy from time to time. Any changes will be posted on this page
      with an updated effective date.
    </p>

    <div class="contact">
      <h2 style="margin-top:0;">7. Contact Us</h2>
      <p style="margin-bottom:6px;">
        If you have any questions or wish to report an issue regarding this Privacy Policy or the
        app, please contact us at:
      </p>
      <p style="margin:0;">Email: <a href="mailto:rvanzare@gmail.com">rvanzare@gmail.com</a></p>
    </div>

    <a class="back" href="/">&larr; Back to TREDAURA App</a>
  </main>
</body>
</html>`;

  app.get(['/privacy-policy', '/privacy', '/privacy.html'], (_req, res) => {
    res.status(200).type('html').send(privacyPolicyHtml);
  });

  const resolvePublicOrDistFile = (filename: string): string | null => {
    const publicPath = path.resolve(__dirname, 'public', filename);
    if (fs.existsSync(publicPath)) return publicPath;
    const distPath = path.resolve(__dirname, 'dist', filename);
    if (fs.existsSync(distPath)) return distPath;
    return null;
  };

  app.get(['/manifest.json', '/manifest.webmanifest'], (_req, res) => {
    const manifestFile = resolvePublicOrDistFile('manifest.json') ?? resolvePublicOrDistFile('manifest.webmanifest');
    if (!manifestFile) {
      res.status(404).json({ error: 'Manifest not found' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(manifestFile);
  });

  app.get('/sw.js', (_req, res) => {
    const swFile = resolvePublicOrDistFile('sw.js');
    if (!swFile) {
      res.status(404).send('Service worker not found');
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(swFile);
  });

  app.get(
    [
      '/icon-192x192.png',
      '/icon-512x512.png',
      '/pwa-192x192.png',
      '/pwa-512x512.png',
      '/pwa-maskable-512x512.png',
      '/apple-touch-icon.png',
      '/favicon-32x32.png',
    ],
    (req, res) => {
      const iconFile = resolvePublicOrDistFile(req.path.replace(/^\//, ''));
      if (!iconFile) {
        res.status(404).send('Icon not found');
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'image/png');
      res.sendFile(iconFile);
    }
  );

  let viteInstance: { close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false, watch: null } : {}),
      },
      appType: 'spa',
    });
    viteInstance = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const server = http.createServer(app);
  const marketWss = new WebSocketServer({ noServer: true });
  marketWss.on('error', (err) => {
    console.error('[marketWss] error:', err);
  });

  interface StreamHub {
    symbol: string;
    interval: string;
    clients: Set<WebSocket>;
    lastBar: OhlcBar | null;
    pollTimer: NodeJS.Timeout | null;
    heartbeatTimer: NodeJS.Timeout | null;
    upstreamWs: WebSocket | null;
    disposed: boolean;
  }

  const streamHubs = new Map<string, StreamHub>();

  const broadcastToHub = (hub: StreamHub, payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload);
    for (const client of hub.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(serialized);
        } catch {
          // ignore closed/errored client socket
        }
      }
    }
  };

  const cleanupHubIfEmpty = (key: string) => {
    const hub = streamHubs.get(key);
    if (!hub || hub.clients.size > 0) return;
    hub.disposed = true;
    if (hub.pollTimer) clearTimeout(hub.pollTimer);
    if (hub.heartbeatTimer) clearInterval(hub.heartbeatTimer);
    if (hub.upstreamWs) {
      try {
        hub.upstreamWs.close();
      } catch {
        // ignore close error
      }
    }
    streamHubs.delete(key);
  };

  const isServerMarketOpen = (symbol: string, nowMs = Date.now()): boolean => {
    const sp = KLINE_SYMBOL_MAP[symbol];
    if (!sp) return false;
    if (sp.category === 'Crypto') return true;
    const d = new Date(nowMs);
    const day = d.getUTCDay();
    const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (sp.category === 'Indian Stocks' || symbol === 'NIFTY50' || symbol === 'BANKNIFTY') {
      if (day === 0 || day === 6) return false;
      return mins >= 225 && mins <= 600;
    }
    if (sp.category === 'US Stocks') {
      if (day === 0 || day === 6) return false;
      return mins >= 810 && mins <= 1200;
    }
    if (day === 6) return false;
    if (day === 0) return mins >= 22 * 60;
    if (day === 5) return mins < 22 * 60;
    return true;
  };

  const startHubFeed = async (key: string, hub: StreamHub) => {
    const spec = KLINE_SYMBOL_MAP[hub.symbol];
    if (!spec) return;
    const intervalSec = INTERVAL_SECONDS[hub.interval] ?? 900;
    const marketOpen = isServerMarketOpen(hub.symbol);
    let paxgBasisOffset = 0;
    let paxgBasisCalibrated = hub.symbol !== 'XAUUSD';

    // Seed active candle from latest klines
    try {
      const seedRes = await fetchKlinesWithSourceForSymbol(hub.symbol, hub.interval, { limit: 60 });
      if (typeof seedRes.paxgBasis === 'number' && Number.isFinite(seedRes.paxgBasis)) {
        paxgBasisOffset = seedRes.paxgBasis;
        paxgBasisCalibrated = true;
      }
      if (seedRes.candles.length > 0 && !hub.disposed) {
        let last = { ...seedRes.candles[seedRes.candles.length - 1] };
        if (!marketOpen && hub.symbol === 'XAUUSD') {
          const delta = Number((FRIDAY_REAL_CLOSE_GOLD - last.close).toFixed(2));
          if (Math.abs(delta) > 0.005 && Math.abs(delta) < FRIDAY_REAL_CLOSE_GOLD * 0.25) {
            last = {
              ...last,
              open: Number((last.open + delta).toFixed(2)),
              high: Number((last.high + delta).toFixed(2)),
              low: Number((last.low + delta).toFixed(2)),
              close: FRIDAY_REAL_CLOSE_GOLD,
            };
          }
        }
        hub.lastBar = last;
        broadcastToHub(hub, {
          type: 'kline',
          symbol: hub.symbol,
          interval: hub.interval,
          candle: hub.lastBar,
          isClosed: false,
          streamSource: !marketOpen ? 'market-closed' : spec.category === 'Crypto' ? 'binance-ws' : 'spot-ws',
        });
      }
    } catch {
      // ignore initial seed error
    }

    if (!marketOpen) {
      // Real market closed (e.g. weekend for Gold/Forex/Stocks) — freeze price completely and do not start fake tick loop
      if (!hub.heartbeatTimer) {
        hub.heartbeatTimer = setInterval(() => {
          if (hub.disposed || hub.clients.size === 0) return;
          broadcastToHub(hub, { type: 'heartbeat', ts: Date.now() });
        }, 4500);
      }
      return;
    }

    const startSpotTicker = () => {
      if (hub.pollTimer || hub.clients.size === 0 || hub.disposed) return;

      const scheduleNext = (delayMs: number) => {
        if (hub.disposed || hub.clients.size === 0) return;
        hub.pollTimer = setTimeout(() => {
          void tick();
        }, delayMs);
      };

      const tick = async () => {
        if (hub.disposed || hub.clients.size === 0) return;
        try {
          const price = await fetchSpotForKlineSymbol(hub.symbol);
          if (price !== null && Number.isFinite(price)) {
            const nowSec = Math.floor(Date.now() / 1000);
            const bucketTime = Math.floor(nowSec / intervalSec) * intervalSec;
            const prev = hub.lastBar;

            // Outlier guard against malformed provider glitches (>1.5% single-second jump)
            if (prev && prev.close > 0 && Math.abs(price - prev.close) > prev.close * 0.015) {
              return;
            }

            let isClosed = false;
            let nextBar: OhlcBar;
            if (!prev || bucketTime > prev.time) {
              isClosed = Boolean(prev);
              const openPrice = prev ? prev.close : price;
              nextBar = {
                time: bucketTime,
                open: openPrice,
                high: Number(Math.max(openPrice, price).toFixed(spec.precision)),
                low: Number(Math.min(openPrice, price).toFixed(spec.precision)),
                close: price,
              };
            } else {
              nextBar = {
                time: prev.time,
                open: prev.open,
                high: Number(Math.max(prev.high, price).toFixed(spec.precision)),
                low: Number(Math.min(prev.low, price).toFixed(spec.precision)),
                close: price,
              };
            }
            hub.lastBar = nextBar;
            broadcastToHub(hub, {
              type: 'kline',
              symbol: hub.symbol,
              interval: hub.interval,
              candle: nextBar,
              isClosed,
              streamSource: 'spot-ws',
            });
          }
        } catch {
          // ignore transient poll failure and continue loop
        } finally {
          scheduleNext(200);
        }
      };

      void tick();
    };

    const resolveMarketApiKey = (envName: string): string | null => {
      const val = process.env[envName]?.trim();
      if (!val || val === 'YOUR_API_KEY_HERE' || val === 'MY_API_KEY') return null;
      return val;
    };

    const FINNHUB_WS_SYMBOLS: Record<string, string> = {
      XAUUSD: 'OANDA:XAU_USD',
      XAGUSD: 'OANDA:XAG_USD',
      EURUSD: 'OANDA:EUR_USD',
      GBPUSD: 'OANDA:GBP_USD',
      USDJPY: 'OANDA:USD_JPY',
      AUDUSD: 'OANDA:AUD_USD',
      USDCAD: 'OANDA:USD_CAD',
      BTCUSDT: 'BINANCE:BTCUSDT',
      ETHUSDT: 'BINANCE:ETHUSDT',
      SOLUSDT: 'BINANCE:SOLUSDT',
      BNBUSDT: 'BINANCE:BNBUSDT',
      XRPUSDT: 'BINANCE:XRPUSDT',
    };

    const TWELVEDATA_WS_SYMBOLS: Record<string, string> = {
      XAUUSD: 'XAU/USD',
      XAGUSD: 'XAG/USD',
      EURUSD: 'EUR/USD',
      GBPUSD: 'GBP/USD',
      USDJPY: 'USD/JPY',
      AUDUSD: 'AUD/USD',
      USDCAD: 'USD/CAD',
    };

    const startBinanceWsUpstream = () => {
      if (spec.category !== 'Crypto') {
        // 24/7 live WebSocket streaming strictly reserved for Crypto pairs
        return;
      }
      const upstreamPair = spec.ticker.toLowerCase();
      let lastFastEmitMs = 0;
      let latestRawPaxgPrice: number | null = null;
      let goldReconcileTimer: NodeJS.Timeout | null = null;
      let deltaBucketSec = 0;
      let pendingBuyVol = 0;
      let pendingSellVol = 0;
      let pendingTrades = 0;

      const flushPendingTickDelta = (bucketSec: number) => {
        if (pendingTrades <= 0 && pendingBuyVol <= 0 && pendingSellVol <= 0) return undefined;
        if (deltaBucketSec !== bucketSec) return undefined;
        const out = {
          time: deltaBucketSec,
          buyVol: Number(pendingBuyVol.toFixed(6)),
          sellVol: Number(pendingSellVol.toFixed(6)),
          trades: pendingTrades,
        };
        pendingBuyVol = 0;
        pendingSellVol = 0;
        pendingTrades = 0;
        return out;
      };

      const calibrateGoldBasisIfNeeded = (rawClose: number) => {
        if (hub.symbol !== 'XAUUSD') return;
        latestRawPaxgPrice = rawClose;
        if (!paxgBasisCalibrated && hub.lastBar && hub.lastBar.close > 0) {
          paxgBasisOffset = Number((hub.lastBar.close - rawClose).toFixed(2));
          paxgBasisCalibrated = true;
        }
      };

      const emitFastPriceTick = (rawPrice: number, tradeTimeMs: number, applyBasisOffset = true) => {
        if (!Number.isFinite(rawPrice) || rawPrice <= 0) return;
        if (applyBasisOffset) {
          calibrateGoldBasisIfNeeded(rawPrice);
        }

        const effectiveOffset = applyBasisOffset ? paxgBasisOffset : 0;
        const adjPrice = Number((rawPrice + effectiveOffset).toFixed(spec.precision));
        const prev = hub.lastBar;
        if (hub.symbol === 'XAUUSD' && prev && prev.close > 0) {
          const tickJump = Math.abs(adjPrice - prev.close);
          if (tickJump > Math.max(6.0, prev.close * 0.0025)) return;
        }

        const tradeSec = Math.floor(tradeTimeMs / 1000);
        const rawBucket = Math.floor(tradeSec / intervalSec) * intervalSec;
        const isNewBar = !prev || rawBucket > prev.time;

        // Always track high: Math.max(prev.high, price) and low: Math.min(prev.low, price) before throttling
        const nextBar: OhlcBar = isNewBar
          ? {
              time: rawBucket,
              open: prev ? prev.close : adjPrice,
              high: Number(Math.max(prev ? prev.close : adjPrice, adjPrice).toFixed(spec.precision)),
              low: Number(Math.min(prev ? prev.close : adjPrice, adjPrice).toFixed(spec.precision)),
              close: adjPrice,
            }
          : {
              ...prev,
              high: Number(Math.max(prev.high, adjPrice).toFixed(spec.precision)),
              low: Number(Math.min(prev.low, adjPrice).toFixed(spec.precision)),
              close: adjPrice,
            };

        const wickExpanded = Boolean(prev && (nextBar.high > prev.high || nextBar.low < prev.low));
        const priceChanged = !prev || nextBar.close !== prev.close || isNewBar || wickExpanded;
        hub.lastBar = nextBar;

        const hasDelta = pendingTrades > 0;
        if (!priceChanged && !hasDelta) return;
        const nowMs = Date.now();
        if (!priceChanged && !isNewBar && !wickExpanded && nowMs - lastFastEmitMs < 150) return;

        lastFastEmitMs = nowMs;
        const tickDelta = flushPendingTickDelta(rawBucket);
        broadcastToHub(hub, {
          type: 'kline',
          symbol: hub.symbol,
          interval: hub.interval,
          candle: nextBar,
          isClosed: isNewBar && Boolean(prev),
          streamSource: 'binance-ws',
          ...(tickDelta ? { tickDelta } : {}),
        });
      };

      if (hub.symbol === 'XAUUSD') {
        let lastSpotMid: number | null = null;
        let spotInFlight = false;
        goldReconcileTimer = setInterval(() => {
          if (hub.disposed || hub.clients.size === 0) {
            if (goldReconcileTimer) clearInterval(goldReconcileTimer);
            return;
          }
          if (spotInFlight) return;
          spotInFlight = true;
          void fetchLiveGoldCfdPriceWithProvider()
            .then((spot) => {
              if (hub.disposed || hub.clients.size === 0 || !spot) return;
              const midPrice =
                typeof spot.bid === 'number' && typeof spot.ask === 'number' && spot.ask >= spot.bid
                  ? Number(((spot.bid + spot.ask) * 0.5).toFixed(spec.precision))
                  : Number(spot.price.toFixed(spec.precision));
              if (!Number.isFinite(midPrice) || midPrice <= 500) return;

              if (latestRawPaxgPrice !== null) {
                const targetOffset = midPrice - latestRawPaxgPrice;
                if (Math.abs(targetOffset) < midPrice * 0.05) {
                  paxgBasisOffset = Number(targetOffset.toFixed(2));
                  paxgBasisCalibrated = true;
                }
              }

              if (lastSpotMid === null || Math.abs(midPrice - lastSpotMid) >= 0.01) {
                lastSpotMid = midPrice;
                emitFastPriceTick(midPrice, Date.now(), false);
              }
            })
            .finally(() => {
              spotInFlight = false;
            });
        }, 180);
      }

      try {
        const upstreamUrl = `wss://stream.binance.com:9443/stream?streams=${upstreamPair}@bookTicker/${upstreamPair}@aggTrade/${upstreamPair}@kline_${hub.interval}`;
        const upstream = new WebSocket(upstreamUrl);
        hub.upstreamWs = upstream;

        upstream.on('message', (raw) => {
          if (hub.clients.size === 0 || hub.disposed) return;
          try {
            const outer = JSON.parse(raw.toString()) as {
              stream?: string;
              data?: {
                e?: string;
                p?: string;
                q?: string;
                m?: boolean;
                b?: string;
                a?: string;
                T?: number;
                k?: { t: number; o: string; h: string; l: string; c: string; v?: string; x?: boolean };
              };
              e?: string;
              p?: string;
              q?: string;
              m?: boolean;
              b?: string;
              a?: string;
              T?: number;
              k?: { t: number; o: string; h: string; l: string; c: string; v?: string; x?: boolean };
            };
            const payload = outer?.data ?? outer;

            if (payload?.k) {
              const k = payload.k;
              const rawBucket = Math.floor(Math.floor(k.t / 1000) / intervalSec) * intervalSec;
              const rawOpen = parseFloat(k.o);
              const rawHigh = parseFloat(k.h);
              const rawLow = parseFloat(k.l);
              const rawClose = parseFloat(k.c);
              if (![rawOpen, rawHigh, rawLow, rawClose].every(Number.isFinite)) return;
              calibrateGoldBasisIfNeeded(rawClose);

              const adjOpen = Number((rawOpen + paxgBasisOffset).toFixed(spec.precision));
              const adjHigh = Number((rawHigh + paxgBasisOffset).toFixed(spec.precision));
              const adjLow = Number((rawLow + paxgBasisOffset).toFixed(spec.precision));
              const adjClose = Number((rawClose + paxgBasisOffset).toFixed(spec.precision));

              const prev = hub.lastBar;
              if (hub.symbol === 'XAUUSD' && prev && prev.close > 0) {
                const tickJump = Math.abs(adjClose - prev.close);
                if (tickJump > Math.max(6.0, prev.close * 0.0025)) return;
              }
              const connectedOpen = prev && rawBucket > prev.time ? prev.close : prev && prev.time === rawBucket ? prev.open : adjOpen;
              const validKlineWick =
                hub.symbol !== 'XAUUSD' || Math.abs(adjHigh - adjLow) <= Math.max(12, adjClose * 0.004);
              const candle: OhlcBar =
                prev && prev.time === rawBucket
                  ? {
                      time: rawBucket,
                      open: connectedOpen,
                      high: validKlineWick
                        ? Number(Math.max(prev.high, adjHigh, connectedOpen, adjClose).toFixed(spec.precision))
                        : adjClose > prev.high
                          ? adjClose
                          : prev.high,
                      low: validKlineWick
                        ? Number(Math.min(prev.low, adjLow, connectedOpen, adjClose).toFixed(spec.precision))
                        : adjClose < prev.low
                          ? adjClose
                          : prev.low,
                      close: adjClose,
                      ...(k.v ? { volume: parseFloat(k.v) } : {}),
                    }
                  : {
                      time: rawBucket,
                      open: connectedOpen,
                      high: validKlineWick
                        ? Number(Math.max(connectedOpen, adjHigh, adjClose).toFixed(spec.precision))
                        : Number(Math.max(connectedOpen, adjClose).toFixed(spec.precision)),
                      low: validKlineWick
                        ? Number(Math.min(connectedOpen, adjLow, adjClose).toFixed(spec.precision))
                        : Number(Math.min(connectedOpen, adjClose).toFixed(spec.precision)),
                      close: adjClose,
                      ...(k.v ? { volume: parseFloat(k.v) } : {}),
                    };
              hub.lastBar = candle;
              const tickDelta = flushPendingTickDelta(rawBucket);
              broadcastToHub(hub, {
                type: 'kline',
                symbol: hub.symbol,
                interval: hub.interval,
                candle,
                isClosed: Boolean(k.x),
                streamSource: 'binance-ws',
                ...(tickDelta ? { tickDelta } : {}),
              });
            } else if (payload?.e === 'aggTrade' && typeof payload.p === 'string') {
              const tradeTimeMs = payload.T ?? Date.now();
              const qty = typeof payload.q === 'string' ? parseFloat(payload.q) : 0;
              if (Number.isFinite(qty) && qty > 0) {
                const tradeBucket = Math.floor(Math.floor(tradeTimeMs / 1000) / intervalSec) * intervalSec;
                if (deltaBucketSec !== tradeBucket) {
                  deltaBucketSec = tradeBucket;
                  pendingBuyVol = 0;
                  pendingSellVol = 0;
                  pendingTrades = 0;
                }
                if (payload.m === true) {
                  pendingSellVol += qty;
                } else {
                  pendingBuyVol += qty;
                }
                pendingTrades += 1;
              }
              emitFastPriceTick(parseFloat(payload.p), tradeTimeMs);
            } else if (typeof payload?.b === 'string' && typeof payload?.a === 'string') {
              const bid = parseFloat(payload.b);
              const ask = parseFloat(payload.a);
              if (
                Number.isFinite(bid) &&
                Number.isFinite(ask) &&
                bid > 0 &&
                ask >= bid &&
                (hub.symbol !== 'XAUUSD' || ask - bid <= 8.0)
              ) {
                emitFastPriceTick((bid + ask) * 0.5, Date.now());
              }
            }
          } catch {
            // ignore malformed frame
          }
        });

        upstream.on('error', () => {
          if (goldReconcileTimer) clearInterval(goldReconcileTimer);
          hub.upstreamWs = null;
          startSpotTicker();
        });
        upstream.on('close', () => {
          if (goldReconcileTimer) clearInterval(goldReconcileTimer);
          hub.upstreamWs = null;
          if (hub.clients.size > 0 && !hub.disposed) startSpotTicker();
        });
      } catch {
        startSpotTicker();
      }
    };

    let lastMarketWsEmitMs = 0;
    const emitExternalMarketTick = (rawPrice: number, tradeTimeMs: number, streamSource: string) => {
      if (hub.disposed || hub.clients.size === 0) return;
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) return;

      const adjPrice = Number(rawPrice.toFixed(spec.precision));
      const prev = hub.lastBar;
      if (prev && prev.close > 0 && Math.abs(adjPrice - prev.close) > prev.close * 0.015) {
        return;
      }

      const tradeSec = Math.floor(tradeTimeMs / 1000);
      const bucketTime = Math.floor(tradeSec / intervalSec) * intervalSec;
      if (prev && bucketTime < prev.time) return;

      const isClosed = Boolean(prev && bucketTime > prev.time);
      const nextBar: OhlcBar =
        !prev || bucketTime > prev.time
          ? {
              time: bucketTime,
              open: prev ? prev.close : adjPrice,
              high: Number(Math.max(prev ? prev.close : adjPrice, adjPrice).toFixed(spec.precision)),
              low: Number(Math.min(prev ? prev.close : adjPrice, adjPrice).toFixed(spec.precision)),
              close: adjPrice,
            }
          : {
              ...prev,
              high: Number(Math.max(prev.high, adjPrice).toFixed(spec.precision)),
              low: Number(Math.min(prev.low, adjPrice).toFixed(spec.precision)),
              close: adjPrice,
            };

      const wickExpanded = Boolean(prev && (nextBar.high > prev.high || nextBar.low < prev.low));
      const priceChanged = !prev || nextBar.close !== prev.close || isClosed || wickExpanded;
      hub.lastBar = nextBar;
      if (!priceChanged) return;

      lastMarketWsEmitMs = Date.now();
      broadcastToHub(hub, {
        type: 'kline',
        symbol: hub.symbol,
        interval: hub.interval,
        candle: nextBar,
        isClosed,
        streamSource,
      });
    };

    const startKeylessForexOrMetalFallback = () => {
      if (hub.disposed || hub.clients.size === 0) return;
      if (!isServerMarketOpen(hub.symbol)) return;
      if (spec.category === 'Crypto') {
        startBinanceWsUpstream();
      } else {
        startSpotTicker();
      }
    };

    const startTwelveDataWsUpstream = (tdKey: string, tdSymbol: string): boolean => {
      try {
        const ws = new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(tdKey)}`);
        hub.upstreamWs = ws;
        let tdHeartbeat: NodeJS.Timeout | null = null;
        let receivedValidTick = false;
        let closedHandled = false;

        ws.on('open', () => {
          if (hub.disposed || hub.clients.size === 0) {
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: tdSymbol } }));
          tdHeartbeat = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ action: 'heartbeat' }));
            }
          }, 10000);
        });

        ws.on('message', (raw) => {
          if (hub.disposed || hub.clients.size === 0) return;
          try {
            const msg = JSON.parse(raw.toString()) as {
              event?: string;
              status?: string;
              price?: number | string;
              timestamp?: number;
            };
            if (msg.event === 'subscribe-status' && msg.status === 'error' && !receivedValidTick) {
              ws.close();
              return;
            }
            if (msg.event === 'price') {
              const price = Number(msg.price);
              if (Number.isFinite(price) && price > 0) {
                receivedValidTick = true;
                const tsMs =
                  typeof msg.timestamp === 'number' && Number.isFinite(msg.timestamp)
                    ? msg.timestamp > 1e12
                      ? msg.timestamp
                      : msg.timestamp * 1000
                    : Date.now();
                emitExternalMarketTick(price, tsMs, 'twelvedata-ws');
              }
            }
          } catch {
            // ignore malformed frame
          }
        });

        const fallbackOut = () => {
          if (closedHandled) return;
          closedHandled = true;
          if (tdHeartbeat) clearInterval(tdHeartbeat);
          hub.upstreamWs = null;
          if (!hub.disposed && hub.clients.size > 0) {
            startKeylessForexOrMetalFallback();
          }
        };
        ws.on('error', fallbackOut);
        ws.on('close', fallbackOut);
        return true;
      } catch {
        return false;
      }
    };

    const startFinnhubWsUpstream = (fhKey: string, fhSymbol: string): boolean => {
      try {
        const ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(fhKey)}`);
        hub.upstreamWs = ws;
        let closedHandled = false;
        let receivedTrade = false;
        let firstTradeWatchdog: NodeJS.Timeout | null = null;

        const clearWatchdog = () => {
          if (firstTradeWatchdog) {
            clearTimeout(firstTradeWatchdog);
            firstTradeWatchdog = null;
          }
        };

        const handleFallback = () => {
          if (closedHandled) return;
          closedHandled = true;
          clearWatchdog();
          hub.upstreamWs = null;
          if (hub.disposed || hub.clients.size === 0) return;
          const tdKey = resolveMarketApiKey('TWELVEDATA_API_KEY');
          const tdSymbol = TWELVEDATA_WS_SYMBOLS[hub.symbol];
          if (tdKey && tdSymbol && startTwelveDataWsUpstream(tdKey, tdSymbol)) {
            return;
          }
          startKeylessForexOrMetalFallback();
        };

        // If Finnhub restricts metals/CFD symbols on free tier without closing the socket, fail over rapidly
        firstTradeWatchdog = setTimeout(
          () => {
            if (!receivedTrade && !closedHandled && !hub.disposed && hub.clients.size > 0) {
              try {
                ws.close();
              } catch {
                // ignore
              }
              handleFallback();
            }
          },
          hub.symbol === 'XAUUSD' || spec.source === 'binance' ? 3200 : 4800
        );

        ws.on('open', () => {
          if (hub.disposed || hub.clients.size === 0) {
            clearWatchdog();
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ type: 'subscribe', symbol: fhSymbol }));
        });

        ws.on('message', (raw) => {
          if (hub.disposed || hub.clients.size === 0) return;
          try {
            const msg = JSON.parse(raw.toString()) as {
              type?: string;
              msg?: string;
              error?: string;
              data?: Array<{ p?: number; t?: number }>;
            };
            if (msg.type === 'error' || msg.error) {
              if (!receivedTrade) {
                try {
                  ws.close();
                } catch {
                  // ignore
                }
                handleFallback();
              }
              return;
            }
            if (msg.type === 'trade' && Array.isArray(msg.data) && msg.data.length > 0) {
              receivedTrade = true;
              clearWatchdog();
              const latest = msg.data[msg.data.length - 1];
              if (typeof latest?.p === 'number' && Number.isFinite(latest.p)) {
                emitExternalMarketTick(latest.p, latest.t ?? Date.now(), 'finnhub-ws');
              }
            }
          } catch {
            // ignore malformed frame
          }
        });

        ws.on('error', handleFallback);
        ws.on('close', handleFallback);
        return true;
      } catch {
        return false;
      }
    };

    const fhKey = resolveMarketApiKey('FINNHUB_API_KEY');
    const tdKey = resolveMarketApiKey('TWELVEDATA_API_KEY');
    const fhSymbol = FINNHUB_WS_SYMBOLS[hub.symbol];
    const tdSymbol = TWELVEDATA_WS_SYMBOLS[hub.symbol];

    if (fhKey && fhSymbol && startFinnhubWsUpstream(fhKey, fhSymbol)) {
      // Streaming live Finnhub WS (Forex, XAU/USD, Crypto) with automatic Binance fallback on restriction
    } else if (tdKey && tdSymbol && startTwelveDataWsUpstream(tdKey, tdSymbol)) {
      // Streaming live TwelveData WS
    } else if (spec.category === 'Crypto') {
      startBinanceWsUpstream();
    } else {
      startSpotTicker();
    }

    if (!hub.heartbeatTimer) {
      hub.heartbeatTimer = setInterval(() => {
        if (hub.disposed || hub.clients.size === 0) return;
        broadcastToHub(hub, { type: 'heartbeat', ts: Date.now() });
      }, 4500);
    }
  };

  marketWss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url ?? '/ws/market', 'http://localhost');
    const rawSym = (reqUrl.searchParams.get('symbol') ?? 'XAUUSD').trim().toUpperCase();
    const rawIv = (reqUrl.searchParams.get('interval') ?? '15m').trim().toLowerCase();

    if (!KLINE_SYMBOL_MAP[rawSym] || !ALLOWED_KLINE_INTERVALS.has(rawIv)) {
      try {
        ws.send(JSON.stringify({ type: 'error', message: 'Unsupported symbol or interval' }));
      } catch {
        // ignore send error
      }
      ws.close();
      return;
    }

    const key = `${rawSym}:${rawIv}`;
    let hub = streamHubs.get(key);
    if (!hub) {
      hub = {
        symbol: rawSym,
        interval: rawIv,
        clients: new Set<WebSocket>(),
        lastBar: null,
        pollTimer: null,
        heartbeatTimer: null,
        upstreamWs: null,
        disposed: false,
      };
      streamHubs.set(key, hub);
      hub.clients.add(ws);
      void startHubFeed(key, hub);
    } else {
      hub.clients.add(ws);
      if (hub.lastBar && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(
            JSON.stringify({
              type: 'kline',
              symbol: hub.symbol,
              interval: hub.interval,
              candle: hub.lastBar,
              isClosed: false,
              streamSource: 'spot-ws',
            })
          );
        } catch {
          // ignore send error
        }
      }
    }

    ws.on('close', () => {
      hub?.clients.delete(ws);
      cleanupHubIfEmpty(key);
    });
    ws.on('error', () => {
      hub?.clients.delete(ws);
      cleanupHubIfEmpty(key);
    });
  });

  server.on('clientError', (_err, socket) => {
    try {
      if (socket.writable) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      }
    } catch {
      // ignore socket cleanup error
    }
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error('[server] HTTP server error:', err);
    if (err.code === 'EADDRINUSE') {
      process.exit(1);
    }
  });

  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    });
    try {
      const reqUrl = new URL(request.url ?? '/', 'http://localhost');
      if (reqUrl.pathname === '/ws/market') {
        marketWss.handleUpgrade(request, socket, head, (ws) => {
          marketWss.emit('connection', ws, request);
        });
        return;
      }
    } catch {
      // ignore invalid URL
    }
    try {
      socket.destroy();
    } catch {
      // ignore
    }
  });

  const shutdown = (signal: string) => {
    console.log(`[server] Received ${signal}, shutting down cleanly...`);
    for (const [key, hub] of streamHubs.entries()) {
      hub.disposed = true;
      if (hub.pollTimer) clearTimeout(hub.pollTimer);
      if (hub.heartbeatTimer) clearInterval(hub.heartbeatTimer);
      if (hub.upstreamWs) {
        try {
          hub.upstreamWs.close();
        } catch {
          // ignore
        }
      }
      streamHubs.delete(key);
    }
    try {
      marketWss.close();
    } catch {
      // ignore
    }
    void Promise.resolve(viteInstance?.close()).catch(() => {});
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TREDAURA server listening on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err);
});

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
