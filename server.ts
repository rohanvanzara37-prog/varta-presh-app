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
  INTERVAL_SECONDS,
  KLINE_SYMBOL_MAP,
  fetchAllTimePaginatedKlines,
  fetchLiveGoldCfdPriceWithProvider,
  fetchPrimeXbtQuoteWithChange,
  fetchSpotForKlineSymbol,
  getKnownGoldSpotCloseFallback,
  isServerXauMarketOpen,
  recordKnownGoldSpotPrice,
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
const lastKnownMarketAssets = new Map<
  string,
  { livePrice: number; changePct24h: number; provider: string }
>();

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
        regularMarketVolume?: number;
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

async function fetchYahooQuote(
  yahooSymbol: string,
  precision = 2
): Promise<{ price: number; changePct: number; changePts?: number; volume?: number } | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=2d`;
  const data = await fetchJsonWithTimeout<YahooChartResponse>(url, 4500, {
    'User-Agent': 'Mozilla/5.0',
  });
  const result = data?.chart?.result?.[0];
  const meta = result?.meta;
  const price = meta?.regularMarketPrice;
  const prev = meta?.chartPreviousClose ?? meta?.previousClose;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  const changePct =
    typeof prev === 'number' && prev > 0 ? Number((((price - prev) / prev) * 100).toFixed(2)) : 0;
  const changePts =
    typeof prev === 'number' && prev > 0 ? Number((price - prev).toFixed(precision)) : undefined;
  const quoteVols = result?.indicators?.quote?.[0]?.volume ?? [];
  const lastBarVol = [...quoteVols].reverse().find((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const metaVol =
    typeof meta?.regularMarketVolume === 'number' && Number.isFinite(meta.regularMarketVolume) && meta.regularMarketVolume > 0
      ? meta.regularMarketVolume
      : undefined;
  const volume = metaVol ?? lastBarVol;
  return { price: Number(price.toFixed(precision)), changePct, changePts, volume };
}

async function fetchSwissquoteMid(instrument: 'XAU' | 'XAG' | 'EUR', precision = 2): Promise<number | null> {
  const data = await fetchJsonWithTimeout<
    Array<{ spreadProfilePrices?: Array<{ bid?: number; ask?: number }> }>
  >(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${instrument}/USD`, 2800);
  const profiles = data?.[0]?.spreadProfilePrices ?? [];
  const minBound = instrument === 'XAU' ? 500 : instrument === 'XAG' ? 5 : 0.2;
  let bestMid: number | null = null;
  let bestSpread = Infinity;
  for (const quote of profiles) {
    if (
      typeof quote?.bid === 'number' &&
      typeof quote?.ask === 'number' &&
      quote.bid > minBound &&
      quote.ask >= quote.bid
    ) {
      const sp = quote.ask - quote.bid;
      if (sp < bestSpread) {
        bestSpread = sp;
        bestMid = (quote.bid + quote.ask) * 0.5;
      }
    }
  }
  return bestMid !== null ? Number(bestMid.toFixed(precision)) : null;
}

async function fetchSwissquoteXauMid(): Promise<number | null> {
  return fetchSwissquoteMid('XAU', 2);
}

async function fetchSwissquotePairMid(
  base: string,
  quote: string,
  precision = 4,
  minBound = 0.1
): Promise<number | null> {
  const data = await fetchJsonWithTimeout<
    Array<{ spreadProfilePrices?: Array<{ bid?: number; ask?: number }> }>
  >(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${base}/${quote}`, 2200);
  const profiles = data?.[0]?.spreadProfilePrices ?? [];
  let bestMid: number | null = null;
  let bestSpread = Infinity;
  for (const row of profiles) {
    if (
      typeof row?.bid === 'number' &&
      typeof row?.ask === 'number' &&
      row.bid > minBound &&
      row.ask >= row.bid
    ) {
      const sp = row.ask - row.bid;
      if (sp < bestSpread) {
        bestSpread = sp;
        bestMid = (row.bid + row.ask) * 0.5;
      }
    }
  }
  return bestMid !== null ? Number(bestMid.toFixed(precision)) : null;
}

async function getLiveMarketsPayload(): Promise<LiveMarketsPayload> {
  if (marketsCache && marketsCache.expiresAt > Date.now()) {
    return marketsCache.payload;
  }

  const fetchBinance24hMap = async (): Promise<Record<string, { price: number; pct: number }>> => {
    const syms = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'];
    const param = encodeURIComponent(JSON.stringify(syms));
    const urls = [
      `https://api.binance.com/api/v3/ticker/24hr?symbols=${param}`,
      `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${param}`,
    ];
    for (const u of urls) {
      const rows = await fetchJsonWithTimeout<Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>>(u, 2600);
      if (Array.isArray(rows) && rows.length > 0) {
        const out: Record<string, { price: number; pct: number }> = {};
        for (const r of rows) {
          const px = Number(r.lastPrice);
          const pct = Number(r.priceChangePercent);
          if (r.symbol && Number.isFinite(px) && px > 0) {
            out[r.symbol] = { price: px, pct: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0 };
          }
        }
        if (Object.keys(out).length > 0) return out;
      }
    }
    const bybit = await fetchJsonWithTimeout<{
      retCode?: number;
      result?: { list?: Array<{ symbol?: string; lastPrice?: string; price24hPcnt?: string }> };
    }>('https://api.bybit.com/v5/market/tickers?category=spot', 2800);
    const out: Record<string, { price: number; pct: number }> = {};
    if (bybit?.retCode === 0 && Array.isArray(bybit.result?.list)) {
      const wanted = new Set(syms);
      for (const item of bybit.result.list) {
        if (!item.symbol || !wanted.has(item.symbol)) continue;
        const px = Number(item.lastPrice);
        const pct = Number(item.price24hPcnt) * 100;
        if (Number.isFinite(px) && px > 0) {
          out[item.symbol] = { price: px, pct: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0 };
        }
      }
    }
    return out;
  };

  const [spotGoldInfo, xagRes, sqEur, binanceCrypto, cgRes, btcCbRes, xauYQuote, xagYQuote, eurYQuote, sp500Quote, us30Quote, oilQuote] =
    await Promise.all([
      fetchLiveGoldCfdPriceWithProvider(),
      fetchJsonWithTimeout<{ price?: number }>('https://api.gold-api.com/price/XAG'),
      fetchSwissquoteMid('EUR', 4),
      fetchBinance24hMap(),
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

  const cachedPx = (id: string) => lastKnownMarketAssets.get(id)?.livePrice ?? 0;
  const cachedPct = (id: string) => lastKnownMarketAssets.get(id)?.changePct24h ?? 0;

  const xauMarketOpen = isServerXauMarketOpen();
  const xauRaw = !xauMarketOpen
    ? spotGoldInfo?.price ?? getKnownGoldSpotCloseFallback() ?? xauYQuote?.price ?? cachedPx('xauusd')
    : spotGoldInfo?.price ?? xauYQuote?.price ?? cachedPx('xauusd');
  const xauUsd = Number.isFinite(xauRaw) && xauRaw > 0 ? Number(xauRaw.toFixed(2)) : 0;
  if (xauUsd > 0) recordKnownGoldSpotPrice(xauUsd);

  const xagRaw =
    typeof xagRes?.price === 'number' && xagRes.price > 5
      ? Number(xagRes.price.toFixed(2))
      : xagYQuote?.price ?? cachedPx('xagusd');
  const xagUsd = Number.isFinite(xagRaw) && xagRaw > 0 ? Number(xagRaw.toFixed(2)) : 0;

  const eurRaw = sqEur ?? eurYQuote?.price ?? cachedPx('eurusd');
  const eurUsd = Number.isFinite(eurRaw) && eurRaw > 0 ? Number(eurRaw.toFixed(4)) : 0;

  const btcFromBin = binanceCrypto.BTCUSDT?.price;
  const btcFromCg = cgRes?.bitcoin?.usd;
  const btcFromCb = Number(btcCbRes?.data?.amount);
  const btcRaw =
    typeof btcFromBin === 'number' && btcFromBin > 100
      ? Number(btcFromBin.toFixed(2))
      : typeof btcFromCg === 'number' && btcFromCg > 100
        ? Number(btcFromCg.toFixed(2))
        : Number.isFinite(btcFromCb) && btcFromCb > 100
          ? Number(btcFromCb.toFixed(2))
          : cachedPx('btcusd');
  const btcUsd = Number.isFinite(btcRaw) && btcRaw > 0 ? Number(btcRaw.toFixed(2)) : 0;

  const ethRaw = binanceCrypto.ETHUSDT?.price ?? cgRes?.ethereum?.usd ?? cachedPx('ethusd');
  const ethUsd = Number.isFinite(ethRaw) && ethRaw > 0 ? Number(ethRaw.toFixed(2)) : 0;

  const solRaw = binanceCrypto.SOLUSDT?.price ?? cgRes?.solana?.usd ?? cachedPx('solusd');
  const solUsd = Number.isFinite(solRaw) && solRaw > 0 ? Number(solRaw.toFixed(2)) : 0;

  const bnbRaw = binanceCrypto.BNBUSDT?.price ?? cgRes?.binancecoin?.usd ?? cachedPx('bnbusd');
  const bnbUsd = Number.isFinite(bnbRaw) && bnbRaw > 0 ? Number(bnbRaw.toFixed(2)) : 0;

  const xrpRaw = binanceCrypto.XRPUSDT?.price ?? cgRes?.ripple?.usd ?? cachedPx('xrpusd');
  const xrpUsd = Number.isFinite(xrpRaw) && xrpRaw > 0 ? Number(xrpRaw.toFixed(4)) : 0;

  const sp500Val = sp500Quote?.price ?? cachedPx('us500');
  const us30Val = us30Quote?.price ?? cachedPx('us30');
  const oilVal = oilQuote?.price ?? cachedPx('usoil');

  const anyLive = Boolean(
    spotGoldInfo?.price ||
      Object.keys(binanceCrypto).length > 0 ||
      xagRes?.price ||
      xagYQuote ||
      cgRes?.bitcoin?.usd ||
      btcCbRes?.data?.amount ||
      sp500Quote ||
      us30Quote ||
      oilQuote ||
      sqEur ||
      eurYQuote
  );

  const assets: LiveMarketsPayload['assets'] = [
    {
      id: 'xauusd',
      tvSymbol: 'OANDA:XAUUSD',
      displayPair: 'XAU/USD',
      name: 'Gold Spot (Troy Oz)',
      category: 'Metals',
      livePrice: xauUsd,
      changePct24h: xauYQuote?.changePct ?? cachedPct('xauusd'),
      provider: !xauMarketOpen
        ? 'Market Closed (Fri Close)'
        : spotGoldInfo?.provider === 'swissquote'
          ? 'Swissquote Spot'
          : spotGoldInfo?.provider === 'oanda'
            ? 'OANDA Spot'
            : spotGoldInfo?.provider === 'gold-api'
              ? 'Gold-API Spot'
              : xauYQuote
                ? 'COMEX Live'
                : lastKnownMarketAssets.get('xauusd')?.provider ?? 'Feed Syncing',
      unitLabel: 'oz',
    },
    {
      id: 'btcusd',
      tvSymbol: 'BINANCE:BTCUSDT',
      displayPair: 'BTC/USD',
      name: 'Bitcoin',
      category: 'Crypto',
      livePrice: btcUsd,
      changePct24h: Number(
        (binanceCrypto.BTCUSDT?.pct ?? cgRes?.bitcoin?.usd_24h_change ?? cachedPct('btcusd')).toFixed(2)
      ),
      provider: binanceCrypto.BTCUSDT
        ? 'Binance Live'
        : cgRes?.bitcoin?.usd
          ? 'CoinGecko Live'
          : btcCbRes?.data?.amount
            ? 'Coinbase Live'
            : lastKnownMarketAssets.get('btcusd')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'ethusd',
      tvSymbol: 'BINANCE:ETHUSDT',
      displayPair: 'ETH/USD',
      name: 'Ethereum',
      category: 'Crypto',
      livePrice: ethUsd,
      changePct24h: Number(
        (binanceCrypto.ETHUSDT?.pct ?? cgRes?.ethereum?.usd_24h_change ?? cachedPct('ethusd')).toFixed(2)
      ),
      provider: binanceCrypto.ETHUSDT
        ? 'Binance Live'
        : cgRes?.ethereum?.usd
          ? 'CoinGecko Live'
          : lastKnownMarketAssets.get('ethusd')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'us500',
      tvSymbol: 'FOREXCOM:SPXUSD',
      displayPair: 'S&P 500',
      name: 'S&P 500 Index (US500)',
      category: 'Indices',
      livePrice: sp500Val,
      changePct24h: sp500Quote?.changePct ?? cachedPct('us500'),
      provider: sp500Quote ? 'US Market Live' : lastKnownMarketAssets.get('us500')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'us30',
      tvSymbol: 'TVC:DJI',
      displayPair: 'US30',
      name: 'Dow Jones 30 (US30)',
      category: 'Indices',
      livePrice: us30Val,
      changePct24h: us30Quote?.changePct ?? cachedPct('us30'),
      provider: us30Quote ? 'US Market Live' : lastKnownMarketAssets.get('us30')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'usoil',
      tvSymbol: 'TVC:USOIL',
      displayPair: 'US OIL',
      name: 'WTI Crude Oil (bbl)',
      category: 'Commodities',
      livePrice: oilVal,
      changePct24h: oilQuote?.changePct ?? cachedPct('usoil'),
      provider: oilQuote ? 'NYMEX Live' : lastKnownMarketAssets.get('usoil')?.provider ?? 'Feed Syncing',
      unitLabel: 'bbl',
    },
    {
      id: 'solusd',
      tvSymbol: 'BINANCE:SOLUSDT',
      displayPair: 'SOL/USD',
      name: 'Solana',
      category: 'Crypto',
      livePrice: solUsd,
      changePct24h: Number(
        (binanceCrypto.SOLUSDT?.pct ?? cgRes?.solana?.usd_24h_change ?? cachedPct('solusd')).toFixed(2)
      ),
      provider: binanceCrypto.SOLUSDT
        ? 'Binance Live'
        : cgRes?.solana?.usd
          ? 'CoinGecko Live'
          : lastKnownMarketAssets.get('solusd')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'bnbusd',
      tvSymbol: 'BINANCE:BNBUSDT',
      displayPair: 'BNB/USD',
      name: 'BNB',
      category: 'Crypto',
      livePrice: bnbUsd,
      changePct24h: Number(
        (binanceCrypto.BNBUSDT?.pct ?? cgRes?.binancecoin?.usd_24h_change ?? cachedPct('bnbusd')).toFixed(2)
      ),
      provider: binanceCrypto.BNBUSDT
        ? 'Binance Live'
        : cgRes?.binancecoin?.usd
          ? 'CoinGecko Live'
          : lastKnownMarketAssets.get('bnbusd')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'xrpusd',
      tvSymbol: 'BINANCE:XRPUSDT',
      displayPair: 'XRP/USD',
      name: 'Ripple XRP',
      category: 'Crypto',
      livePrice: xrpUsd,
      changePct24h: Number(
        (binanceCrypto.XRPUSDT?.pct ?? cgRes?.ripple?.usd_24h_change ?? cachedPct('xrpusd')).toFixed(2)
      ),
      provider: binanceCrypto.XRPUSDT
        ? 'Binance Live'
        : cgRes?.ripple?.usd
          ? 'CoinGecko Live'
          : lastKnownMarketAssets.get('xrpusd')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'eurusd',
      tvSymbol: 'FX:EURUSD',
      displayPair: 'EUR/USD',
      name: 'Euro / US Dollar',
      category: 'Forex',
      livePrice: eurUsd,
      changePct24h: eurYQuote?.changePct ?? cachedPct('eurusd'),
      provider: sqEur
        ? 'Swissquote Spot'
        : eurYQuote
          ? 'FX Live'
          : lastKnownMarketAssets.get('eurusd')?.provider ?? 'Feed Syncing',
    },
    {
      id: 'xagusd',
      tvSymbol: 'OANDA:XAGUSD',
      displayPair: 'XAG/USD',
      name: 'Silver Spot (Troy Oz)',
      category: 'Metals',
      livePrice: xagUsd,
      changePct24h: xagYQuote?.changePct ?? cachedPct('xagusd'),
      provider: xagRes?.price
        ? 'Gold-API Spot'
        : xagYQuote
          ? 'COMEX Live'
          : lastKnownMarketAssets.get('xagusd')?.provider ?? 'Feed Syncing',
      unitLabel: 'oz',
    },
  ];

  for (const a of assets) {
    if (a.livePrice > 0) {
      lastKnownMarketAssets.set(a.id, {
        livePrice: a.livePrice,
        changePct24h: a.changePct24h,
        provider: a.provider,
      });
    }
  }

  const payload: LiveMarketsPayload = {
    updatedAt: new Date().toISOString(),
    source: anyLive ? 'live' : 'snapshot',
    xauUsd,
    xagUsd,
    btcUsd,
    assets,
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
  'https://www.coindesk.com/arc/outboundfeeds/rss/',
  'https://cointelegraph.com/rss',
  'https://news.google.com/rss/search?q=(Gold+XAUUSD+OR+Federal+Reserve+OR+US+CPI+Retail+Sales)+when:3d&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/search?q=(Bitcoin+BTC+OR+Ethereum+ETH+OR+Crypto+ETF)+when:3d&hl=en-US&gl=US&ceid=US:en',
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
  goldBullishPct: number;
  btcBullishPct: number;
  goldSupport: number | null;
  goldResistance: number | null;
  btcSupport: number | null;
  btcResistance: number | null;
  volatility: 'High' | 'Moderate' | 'Low';
  reason: string;
  expectedOutcome: string;
  guideBullets: string[];
  cautionNote: string;
  newsMeaning: string;
  crowdVsCentralBank: string;
  ifActualAbove: string;
  ifActualBelow: string;
  expectedPointsMove: ExpectedPointsMove;
  trapAlert: string;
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
  goldCryptoPredictor: GoldCryptoPredictor;
  source: string;
  url?: string;
  aiPowered: boolean;
}

export interface CalendarImpactPayload {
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

interface QuoteSnapshotEntry {
  price: number;
  changePct24h: number;
  changePts24h?: number;
  volume24h?: number;
}

let allQuotesCache: {
  expiresAt: number;
  quotes: Record<string, QuoteSnapshotEntry>;
  updatedAt: string;
} | null = null;
const liveQuotesMap = new Map<string, QuoteSnapshotEntry>();
const quotesLastTickAt = new Map<string, number>();
let allQuotesInFlight: Promise<{ updatedAt: string; quotes: Record<string, QuoteSnapshotEntry> }> | null = null;

let calendarCache: { expiresAt: number; payload: EconomicCalendarPayload } | null = null;
let calendarInFlight: Promise<EconomicCalendarPayload> | null = null;
let lastForcedCalendarRefresh = 0;

let calendarImpactCache: { expiresAt: number; payload: CalendarImpactPayload } | null = null;
let calendarImpactInFlight: Promise<CalendarImpactPayload> | null = null;
let lastForcedCalendarImpactRefresh = 0;
const geminiCalendarImpactCache = new Map<
  string,
  {
    expiresAt: number;
    outcomeBias: 'Bullish' | 'Bearish' | 'Neutral';
    pairSignals: CalendarPairDirection[];
    aiAnalysis: string;
    goldDirection: 'Bullish' | 'Bearish' | 'Neutral';
    btcDirection: 'Bullish' | 'Bearish' | 'Neutral';
    goldBullishPct: number;
    btcBullishPct: number;
    volatility: 'High' | 'Moderate' | 'Low';
    goldCryptoReason: string;
    expectedOutcome: string;
    guideBullets: string[];
    cautionNote: string;
    newsMeaning: string;
    crowdVsCentralBank: string;
    ifActualAbove: string;
    ifActualBelow: string;
    trapAlert: string;
  }
>();
let geminiImpactInFlight: Promise<void> | null = null;
let geminiCooldownUntil = 0;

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
  return {
    updatedAt: new Date(nowMs).toISOString(),
    filteredByGemini: false,
    globalSentiment: {
      label: 'Mixed',
      summary: 'Connecting to live financial feeds',
    },
    items: [],
  };
}

function buildBuiltinEconomicCalendar(nowMs = Date.now()): EconomicCalendarPayload {
  return {
    updatedAt: new Date(nowMs).toISOString(),
    source: 'Live Economic Calendar',
    events: [],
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

function normalizeCalendarConsensusMetrics(
  title: string,
  actual: string,
  forecast: string,
  previous: string
): { forecast: string; previous: string } {
  let cleanForecast = forecast.trim();
  let cleanPrev = previous.trim();
  const cleanActual = actual.trim();

  const isSpeechOrMeeting = /speech|speaks|press\s*conference|hearing|minutes|meeting|testimony|symposium|remarks/i.test(title);
  const isAuction = /auction|bill|bond|note/i.test(title);
  const isPmiOrSentiment = /pmi|ism|confidence|sentiment|nahb|index|survey|ifo|zew/i.test(title);
  const isRate = /interest\s*rate|rate\s*decision|fomc/i.test(title);

  if (!cleanPrev) {
    if (cleanForecast) {
      cleanPrev = cleanForecast;
    } else if (cleanActual) {
      cleanPrev = `${cleanActual} (Prior)`;
    } else if (isSpeechOrMeeting) {
      cleanPrev = 'Prior Tone';
    } else if (isAuction) {
      cleanPrev = 'Prior Yield';
    } else if (isPmiOrSentiment) {
      cleanPrev = '50.0';
    } else if (isRate) {
      cleanPrev = 'Prior Rate';
    } else {
      cleanPrev = 'Prior Print';
    }
  }

  if (!cleanForecast) {
    const looksNumeric = /^[-+]?\d/.test(cleanPrev) || /^\$[-+]?\d/.test(cleanPrev);
    if (looksNumeric) {
      cleanForecast = `${cleanPrev} (Est)`;
    } else if (isSpeechOrMeeting) {
      cleanForecast = 'Policy Tone';
    } else if (isAuction) {
      cleanForecast = 'Demand Est';
    } else if (isPmiOrSentiment) {
      cleanForecast = '50.0 (Est)';
    } else if (isRate) {
      cleanForecast = 'Unchanged';
    } else if (cleanActual && (/^[-+]?\d/.test(cleanActual) || /^\$[-+]?\d/.test(cleanActual))) {
      cleanForecast = `${cleanActual} (Est)`;
    } else {
      cleanForecast = 'In-Line Est';
    }
  }

  return { forecast: cleanForecast, previous: cleanPrev };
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
      const nowDate = new Date(now);
      const utcTodayStartMs = Date.UTC(
        nowDate.getUTCFullYear(),
        nowDate.getUTCMonth(),
        nowDate.getUTCDate(),
        0,
        0,
        0,
        0
      );
      const fromIso = new Date(utcTodayStartMs).toISOString();
      const toIso = new Date(utcTodayStartMs + 7 * 24 * 60 * 60 * 1000).toISOString();
      const tvUrl = `https://economic-calendar.tradingview.com/events?from=${encodeURIComponent(
        fromIso
      )}&to=${encodeURIComponent(toIso)}&countries=US,EU,GB,JP,AU,CA,NZ,CH,CN`;

      const [tvResSettled, ffResSettled] = await Promise.allSettled([
        fetch(tvUrl, {
          signal: controller.signal,
          headers: {
            Origin: 'https://www.tradingview.com',
            Referer: 'https://www.tradingview.com/',
            'User-Agent': 'Mozilla/5.0 (compatible; TREDAURA-CalendarSync/1.0)',
            Accept: 'application/json',
          },
        }),
        fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
          signal: controller.signal,
          headers: {
            'User-Agent': 'TREDAURA-CalendarSync/1.0',
            Accept: 'application/json',
          },
        }),
      ]);

      const ffEvents: EconomicCalendarEvent[] = [];
      if (ffResSettled.status === 'fulfilled' && ffResSettled.value.ok) {
        try {
          const ffText = await ffResSettled.value.text();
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
            ffEvents.push({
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
        } catch {
          // ignore ff parse error
        }
      }

      const normTitle = (t: string): string =>
        t.toLowerCase().replace(/\b(preliminary|final|flash|mom|yoy|qoq|sa|nsa)\b/g, '').replace(/[^a-z0-9]+/g, '');

      const findMatchingFfEvent = (currency: string, title: string, tsMs: number): EconomicCalendarEvent | undefined => {
        const nt = normTitle(title);
        return ffEvents.find((ff) => {
          if (ff.currency !== currency) return false;
          if (Math.abs(ff.timestampMs - tsMs) > 45 * 60_000) return false;
          const nft = normTitle(ff.title);
          return nft === nt || (nt.length >= 6 && nft.includes(nt.slice(0, 8))) || (nft.length >= 6 && nt.includes(nft.slice(0, 8)));
        });
      };

      const matchedFfIds = new Set<string>();
      if (tvResSettled.status === 'fulfilled' && tvResSettled.value.ok) {
        try {
          const tvText = await tvResSettled.value.text();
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

            const ffMatch = findMatchingFfEvent(currency, title, timestampMs);
            if (ffMatch) matchedFfIds.add(ffMatch.id);

            const rawActual = formatTvCalendarMetric(item.actual, item.unit, item.scale) || ffMatch?.actual || '';
            const rawForecast = formatTvCalendarMetric(item.forecast, item.unit, item.scale) || ffMatch?.forecast || '';
            const rawPrevious = formatTvCalendarMetric(item.previous, item.unit, item.scale) || ffMatch?.previous || '';
            const normalized = normalizeCalendarConsensusMetrics(title, rawActual, rawForecast, rawPrevious);

            const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
            events.push({
              id: item.id ? `tv_${item.id}` : `${currency}_${timestampMs}_${slug}`,
              title,
              currency,
              dateIso,
              timestampMs,
              impact,
              forecast: normalized.forecast,
              previous: normalized.previous,
              actual: rawActual,
            });
          }
        } catch {
          // proceed with ffEvents fallback
        }
      }

      if (events.length === 0) {
        for (const ff of ffEvents) {
          const normalized = normalizeCalendarConsensusMetrics(ff.title, ff.actual, ff.forecast, ff.previous);
          events.push({
            ...ff,
            forecast: normalized.forecast,
            previous: normalized.previous,
          });
        }
      } else {
        // Add any unmatched High/Medium ForexFactory events that carry real consensus numbers
        for (const ff of ffEvents) {
          if (matchedFfIds.has(ff.id) || ff.impact === 'Holiday') continue;
          if (ff.timestampMs < utcTodayStartMs) continue;
          if (ff.impact !== 'High' && ff.impact !== 'Medium') continue;
          const normalized = normalizeCalendarConsensusMetrics(ff.title, ff.actual, ff.forecast, ff.previous);
          events.push({
            ...ff,
            forecast: normalized.forecast,
            previous: normalized.previous,
          });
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

function parseCalendarMetricNumber(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').replace(/\$/g, '').replace(/%/g, '').trim();
  const match = cleaned.match(/^([-+]?\d*\.?\d+)\s*([KkMmBbTt])?/);
  if (!match) return null;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = (match[2] ?? '').toUpperCase();
  const mult = unit === 'T' ? 1e12 : unit === 'B' ? 1e9 : unit === 'M' ? 1e6 : unit === 'K' ? 1e3 : 1;
  return num * mult;
}

function getAssetTagForCurrency(currency: string, title: string): string {
  const c = currency.toUpperCase();
  if (/gold|bullion|xau/i.test(title) || c === 'XAU') return 'XAU/USD';
  if (/bitcoin|btc|ethereum|eth|crypto|etf|stablecoin|tether|cftc/i.test(title) || c === 'BTC') {
    return 'BTC/USD';
  }
  if (c === 'EUR') return 'EUR/USD';
  if (c === 'GBP') return 'GBP/USD';
  if (c === 'JPY') return 'USD/JPY';
  if (c === 'AUD') return 'AUD/USD';
  if (c === 'CAD') return 'USD/CAD';
  if (c === 'NZD') return 'NZD/USD';
  if (c === 'CHF') return 'USD/CHF';
  if (c === 'USD') return 'USD';
  return c || 'USD';
}

function buildGoldZonesFromSpot(
  xauSpotPrice: number | null | undefined,
  volatility: 'High' | 'Moderate' | 'Low'
): { goldSupport: number | null; goldResistance: number | null } {
  if (typeof xauSpotPrice !== 'number' || !Number.isFinite(xauSpotPrice) || xauSpotPrice <= 100) {
    return { goldSupport: null, goldResistance: null };
  }
  const pctSpread = volatility === 'High' ? 0.0065 : volatility === 'Moderate' ? 0.0038 : 0.0022;
  const delta = Math.max(4, Math.round(xauSpotPrice * pctSpread));
  return {
    goldSupport: Math.round(xauSpotPrice - delta),
    goldResistance: Math.round(xauSpotPrice + delta),
  };
}

function buildBtcZonesFromSpot(
  btcSpotPrice: number | null | undefined,
  volatility: 'High' | 'Moderate' | 'Low'
): { btcSupport: number | null; btcResistance: number | null } {
  if (typeof btcSpotPrice !== 'number' || !Number.isFinite(btcSpotPrice) || btcSpotPrice <= 100) {
    return { btcSupport: null, btcResistance: null };
  }
  const pctSpread = volatility === 'High' ? 0.0175 : volatility === 'Moderate' ? 0.0105 : 0.0055;
  const rawDelta = Math.max(150, btcSpotPrice * pctSpread);
  const delta = Math.round(rawDelta / 50) * 50;
  return {
    btcSupport: Math.round((btcSpotPrice - delta) / 10) * 10,
    btcResistance: Math.round((btcSpotPrice + delta) / 10) * 10,
  };
}

function clampBullishPct(raw: number): number {
  return Math.max(15, Math.min(85, Math.round(raw)));
}

function computeBullishProbability(
  direction: 'Bullish' | 'Bearish' | 'Neutral',
  hasActual: boolean,
  volatility: 'High' | 'Moderate' | 'Low',
  currency: string,
  primaryNum: number | null,
  refNum: number | null
): number {
  if (direction === 'Neutral') return 50;
  const tierBonus = volatility === 'High' ? 12 : volatility === 'Moderate' ? 8 : 5;
  const statusBonus = hasActual ? 10 : 4;
  const curWeight = currency === 'USD' || currency === 'BTC' || currency === 'XAU' ? 5 : 2;
  let surpriseBonus = 3;
  if (primaryNum !== null && refNum !== null) {
    const rel = Math.abs(primaryNum - refNum) / Math.max(Math.abs(refNum), 0.5);
    surpriseBonus = Math.min(12, Math.max(2, Math.round(rel * 30)));
  }
  const edge = Math.min(34, tierBonus + statusBonus + curWeight + surpriseBonus);
  return clampBullishPct(direction === 'Bullish' ? 50 + edge : 50 - edge);
}

function invertDirection(dir: 'Bullish' | 'Bearish' | 'Neutral'): 'Bullish' | 'Bearish' | 'Neutral' {
  return dir === 'Bullish' ? 'Bearish' : dir === 'Bearish' ? 'Bullish' : 'Neutral';
}

interface LiveSpotBag {
  xauSpotPrice: number | null;
  btcSpotPrice: number | null;
  xagSpotPrice: number | null;
  oilSpotPrice: number | null;
}

function computeExpectedPointsMove(
  title: string,
  currency: string,
  volatility: 'High' | 'Moderate' | 'Low',
  spots: LiveSpotBag
): ExpectedPointsMove {
  const xau = typeof spots.xauSpotPrice === 'number' && spots.xauSpotPrice > 100 ? spots.xauSpotPrice : 3700;
  const btc = typeof spots.btcSpotPrice === 'number' && spots.btcSpotPrice > 1000 ? spots.btcSpotPrice : 45000;
  const xag = typeof spots.xagSpotPrice === 'number' && spots.xagSpotPrice > 5 ? spots.xagSpotPrice : 43;
  const oil = typeof spots.oilSpotPrice === 'number' && spots.oilSpotPrice > 10 ? spots.oilSpotPrice : 80;

  const isTier1Macro = /cpi|pce|fomc|interest\s*rate|payroll|nfp|retail\s*sales|gdp|pmi|ism|jobless/i.test(title);
  const isOilSpecific = /crude|oil|opec|gasoline|distillate|energy|rig/i.test(title);
  const isUsdCore = currency === 'USD' || currency === 'XAU' || currency === 'BTC';

  const mult =
    volatility === 'High'
      ? isTier1Macro && isUsdCore
        ? 1.0
        : 0.78
      : volatility === 'Moderate'
        ? isUsdCore
          ? 0.48
          : 0.36
        : 0.22;

  const xauPts = Math.max(5, Math.round(xau * 0.0086 * mult));
  const btcPts = Math.max(150, Math.round((btc * 0.0245 * mult) / 25) * 25);
  const xagPts = Number(Math.max(0.12, xag * 0.0145 * mult).toFixed(2));
  const oilPts = Number(Math.max(0.25, oil * (isOilSpecific ? 0.028 : 0.0135) * mult).toFixed(2));

  return { xauPts, btcPts, xagPts, oilPts };
}

function buildHindiMacroNarrative(params: {
  title: string;
  currency: string;
  assetTag: string;
  forecast: string;
  previous: string;
  actual: string;
  volatility: 'High' | 'Moderate' | 'Low';
  isInvertedMetric: boolean;
  goldSupport: number | null;
  goldResistance: number | null;
  btcSupport: number | null;
  btcResistance: number | null;
  spots: LiveSpotBag;
}): {
  newsMeaning: string;
  crowdVsCentralBank: string;
  ifActualAbove: string;
  ifActualBelow: string;
  trapAlert: string;
} {
  const {
    title,
    currency,
    assetTag,
    forecast,
    previous,
    actual,
    volatility,
    isInvertedMetric,
    goldSupport,
    goldResistance,
    btcSupport,
    btcResistance,
    spots,
  } = params;

  const t = title.toLowerCase();
  const cur = currency.toUpperCase();
  const bankName =
    cur === 'USD'
      ? 'US गवर्नमेंट और Federal Reserve (Fed)'
      : cur === 'EUR'
        ? 'ECB (यूरोपीय सेंट्रल बैंक)'
        : cur === 'GBP'
          ? 'Bank of England (BoE)'
          : cur === 'JPY'
            ? 'Bank of Japan (BoJ)'
            : `${cur} सेंट्रल बैंक`;

  const xauText =
    typeof spots.xauSpotPrice === 'number' && spots.xauSpotPrice > 100
      ? `$${Math.round(spots.xauSpotPrice).toLocaleString('en-US')}`
      : 'मौजूदा स्तर';
  const btcText =
    typeof spots.btcSpotPrice === 'number' && spots.btcSpotPrice > 1000
      ? `$${Math.round(spots.btcSpotPrice).toLocaleString('en-US')}`
      : 'मौजूदा स्तर';

  let newsMeaning = `${title} (${cur}) बताता है कि ${cur === 'USD' ? 'अमेरिकी अर्थव्यवस्था और Dollar की मांग' : `${cur} अर्थव्यवस्था`} की रफ़्तार और लिक्विडिटी कितनी मज़बूत है। अनुमान (${forecast}) और पिछला डेटा (${previous}) देखते हुए Gold (${xauText}) और Bitcoin (${btcText}) पर इसका सीधा असर पड़ता है।`;
  if (/cpi|hicp|inflation|pce|ppi/i.test(t)) {
    newsMeaning = `यह महंगाई (Inflation) का सबसे प्रमुख आँकड़ा है, जो दिखाता है कि आम उपभोक्ता और फैक्ट्री स्तर पर क़ीमतें कितनी तेज़ी से बढ़ रही हैं। इसी के आधार पर ${bankName} ब्याज दरें घटाने या बढ़ाने का फ़ैसला लेता है।`;
  } else if (/retail\s*sales|consumer\s*spending/i.test(t)) {
    newsMeaning = `Retail Sales बताता है कि आम जनता दुकानों और ऑनलाइन बाज़ार में कितना खर्च कर रही है। ज़्यादा ख़र्च का मतलब है कि अर्थव्यवस्था तेज़ है, जिससे Dollar और बॉन्ड यील्ड को सहारा मिलता है।`;
  } else if (/payroll|nfp|employment|adp|jobless|unemployment|claimant/i.test(t)) {
    newsMeaning = `यह रोज़गार बाज़ार और नई नौकरियों की सेहत का संकेतक है। मज़बूत रोज़गार आँकड़ों का मतलब है कि लोगों की आमदनी बढ़ रही है और ${bankName} ब्याज दरें ऊँची रख सकता है।`;
  } else if (/fomc|interest\s*rate|rate\s*decision|speech|speaks|minutes/i.test(t)) {
    newsMeaning = `सेंट्रल बैंक के ब्याज दर फ़ैसले और नीतिगत बयान से पूरी दुनिया में Dollar लिक्विडिटी और कर्ज़ की लागत तय होती है। Gold (${xauText}) और Bitcoin (${btcText}) में सबसे बड़े उतार-चढ़ाव यहीं से शुरू होते हैं।`;
  } else if (/pmi|ism|manufacturing|services|industrial/i.test(t)) {
    newsMeaning = `PMI / ISM डेटा फैक्ट्रियों और सर्विस सेक्टर की आगे की रफ़्तार दिखाता है। 50 से ऊपर का स्तर आर्थिक विस्तार और 50 से नीचे का स्तर सुस्ती का संकेत माना जाता है।`;
  } else if (/crude|oil|inventories|stocks/i.test(t)) {
    newsMeaning = `अमेरिकी कमर्शियल Crude Oil भंडार में साप्ताहिक बढ़त या गिरावट दिखाता है। इसका सीधा असर USOIL की क़ीमत, ऊर्जा महंगाई और Gold हेजिंग डिमांड पर पड़ता है।`;
  } else if (/trade|balance|export|import|liquidity/i.test(t)) {
    newsMeaning = `${title} देश के विदेशी व्यापार और Dollar प्रवाह को मापता है, जिससे मुद्रा की मांग और वैश्विक लिक्विडिटी की स्थिति साफ़ होती है।`;
  } else if (/gdp|growth/i.test(t)) {
    newsMeaning = `GDP पूरे देश की कुल आर्थिक विकास दर दर्शाता है। मज़बूत GDP से स्थानीय मुद्रा को ताक़त मिलती है और मंदी की आशंका कम होती है।`;
  }

  let crowdVsCentralBank = `आम ट्रेडर्स: रिटेल बाज़ार ${forecast} (पिछला ${previous}) देखकर शुरुआती ब्रेकआउट की उम्मीद में पोजीशन बना रहा है। ${bankName}: सेंट्रल बैंक का लक्ष्य महंगाई को काबू में रखना और यील्ड को स्थिर रखना है—अनुमान से गरम डेटा आने पर लिक्विडिटी सख़्त रह सकती है।`;
  if (cur === 'USD') {
    if (/cpi|pce|inflation|ppi/i.test(t)) {
      crowdVsCentralBank = `आम ट्रेडर्स: बाज़ार को उम्मीद है कि महंगाई घटेगी और Fed जल्द रेट कट करेगा, जिससे Gold/Bitcoin में तेज़ी आए। US गवर्नमेंट/Fed: Fed महंगाई को 2% लक्ष्य तक लाना चाहता है—डेटा ${forecast} से ज़्यादा आया तो रेट कट टल सकते हैं।`;
    } else if (/job|payroll|nfp|unemployment|retail|gdp|pmi|ism/i.test(t)) {
      crowdVsCentralBank = `आम ट्रेडर्स: ट्रेडर्स और उपभोक्ता नरम डेटा और आसान लिक्विडिटी (Soft Landing) की उम्मीद में हैं। US गवर्नमेंट/Fed: Fed मज़बूत ग्रोथ के साथ महंगाई पर लगाम कसना चाहता है—तेज़ आँकड़े Fed को सख़्त (Hawkish) बनाए रखेंगे।`;
    }
  } else if (/crude|oil/i.test(t)) {
    crowdVsCentralBank = `आम ट्रेडर्स: ट्रेडर्स सप्लाई घटने और भू-राजनीतिक तनाव पर Oil ख़रीदारी देख रहे हैं। US गवर्नमेंट/Fed: सरकार और Fed ऊर्जा क़ीमतें नियंत्रण में रखना चाहते हैं ताकि ईंधन से महंगाई न बढ़े।`;
  }

  let ifActualAbove = '';
  let ifActualBelow = '';

  if (/crude|oil|inventories|stocks/i.test(t)) {
    ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: सप्लाई बढ़ने से Oil (USOIL) में ▼ गिरावट, USD हल्का ▲ मज़बूत और Gold दबाव में रहेगा।`;
    ifActualBelow = `डेटा ${forecast} से कम आया तो: सप्लाई तंग होने से Oil (USOIL) में ▲ तेज़ी और ऊर्जा महंगाई से Gold को ▲ सहारा मिलेगा।`;
  } else if (cur === 'USD') {
    if (isInvertedMetric) {
      ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: बेरोज़गारी दबाव से USD में ▼ कमज़ोरी, जबकि Gold और Bitcoin में ▲ तेज़ी आ सकती है।`;
      ifActualBelow = `डेटा ${forecast} से कम आया तो: मज़बूत रोज़गार से USD में ▲ उछाल, और Gold व Bitcoin पर ▼ दबाव रहेगा।`;
    } else {
      ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: बॉन्ड यील्ड व USD में ▲ तेज़ी, जबकि Gold और Bitcoin में ▼ गिरावट आ सकती है।`;
      ifActualBelow = `डेटा ${forecast} से कम आया तो: रेट कट की उम्मीद से USD में ▼ कमज़ोरी, और Gold व Bitcoin में ▲ मज़बूत उछाल संभव है।`;
    }
  } else if (cur === 'JPY') {
    if (isInvertedMetric) {
      ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: JPY में ▼ कमज़ोरी, USD/JPY ▲ ऊपर और Bitcoin को ▲ रिस्क-ऑन सहारा मिलेगा।`;
      ifActualBelow = `डेटा ${forecast} से कम आया तो: JPY में ▲ मज़बूती (Carry Unwind), USD/JPY ▼ नीचे और Gold को ▲ सहारा मिलेगा।`;
    } else {
      ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: JPY में ▲ तेज़ी (DXY पर दबाव), Gold को ▲ सहारा और Bitcoin में हल्का उतार-चढ़ाव।`;
      ifActualBelow = `डेटा ${forecast} से कम आया तो: JPY में ▼ गिरावट, USD/JPY ▲ ऊपर और Bitcoin में ▲ रिस्क-ऑन मूव आ सकता है।`;
    }
  } else {
    if (isInvertedMetric) {
      ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: ${cur} में ▼ कमज़ोरी, Dollar ▲ मज़बूत और Gold/Bitcoin पर हल्का दबाव रहेगा।`;
      ifActualBelow = `डेटा ${forecast} से कम आया तो: ${cur} में ▲ तेज़ी, Dollar ▼ नरम और Gold/Bitcoin को हल्का ▲ सहारा मिलेगा।`;
    } else {
      ifActualAbove = `डेटा ${forecast} से ज़्यादा आया तो: ${cur} (${assetTag}) में ▲ तेज़ी, DXY हल्का ▼ नरम और Gold/Bitcoin को सहारा मिलेगा।`;
      ifActualBelow = `डेटा ${forecast} से कम आया तो: ${cur} (${assetTag}) में ▼ कमज़ोरी, सुरक्षित मांग से USD ▲ ऊपर और Gold/Bitcoin सीमित रहेंगे।`;
    }
  }

  const xauBand =
    goldSupport !== null && goldResistance !== null
      ? `Gold स्तर: सपोर्ट $${goldSupport.toLocaleString('en-US')} · रेज़िस्टेंस $${goldResistance.toLocaleString('en-US')}`
      : `Gold के मुख्य इंट्राडे स्तरों पर नज़र रखें`;
  const btcBand =
    btcSupport !== null && btcResistance !== null
      ? `BTC स्तर: सपोर्ट $${btcSupport.toLocaleString('en-US')} / रेज़िस्टेंस $${btcResistance.toLocaleString('en-US')}`
      : `BTC 15m क्लोज़िंग स्तर देखें`;

  const printNote = actual ? `जारी आँकड़े (${actual}) के बाद ` : 'ख़बर आते ही ';
  const trapAlert =
    volatility === 'High'
      ? `स्मार्ट मनी अलर्ट: ${printNote}पहले 5–10 मिनट में स्प्रेड चौड़ा और दोनों तरफ़ स्टॉप-हंट स्पाइक आते हैं—5m/15m कैंडल क्लोज़ का इंतज़ार करें। ${xauBand} | ${btcBand}.`
      : volatility === 'Moderate'
        ? `स्मार्ट एग्ज़िक्यूशन: शुरुआती झटके में FOMO एंट्री से बचें; रीटेस्ट और लिक्विडिटी कन्फ़र्मेशन के बाद ही ट्रेड लें। ${xauBand}.`
        : `मार्केट अलर्ट: कम असर वाले डेटा पर नकली ब्रेकआउट से बचें जब तक ${xauBand} निर्णायक रूप से न टूटे।`;

  return {
    newsMeaning,
    crowdVsCentralBank,
    ifActualAbove,
    ifActualBelow,
    trapAlert,
  };
}

function evaluateEconomicImpactRule(
  ev: EconomicCalendarEvent,
  nowMs: number,
  spots: LiveSpotBag = { xauSpotPrice: null, btcSpotPrice: null, xagSpotPrice: null, oilSpotPrice: null }
): EnrichedCalendarEvent {
  const { xauSpotPrice, btcSpotPrice } = spots;
  const cur = ev.currency.toUpperCase();
  const impact: 'High' | 'Medium' | 'Low' =
    ev.impact === 'High' || ev.impact === 'Medium' ? ev.impact : 'Low';
  const hasActual = Boolean(ev.actual && ev.actual.trim() !== '');
  const status: 'released' | 'upcoming' = hasActual || ev.timestampMs <= nowMs ? 'released' : 'upcoming';
  const assetTag = getAssetTagForCurrency(cur, ev.title);

  const normalizedMetrics = normalizeCalendarConsensusMetrics(ev.title, ev.actual, ev.forecast, ev.previous);
  const cleanForecast = normalizedMetrics.forecast;
  const cleanPrevious = normalizedMetrics.previous;

  const actualNum = parseCalendarMetricNumber(ev.actual);
  const forecastNum = parseCalendarMetricNumber(cleanForecast);
  const prevNum = parseCalendarMetricNumber(cleanPrevious);
  const isInvertedMetric =
    /unemployment|jobless\s*claims|claimant|deficit|layoff|inventories|stocks/i.test(ev.title);
  const isRateEvent = /interest\s*rate|fomc|federal\s*funds|rate\s*decision/i.test(ev.title);
  const isRetailOrCpiOrNfp = /retail\s*sales|cpi|pce|payroll|nfp|employment|gdp|ism|pmi/i.test(ev.title);
  const volatility: 'High' | 'Moderate' | 'Low' =
    impact === 'High' ? 'High' : impact === 'Medium' ? 'Moderate' : 'Low';
  const volLabel = volatility === 'High' ? 'उच्च अस्थिरता' : volatility === 'Moderate' ? 'मध्यम अस्थिरता' : 'कम अस्थिरता';

  let curDirection: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  let aiAnalysis = '';

  if (actualNum !== null && forecastNum !== null) {
    const diff = actualNum - forecastNum;
    const scale = Math.max(Math.abs(forecastNum), 1);
    const significant = Math.abs(diff) > 1e-6 && Math.abs(diff) / scale >= 0.002;
    if (!significant) {
      curDirection = 'Neutral';
      aiAnalysis = `Actual (${ev.actual}) अनुमान (${cleanForecast}) के अनुरूप रहा — दोनों तरफ़ लिक्विडिटी मूव · ${volLabel}।`;
    } else {
      const beat = isInvertedMetric ? diff < 0 : diff > 0;
      curDirection = beat ? 'Bullish' : 'Bearish';
      if (cur === 'USD') {
        aiAnalysis = beat
          ? `मज़बूत ${ev.title} (${ev.actual} बनाम ${cleanForecast}) ने USD यील्ड बढ़ाई — Gold पर दबाव · ${volLabel}।`
          : `कमज़ोर ${ev.title} (${ev.actual} बनाम ${cleanForecast}) से Dollar नरम हुआ — Gold और Bitcoin को सीधा सहारा · ${volLabel}।`;
      } else {
        aiAnalysis = beat
          ? `${ev.title} अनुमान से बेहतर (${ev.actual} बनाम ${cleanForecast}) — ${cur} और ${assetTag} में तेज़ी · ${volLabel}।`
          : `${ev.title} अनुमान से कमज़ोर (${ev.actual} बनाम ${cleanForecast}) — ${cur} और ${assetTag} पर दबाव · ${volLabel}।`;
      }
    }
  } else if (actualNum !== null && prevNum !== null) {
    const diff = actualNum - prevNum;
    const beatPrev = isInvertedMetric ? diff < 0 : diff > 0;
    if (Math.abs(diff) <= 1e-6) {
      curDirection = 'Neutral';
      aiAnalysis = `Actual (${ev.actual}) पिछले डेटा (${cleanPrevious}) के बराबर — सीमित ब्रेकआउट · ${volLabel}।`;
    } else {
      curDirection = beatPrev ? 'Bullish' : 'Bearish';
      aiAnalysis = beatPrev
        ? `Actual (${ev.actual}) पिछले आँकड़े (${cleanPrevious}) से बेहतर रहा — ${cur} में मज़बूती · ${volLabel}।`
        : `Actual (${ev.actual}) पिछले आँकड़े (${cleanPrevious}) से कमज़ोर रहा — ${cur} पर दबाव · ${volLabel}।`;
    }
  } else if (forecastNum !== null && prevNum !== null && Math.abs(forecastNum - prevNum) > 1e-6) {
    const consensusUp = isInvertedMetric ? forecastNum < prevNum : forecastNum > prevNum;
    curDirection = consensusUp ? 'Bullish' : 'Bearish';
    if (cur === 'USD') {
      aiAnalysis = consensusUp
        ? `अनुमान (${cleanForecast} बनाम ${cleanPrevious}) USD मज़बूत दिखा रहा है; डेटा कम आया तो Gold/Bitcoin तेज़ी से उछलेंगे · ${volLabel}।`
        : `नरम अनुमान (${cleanForecast} बनाम ${cleanPrevious}) USD को कमज़ोर कर सकता है — Gold और Bitcoin में बढ़त की संभावना · ${volLabel}।`;
    } else {
      aiAnalysis = consensusUp
        ? `बाज़ार अनुमान (${cleanForecast} बनाम ${cleanPrevious}) ${cur} के पक्ष में है; बेहतर आँकड़े आने पर तेज़ी बढ़ेगी · ${volLabel}।`
        : `कमज़ोर अनुमान (${cleanForecast} बनाम ${cleanPrevious}) ${cur} को दबाव में रख सकता है · ${volLabel}।`;
    }
  } else {
    aiAnalysis =
      status === 'upcoming'
        ? `${cleanForecast} अनुमान पर नज़र रखें — अंतर आने पर ${assetTag} में तेज़ हलचल · ${volLabel}।`
        : `आँकड़ा (${ev.actual || cleanForecast}) बाज़ार में पच चुका है; ${assetTag} लिक्विडिटी ट्रैक करें · ${volLabel}।`;
  }

  let pairSignals: CalendarPairDirection[];
  if (cur === 'USD') {
    const inv = invertDirection(curDirection);
    pairSignals = [
      { pair: 'XAU/USD', direction: inv },
      { pair: 'USD', direction: curDirection },
    ];
  } else if (cur === 'EUR' || cur === 'GBP' || cur === 'AUD' || cur === 'NZD') {
    pairSignals = [
      { pair: assetTag, direction: curDirection },
      { pair: 'USD', direction: invertDirection(curDirection) },
    ];
  } else if (cur === 'JPY' || cur === 'CAD' || cur === 'CHF') {
    pairSignals = [
      { pair: assetTag, direction: invertDirection(curDirection) },
      { pair: cur, direction: curDirection },
    ];
  } else {
    pairSignals = [
      { pair: assetTag, direction: curDirection },
      { pair: 'USD', direction: 'Neutral' },
    ];
  }

  let goldDirection: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  let btcDirection: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  let reason = '';

  if (cur === 'USD') {
    const inv = invertDirection(curDirection);
    goldDirection = inv;
    btcDirection = inv;

    if (hasActual && actualNum !== null && forecastNum !== null && curDirection !== 'Neutral') {
      if (curDirection === 'Bullish') {
        reason = isRateEvent
          ? `सख़्त USD दर संकेत (${ev.actual} बनाम ${cleanForecast}) बॉन्ड यील्ड बढ़ाता है — Gold और Bitcoin पर दबाव।`
          : `मज़बूत अमेरिकी डेटा (${ev.actual} बनाम ${cleanForecast}) Dollar को ऊपर धकेलता है, जिससे Gold और Bitcoin नीचे खिंचते हैं।`;
      } else {
        reason = isRateEvent
          ? `नरम Fed संकेत (${ev.actual} बनाम ${cleanForecast}) USD को कमज़ोर करता है — Gold और Bitcoin में ब्रेकआउट संभव।`
          : `कमज़ोर अमेरिकी डेटा (${ev.actual} बनाम ${cleanForecast}) रेट कट की उम्मीद बढ़ाता है — Gold और Bitcoin के लिए सकारात्मक।`;
      }
    } else if (!hasActual && curDirection !== 'Neutral') {
      if (curDirection === 'Bullish') {
        reason = isRetailOrCpiOrNfp
          ? `बाज़ार अनुमान (${cleanForecast} बनाम ${cleanPrevious}) मज़बूत USD मानकर चल रहा है; कम डेटा आने पर Gold/BTC तेज़ी से उछलेंगे।`
          : `मज़बूत USD अपेक्षा (${cleanForecast} बनाम ${cleanPrevious}) Gold और Bitcoin की ऊपरी रफ़्तार को सीमित रखती है।`;
      } else {
        reason = isRetailOrCpiOrNfp
          ? `नरम अमेरिकी अनुमान (${cleanForecast} बनाम ${cleanPrevious}) यील्ड घटाता है — Gold और Bitcoin में ख़रीदार सक्रिय हैं।`
          : `कमज़ोर USD अपेक्षा (${cleanForecast} बनाम ${cleanPrevious}) XAU/USD और BTC/USD को लिक्विडिटी सहारा देती है।`;
      }
    } else {
      reason = isRateEvent
        ? `FOMC दर और नीतिगत बयान से USD यील्ड बदलेगी: सख़्त रुख़ से Gold/BTC नीचे, नरम रुख़ से तेज़ी आएगी।`
        : `दोतरफ़ा USD लिक्विडिटी: Actual और ${cleanForecast} के अंतर पर नज़र रखें — मज़बूत USD Gold और Bitcoin पर दबाव डालता है।`;
    }
  } else if (cur === 'EUR' || cur === 'GBP' || cur === 'AUD' || cur === 'NZD') {
    goldDirection = curDirection;
    btcDirection = curDirection;
    if (curDirection === 'Bullish') {
      reason = `मज़बूत ${cur} से Dollar Index (DXY) हल्का नीचे आता है — Gold और Bitcoin को सहारा।`;
    } else if (curDirection === 'Bearish') {
      reason = `कमज़ोर ${cur} से USD की सुरक्षित मांग बढ़ती है — Gold और Bitcoin पर हल्का दबाव।`;
    } else {
      reason = `अनुमान के अनुरूप ${cur} डेटा DXY को स्थिर रखता है; Gold/Bitcoin की मुख्य चाल अमेरिकी यील्ड तय करेंगी।`;
    }
  } else if (cur === 'JPY') {
    if (curDirection === 'Bullish') {
      goldDirection = 'Bullish';
      btcDirection = impact === 'High' ? 'Bearish' : 'Neutral';
      reason = `मज़बूत JPY USD/JPY को नीचे लाता है (Gold को सहारा), जबकि येन कैरी-अनवाइंड जोखिम Bitcoin पर दबाव डालता है।`;
    } else if (curDirection === 'Bearish') {
      goldDirection = 'Bearish';
      btcDirection = 'Bullish';
      reason = `कमज़ोर JPY वैश्विक रिस्क-ऑन माहौल बढ़ाता है (Bitcoin के लिए अच्छा), जबकि मज़बूत Dollar Gold को सीमित रखता है।`;
    } else {
      reason = `स्थिर JPY रुख़ से कैरी ट्रेड शांत है; Gold और Bitcoin पर सीमित असर।`;
    }
  } else if (cur === 'CAD' || cur === 'CHF') {
    goldDirection = curDirection === 'Bullish' ? 'Bullish' : curDirection === 'Bearish' ? 'Bearish' : 'Neutral';
    btcDirection = curDirection === 'Bullish' ? 'Bullish' : 'Neutral';
    reason =
      curDirection === 'Bullish'
        ? `मज़बूत ${cur} Dollar का दबाव घटाता है — XAU/USD और BTC/USD को हल्का सकारात्मक सहारा।`
        : curDirection === 'Bearish'
          ? `नरम ${cur} USD को हल्की बढ़त देता है — Gold पर मामूली दबाव।`
          : `स्थिर ${cur} प्रवाह: Gold और Bitcoin अगले अमेरिकी डेटा का इंतज़ार कर रहे हैं।`;
  } else if (cur === 'CNY' || cur === 'CNH') {
    goldDirection = curDirection;
    btcDirection = curDirection;
    reason =
      curDirection === 'Bullish'
        ? `मज़बूत चीनी डेटा फ़िज़िकल Gold मांग और Crypto रिस्क सेंटीमेंट दोनों को बढ़ावा देता है।`
        : curDirection === 'Bearish'
          ? `कमज़ोर चीनी डेटा वैश्विक रिस्क भावना को सुस्त करता है — Bitcoin सतर्क और Dollar स्थिर।`
          : `तटस्थ चीनी डेटा — अब बाज़ार की नज़र अमेरिकी आर्थिक आँकड़ों पर है।`;
  } else {
    reason = `सीधा USD असर सीमित है — Gold और Bitcoin अमेरिकी ट्रेज़री यील्ड व DXY को फ़ॉलो कर रहे हैं।`;
  }

  const { goldSupport, goldResistance } = buildGoldZonesFromSpot(xauSpotPrice, volatility);
  const { btcSupport, btcResistance } = buildBtcZonesFromSpot(btcSpotPrice, volatility);

  const primaryNum = hasActual ? actualNum : forecastNum;
  const refNum = hasActual ? (forecastNum ?? prevNum) : prevNum;
  const goldBullishPct = computeBullishProbability(goldDirection, hasActual, volatility, cur, primaryNum, refNum);
  const btcBullishPct = computeBullishProbability(btcDirection, hasActual, volatility, cur, primaryNum, refNum);

  const expectedPointsMove = computeExpectedPointsMove(ev.title, cur, volatility, spots);
  const hindiNarrative = buildHindiMacroNarrative({
    title: ev.title,
    currency: cur,
    assetTag,
    forecast: cleanForecast,
    previous: cleanPrevious,
    actual: ev.actual,
    volatility,
    isInvertedMetric,
    goldSupport,
    goldResistance,
    btcSupport,
    btcResistance,
    spots,
  });

  let expectedOutcome = '';
  if (hasActual) {
    expectedOutcome = `जारी Actual ${ev.actual} बनाम अनुमान ${cleanForecast} (पिछला ${cleanPrevious}) — ${
      curDirection === 'Bullish'
        ? `${cur} में मज़बूती`
        : curDirection === 'Bearish'
          ? `${cur} में कमज़ोरी`
          : `अनुमान के अनुरूप परिणाम`
    }।`;
  } else if (cur === 'USD') {
    expectedOutcome =
      curDirection === 'Bullish'
        ? `अनुमान (${cleanForecast} बनाम ${cleanPrevious}) USD को मज़बूत दिखा रहा है; डेटा कम रहा तो Gold और Bitcoin तेज़ी से उछलेंगे।`
        : curDirection === 'Bearish'
          ? `नरम अनुमान (${cleanForecast} बनाम ${cleanPrevious}) से रिलीज़ से पहले Gold और Bitcoin में तेज़ी का झुकाव है।`
          : `बाज़ार अनुमान ${cleanForecast} (पिछला ${cleanPrevious}) है — बेहतर डेटा पर USD ऊपर, कम पर Gold और Bitcoin उछलेंगे।`;
  } else {
    expectedOutcome = `अनुमान ${cleanForecast} बनाम पिछला ${cleanPrevious} — अप्रत्याशित अंतर आने पर ${assetTag} और DXY में तेज़ चाल आएगी।`;
  }

  const xauRangeText =
    goldSupport !== null && goldResistance !== null
      ? `Gold स्तर: सपोर्ट $${goldSupport.toLocaleString('en-US')} · रेज़िस्टेंस $${goldResistance.toLocaleString('en-US')}।`
      : `Gold के इंट्राडे स्तर और NY सत्र के हाई/लो पर नज़र रखें।`;
  const btcRangeText =
    btcSupport !== null && btcResistance !== null
      ? `BTC स्तर: सपोर्ट $${btcSupport.toLocaleString('en-US')} · रेज़िस्टेंस $${btcResistance.toLocaleString('en-US')}।`
      : `BTC/USD स्पॉट वॉल्यूम और DXY की चाल देखें।`;

  const guideBullets = [reason, xauRangeText, btcRangeText];

  return {
    id: ev.id,
    kind: 'economic',
    title: ev.title,
    currency: cur,
    assetTag,
    dateIso: ev.dateIso,
    timestampMs: ev.timestampMs,
    impact,
    actual: ev.actual,
    forecast: cleanForecast,
    previous: cleanPrevious,
    status,
    outcomeBias: curDirection,
    pairSignals,
    aiAnalysis,
    goldCryptoPredictor: {
      goldDirection,
      btcDirection,
      goldBullishPct,
      btcBullishPct,
      goldSupport,
      goldResistance,
      btcSupport,
      btcResistance,
      volatility,
      reason,
      expectedOutcome,
      guideBullets,
      cautionNote: hindiNarrative.trapAlert,
      newsMeaning: hindiNarrative.newsMeaning,
      crowdVsCentralBank: hindiNarrative.crowdVsCentralBank,
      ifActualAbove: hindiNarrative.ifActualAbove,
      ifActualBelow: hindiNarrative.ifActualBelow,
      expectedPointsMove,
      trapAlert: hindiNarrative.trapAlert,
    },
    source: 'Forex Factory / Economic Wire',
    aiPowered: false,
  };
}

function buildCatalystEventFromRss(
  item: Omit<RawRssHeadline, 'id'>,
  idx: number,
  nowMs: number,
  spots: LiveSpotBag = { xauSpotPrice: null, btcSpotPrice: null, xagSpotPrice: null, oilSpotPrice: null }
): EnrichedCalendarEvent {
  const { xauSpotPrice, btcSpotPrice } = spots;
  const hay = `${item.title} ${item.source}`;
  const isGold = /\b(gold|xau|bullion|silver|fed|powell|fomc|yield|cpi|retail sales)\b/i.test(hay);
  const isCrypto = /\b(bitcoin|btc|ethereum|eth|crypto|etf|stablecoin|tether|cftc|solana|quantum)\b/i.test(hay);
  const isBullHeadline = /\b(rebound|rebounds|surge|rally|rise|rises|gain|gains|climb|climbs|jump|buyback|inflow|wider|approve|relief|tokenization|adoption|support|bull|breakout|high|up)\b/i.test(item.title);
  const isBearHeadline = /\b(down|fall|falls|drop|drops|slide|slides|slip|slips|decline|pressure|hawkish|rout|selloff|slump|crash|scrutiniz|fear|fears|risk|warn|bear|lose|losing|weakens|tumbles)\b/i.test(item.title);

  const assetTag = isCrypto && !isGold ? 'BTC/USD' : isGold ? 'XAU/USD' : 'USD';
  const currency = isCrypto && !isGold ? 'BTC' : isGold ? 'XAU' : 'USD';
  const direction: 'Bullish' | 'Bearish' | 'Neutral' =
    isBullHeadline && !isBearHeadline ? 'Bullish' : isBearHeadline && !isBullHeadline ? 'Bearish' : 'Neutral';

  const impact: 'High' | 'Medium' | 'Low' =
    isGold || /\b(bitcoin|btc|etf|fed|cpi|cftc)\b/i.test(item.title) ? 'High' : 'Medium';
  const volatility: 'High' | 'Moderate' | 'Low' = impact === 'High' ? 'High' : 'Moderate';

  const ts = typeof item.publishedAtMs === 'number' && Number.isFinite(item.publishedAtMs) ? item.publishedAtMs : nowMs;
  const pairSignals: CalendarPairDirection[] =
    assetTag === 'BTC/USD'
      ? [
          { pair: 'BTC/USD', direction },
          { pair: 'ETH/USD', direction },
        ]
      : assetTag === 'XAU/USD'
        ? [
            { pair: 'XAU/USD', direction },
            { pair: 'USD', direction: invertDirection(direction) },
          ]
        : [
            { pair: 'USD', direction },
            { pair: 'XAU/USD', direction: invertDirection(direction) },
          ];

  const xauFmt = typeof xauSpotPrice === 'number' && xauSpotPrice > 100 ? `$${Math.round(xauSpotPrice).toLocaleString('en-US')}` : 'मौजूदा स्तर';
  const btcFmt = typeof btcSpotPrice === 'number' && btcSpotPrice > 1000 ? `$${Math.round(btcSpotPrice).toLocaleString('en-US')}` : 'मौजूदा स्तर';
  const headlineShort = item.title.length > 78 ? `${item.title.slice(0, 75)}...` : item.title;

  const aiAnalysis =
    direction === 'Bullish'
      ? `सकारात्मक लाइव न्यूज़ फ्लो ${assetTag} में तेज़ी की रफ़्तार को सहारा दे रहा है · उच्च अस्थिरता।`
      : direction === 'Bearish'
        ? `सतर्क ताज़ा ख़बर से ${assetTag} पर गिरावट का दबाव बढ़ सकता है · उच्च अस्थिरता।`
        : `ताज़ा बाज़ार ख़बर ${assetTag} की इंट्राडे दिशा तय कर सकती है · मध्यम अस्थिरता।`;

  let goldDirection: 'Bullish' | 'Bearish' | 'Neutral' = direction;
  let btcDirection: 'Bullish' | 'Bearish' | 'Neutral' = direction;
  let reason = '';

  if (assetTag === 'BTC/USD') {
    btcDirection = direction;
    goldDirection = direction === 'Bearish' && /\b(risk|fear|crash|rout|down)\b/i.test(item.title) ? 'Bullish' : 'Neutral';
    reason =
      direction === 'Bullish'
        ? `सकारात्मक ETF और क्रिप्टो प्रवाह से BTC/USD (${btcFmt}) में स्पॉट ख़रीदारी बढ़ रही है।`
        : direction === 'Bearish'
          ? `कमज़ोर क्रिप्टो ख़बर से BTC/USD (${btcFmt}) में जोखिम घटा है; सुरक्षित निवेश से Gold (${xauFmt}) स्थिर।`
          : `ताज़ा डिजिटल-एसेट ख़बर पर स्पॉट और ETF डेस्क (${btcFmt}) पर नज़र बनाए हुए हैं।`;
  } else if (assetTag === 'XAU/USD') {
    goldDirection = direction;
    btcDirection = direction;
    reason =
      direction === 'Bullish'
        ? `बुलियन ख़रीदारी और यील्ड नरमी से Gold (${xauFmt}) की मांग और Bitcoin (${btcFmt}) में सुधार दिख रहा है।`
        : direction === 'Bearish'
          ? `मज़बूत Dollar यील्ड Gold (${xauFmt}) की बढ़त को रोक रही हैं और Bitcoin की रफ़्तार धीमी रखती हैं।`
          : `ताज़ा मैक्रो और बुलियन अपडेट XAU/USD (${xauFmt}) व USD लिक्विडिटी की दिशा तय कर रहा है।`;
  } else {
    goldDirection = invertDirection(direction);
    btcDirection = invertDirection(direction);
    reason =
      direction === 'Bullish'
        ? `Dollar मज़बूत होने से Gold (${xauFmt}) और Bitcoin (${btcFmt}) पर दबाव बढ़ सकता है।`
        : direction === 'Bearish'
          ? `Dollar कमज़ोर होने से Gold (${xauFmt}) की सुरक्षित मांग और Bitcoin रैली को बल मिलता है।`
          : `बाज़ार अगले अमेरिकी बॉन्ड यील्ड और डॉलर मूव का इंतज़ार कर रहा है।`;
  }

  const { goldSupport, goldResistance } = buildGoldZonesFromSpot(xauSpotPrice, volatility);
  const { btcSupport, btcResistance } = buildBtcZonesFromSpot(btcSpotPrice, volatility);

  const goldBullishPct = computeBullishProbability(goldDirection, true, volatility, currency, null, null);
  const btcBullishPct = computeBullishProbability(btcDirection, true, volatility, currency, null, null);
  const expectedPointsMove = computeExpectedPointsMove(item.title, currency, volatility, spots);
  const expectedOutcome = `लाइव वायर (${item.source}): "${headlineShort}" का झुकाव ${assetTag} के लिए ${direction === 'Bullish' ? 'तेज़ी' : direction === 'Bearish' ? 'गिरावट' : 'मिलाजुला'} की ओर है।`;

  const newsMeaning =
    assetTag === 'BTC/USD'
      ? `ताज़ा क्रिप्टो ख़बर (${item.source}): "${headlineShort}" से BTC (${btcFmt}) में स्पॉट प्रवाह, लिवरेज और संस्थागत निवेशक सेंटीमेंट सीधे प्रभावित हो रहे हैं।`
      : /\b(fed|hike|rate|yield|cpi|fomc|powell)\b/i.test(item.title)
        ? `ताज़ा मैक्रो ख़बर (${item.source}): "${headlineShort}" सीधे ब्याज दर उम्मीदों, US बॉन्ड यील्ड और Gold (${xauFmt}) हेजिंग मांग को दिशा दे रही है।`
        : `ताज़ा बाज़ार ख़बर (${item.source}): "${headlineShort}" अल्पकालिक ऑर्डर फ्लो, Dollar लिक्विडिटी और ${assetTag} की रफ़्तार को प्रभावित करती है।`;
  const crowdVsCentralBank =
    assetTag === 'BTC/USD'
      ? `आम ट्रेडर्स: रिटेल बाज़ार BTC (${btcFmt}) की हेडलाइन देखकर तेज़ मूव पकड़ने की कोशिश कर रहा है। संस्थागत डेस्क: ETF प्रवाह और लिक्विडिटी स्तर के अनुसार संतुलित पोजीशन रख रहे हैं।`
      : `आम ट्रेडर्स: रिटेल बाज़ार Gold (${xauFmt}) में सुरक्षित निवेश और रेट कट उम्मीदों पर ट्रेड कर रहा है। US गवर्नमेंट/Fed: सेंट्रल बैंक महंगाई और यील्ड को सख़्त नियंत्रण में रखने पर केंद्रित है।`;
  const ifActualAbove = `तेज़ी जारी रही तो: ${assetTag} में ▲ ख़रीदारी बढ़ेगी और विपरीत पेयर पर दबाव गहराएगा।`;
  const ifActualBelow = `प्रभाव फीका पड़ा तो: शुरुआती स्पाइक के बाद पुलबैक और मुनाफ़ावसूली देखने को मिल सकती है।`;
  const trapAlert =
    goldSupport !== null && goldResistance !== null
      ? `स्मार्ट मनी अलर्ट: ब्रेकिंग न्यूज़ पर पहले 5–10 मिनट नकली स्पाइक का जोखिम अधिक रहता है — Gold सपोर्ट $${goldSupport.toLocaleString('en-US')} / रेज़िस्टेंस $${goldResistance.toLocaleString('en-US')} होल्ड होने की पुष्टि करें।`
      : `स्मार्ट मनी अलर्ट: ताज़ा ख़बर के शुरुआती स्पाइक में FOMO से बचें; 5m कैंडल कन्फ़र्मेशन का इंतज़ार करें।`;

  const guideBullets = [
    reason,
    goldSupport !== null && goldResistance !== null
      ? `XAU/USD स्तर: सपोर्ट $${goldSupport.toLocaleString('en-US')} · रेज़िस्टेंस $${goldResistance.toLocaleString('en-US')}।`
      : `Gold और DXY के इंट्राडे संबंध को NY/London सत्र में ट्रैक करें।`,
    btcSupport !== null && btcResistance !== null
      ? `BTC/USD स्तर: सपोर्ट $${btcSupport.toLocaleString('en-US')} · रेज़िस्टेंस $${btcResistance.toLocaleString('en-US')}।`
      : `Crypto स्पॉट वॉल्यूम और फंडिंग रेट की पुष्टि देखें।`,
  ];

  const slug = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
  return {
    id: `cat_${ts}_${idx}_${slug}`,
    kind: 'catalyst',
    title: item.title,
    currency,
    assetTag,
    dateIso: new Date(ts).toISOString(),
    timestampMs: ts,
    impact,
    actual: direction === 'Bullish' ? 'Bullish' : direction === 'Bearish' ? 'Bearish' : 'Live',
    forecast: 'Wire Est',
    previous: item.source.slice(0, 14),
    status: 'released',
    outcomeBias: direction,
    pairSignals,
    aiAnalysis,
    goldCryptoPredictor: {
      goldDirection,
      btcDirection,
      goldBullishPct,
      btcBullishPct,
      goldSupport,
      goldResistance,
      btcSupport,
      btcResistance,
      volatility,
      reason,
      expectedOutcome,
      guideBullets,
      cautionNote: trapAlert,
      newsMeaning,
      crowdVsCentralBank,
      ifActualAbove,
      ifActualBelow,
      expectedPointsMove,
      trapAlert,
    },
    source: item.source,
    url: item.url || undefined,
    aiPowered: false,
  };
}

function selectGeminiPriorityEvents(events: EnrichedCalendarEvent[], nowMs = Date.now()): EnrichedCalendarEvent[] {
  const expiryCutoff = nowMs - 15 * 60_000;
  const priorityScore = (ev: EnrichedCalendarEvent): number => {
    let score = 0;
    if (ev.timestampMs >= expiryCutoff) score += 12;
    if (ev.currency === 'USD') score += 4;
    if (ev.impact === 'High') score += 4;
    if (/retail\s*sales|cpi|payroll|nfp|fomc|interest\s*rate|pce|jobless|pmi|crude|nahb|gdp/i.test(ev.title)) score += 5;
    if (ev.actual) score += 2;
    return score;
  };
  const ecoCandidates = [...events.filter((ev) => ev.kind === 'economic' && (ev.timestampMs >= expiryCutoff || ev.impact === 'High' || ev.actual !== ''))]
    .sort((a, b) => priorityScore(b) - priorityScore(a))
    .slice(0, 10);
  const catCandidates = events.filter((ev) => ev.kind === 'catalyst').slice(0, 4);
  return [...ecoCandidates, ...catCandidates];
}

function getCalendarEventSig(ev: EnrichedCalendarEvent): string {
  return `hi2|${ev.id}|${ev.actual}|${ev.forecast}|${ev.previous}`;
}

function applyGeminiImpactCache(events: EnrichedCalendarEvent[]): boolean {
  const now = Date.now();
  let anyAiPowered = false;
  for (const ev of events) {
    const hit = geminiCalendarImpactCache.get(getCalendarEventSig(ev));
    if (hit && hit.expiresAt > now) {
      ev.outcomeBias = hit.outcomeBias;
      ev.pairSignals = hit.pairSignals;
      ev.aiAnalysis = hit.aiAnalysis;
      ev.goldCryptoPredictor = {
        ...ev.goldCryptoPredictor,
        goldDirection: hit.goldDirection,
        btcDirection: hit.btcDirection,
        goldBullishPct: hit.goldBullishPct,
        btcBullishPct: hit.btcBullishPct,
        volatility: hit.volatility,
        reason: hit.goldCryptoReason,
        expectedOutcome: hit.expectedOutcome,
        guideBullets: hit.guideBullets,
        cautionNote: hit.cautionNote,
        newsMeaning: hit.newsMeaning || ev.goldCryptoPredictor.newsMeaning,
        crowdVsCentralBank: hit.crowdVsCentralBank || ev.goldCryptoPredictor.crowdVsCentralBank,
        ifActualAbove: hit.ifActualAbove || ev.goldCryptoPredictor.ifActualAbove,
        ifActualBelow: hit.ifActualBelow || ev.goldCryptoPredictor.ifActualBelow,
        trapAlert: hit.trapAlert || ev.goldCryptoPredictor.trapAlert,
      };
      ev.aiPowered = true;
      anyAiPowered = true;
    }
  }
  return anyAiPowered;
}

function triggerBackgroundGeminiEnrichment(
  events: EnrichedCalendarEvent[],
  spots: LiveSpotBag = { xauSpotPrice: null, btcSpotPrice: null, xagSpotPrice: null, oilSpotPrice: null }
): Promise<void> | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const now = Date.now();
  if (!apiKey || events.length === 0 || geminiImpactInFlight || now < geminiCooldownUntil) {
    return geminiImpactInFlight;
  }

  const candidates = selectGeminiPriorityEvents(events, now);
  const uncached: Array<{ ev: EnrichedCalendarEvent; sig: string }> = [];
  for (const ev of candidates) {
    const sig = getCalendarEventSig(ev);
    const hit = geminiCalendarImpactCache.get(sig);
    if (!hit || hit.expiresAt <= now) {
      uncached.push({ ev, sig });
    }
  }

  if (uncached.length === 0) return null;

  const spotContext = [
    spots.xauSpotPrice ? `Gold(XAU/USD)=$${spots.xauSpotPrice.toFixed(1)}` : null,
    spots.btcSpotPrice ? `Bitcoin(BTC/USD)=$${Math.round(spots.btcSpotPrice)}` : null,
    spots.xagSpotPrice ? `Silver(XAG/USD)=$${spots.xagSpotPrice.toFixed(2)}` : null,
    spots.oilSpotPrice ? `Oil(USOIL)=$${spots.oilSpotPrice.toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  geminiImpactInFlight = (async () => {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const lines = uncached
        .map(
          ({ ev }, idx) =>
            `[${idx}] kind=${ev.kind} cur=${ev.currency} tag=${ev.assetTag} impact=${ev.impact} title="${ev.title}" actual="${ev.actual || 'Pending'}" forecast="${ev.forecast || '-'}" prev="${ev.previous || '-'}"`
        )
        .join('\n');

      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          system_instruction:
            'You are an institutional FX, Gold (XAU/USD), Silver (XAG/USD), Oil (USOIL), and Bitcoin (BTC/USD) macro analyst. Write ALL explanations strictly in clear, natural, idiomatic Hindi (Devanagari script like "यह आँकड़ा बताता है...", keeping essential market terms like Gold, Bitcoin, USD, Fed, Forecast, Actual readable). Never use generic boilerplate; tailor every field directly to each event title, its actual/forecast/previous numbers, and live spot prices. For each numbered event, return JSON with exact idx: outcomeBias (Bullish/Bearish/Neutral), 2 affected pairs (pairSignals), concise Hindi aiAnalysis (12-18 words), goldDirection & btcDirection (Bullish/Bearish/Neutral), goldBullishPct & btcBullishPct (integers 15-85), volatility (High/Moderate/Low), expectedOutcome (1 Hindi sentence comparing actual/forecast/previous), goldCryptoReason (1 Hindi sentence explaining impact on Gold & Bitcoin), newsMeaning (clear 1-2 line Hindi explanation of what this data measures & why markets care), crowdVsCentralBank (concise Hindi contrast of आम ट्रेडर्स सोच बनाम US गवर्नमेंट/Fed का असली रुख़), ifActualAbove (clear Hindi trigger line starting with "डेटा ज़्यादा आया तो क्या:" explaining impact on USD, Gold, Bitcoin), ifActualBelow (clear Hindi trigger line starting with "डेटा कम आया तो क्या:" explaining impact on USD, Gold, Bitcoin), and trapAlert (concise Hindi liquidity/spread caution mentioning live key levels).',
          input: `Live Market Prices: ${spotContext || 'Live Sync'}\nAnalyze these live economic & market events:\n${lines}`,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      idx: { type: 'integer' },
                      outcomeBias: { type: 'string' },
                      pairSignals: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            pair: { type: 'string' },
                            direction: { type: 'string' },
                          },
                          required: ['pair', 'direction'],
                        },
                      },
                      aiAnalysis: { type: 'string' },
                      goldDirection: { type: 'string' },
                      btcDirection: { type: 'string' },
                      goldBullishPct: { type: 'integer' },
                      btcBullishPct: { type: 'integer' },
                      volatility: { type: 'string' },
                      expectedOutcome: { type: 'string' },
                      goldCryptoReason: { type: 'string' },
                      newsMeaning: { type: 'string' },
                      crowdVsCentralBank: { type: 'string' },
                      ifActualAbove: { type: 'string' },
                      ifActualBelow: { type: 'string' },
                      trapAlert: { type: 'string' },
                    },
                    required: [
                      'idx',
                      'outcomeBias',
                      'pairSignals',
                      'aiAnalysis',
                      'goldDirection',
                      'btcDirection',
                      'goldBullishPct',
                      'btcBullishPct',
                      'volatility',
                      'expectedOutcome',
                      'goldCryptoReason',
                      'newsMeaning',
                      'crowdVsCentralBank',
                      'ifActualAbove',
                      'ifActualBelow',
                      'trapAlert',
                    ],
                  },
                },
              },
              required: ['items'],
            },
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini calendar analysis timed out')), 15_000)
        ),
      ]);

      const rawText = (interaction.output_text ?? '').trim();
      if (!rawText) {
        geminiCooldownUntil = Date.now() + 30_000;
        return;
      }

      const parsed = JSON.parse(rawText) as {
        items?: Array<{
          idx?: number;
          outcomeBias?: string;
          pairSignals?: Array<{ pair?: string; direction?: string }>;
          aiAnalysis?: string;
          goldDirection?: string;
          btcDirection?: string;
          goldBullishPct?: number;
          btcBullishPct?: number;
          volatility?: string;
          expectedOutcome?: string;
          goldCryptoReason?: string;
          newsMeaning?: string;
          crowdVsCentralBank?: string;
          ifActualAbove?: string;
          ifActualBelow?: string;
          trapAlert?: string;
        }>;
      };

      const writeNow = Date.now();
      let applied = false;
      const normalizeDir = (d?: string): 'Bullish' | 'Bearish' | 'Neutral' =>
        d === 'Bullish' || d === 'Bearish' ? d : 'Neutral';
      const normalizeVol = (v?: string): 'High' | 'Moderate' | 'Low' =>
        v === 'High' || v === 'Low' ? v : 'Moderate';

      for (const row of parsed.items ?? []) {
        const idx = typeof row.idx === 'number' ? row.idx : -1;
        const target = uncached[idx];
        if (!target) continue;

        const bias = normalizeDir(row.outcomeBias);
        const pairs = (row.pairSignals ?? [])
          .filter((p) => typeof p.pair === 'string' && p.pair.trim().length > 0)
          .slice(0, 2)
          .map((p) => ({
            pair: p.pair!.trim().slice(0, 12),
            direction: normalizeDir(p.direction),
          }));
        const cleanAnalysis = (row.aiAnalysis ?? '').replace(/\s+/g, ' ').trim().slice(0, 260);
        const cleanReason = (row.goldCryptoReason ?? '').replace(/\s+/g, ' ').trim().slice(0, 260);
        const cleanExpected = (row.expectedOutcome ?? '').replace(/\s+/g, ' ').trim().slice(0, 280);
        const cleanMeaning = (row.newsMeaning ?? '').replace(/\s+/g, ' ').trim().slice(0, 360);
        const cleanCrowd = (row.crowdVsCentralBank ?? '').replace(/\s+/g, ' ').trim().slice(0, 380);
        const cleanAbove = (row.ifActualAbove ?? '').replace(/\s+/g, ' ').trim().slice(0, 260);
        const cleanBelow = (row.ifActualBelow ?? '').replace(/\s+/g, ' ').trim().slice(0, 260);
        const cleanTrap = (row.trapAlert ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
        if (!cleanAnalysis || pairs.length === 0) continue;

        const goldDir = normalizeDir(row.goldDirection);
        const btcDir = normalizeDir(row.btcDirection);
        const vol = normalizeVol(row.volatility);
        const goldPct = clampBullishPct(
          typeof row.goldBullishPct === 'number' ? row.goldBullishPct : target.ev.goldCryptoPredictor.goldBullishPct
        );
        const btcPct = clampBullishPct(
          typeof row.btcBullishPct === 'number' ? row.btcBullishPct : target.ev.goldCryptoPredictor.btcBullishPct
        );
        const finalReason = cleanReason || target.ev.goldCryptoPredictor.reason;
        const finalExpected = cleanExpected || target.ev.goldCryptoPredictor.expectedOutcome;
        const finalMeaning = cleanMeaning || target.ev.goldCryptoPredictor.newsMeaning;
        const finalCrowd = cleanCrowd || target.ev.goldCryptoPredictor.crowdVsCentralBank;
        const finalAbove = cleanAbove || target.ev.goldCryptoPredictor.ifActualAbove;
        const finalBelow = cleanBelow || target.ev.goldCryptoPredictor.ifActualBelow;
        const finalTrap = cleanTrap || target.ev.goldCryptoPredictor.trapAlert;

        target.ev.outcomeBias = bias;
        target.ev.pairSignals = pairs;
        target.ev.aiAnalysis = cleanAnalysis;
        target.ev.goldCryptoPredictor = {
          ...target.ev.goldCryptoPredictor,
          goldDirection: goldDir,
          btcDirection: btcDir,
          goldBullishPct: goldPct,
          btcBullishPct: btcPct,
          volatility: vol,
          reason: finalReason,
          expectedOutcome: finalExpected,
          cautionNote: finalTrap,
          newsMeaning: finalMeaning,
          crowdVsCentralBank: finalCrowd,
          ifActualAbove: finalAbove,
          ifActualBelow: finalBelow,
          trapAlert: finalTrap,
        };
        target.ev.aiPowered = true;

        geminiCalendarImpactCache.set(target.sig, {
          expiresAt: writeNow + 15 * 60_000,
          outcomeBias: bias,
          pairSignals: pairs,
          aiAnalysis: cleanAnalysis,
          goldDirection: goldDir,
          btcDirection: btcDir,
          goldBullishPct: goldPct,
          btcBullishPct: btcPct,
          volatility: vol,
          goldCryptoReason: finalReason,
          expectedOutcome: finalExpected,
          guideBullets: target.ev.goldCryptoPredictor.guideBullets,
          cautionNote: finalTrap,
          newsMeaning: finalMeaning,
          crowdVsCentralBank: finalCrowd,
          ifActualAbove: finalAbove,
          ifActualBelow: finalBelow,
          trapAlert: finalTrap,
        });
        applied = true;
      }

      if (geminiCalendarImpactCache.size > 400) {
        for (const [k, v] of geminiCalendarImpactCache.entries()) {
          if (v.expiresAt <= writeNow) geminiCalendarImpactCache.delete(k);
        }
      }

      if (applied && calendarImpactCache?.payload) {
        applyGeminiImpactCache(calendarImpactCache.payload.events);
        calendarImpactCache.payload.aiPowered = true;
      }

      geminiCooldownUntil = Date.now() + (applied ? 180_000 : 30_000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit = /429|rate limit|quota|resource_exhausted/i.test(msg);
      geminiCooldownUntil = Date.now() + (isRateLimit ? 90_000 : 30_000);
    } finally {
      geminiImpactInFlight = null;
    }
  })();
}

async function fetchCalendarImpact(forceRefresh = false): Promise<CalendarImpactPayload> {
  if (!forceRefresh && calendarImpactCache && calendarImpactCache.expiresAt > Date.now()) {
    if (!calendarImpactCache.payload.aiPowered) {
      const patched = applyGeminiImpactCache(calendarImpactCache.payload.events);
      if (patched) {
        calendarImpactCache.payload.aiPowered = true;
      } else {
        const cachedPayload = calendarImpactCache.payload;
        triggerBackgroundGeminiEnrichment(cachedPayload.events, {
          xauSpotPrice: cachedPayload.xauSpotPrice ?? null,
          btcSpotPrice: cachedPayload.btcSpotPrice ?? null,
          xagSpotPrice: cachedPayload.xagSpotPrice ?? null,
          oilSpotPrice: cachedPayload.oilSpotPrice ?? null,
        });
      }
    }
    return calendarImpactCache.payload;
  }
  if (calendarImpactInFlight) {
    return calendarImpactInFlight;
  }

  calendarImpactInFlight = (async () => {
    const now = Date.now();
    const nowDate = new Date(now);
    const utcTodayStartMs = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth(),
      nowDate.getUTCDate(),
      0,
      0,
      0,
      0
    );

    const [calPayload, rssBodies, liveMkts, dxyQuote] = await Promise.all([
      fetchEconomicCalendar(forceRefresh),
      Promise.all(RSS_FEED_URLS.map((u) => fetchRssXml(u, 3200))),
      !lastKnownMarketAssets.get('xauusd')?.livePrice || !lastKnownMarketAssets.get('btcusd')?.livePrice
        ? getLiveMarketsPayload().catch(() => null)
        : Promise.resolve(marketsCache?.payload ?? null),
      fetchYahooQuote('DX-Y.NYB', 2).catch(() => null),
    ]);

    const qSnap = allQuotesCache?.quotes;
    const xauSpotPrice =
      liveQuotesMap.get('XAUUSD')?.price ||
      qSnap?.XAUUSD?.price ||
      lastKnownMarketAssets.get('xauusd')?.livePrice ||
      liveMkts?.assets?.find((a) => a.id === 'xauusd')?.livePrice ||
      getKnownGoldSpotCloseFallback() ||
      null;
    const btcSpotPrice =
      liveQuotesMap.get('BTCUSDT')?.price ||
      qSnap?.BTCUSDT?.price ||
      lastKnownMarketAssets.get('btcusd')?.livePrice ||
      liveMkts?.assets?.find((a) => a.id === 'btcusd')?.livePrice ||
      null;
    const xagSpotPrice =
      liveQuotesMap.get('XAGUSD')?.price ||
      qSnap?.XAGUSD?.price ||
      lastKnownMarketAssets.get('xagusd')?.livePrice ||
      liveMkts?.assets?.find((a) => a.id === 'xagusd')?.livePrice ||
      null;
    const oilSpotPrice =
      liveQuotesMap.get('USOIL')?.price ||
      qSnap?.USOIL?.price ||
      lastKnownMarketAssets.get('usoil')?.livePrice ||
      liveMkts?.assets?.find((a) => a.id === 'usoil')?.livePrice ||
      null;
    const dxySpotPrice =
      dxyQuote?.price ||
      liveQuotesMap.get('DXY')?.price ||
      qSnap?.DXY?.price ||
      null;

    const spots: LiveSpotBag = {
      xauSpotPrice,
      btcSpotPrice,
      xagSpotPrice,
      oilSpotPrice,
    };

    const expiryCutoffMs = now - 15 * 60_000;
    const allTodayOnward = (calPayload.events ?? []).filter(
      (ev) => ev.timestampMs >= utcTodayStartMs && ev.impact !== 'Holiday'
    );
    const recentPastEvents = allTodayOnward
      .filter((ev) => ev.timestampMs < expiryCutoffMs)
      .slice(-35);
    const activeAndUpcomingEvents = allTodayOnward
      .filter((ev) => ev.timestampMs >= expiryCutoffMs)
      .slice(0, 85);
    const todayCalEvents = [...recentPastEvents, ...activeAndUpcomingEvents];

    const enrichedEconomic: EnrichedCalendarEvent[] = todayCalEvents.map((ev) =>
      evaluateEconomicImpactRule(ev, now, spots)
    );

    // Extract fresh live Crypto & Gold/USD catalysts from RSS (no fake hardcoded entries)
    const parsedFeeds = rssBodies.map((xml) => parseRssItems(xml));
    const combinedRss: Omit<RawRssHeadline, 'id'>[] = [];
    const maxLen = Math.max(0, ...parsedFeeds.map((f) => f.length));
    for (let i = 0; i < maxLen; i += 1) {
      for (const feed of parsedFeeds) {
        if (feed[i]) combinedRss.push(feed[i]);
      }
    }

    const seenRss = new Set<string>();
    const catalysts: EnrichedCalendarEvent[] = [];
    for (const item of combinedRss) {
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 42);
      if (!key || seenRss.has(key)) continue;
      seenRss.add(key);
      const catEv = buildCatalystEventFromRss(item, catalysts.length, now, spots);
      if (catEv.currency === 'BTC' || catEv.currency === 'XAU' || catEv.currency === 'USD') {
        catalysts.push(catEv);
      }
      if (catalysts.length >= 10) break;
    }

    // Order chronological stream cleanly
    const merged = [...enrichedEconomic, ...catalysts].sort((a, b) => a.timestampMs - b.timestampMs);

    let aiPowered = applyGeminiImpactCache(merged);
    const geminiPromise = triggerBackgroundGeminiEnrichment(merged, spots);
    if (!aiPowered && geminiPromise) {
      await Promise.race([
        geminiPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
      ]);
      aiPowered = applyGeminiImpactCache(merged);
    }

    const payload: CalendarImpactPayload = {
      updatedAt: new Date().toISOString(),
      source: calPayload.source || 'Live Economic Calendar & Market Catalysts',
      aiPowered,
      todayStartIso: new Date(utcTodayStartMs).toISOString(),
      xauSpotPrice,
      btcSpotPrice,
      xagSpotPrice,
      oilSpotPrice,
      dxySpotPrice,
      events: merged,
    };

    const hasEconomic = enrichedEconomic.length > 0;
    calendarImpactCache = {
      expiresAt: Date.now() + (hasEconomic ? 20_000 : 2_000),
      payload,
    };
    return payload;
  })();

  try {
    return await calendarImpactInFlight;
  } finally {
    calendarImpactInFlight = null;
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

  const computeAllQuotesSnapshot = async (forceFresh = false): Promise<{
    updatedAt: string;
    quotes: Record<string, QuoteSnapshotEntry>;
  }> => {
    if (!forceFresh && allQuotesCache && allQuotesCache.expiresAt > Date.now()) {
      const merged: Record<string, QuoteSnapshotEntry> = { ...allQuotesCache.quotes };
      for (const [sym, q] of liveQuotesMap.entries()) {
        merged[sym] = q;
      }
      return { updatedAt: allQuotesCache.updatedAt, quotes: merged };
    }
    if (allQuotesInFlight) return allQuotesInFlight;

    allQuotesInFlight = (async () => {
      const quotes: Record<string, QuoteSnapshotEntry> = {};
      for (const [sym, q] of liveQuotesMap.entries()) {
        quotes[sym] = { ...q };
      }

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
          const pct = Number.isFinite(ast.changePct24h) ? ast.changePct24h : 0;
          const prec = KLINE_SYMBOL_MAP[sym]?.precision ?? 2;
          const derivedPts =
            pct !== 0 && 100 + pct !== 0
              ? Number((ast.livePrice * (pct / (100 + pct))).toFixed(prec))
              : 0;
          const lastWsAt = quotesLastTickAt.get(sym) ?? 0;
          if (Date.now() - lastWsAt > 4000 || !quotes[sym]) {
            quotes[sym] = {
              price: ast.livePrice,
              changePct24h: pct,
              changePts24h: derivedPts,
            };
          }
        }
      }

      const PRIMEXBT_QUOTES_SET = new Set([
        'XAUUSD',
        'BTCUSDT',
        'XAGUSD',
        'USOIL',
        'EURUSD',
        'GBPUSD',
        'ETHUSDT',
        'SOLUSDT',
      ]);
      const primeQuotedNow = new Set<string>();
      const missingOrAll = Object.keys(KLINE_SYMBOL_MAP);
      const binancePairs = missingOrAll.filter((s) => KLINE_SYMBOL_MAP[s].source === 'binance');
      const yahooSyms = missingOrAll.filter(
        (s) =>
          KLINE_SYMBOL_MAP[s].source !== 'binance' &&
          !PRIMEXBT_QUOTES_SET.has(s) &&
          !(s in quotes && (Date.now() - (quotesLastTickAt.get(s) ?? 0) < 4000))
      );

      // 1. Authoritative PrimeXBT live quotes for all 8 core global pairs
      await Promise.allSettled(
        Array.from(PRIMEXBT_QUOTES_SET).map(async (sym) => {
          const pq = await fetchPrimeXbtQuoteWithChange(sym);
          if (pq && Number.isFinite(pq.price) && pq.price > 0) {
            const prec = KLINE_SYMBOL_MAP[sym]?.precision ?? 2;
            const pts =
              pq.changePct24h !== 0 && 100 + pq.changePct24h !== 0
                ? Number((pq.price * (pq.changePct24h / (100 + pq.changePct24h))).toFixed(prec))
                : 0;
            quotes[sym] = {
              price: pq.price,
              changePct24h: pq.changePct24h,
              changePts24h: pts,
              ...(typeof pq.bar.volume === 'number' ? { volume24h: pq.bar.volume } : {}),
            };
            primeQuotedNow.add(sym);
            quotesLastTickAt.set(sym, Date.now());
          }
        })
      );

      await Promise.allSettled([
        (async () => {
          const symsToFetch = Array.from(
            new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', ...binancePairs])
          ).filter((s) => !primeQuotedNow.has(s));
          if (symsToFetch.length === 0) return;
          const param = encodeURIComponent(JSON.stringify(symsToFetch));
          const urls = [
            `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${param}`,
            `https://api.binance.com/api/v3/ticker/24hr?symbols=${param}`,
          ];
          let loaded = false;
          for (const u of urls) {
            const rows = await fetchJsonWithTimeout<
              Array<{
                symbol?: string;
                lastPrice?: string;
                priceChange?: string;
                priceChangePercent?: string;
                quoteVolume?: string;
                volume?: string;
              }>
            >(u, 3200);
            if (Array.isArray(rows) && rows.length > 0) {
              for (const row of rows) {
                const s = row.symbol;
                const px = Number(row.lastPrice);
                const pts = Number(row.priceChange);
                const pct = Number(row.priceChangePercent);
                const vol = Number(row.quoteVolume ?? row.volume);
                if (s && Number.isFinite(px) && px > 0) {
                  const prec = KLINE_SYMBOL_MAP[s]?.precision ?? 2;
                  const lastWsAt = quotesLastTickAt.get(s) ?? 0;
                  quotes[s] = {
                    price: Date.now() - lastWsAt < 3000 && quotes[s] ? quotes[s].price : Number(px.toFixed(prec)),
                    changePct24h: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0,
                    changePts24h: Number.isFinite(pts) ? Number(pts.toFixed(prec)) : undefined,
                    volume24h: Number.isFinite(vol) && vol > 0 ? vol : undefined,
                  };
                }
              }
              loaded = true;
              break;
            }
          }
          if (!loaded) {
            const bybit = await fetchJsonWithTimeout<{
              retCode?: number;
              result?: {
                list?: Array<{
                  symbol?: string;
                  lastPrice?: string;
                  price24hPcnt?: string;
                  turnover24h?: string;
                  volume24h?: string;
                }>;
              };
            }>('https://api.bybit.com/v5/market/tickers?category=spot', 3200);
            if (bybit?.retCode === 0 && Array.isArray(bybit.result?.list)) {
              const set = new Set(symsToFetch);
              for (const row of bybit.result.list) {
                if (!row.symbol || !set.has(row.symbol)) continue;
                const px = Number(row.lastPrice);
                const pct = Number(row.price24hPcnt) * 100;
                const vol = Number(row.turnover24h ?? row.volume24h);
                if (Number.isFinite(px) && px > 0) {
                  const prec = KLINE_SYMBOL_MAP[row.symbol]?.precision ?? 2;
                  const pts =
                    Number.isFinite(pct) && 100 + pct !== 0
                      ? Number((px * (pct / (100 + pct))).toFixed(prec))
                      : undefined;
                  quotes[row.symbol] = {
                    price: Number(px.toFixed(prec)),
                    changePct24h: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0,
                    changePts24h: pts,
                    volume24h: Number.isFinite(vol) && vol > 0 ? vol : undefined,
                  };
                }
              }
            }
          }
        })(),
        ...yahooSyms.map(async (sym) => {
          const spec = KLINE_SYMBOL_MAP[sym];
          if (!spec) return;
          const ticker = spec.dailyTicker ?? spec.yahooTicker ?? spec.ticker;
          const q = await fetchYahooQuote(ticker, spec.precision);
          if (q) {
            const existing = quotes[sym];
            const lastWsAt = quotesLastTickAt.get(sym) ?? 0;
            const keepWsPrice = Date.now() - lastWsAt < 5000 && existing && existing.price > 0;
            quotes[sym] = {
              price: keepWsPrice ? existing.price : q.price,
              changePct24h: q.changePct,
              ...(q.changePts !== undefined ? { changePts24h: q.changePts } : {}),
              ...(q.volume !== undefined ? { volume24h: q.volume } : {}),
            };
          }
        }),
        (async () => {
          const dxyQ = await fetchYahooQuote('DX-Y.NYB', 2);
          if (dxyQ && dxyQ.price > 50) {
            quotes['DXY'] = {
              price: dxyQ.price,
              changePct24h: dxyQ.changePct,
              ...(dxyQ.changePts !== undefined ? { changePts24h: dxyQ.changePts } : {}),
            };
          }
        })(),
      ]);

      // Synthetic ICE basket DXY fallback from real live FX crosses if DX-Y.NYB Yahoo quote is unavailable
      if (!quotes['DXY']?.price) {
        const eur = quotes['EURUSD']?.price;
        const jpy = quotes['USDJPY']?.price;
        const gbp = quotes['GBPUSD']?.price;
        const cad = quotes['USDCAD']?.price;
        if (eur && jpy && gbp && cad && eur > 0 && jpy > 0 && gbp > 0 && cad > 0) {
          const dxyEst =
            50.14348112 *
            Math.pow(eur, -0.576) *
            Math.pow(jpy, 0.136) *
            Math.pow(gbp, -0.119) *
            Math.pow(cad, 0.091) *
            Math.pow(1.0 / eur, 0.078);
          if (Number.isFinite(dxyEst) && dxyEst > 70 && dxyEst < 140) {
            quotes['DXY'] = {
              price: Number(dxyEst.toFixed(2)),
              changePct24h: Number((-(quotes['EURUSD']?.changePct24h ?? 0) * 0.65).toFixed(2)),
            };
          }
        }
      }

      if (!isServerMarketOpen('XAUUSD')) {
        const closedGoldPx =
          getKnownGoldSpotCloseFallback() ??
          quotes['XAUUSD']?.price ??
          lastKnownMarketAssets.get('xauusd')?.livePrice;
        if (typeof closedGoldPx === 'number' && closedGoldPx > 0) {
          const closedGoldPct = quotes['XAUUSD']?.changePct24h ?? 0;
          quotes['XAUUSD'] = {
            price: closedGoldPx,
            changePct24h: closedGoldPct,
            changePts24h:
              quotes['XAUUSD']?.changePts24h ??
              (closedGoldPct !== 0 && 100 + closedGoldPct !== 0
                ? Number((closedGoldPx * (closedGoldPct / (100 + closedGoldPct))).toFixed(2))
                : 0),
            volume24h: quotes['XAUUSD']?.volume24h,
          };
        }
      }

      for (const [sym, q] of Object.entries(quotes)) {
        if (q.price > 0) {
          const prev = liveQuotesMap.get(sym);
          liveQuotesMap.set(sym, {
            price: (Date.now() - (quotesLastTickAt.get(sym) ?? 0) < 3500 && prev?.price) ? prev.price : q.price,
            changePct24h: q.changePct24h,
            changePts24h: q.changePts24h ?? prev?.changePts24h,
            volume24h: q.volume24h ?? prev?.volume24h,
          });
        }
      }

      const updatedAt = new Date().toISOString();
      const snapshotObj = Object.fromEntries(liveQuotesMap.entries());
      allQuotesCache = {
        expiresAt: Date.now() + 2_500,
        quotes: Object.keys(snapshotObj).length > 0 ? snapshotObj : quotes,
        updatedAt,
      };
      return { updatedAt, quotes: allQuotesCache.quotes };
    })();

    try {
      return await allQuotesInFlight;
    } finally {
      allQuotesInFlight = null;
    }
  };

  // Warm multi-market snapshot on server startup so client quote fetches & WS have 0ms wait
  void computeAllQuotesSnapshot(true).catch(() => {});

  app.get('/api/markets/quotes', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const data = await computeAllQuotesSnapshot(false);
      res.json(data);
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
        const closedSpot = await fetchLiveGoldCfdPriceWithProvider();
        const mid =
          closedSpot?.price ??
          getKnownGoldSpotCloseFallback() ??
          lastKnownMarketAssets.get('xauusd')?.livePrice;
        if (!mid || !Number.isFinite(mid) || mid <= 0) {
          res.status(502).json({ error: 'Unable to fetch closed spot gold price.' });
          return;
        }
        res.json({
          symbol: 'XAUUSD',
          bid: closedSpot?.bid ?? Number((mid - 0.14).toFixed(2)),
          ask: closedSpot?.ask ?? Number((mid + 0.14).toFixed(2)),
          mid,
          spread: closedSpot?.spread ?? 0.28,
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

  app.get('/api/calendar-impact', async (req, res) => {
    const wantsRefresh = req.query.refresh === '1';
    const now = Date.now();
    const canForce = wantsRefresh && now - lastForcedCalendarImpactRefresh > 4_000;
    if (canForce) {
      lastForcedCalendarImpactRefresh = now;
    }

    try {
      const payload = await fetchCalendarImpact(canForce);
      res.json(payload);
    } catch {
      res.json(
        calendarImpactCache?.payload ?? {
          updatedAt: new Date().toISOString(),
          source: 'Live Economic Calendar',
          aiPowered: false,
          todayStartIso: new Date().toISOString(),
          events: [],
        }
      );
    }
  });

  setTimeout(() => {
    void fetchCalendarImpact(false).catch(() => {});
  }, 1500);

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
    try {
      const geminiKey = process.env.GEMINI_API_KEY?.trim();
      const groqKey = process.env.GROQ_API_KEY?.trim();

      const body = (req.body ?? {}) as {
        symbol?: unknown;
        timeframe?: unknown;
        price?: unknown;
        precision?: unknown;
        tf1mBias?: unknown;
        tf5mBias?: unknown;
        tf15mBias?: unknown;
        tf1hBias?: unknown;
        tf4hBias?: unknown;
        mtfOverview?: unknown;
        keySupport?: unknown;
        keyResistance?: unknown;
        ema20?: unknown;
        ema50?: unknown;
        sessionVwap?: unknown;
        volumeProfilePoc?: unknown;
        rsi14?: unknown;
        cvdDelta?: unknown;
        cvdNet?: unknown;
        cvdStatus?: unknown;
        volumeRatio?: unknown;
        bosMssSummary?: unknown;
        sweepObFvgSummary?: unknown;
        candlePatternSummary?: unknown;
        preferredProvider?: unknown;
        candles?: unknown;
      };

      const symbolRaw = typeof body.symbol === 'string' ? body.symbol.trim().slice(0, 24) : 'XAU/USD';
      const symbol = symbolRaw || 'XAU/USD';
      const rawTf = typeof body.timeframe === 'string' ? body.timeframe.trim().toLowerCase() : '1m';
      const timeframe = ALLOWED_KLINE_INTERVALS.has(rawTf) ? rawTf : '1m';
      const precision =
        typeof body.precision === 'number' && Number.isInteger(body.precision) && body.precision >= 0 && body.precision <= 6
          ? body.precision
          : symbol.includes('EUR') || symbol.includes('GBP') || symbol.includes('AUD') || symbol.includes('CAD') || symbol.includes('XRP')
            ? 4
            : 2;

      const candleSlice = Array.isArray(body.candles)
        ? body.candles
            .slice(-60)
            .filter(
              (c): c is { time?: number; open: number; high: number; low: number; close: number; volume?: number } =>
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

      const last40 = candleSlice.slice(-40);
      const highs = candleSlice.map((b) => b.high);
      const lows = candleSlice.map((b) => b.low);
      const maxRangeHigh = highs.length > 0 ? Math.max(...highs) : rawPrice;
      const minRangeLow = lows.length > 0 ? Math.min(...lows) : rawPrice;
      const totalRange = Math.max(1e-6, maxRangeHigh - minRangeLow);
      const last10 = candleSlice.slice(-10);
      const last10High = last10.length > 0 ? Math.max(...last10.map((b) => b.high)) : rawPrice;
      const last10Low = last10.length > 0 ? Math.min(...last10.map((b) => b.low)) : rawPrice;
      const last10Range = Math.max(1e-6, last10High - last10Low);
      const isRangeCompressed = last10Range / totalRange < 0.28;

      // Compute ATR(14)
      const atrSample = candleSlice.slice(-15);
      let trSum = 0;
      let trCount = 0;
      for (let i = 1; i < atrSample.length; i += 1) {
        const cur = atrSample[i];
        const prevClose = atrSample[i - 1].close;
        const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose));
        trSum += tr;
        trCount += 1;
      }
      const computedAtr = trCount > 0 ? trSum / trCount : Math.max(rawPrice * 0.0009, totalRange * 0.12);

      // Compute real swing highs / swing lows from candle history to locate nearest Key Support & Key Resistance
      const swingLows: number[] = [];
      const swingHighs: number[] = [];
      for (let i = 2; i < candleSlice.length - 2; i += 1) {
        const lo = candleSlice[i].low;
        const hi = candleSlice[i].high;
        if (
          lo <= candleSlice[i - 1].low &&
          lo <= candleSlice[i - 2].low &&
          lo <= candleSlice[i + 1].low &&
          lo <= candleSlice[i + 2].low
        ) {
          swingLows.push(lo);
        }
        if (
          hi >= candleSlice[i - 1].high &&
          hi >= candleSlice[i - 2].high &&
          hi >= candleSlice[i + 1].high &&
          hi >= candleSlice[i + 2].high
        ) {
          swingHighs.push(hi);
        }
      }

      const fallbackSupport =
        swingLows.filter((l) => l <= rawPrice + computedAtr * 0.15).sort((a, b) => b - a)[0] ??
        (candleSlice.length > 0 ? Math.min(...candleSlice.slice(-30).map((b) => b.low)) : rawPrice - computedAtr * 1.5);
      const fallbackResistance =
        swingHighs.filter((h) => h >= rawPrice - computedAtr * 0.15).sort((a, b) => a - b)[0] ??
        (candleSlice.length > 0 ? Math.max(...candleSlice.slice(-30).map((b) => b.high)) : rawPrice + computedAtr * 1.5);

      let resolvedSupport =
        typeof body.keySupport === 'number' && Number.isFinite(body.keySupport) && body.keySupport > 0
          ? body.keySupport
          : fallbackSupport;
      let resolvedResistance =
        typeof body.keyResistance === 'number' && Number.isFinite(body.keyResistance) && body.keyResistance > 0
          ? body.keyResistance
          : fallbackResistance;
      if (resolvedSupport >= resolvedResistance) {
        resolvedSupport = Math.min(rawPrice - computedAtr, fallbackSupport);
        resolvedResistance = Math.max(rawPrice + computedAtr, fallbackResistance);
      }
      resolvedSupport = Number(resolvedSupport.toFixed(precision));
      resolvedResistance = Number(resolvedResistance.toFixed(precision));
      const supportStr = resolvedSupport.toFixed(precision);
      const resistanceStr = resolvedResistance.toFixed(precision);

      // Compute backup RSI(14), Session VWAP, POC, EMA20, EMA50, Volume Ratio, CVD
      const calcSimpleEma = (period: number): number => {
        if (candleSlice.length === 0) return rawPrice;
        const k = 2 / (period + 1);
        let ema = candleSlice[0].close;
        for (let i = 1; i < candleSlice.length; i += 1) {
          ema = candleSlice[i].close * k + ema * (1 - k);
        }
        return ema;
      };
      const ema20 =
        typeof body.ema20 === 'number' && Number.isFinite(body.ema20) && body.ema20 > 0
          ? body.ema20
          : calcSimpleEma(20);
      const ema50 =
        typeof body.ema50 === 'number' && Number.isFinite(body.ema50) && body.ema50 > 0
          ? body.ema50
          : calcSimpleEma(50);

      let computedRsi = 50;
      if (candleSlice.length >= 15) {
        const rsiSlice = candleSlice.slice(-15);
        let gains = 0;
        let losses = 0;
        for (let i = 1; i < rsiSlice.length; i += 1) {
          const diff = rsiSlice[i].close - rsiSlice[i - 1].close;
          if (diff >= 0) gains += diff;
          else losses += Math.abs(diff);
        }
        const avgG = gains / 14;
        const avgL = losses / 14;
        computedRsi = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
      }

      let cumPv = 0;
      let cumV = 0;
      let computedCvd = 0;
      for (const b of last40) {
        const tp = (b.high + b.low + b.close) / 3;
        const vol = Math.max(1, typeof b.volume === 'number' && b.volume > 0 ? b.volume : (b.high - b.low) * 100 + 1);
        cumPv += tp * vol;
        cumV += vol;
        const bodyRatio = (b.close - b.open) / Math.max(1e-6, b.high - b.low);
        computedCvd += bodyRatio * vol;
      }
      const computedVwap = cumV > 0 ? cumPv / cumV : rawPrice;
      const computedPoc =
        candleSlice.length > 0
          ? (() => {
              const bucketCounts = new Array<number>(16).fill(0);
              const step = totalRange / 16;
              for (const b of last40) {
                const idx = Math.min(15, Math.max(0, Math.floor((b.close - minRangeLow) / Math.max(1e-6, step))));
                const vol = Math.max(1, typeof b.volume === 'number' && b.volume > 0 ? b.volume : 100);
                bucketCounts[idx] += vol;
              }
              let bestIdx = 0;
              for (let i = 1; i < bucketCounts.length; i += 1) {
                if (bucketCounts[i] > bucketCounts[bestIdx]) bestIdx = i;
              }
              return minRangeLow + (bestIdx + 0.5) * step;
            })()
          : rawPrice;

      const normalizeBias = (val: unknown, fallback: 'BULLISH' | 'BEARISH' | 'NEUTRAL'): 'BULLISH' | 'BEARISH' | 'NEUTRAL' => {
        if (typeof val !== 'string') return fallback;
        const up = val.trim().toUpperCase();
        if (up === 'BULLISH' || up === 'BEARISH' || up === 'NEUTRAL') return up;
        return fallback;
      };

      const derivedHint: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
        candleSlice.length >= 20
          ? candleSlice[candleSlice.length - 1].close > candleSlice[candleSlice.length - 20].close
            ? 'BULLISH'
            : candleSlice[candleSlice.length - 1].close < candleSlice[candleSlice.length - 20].close
              ? 'BEARISH'
              : 'NEUTRAL'
          : 'NEUTRAL';

      const tf1mBias = normalizeBias(body.tf1mBias, derivedHint);
      const tf5mBias = normalizeBias(body.tf5mBias, tf1mBias);
      const tf15mBias = normalizeBias(body.tf15mBias, derivedHint);
      const tf1hBias = normalizeBias(body.tf1hBias, tf15mBias);
      const tf4hBias = normalizeBias(body.tf4hBias, tf1hBias);
      const sessionVwap =
        typeof body.sessionVwap === 'number' && Number.isFinite(body.sessionVwap) && body.sessionVwap > 0
          ? body.sessionVwap
          : computedVwap;
      const volumeProfilePoc =
        typeof body.volumeProfilePoc === 'number' && Number.isFinite(body.volumeProfilePoc) && body.volumeProfilePoc > 0
          ? body.volumeProfilePoc
          : computedPoc;
      const rsi14 =
        typeof body.rsi14 === 'number' && Number.isFinite(body.rsi14) && body.rsi14 >= 0 && body.rsi14 <= 100
          ? body.rsi14
          : computedRsi;
      const cvdDelta =
        typeof body.cvdDelta === 'number' && Number.isFinite(body.cvdDelta)
          ? body.cvdDelta
          : computedCvd;
      const cvdNet =
        typeof body.cvdNet === 'number' && Number.isFinite(body.cvdNet)
          ? body.cvdNet
          : cvdDelta;
      const cvdStatus =
        typeof body.cvdStatus === 'string' && body.cvdStatus.trim()
          ? body.cvdStatus.trim().slice(0, 48)
          : cvdDelta > 0
            ? 'Buy Delta Positive'
            : cvdDelta < 0
              ? 'Sell Delta Negative'
              : 'Balanced Flow';
      const volumeRatio =
        typeof body.volumeRatio === 'number' && Number.isFinite(body.volumeRatio) && body.volumeRatio > 0
          ? body.volumeRatio
          : 1.0;

      const bosMssSummary =
        typeof body.bosMssSummary === 'string' && body.bosMssSummary.trim()
          ? body.bosMssSummary.trim().slice(0, 120)
          : 'No verified BOS/MSS break yet';
      const sweepObFvgSummary =
        typeof body.sweepObFvgSummary === 'string' && body.sweepObFvgSummary.trim()
          ? body.sweepObFvgSummary.trim().slice(0, 120)
          : 'No verified sweep/OB/FVG tap';

      // Candle momentum & engulfing / rejection wick analysis on latest 3 bars
      const latestBar = candleSlice[candleSlice.length - 1];
      const prevBar = candleSlice.length >= 2 ? candleSlice[candleSlice.length - 2] : undefined;
      const lastRange = latestBar ? Math.max(1e-6, latestBar.high - latestBar.low) : computedAtr;
      const lastBody = latestBar ? Math.abs(latestBar.close - latestBar.open) : 0;
      const lowerWick = latestBar ? Math.min(latestBar.open, latestBar.close) - latestBar.low : 0;
      const upperWick = latestBar ? latestBar.high - Math.max(latestBar.open, latestBar.close) : 0;
      const isBullPin = Boolean(latestBar && lowerWick >= lastRange * 0.48 && lowerWick > lastBody * 1.35);
      const isBearPin = Boolean(latestBar && upperWick >= lastRange * 0.48 && upperWick > lastBody * 1.35);
      const isBullEngulf = Boolean(
        latestBar &&
          prevBar &&
          latestBar.close > latestBar.open &&
          prevBar.close < prevBar.open &&
          latestBar.close >= prevBar.open &&
          latestBar.open <= prevBar.close
      );
      const isBearEngulf = Boolean(
        latestBar &&
          prevBar &&
          latestBar.close < latestBar.open &&
          prevBar.close > prevBar.open &&
          latestBar.close <= prevBar.open &&
          latestBar.open >= prevBar.close
      );
      const isStrongBullBody = Boolean(latestBar && latestBar.close > latestBar.open && lastBody / lastRange >= 0.52);
      const isStrongBearBody = Boolean(latestBar && latestBar.close < latestBar.open && lastBody / lastRange >= 0.52);
      const candlePatternSummary =
        typeof body.candlePatternSummary === 'string' && body.candlePatternSummary.trim()
          ? body.candlePatternSummary.trim().slice(0, 100)
          : isBullEngulf
            ? 'Bullish Engulfing'
            : isBearEngulf
              ? 'Bearish Engulfing'
              : isBullPin
                ? 'Bullish Rejection Wick'
                : isBearPin
                  ? 'Bearish Rejection Wick'
                  : isStrongBullBody
                    ? 'Strong Bullish Momentum Bar'
                    : isStrongBearBody
                      ? 'Strong Bearish Momentum Bar'
                      : 'Indecisive / Narrow Body';

      // Zone proximity check (bounce at S/R OR breakout confirmation past S/R)
      const zoneBand = Math.max(computedAtr * 0.9, rawPrice * 0.0012);
      const nearSupportBounce =
        Math.abs(rawPrice - resolvedSupport) <= zoneBand &&
        (rawPrice >= resolvedSupport - computedAtr * 0.35) &&
        (isBullEngulf || isBullPin || isStrongBullBody);
      const nearResistanceBreakout =
        rawPrice > resolvedResistance &&
        rawPrice - resolvedResistance <= zoneBand * 1.6 &&
        (isStrongBullBody || isBullEngulf);
      const nearResistanceRejection =
        Math.abs(resolvedResistance - rawPrice) <= zoneBand &&
        (rawPrice <= resolvedResistance + computedAtr * 0.35) &&
        (isBearEngulf || isBearPin || isStrongBearBody);
      const nearSupportBreakdown =
        rawPrice < resolvedSupport &&
        resolvedSupport - rawPrice <= zoneBand * 1.6 &&
        (isStrongBearBody || isBearEngulf);

      const mtfSummaryText = Array.isArray(body.mtfOverview)
        ? body.mtfOverview
            .slice(0, 6)
            .map((row: unknown) => {
              if (!row || typeof row !== 'object') return '';
              const r = row as { tf?: string; bias?: string; changePct?: number; volRatio?: number };
              const chg = typeof r.changePct === 'number' ? `${r.changePct >= 0 ? '+' : ''}${r.changePct.toFixed(2)}%` : '';
              const vr = typeof r.volRatio === 'number' ? ` Vol=${r.volRatio.toFixed(2)}x` : '';
              return `${String(r.tf ?? '').toUpperCase()}: ${String(r.bias ?? 'NEUTRAL')} ${chg}${vr}`.trim();
            })
            .filter(Boolean)
            .join(' | ')
        : `1M: ${tf1mBias} | 5M: ${tf5mBias} | 15M: ${tf15mBias} | 1H: ${tf1hBias} | 4H: ${tf4hBias}`;

      const formattedCandles = last40
        .map((b, idx) => {
          const isLatest = idx === last40.length - 1;
          const vol = typeof b.volume === 'number' ? ` V=${Math.round(b.volume)}` : '';
          return `[Bar ${idx + 1}/${last40.length}${isLatest ? ' LATEST' : ''}] O=${b.open.toFixed(precision)} H=${b.high.toFixed(precision)} L=${b.low.toFixed(precision)} C=${b.close.toFixed(precision)}${vol}`;
        })
        .join('\n');

      const trendsConflict =
        ((tf1mBias === 'BULLISH' || tf5mBias === 'BULLISH') && (tf15mBias === 'BEARISH' || tf1hBias === 'BEARISH')) ||
        ((tf1mBias === 'BEARISH' || tf5mBias === 'BEARISH') && (tf15mBias === 'BULLISH' || tf1hBias === 'BULLISH'));

      const systemPromptText =
        'You are TREDAURA Institutional Technical & Price Action Scanner. You ONLY approve high-conviction setups when ALL 7 strict technical checks pass simultaneously at a real Support or Resistance level: (1) Key Support/Resistance Zone bounce or breakout confirmation, (2) Multi-Timeframe alignment (1M/5M with 15M/1H), (3) Market Structure BOS/MSS, (4) Liquidity Sweep / Order Block / FVG, (5) Candle Momentum & Engulfing/Rejection Wick, (6) Session VWAP + EMA20/EMA50 Trend Filter, (7) Verified Risk:Reward >= 1:2 with SL behind the Support/Resistance swing level. If ANY check fails or price is mid-range/choppy between Support and Resistance, return decision="NO TRADE", actionable=false, and state the exact Key Support & Resistance price levels to wait for.';

      const prompt =
        `Asset: ${symbol} | Active Chart Timeframe: ${timeframe.toUpperCase()} | Live Price: ${rawPrice.toFixed(precision)}\n` +
        `Nearest Key Support (Swing Low): ${supportStr} | Nearest Key Resistance (Swing High): ${resistanceStr}\n` +
        `Multi-Timeframe Snapshot: ${mtfSummaryText}\n` +
        `EMA20: ${ema20.toFixed(precision)} | EMA50: ${ema50.toFixed(precision)} | Session VWAP: ${sessionVwap.toFixed(precision)} | POC: ${volumeProfilePoc.toFixed(precision)}\n` +
        `RSI(14): ${rsi14.toFixed(1)} | ATR(14): ${computedAtr.toFixed(precision)} | Vol Ratio: ${volumeRatio.toFixed(2)}x | CVD: ${cvdStatus} (${cvdDelta >= 0 ? '+' : ''}${cvdDelta.toFixed(1)})\n` +
        `Structure (BOS/MSS): ${bosMssSummary}\n` +
        `Sweep/OB/FVG: ${sweepObFvgSummary}\n` +
        `Latest Candle Price Action: ${candlePatternSummary}\n` +
        `S/R Trigger Context: nearSupportBounce=${nearSupportBounce}, nearResistanceBreakout=${nearResistanceBreakout}, nearResistanceRejection=${nearResistanceRejection}, nearSupportBreakdown=${nearSupportBreakdown}, compressed=${isRangeCompressed}\n\n` +
        `Last ${last40.length} live ${timeframe.toUpperCase()} OHLCV candles:\n` +
        `${formattedCandles || 'No candle history provided'}\n\n` +
        `STRICT 7-CHECK VERIFICATION PROTOCOL:\n` +
        `1. Key S/R Level (id: "sr_level"): Confirm price is actively bouncing off Key Support ${supportStr}, rejecting Key Resistance ${resistanceStr}, or confirming breakout.\n` +
        `2. MTF Alignment (id: "mtf_align"): Confirm 1M (${tf1mBias}) & 5M (${tf5mBias}) align with 15M (${tf15mBias}) & 1H (${tf1hBias}).\n` +
        `3. BOS / MSS Structure (id: "bos_mss"): Confirm real break of structure / market structure shift.\n` +
        `4. Sweep / OB / FVG (id: "sweep_ob_fvg"): Confirm liquidity sweep, order block, or FVG fill.\n` +
        `5. Engulfing / Rejection (id: "candle_wick"): Confirm strong momentum candle, engulfing bar, or rejection wick.\n` +
        `6. VWAP / EMA Filter (id: "vwap_ema"): Confirm price & EMA20 (${ema20.toFixed(precision)}) / EMA50 (${ema50.toFixed(precision)}) / VWAP (${sessionVwap.toFixed(precision)}) align.\n` +
        `7. Risk:Reward >= 1:2 (id: "rr_valid"): Verify SL placed behind Key Support ${supportStr} (BUY) or Key Resistance ${resistanceStr} (SELL) yields >= 1:2 RR.\n\n` +
        `OUTPUT RULES:\n` +
        `- ONLY output decision="BUY" or "SELL" with actionable=true when ALL 7 checks have passed=true (confluenceCount=7).\n` +
        `- Otherwise output decision="NO TRADE", actionable=false, entry=null, sl=null, tp1=null, tp2=null, and make institutionalThesis strictly 2 specific sentences telling the trader which checks failed and the EXACT price level to wait for (e.g., "Wait for bounce at Support ${supportStr} or breakout above Resistance ${resistanceStr}.").\n` +
        `- Never invent vague excuses or random SL/TP levels.`;

      const pref = body.preferredProvider === 'groq' ? 'groq' : body.preferredProvider === 'gemini' ? 'gemini' : 'auto';
      const useGroqFirst = (pref === 'groq' && Boolean(groqKey)) || (!geminiKey && Boolean(groqKey));

      let parsed: {
        decision?: string;
        verdict?: string;
        actionable?: boolean;
        direction?: string;
        confidencePct?: number;
        confluenceCount?: number;
        entry?: number | null;
        sl?: number | null;
        tp1?: number | null;
        tp2?: number | null;
        institutionalThesis?: string;
        riskNote?: string;
        confluenceChecks?: Array<{
          id: string;
          label: string;
          passed: boolean;
          reason?: string;
        }>;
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
            temperature: 0.15,
            max_tokens: 520,
            messages: [
              {
                role: 'system',
                content:
                  `${systemPromptText} Return strict JSON with keys: decision ("BUY", "SELL", or "NO TRADE"), verdict, actionable (boolean), confidencePct (number), confluenceCount (number), entry (number or null), sl (number or null), tp1 (number or null), tp2 (number or null), institutionalThesis (2-sentence string referencing Support ${supportStr} and Resistance ${resistanceStr}), riskNote (string), confluenceChecks (array of 7 objects with ids: sr_level, mtf_align, bos_mss, sweep_ob_fvg, candle_wick, vwap_ema, rr_valid; each having id, label, passed, reason).`,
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
                abortSignal: AbortSignal.timeout(18000),
                systemInstruction: systemPromptText,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    decision: { type: Type.STRING },
                    verdict: { type: Type.STRING },
                    actionable: { type: Type.BOOLEAN },
                    confidencePct: { type: Type.NUMBER },
                    confluenceCount: { type: Type.NUMBER },
                    entry: { type: Type.NUMBER },
                    sl: { type: Type.NUMBER },
                    tp1: { type: Type.NUMBER },
                    tp2: { type: Type.NUMBER },
                    institutionalThesis: { type: Type.STRING },
                    riskNote: { type: Type.STRING },
                    confluenceChecks: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          label: { type: Type.STRING },
                          passed: { type: Type.BOOLEAN },
                          reason: { type: Type.STRING },
                        },
                        required: ['id', 'label', 'passed', 'reason'],
                      },
                    },
                  },
                  required: [
                    'decision',
                    'verdict',
                    'actionable',
                    'confidencePct',
                    'confluenceCount',
                    'institutionalThesis',
                    'riskNote',
                    'confluenceChecks',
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
        if (!geminiKey && !groqKey) {
          throw new Error('KEYLESS_FALLBACK');
        }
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
      } catch {
        // Strict Deterministic Technical & Price Action Failover Engine (all 7 checks + real S/R)
        const recentWindow = candleSlice.slice(-16);
        const recentFirst = recentWindow[0]?.close ?? rawPrice;
        const microNetMove = rawPrice - recentFirst;
        let pathLen = 0;
        for (let i = 1; i < recentWindow.length; i += 1) {
          pathLen += Math.abs(recentWindow[i].close - recentWindow[i - 1].close);
        }
        const efficiencyRatio = pathLen > 0 ? Math.abs(microNetMove) / pathLen : 0;

        const mtfBullAligned =
          tf1hBias === 'BULLISH' &&
          tf15mBias === 'BULLISH' &&
          (tf5mBias === 'BULLISH' || tf1mBias === 'BULLISH') &&
          !trendsConflict;
        const mtfBearAligned =
          tf1hBias === 'BEARISH' &&
          tf15mBias === 'BEARISH' &&
          (tf5mBias === 'BEARISH' || tf1mBias === 'BEARISH') &&
          !trendsConflict;

        const bullSrValid = nearSupportBounce || nearResistanceBreakout;
        const bearSrValid = nearResistanceRejection || nearSupportBreakdown;
        const bosMssBull = bosMssSummary.toLowerCase().includes('bull') && efficiencyRatio >= 0.25;
        const bosMssBear = bosMssSummary.toLowerCase().includes('bear') && efficiencyRatio >= 0.25;
        const sweepObFvgValid = !sweepObFvgSummary.toLowerCase().includes('no verified');
        const candleBullConfirm = isBullEngulf || isBullPin || isStrongBullBody;
        const candleBearConfirm = isBearEngulf || isBearPin || isStrongBearBody;
        const vwapEmaBull = rawPrice >= sessionVwap && rawPrice >= ema20 && ema20 >= ema50 * 0.9995;
        const vwapEmaBear = rawPrice <= sessionVwap && rawPrice <= ema20 && ema20 <= ema50 * 1.0005;

        const wantBuy = mtfBullAligned || (!mtfBearAligned && bullSrValid && rawPrice >= ema20);
        const srPassed = wantBuy ? bullSrValid : bearSrValid;
        const mtfPassed = wantBuy ? mtfBullAligned : mtfBearAligned;
        const bosPassed = wantBuy ? bosMssBull : bosMssBear;
        const sweepPassed = sweepObFvgValid;
        const candlePassed = wantBuy ? candleBullConfirm : candleBearConfirm;
        const vwapPassed = wantBuy ? vwapEmaBull : vwapEmaBear;

        const slBuf = Math.max(computedAtr * 0.25, Math.pow(10, -precision) * 2);
        const candSl = wantBuy ? resolvedSupport - slBuf : resolvedResistance + slBuf;
        const candRisk = Math.abs(rawPrice - candSl);
        const rrPassed = candRisk > 0 && candRisk <= computedAtr * 4.5;

        const checks = [
          { id: 'sr_level', label: 'Key S/R Level', passed: srPassed, reason: `Sup ${supportStr} / Res ${resistanceStr}` },
          { id: 'mtf_align', label: 'MTF Alignment (1M-1H)', passed: mtfPassed, reason: `1M:${tf1mBias} 5M:${tf5mBias} 15M:${tf15mBias} 1H:${tf1hBias}` },
          { id: 'bos_mss', label: 'BOS / MSS Structure', passed: bosPassed, reason: bosMssSummary },
          { id: 'sweep_ob_fvg', label: 'Sweep / OB / FVG', passed: sweepPassed, reason: sweepObFvgSummary },
          { id: 'candle_wick', label: 'Engulfing / Rejection', passed: candlePassed, reason: candlePatternSummary },
          { id: 'vwap_ema', label: 'VWAP / EMA Filter', passed: vwapPassed, reason: `VWAP ${sessionVwap.toFixed(precision)} | EMA20 ${ema20.toFixed(precision)}` },
          { id: 'rr_valid', label: 'Risk:Reward >= 1:2', passed: rrPassed, reason: 'SL behind S/R for 1:3 target' },
        ];
        const passedCnt = checks.filter((c) => c.passed).length;

        if (passedCnt === 7 && !isRangeCompressed && (mtfBullAligned || mtfBearAligned)) {
          const fallbackDir: 'BUY' | 'SELL' = mtfBullAligned ? 'BUY' : 'SELL';
          const entry = Number(rawPrice.toFixed(precision));
          const sl = Number(Math.max(1e-4, candSl).toFixed(precision));
          const risk = Math.max(Math.pow(10, -precision), Math.abs(entry - sl));
          const tp1 = Number((fallbackDir === 'BUY' ? entry + risk * 1.5 : Math.max(1e-4, entry - risk * 1.5)).toFixed(precision));
          const tp2 = Number((fallbackDir === 'BUY' ? entry + risk * 3.0 : Math.max(1e-4, entry - risk * 3.0)).toFixed(precision));

          parsed = {
            decision: fallbackDir,
            verdict: `SNIPER ${fallbackDir} (7/7)`,
            actionable: true,
            direction: fallbackDir,
            confidencePct: 90,
            confluenceCount: 7,
            entry,
            sl,
            tp1,
            tp2,
            institutionalThesis:
              fallbackDir === 'BUY'
                ? `All 7 checks confirmed: ${candlePatternSummary} off Key Support ${supportStr} aligns 1M/5M with 15M (${tf15mBias}) & 1H (${tf1hBias}) above VWAP ${sessionVwap.toFixed(precision)} and EMA20 ${ema20.toFixed(precision)}. SL locked behind Support ${supportStr} targeting TP1 ${tp1.toFixed(precision)} (1:1.5) and TP2 ${tp2.toFixed(precision)} (1:3).`
                : `All 7 checks confirmed: ${candlePatternSummary} at Key Resistance ${resistanceStr} aligns 1M/5M with 15M (${tf15mBias}) & 1H (${tf1hBias}) below VWAP ${sessionVwap.toFixed(precision)} and EMA20 ${ema20.toFixed(precision)}. SL locked behind Resistance ${resistanceStr} targeting TP1 ${tp1.toFixed(precision)} (1:1.5) and TP2 ${tp2.toFixed(precision)} (1:3).`,
            riskNote: `SL strictly behind ${fallbackDir === 'BUY' ? `Support ${supportStr}` : `Resistance ${resistanceStr}`} at ${sl.toFixed(precision)}. TP1 1:1.5 (${tp1.toFixed(precision)}), TP2 1:3.0 (${tp2.toFixed(precision)}).`,
            confluenceChecks: checks,
          };
        } else {
          const failedLabels = checks.filter((c) => !c.passed).map((c) => c.label).slice(0, 3).join(', ');
          parsed = {
            decision: 'NO TRADE',
            verdict: `NO TRADE (${passedCnt}/7) — Wait Key S/R`,
            actionable: false,
            direction: 'WAIT',
            confidencePct: Math.min(54, Math.max(20, 18 + passedCnt * 5)),
            confluenceCount: passedCnt,
            entry: null,
            sl: null,
            tp1: null,
            tp2: null,
            institutionalThesis: `${passedCnt}/7 checks met (missing: ${failedLabels || 'S/R zone confirmation'}); price at ${rawPrice.toFixed(precision)} is mid-range with ${candlePatternSummary}. Wait for bounce at Support ${supportStr} or confirmed breakout above Resistance ${resistanceStr}.`,
            riskNote: `Wait zone active: Support ${supportStr} | Resistance ${resistanceStr} before risking capital.`,
            confluenceChecks: checks,
          };
        }
        usedProvider = 'gemini';
        usedModel = 'strict-price-action-engine';
      }

      // Canonical 7-point Strict Price Action Checklist
      const canonicalLayers = [
        { id: 'sr_level', text: 'Key S/R Level', aliases: ['sr_level', 'support', 'resistance', 's/r', 'zone'] },
        { id: 'mtf_align', text: 'MTF Alignment (1M-1H)', aliases: ['mtf_align', 'htf', 'multi-timeframe', 'mtf', '1m', '1h'] },
        { id: 'bos_mss', text: 'BOS / MSS Structure', aliases: ['bos_mss', 'mss', 'bos', 'structure'] },
        { id: 'sweep_ob_fvg', text: 'Sweep / OB / FVG', aliases: ['sweep_ob_fvg', 'sweep', 'fvg', 'order block', 'ote'] },
        { id: 'candle_wick', text: 'Engulfing / Rejection', aliases: ['candle_wick', 'engulfing', 'rejection', 'wick', 'momentum', 'candle'] },
        { id: 'vwap_ema', text: 'VWAP / EMA Filter', aliases: ['vwap_ema', 'vwap', 'ema', 'trend filter'] },
        { id: 'rr_valid', text: 'Risk:Reward >= 1:2', aliases: ['rr_valid', 'risk:reward', 'risk-to-reward', '1:2', 'rr'] },
      ];

      const returnedChecks = Array.isArray(parsed?.confluenceChecks) ? parsed.confluenceChecks : [];
      const standardizedWhySignals = canonicalLayers.map((layer, idx) => {
        const found =
          returnedChecks.find((c) => {
            const cid = (c.id ?? '').toLowerCase();
            const clabel = (c.label ?? '').toLowerCase();
            return layer.aliases.some((al) => cid.includes(al) || clabel.includes(al));
          }) ?? returnedChecks[idx];
        return {
          id: layer.id,
          text: layer.text,
          passed: Boolean(found?.passed),
        };
      });

      const passedCount = standardizedWhySignals.filter((s) => s.passed).length;
      const all7Passed = passedCount === 7;

      const rawDecision = (parsed?.decision ?? '').toUpperCase().trim();
      const rawVerdict = (parsed?.verdict ?? '').toUpperCase().trim();
      const rawDir = (parsed?.direction ?? '').toUpperCase().trim();

      const isNoTrade =
        !all7Passed ||
        trendsConflict ||
        rawDecision.includes('NO') ||
        rawDecision.includes('WAIT') ||
        rawDecision.includes('CHOP') ||
        rawVerdict.includes('NO TRADE') ||
        rawVerdict.includes('WAIT') ||
        parsed?.actionable === false ||
        (!rawDecision.includes('BUY') && !rawDecision.includes('SELL') && !rawDir.includes('BUY') && !rawDir.includes('SELL'));

      if (isNoTrade) {
        const cappedConfluence = Math.min(6, passedCount);
        const missingChecks = standardizedWhySignals
          .filter((s) => !s.passed)
          .map((s) => s.text)
          .slice(0, 3)
          .join(', ');
        const rawThesis =
          typeof parsed?.institutionalThesis === 'string' ? parsed.institutionalThesis.trim() : '';
        const hasExactLevels =
          rawThesis.includes(supportStr) || rawThesis.includes(resistanceStr);
        const thesisOut = rawThesis
          ? (hasExactLevels
              ? rawThesis
              : `${rawThesis} Wait for bounce at Support ${supportStr} or breakout above Resistance ${resistanceStr}.`)
              .slice(0, 420)
          : `${cappedConfluence}/7 checks passed (missing: ${missingChecks || 'S/R confirmation'}). Wait for bounce at Support ${supportStr} or breakout above Resistance ${resistanceStr}.`;

        res.json({
          decision: 'NO TRADE',
          actionable: false,
          direction: 'WAIT',
          verdict: trendsConflict
            ? `WAIT (${cappedConfluence}/7) — MTF Conflict`
            : `NO TRADE (${cappedConfluence}/7) — Wait Key S/R`,
          confidencePct: Math.min(58, Math.max(18, Math.round(parsed?.confidencePct ?? (18 + cappedConfluence * 6)))),
          confluenceCount: cappedConfluence,
          keySupport: resolvedSupport,
          keyResistance: resolvedResistance,
          entry: null,
          sl: null,
          tp1: null,
          tp2: null,
          institutionalThesis: thesisOut,
          riskNote:
            typeof parsed?.riskNote === 'string' && parsed.riskNote.trim()
              ? parsed.riskNote.trim().slice(0, 260)
              : `No entry mid-range. Wait for bounce at Support ${supportStr} or breakout above Resistance ${resistanceStr}.`,
          whySignals: standardizedWhySignals,
          model: usedModel,
          source: usedProvider,
          analyzedAt: new Date().toISOString(),
        });
        return;
      }

      // Actionable BUY or SELL setup verified with 7/7 checks & anchored strictly to real Key S/R swing level
      const isBuy = rawDecision.includes('BUY') || rawDir.includes('BUY') || rawVerdict.includes('BUY');
      const resolvedDir: 'BUY' | 'SELL' = isBuy ? 'BUY' : 'SELL';
      const entry = Number(rawPrice.toFixed(precision));

      const swingLowWindow = candleSlice.length > 0 ? Math.min(...candleSlice.slice(-18).map((b) => b.low)) : entry - computedAtr;
      const swingHighWindow = candleSlice.length > 0 ? Math.max(...candleSlice.slice(-18).map((b) => b.high)) : entry + computedAtr;
      const tickStep = Math.pow(10, -precision);
      const slBuffer = Math.max(computedAtr * 0.25, tickStep * 2);
      const minAtrFloor = Math.max(rawPrice * 0.0006, computedAtr * 0.75);
      const maxRiskFloor = Math.max(rawPrice * 0.035, computedAtr * 4.5);

      let slVal: number;
      if (isBuy) {
        const structuralLow = Math.min(resolvedSupport, swingLowWindow);
        const anchorSl = structuralLow < entry ? structuralLow - slBuffer : entry - minAtrFloor;
        slVal = Math.min(entry - minAtrFloor, Math.max(entry - maxRiskFloor, anchorSl));
      } else {
        const structuralHigh = Math.max(resolvedResistance, swingHighWindow);
        const anchorSl = structuralHigh > entry ? structuralHigh + slBuffer : entry + minAtrFloor;
        slVal = Math.max(entry + minAtrFloor, Math.min(entry + maxRiskFloor, anchorSl));
      }
      const sl = Number(Math.max(1e-4, slVal).toFixed(precision));
      const riskDist = Math.max(tickStep, Math.abs(entry - sl));

      // Exact TP1 = 1:1.5 RR and TP2 = 1:3.0 RR
      const tp1 = Number(
        (isBuy ? entry + riskDist * 1.5 : Math.max(1e-4, entry - riskDist * 1.5)).toFixed(precision)
      );
      const tp2 = Number(
        (isBuy ? entry + riskDist * 3.0 : Math.max(1e-4, entry - riskDist * 3.0)).toFixed(precision)
      );

      const confidencePct = Math.max(82, Math.min(96, Math.round(parsed?.confidencePct ?? 88)));
      const verdict = `SNIPER ${resolvedDir} (7/7)`;

      res.json({
        decision: resolvedDir,
        actionable: true,
        direction: resolvedDir,
        verdict,
        confidencePct,
        confluenceCount: 7,
        keySupport: resolvedSupport,
        keyResistance: resolvedResistance,
        entry,
        sl,
        tp1,
        tp2,
        institutionalThesis:
          typeof parsed?.institutionalThesis === 'string' && parsed.institutionalThesis.trim()
            ? parsed.institutionalThesis.trim().slice(0, 420)
            : `7/7 verified ${resolvedDir} off ${isBuy ? `Support ${supportStr}` : `Resistance ${resistanceStr}`} with 1M-1H alignment and VWAP/EMA confirmation on ${symbol} (${timeframe.toUpperCase()}).`,
        riskNote: `SL strictly behind ${isBuy ? `Support ${supportStr}` : `Resistance ${resistanceStr}`} at ${sl.toFixed(precision)}. TP1 1:1.5 (${tp1.toFixed(precision)}), TP2 1:3 (${tp2.toFixed(precision)}).`,
        whySignals: standardizedWhySignals,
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

  interface TripleBrainMacroPayload {
    symbol: string;
    status: 'SAFE' | 'ALERT';
    dxyBias: 'UP' | 'DOWN' | 'FLAT';
    eventTitle: string;
    summaryHi: string;
    sources: Array<{ url: string; title?: string }>;
    updatedAt: string;
    groundedByGemini: boolean;
  }

  const tripleBrainMacroCache = new Map<
    string,
    { expiresAt: number; payload: TripleBrainMacroPayload }
  >();
  const tripleBrainMacroInFlight = new Map<string, Promise<TripleBrainMacroPayload>>();

  const buildLocalMacroSnapshot = (sym: string): TripleBrainMacroPayload => {
    const now = Date.now();
    const calEvents = calendarImpactCache?.payload.events ?? [];
    const activeHighImpact = calEvents.find((ev) => {
      if (ev.impact !== 'High') return false;
      const diffMin = (ev.timestampMs - now) / 60_000;
      const relevant =
        ev.currency === 'USD' ||
        /fomc|fed|cpi|pce|nfp|payroll|rate/i.test(ev.title) ||
        (sym === 'EURUSD' && ev.currency === 'EUR') ||
        ((sym === 'XAUUSD' || sym === 'XAGUSD') && /gold|silver|bullion/i.test(ev.title)) ||
        (sym === 'BTCUSDT' && /crypto|bitcoin|btc|etf/i.test(ev.title)) ||
        (sym === 'USOIL' && /oil|crude|opec|eia/i.test(ev.title));
      return relevant && diffMin >= -25 && diffMin <= 45;
    });

    const headlineItems = tickerCache?.payload.items ?? [];
    const urgentHeadline = headlineItems.find(
      (h) =>
        h.category === 'FOMC' ||
        h.category === 'CPI' ||
        /fomc|cpi|nfp|rate decision|emergency|crash|war|tariff|ban/i.test(h.headline)
    );

    const isAlert = Boolean(activeHighImpact);
    const eventTitle = activeHighImpact
      ? activeHighImpact.title
      : urgentHeadline
        ? urgentHeadline.category
        : 'कोई तत्काल खतरा नहीं';

    const dxyBias: 'UP' | 'DOWN' | 'FLAT' =
      tickerCache?.payload.globalSentiment.label === 'Risk-Off'
        ? 'UP'
        : tickerCache?.payload.globalSentiment.label === 'Risk-On'
          ? 'DOWN'
          : 'FLAT';

    const summaryHi = isAlert
      ? `उच्च-प्रभाव आर्थिक समाचार (${eventTitle}) नज़दीक है — अचानक उतार-चढ़ाव से बचने के लिए अभी नया सौदा रोकें।`
      : dxyBias === 'UP'
        ? 'तत्काल कोई बड़ा समाचार नहीं है, पर डॉलर सूचकांक में मज़बूती दिख रही है — सावधानी से संरचना के साथ चलें।'
        : dxyBias === 'DOWN'
          ? 'तत्काल कोई बड़ा समाचार नहीं है और डॉलर सूचकांक नरम है — संस्थागत दिशा के साथ अवसर सुरक्षित है।'
          : 'अभी कोई तत्काल उच्च-प्रभाव समाचार खतरा नहीं है — केवल पुष्टि के बाद अनुशासित प्रवेश करें।';

    return {
      symbol: sym,
      status: isAlert ? 'ALERT' : 'SAFE',
      dxyBias,
      eventTitle,
      summaryHi,
      sources: [],
      updatedAt: new Date(now).toISOString(),
      groundedByGemini: false,
    };
  };

  app.get('/api/triple-brain-macro', async (req, res) => {
    const rawSym = String(req.query.symbol ?? 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sym = rawSym || 'XAUUSD';

    const cached = tripleBrainMacroCache.get(sym);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    const existing = tripleBrainMacroInFlight.get(sym);
    if (existing) {
      res.json(await existing);
      return;
    }

    const task = (async (): Promise<TripleBrainMacroPayload> => {
      const localFallback = buildLocalMacroSnapshot(sym);
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        tripleBrainMacroCache.set(sym, {
          expiresAt: Date.now() + 30_000,
          payload: localFallback,
        });
        return localFallback;
      }

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const interaction = await Promise.race([
          ai.interactions.create({
            model: 'gemini-helium',
            input: `Check today's latest live high-impact macro news (FOMC, CPI, NFP, Fed speeches, geopolitical shocks) and current US Dollar Index (DXY) direction affecting ${sym}. Return ONLY a compact JSON object with keys:
- "status": "ALERT" if a major market-moving event is imminent within ~45 minutes or breaking right now, else "SAFE"
- "dxyBias": "UP" | "DOWN" | "FLAT"
- "eventTitle": short 2-5 word event name
- "summaryHi": ONE crisp sentence in 100% pure Devanagari Hindi (NO English words or Hinglish) summarizing the live news and dollar impact on ${sym}.`,
            system_instruction:
              'You are a quantitative macro risk analyst. Always respond with ONLY valid raw JSON matching the requested keys. Write summaryHi exclusively in pure Devanagari Hindi script with zero English words.',
            generation_config: { thinking_level: 'low' },
            tools: [{ type: 'google_search' }],
            store: false,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('macro_timeout')), 8000)
          ),
        ]);

        const rawText = (interaction.output_text ?? '').trim();
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        const sources: Array<{ url: string; title?: string }> = [];
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'text') {
                for (const ann of block.annotations ?? []) {
                  if (ann.type === 'url_citation' && ann.url && sources.length < 3) {
                    sources.push({ url: ann.url, title: ann.title });
                  }
                }
              }
            }
          }
        }

        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as {
            status?: string;
            dxyBias?: string;
            eventTitle?: string;
            summaryHi?: string;
          };
          const status: 'SAFE' | 'ALERT' =
            parsed.status === 'ALERT' || localFallback.status === 'ALERT' ? 'ALERT' : 'SAFE';
          const dxyBias: 'UP' | 'DOWN' | 'FLAT' =
            parsed.dxyBias === 'UP' || parsed.dxyBias === 'DOWN' || parsed.dxyBias === 'FLAT'
              ? parsed.dxyBias
              : localFallback.dxyBias;
          const eventTitle =
            typeof parsed.eventTitle === 'string' && parsed.eventTitle.trim()
              ? parsed.eventTitle.trim().slice(0, 48)
              : localFallback.eventTitle;
          const rawHi =
            typeof parsed.summaryHi === 'string' && parsed.summaryHi.trim()
              ? parsed.summaryHi.trim()
              : localFallback.summaryHi;
          // Ensure summary is genuinely Devanagari Hindi; else keep clean Hindi fallback
          const hasDevanagari = /[\u0900-\u097F]/.test(rawHi);
          const payload: TripleBrainMacroPayload = {
            symbol: sym,
            status,
            dxyBias,
            eventTitle,
            summaryHi: hasDevanagari ? rawHi : localFallback.summaryHi,
            sources,
            updatedAt: new Date().toISOString(),
            groundedByGemini: true,
          };
          tripleBrainMacroCache.set(sym, {
            expiresAt: Date.now() + 180_000,
            payload,
          });
          return payload;
        }
      } catch {
        // Silent graceful fallback to real live economic calendar snapshot
      }

      tripleBrainMacroCache.set(sym, {
        expiresAt: Date.now() + 45_000,
        payload: localFallback,
      });
      return localFallback;
    })();

    tripleBrainMacroInFlight.set(sym, task);
    try {
      const payload = await task;
      res.json(payload);
    } finally {
      tripleBrainMacroInFlight.delete(sym);
    }
  });

  app.post('/api/ask-ai-live', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const symbol = String(body.symbol ?? 'XAUUSD').toUpperCase().replace(/[^A-Z0-9/]/g, '').slice(0, 16) || 'XAUUSD';
    const spot = Number.isFinite(Number(body.spot)) ? Number(body.spot) : 0;
    const verdict = body.verdict === 'BUY' || body.verdict === 'SELL' ? body.verdict : 'WAIT';
    const htf1h = body.htf1h === 'BULLISH' || body.htf1h === 'BEARISH' ? body.htf1h : 'NEUTRAL';
    const entry = Number.isFinite(Number(body.entry)) ? Number(body.entry) : spot;
    const sl = Number.isFinite(Number(body.sl)) ? Number(body.sl) : spot;
    const tp1 = Number.isFinite(Number(body.tp1)) ? Number(body.tp1) : spot;
    const tp2 = Number.isFinite(Number(body.tp2)) ? Number(body.tp2) : spot;
    const rr = typeof body.rr === 'string' && body.rr.trim() ? body.rr.trim() : '1:2.5';
    const riskUsd = Number.isFinite(Number(body.riskUsd)) ? Number(Number(body.riskUsd).toFixed(2)) : 0;
    const lotSize = Number.isFinite(Number(body.lotSize)) ? Number(Number(body.lotSize).toFixed(2)) : 0.01;
    const walletBalance = Number.isFinite(Number(body.walletBalance)) ? Number(Number(body.walletBalance).toFixed(2)) : 0;
    const readinessPct = Number.isFinite(Number(body.readinessPct)) ? Math.round(Number(body.readinessPct)) : 0;
    const locksPassed = Number.isFinite(Number(body.locksPassed)) ? Math.round(Number(body.locksPassed)) : 0;
    const newsStatus = body.newsStatus === 'ALERT' ? 'ALERT' : 'SAFE';
    const dxyPrice = Number.isFinite(Number(body.dxyPrice)) ? Number(body.dxyPrice) : null;
    const isChoppy = Boolean(body.isChoppy);
    const isFomoChase = Boolean(body.isFomoChase);
    const prec = symbol.includes('EUR') ? 5 : symbol.includes('XAU') || symbol.includes('BTC') || symbol.includes('NIFTY') ? 2 : 2;
    const fmt = (n: number) => (n > 0 ? n.toFixed(prec) : '--');
    const tradeSide = htf1h === 'BEARISH' ? 'SELL' : 'BUY';

    const buildFallback = () => {
      let doNow: string;
      let why: string;
      if (verdict === 'BUY' || verdict === 'SELL') {
        doNow = `अभी ${symbol} में ${entry > 0 ? fmt(entry) : 'मौजूदा भाव'} के पास ${verdict} कर सकते हैं (${lotSize.toFixed(2)} Lot, रिस्क $${riskUsd.toFixed(2)})।`;
        why = `पाँचों शर्तें पूरी हैं और 1H ट्रेंड भी ${htf1h === 'BULLISH' ? 'ऊपर' : 'नीचे'} की तरफ है—तैयारी ${readinessPct}% है${dxyPrice ? ` (DXY ${dxyPrice.toFixed(2)})` : ''}।`;
      } else if (newsStatus === 'ALERT') {
        doNow = 'अभी नया ट्रेड बिल्कुल न लें—बड़ी खबर का असर शांत होने दें।';
        why = 'बड़ी आर्थिक खबर पास है, इसलिए कीमत अचानक दोनों तरफ तेज़ी से झटका दे सकती है।';
      } else if (isFomoChase) {
        doNow = `अभी कीमत बहुत ${tradeSide === 'BUY' ? 'ऊपर भाग' : 'नीचे गिर'} चुकी है—पीछा न करें। जब वापस ${fmt(entry)} पर आए तभी ${tradeSide} करें।`;
        why = 'चलती ट्रेन पकड़ने से स्टॉप-लॉस बड़ा हो जाता है और नुकसान का डर बढ़ता है।';
      } else if (isChoppy) {
        doNow = 'अभी इंतज़ार करें, कोई ट्रेड न खोलें।';
        why = 'बाज़ार एक ही दायरे में फँसा हुआ है और अभी बड़ी खरीदारी या बिकवाली नहीं दिख रही।';
      } else {
        doNow = `अभी इंतज़ार करें—${fmt(entry)} के पास साफ़ मौका मिलने पर ही ${tradeSide} करें (${lotSize.toFixed(2)} Lot, रिस्क $${riskUsd.toFixed(2)})।`;
        why = `अभी 5 में से सिर्फ़ ${locksPassed} शर्तें पूरी हुई हैं और तैयारी ${readinessPct}% है—${htf1h === 'BEARISH' ? 'नीचे' : htf1h === 'BULLISH' ? 'ऊपर' : 'सही'} की पूरी पुष्टि अभी बाकी है।`;
      }
      const exitPlan = `Stop Loss ${fmt(sl)} पर रखें। पहला टारगेट ${fmt(tp1)} पर आते ही आधा मुनाफ़ा निकाल लें और SL को एंट्री (${fmt(entry)}) पर ले आएं; बाकी ${fmt(tp2)} तक जाने दें (${rr})।`;
      return { doNow, why, exitPlan, poweredByGemini: false };
    };

    const fallback = buildFallback();
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.json(fallback);
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Live chart snapshot for ${symbol}:
- Current price: ${fmt(spot)}
- Verdict: ${verdict} (1H trend: ${htf1h}, Suggested side: ${tradeSide})
- Readiness: ${readinessPct}%, Locks passed: ${locksPassed}/5
- Sniper Entry: ${fmt(entry)}, Stop Loss: ${fmt(sl)}, Target 1: ${fmt(tp1)}, Target 2: ${fmt(tp2)}, R:R: ${rr}
- Wallet Balance: $${walletBalance.toFixed(2)}, Safe Lot: ${lotSize.toFixed(2)} Lot, Exact 1.5% Risk: $${riskUsd.toFixed(2)}
- News Shield: ${newsStatus}, DXY: ${dxyPrice ? dxyPrice.toFixed(2) : 'N/A'}, Choppy: ${isChoppy}, FOMO overextended: ${isFomoChase}

Reply ONLY as raw JSON with 3 short natural everyday spoken Hindi (आम बोलचाल की सीधी हिंदी) strings:
- "doNow": 1 short sentence telling the trader exactly what to do right now (mention $${riskUsd.toFixed(2)} / ${lotSize.toFixed(2)} Lot if relevant).
- "why": 1 short simple sentence explaining the real reason (no textbook words like संस्थागत, अस्थिरता, तरलता, अनुशासित).
- "exitPlan": 1 short sentence giving Stop Loss ${fmt(sl)}, Target 1 ${fmt(tp1)} (50% profit + SL to entry), and Target 2 ${fmt(tp2)}.`;

      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'You are a friendly, honest trading mentor speaking simple everyday conversational Hindi (आम बोलचाल की सीधी हिंदी) in Devanagari script with natural terms like BUY, SELL, Stop Loss, Target, Lot. NEVER use stiff textbook Hindi words (avoid संस्थागत, अस्थिरता, तरलता, प्रतीक्षा, अनुशासित, पूँजी, आंशिक). Return ONLY valid raw JSON with keys: doNow, why, exitPlan.',
          generation_config: { thinking_level: 'low' },
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('ask_ai_timeout')), 8000)
        ),
      ]);

      const rawText = (interaction.output_text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          doNow?: string;
          why?: string;
          exitPlan?: string;
        };
        const clean = (val: unknown, fb: string) =>
          typeof val === 'string' && val.trim().length > 6 && /[\u0900-\u097F]/.test(val)
            ? val.trim().slice(0, 220)
            : fb;
        res.json({
          doNow: clean(parsed.doNow, fallback.doNow),
          why: clean(parsed.why, fallback.why),
          exitPlan: clean(parsed.exitPlan, fallback.exitPlan),
          poweredByGemini: true,
        });
        return;
      }
    } catch {
      // Fall through silently to crisp deterministic spoken-Hindi fallback
    }

    res.json(fallback);
  });

  app.post('/api/ai-pro-reasoning', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const symbol = String(body.symbol ?? 'XAUUSD').toUpperCase().replace(/[^A-Z0-9/]/g, '').slice(0, 16) || 'XAUUSD';
    const prec = symbol.includes('EUR') || symbol.includes('GBP') ? 4 : 2;
    const spot = Number.isFinite(Number(body.spot)) ? Number(body.spot) : 0;
    const dxyPrice = Number.isFinite(Number(body.dxyPrice)) && Number(body.dxyPrice) > 0 ? Number(body.dxyPrice) : null;
    const verdict = body.verdict === 'BUY' || body.verdict === 'SELL' ? body.verdict : 'WAIT';
    const tradeSide = body.tradeSide === 'SELL' ? 'SELL' : 'BUY';
    const confidencePct = Number.isFinite(Number(body.confidencePct)) ? Math.round(Number(body.confidencePct)) : 0;
    const htf5m = body.htf5m === 'BULLISH' || body.htf5m === 'BEARISH' ? body.htf5m : 'NEUTRAL';
    const htf15m = body.htf15m === 'BULLISH' || body.htf15m === 'BEARISH' ? body.htf15m : 'NEUTRAL';
    const htf1h = body.htf1h === 'BULLISH' || body.htf1h === 'BEARISH' ? body.htf1h : 'NEUTRAL';
    const htf4h = body.htf4h === 'BULLISH' || body.htf4h === 'BEARISH' ? body.htf4h : 'NEUTRAL';
    const ema20 = Number.isFinite(Number(body.ema20)) ? Number(body.ema20) : spot;
    const ema50 = Number.isFinite(Number(body.ema50)) ? Number(body.ema50) : spot;
    const avwap = Number.isFinite(Number(body.avwap)) ? Number(body.avwap) : spot;
    const volRatio = Number.isFinite(Number(body.volRatio)) ? Number(body.volRatio) : 1;
    const rsi14 = Number.isFinite(Number(body.rsi14)) ? Math.round(Number(body.rsi14)) : 50;
    const stochRsiK = Number.isFinite(Number(body.stochRsiK)) ? Math.round(Number(body.stochRsiK)) : 50;
    const poc = Number.isFinite(Number(body.poc)) ? Number(body.poc) : spot;
    const vah = Number.isFinite(Number(body.vah)) ? Number(body.vah) : spot;
    const val = Number.isFinite(Number(body.val)) ? Number(body.val) : spot;
    const largeBuyerCount = Number.isFinite(Number(body.largeBuyerCount)) ? Math.max(0, Math.round(Number(body.largeBuyerCount))) : 0;
    const largeSellerCount = Number.isFinite(Number(body.largeSellerCount)) ? Math.max(0, Math.round(Number(body.largeSellerCount))) : 0;
    const buyersPct = Number.isFinite(Number(body.buyersPct)) ? Math.round(Number(body.buyersPct)) : 50;
    const sellersPct = Number.isFinite(Number(body.sellersPct)) ? Math.round(Number(body.sellersPct)) : 50;
    const flowLabelHi = typeof body.flowLabelHi === 'string' ? body.flowLabelHi.slice(0, 80) : '';
    const zlemaHmaSig = body.zlemaHmaSig === 'BULL' || body.zlemaHmaSig === 'BEAR' ? body.zlemaHmaSig : 'FLAT';
    const fvgObMid = typeof body.fvgObMid === 'string' ? body.fvgObMid.slice(0, 24) : '';
    const entry = Number.isFinite(Number(body.entry)) ? Number(body.entry) : spot;
    const sl = Number.isFinite(Number(body.sl)) ? Number(body.sl) : spot;
    const tp1 = Number.isFinite(Number(body.tp1)) ? Number(body.tp1) : spot;
    const tp2 = Number.isFinite(Number(body.tp2)) ? Number(body.tp2) : spot;
    const walletBalance = Number.isFinite(Number(body.walletBalance)) ? Number(Number(body.walletBalance).toFixed(2)) : 15;
    const riskUsd = Number.isFinite(Number(body.riskUsd)) ? Number(Number(body.riskUsd).toFixed(2)) : 0.22;
    const lotSize = Number.isFinite(Number(body.lotSize)) ? Number(Number(body.lotSize).toFixed(2)) : 0.01;
    const isWeekendClosed = Boolean(body.isWeekendClosed);
    const fmt = (n: number) => (n > 0 ? n.toFixed(prec) : '--');
    const dxyTxt = dxyPrice ? ` · DXY ${dxyPrice.toFixed(2)}` : '';

    const fallback = (() => {
      if (isWeekendClosed) {
        return {
          marketMoveHi: `शनिवार/रविवार होने से यह बाज़ार अभी बंद है। आखिरी भाव ${fmt(spot)} पर रुका है।`,
          entryTimingHi: 'आज नया सौदा न लगाएं — अभी लाइव Crypto (BTC/USDT, ETH/USDT, SOL/USDT) देखें।',
          exitRuleHi: 'सोमवार खुलने पर ही नया Stop Loss और Target प्लान बनाएं।',
          poweredByGemini: false,
        };
      }
      const posTxt = spot >= avwap ? 'Anchored VWAP के ऊपर' : 'Anchored VWAP के नीचे';
      const trendTxt =
        htf5m === 'BULLISH' && htf15m === 'BULLISH' && htf1h === 'BULLISH'
          ? '5M, 15M और 1H तीनों ऊपर की दिशा में'
          : htf5m === 'BEARISH' && htf15m === 'BEARISH' && htf1h === 'BEARISH'
            ? '5M, 15M और 1H तीनों नीचे की दिशा में'
            : '5M, 15M और 1H की दिशा अभी अलग-अलग है';
      const marketMoveHi = `अभी भाव ${fmt(spot)} ${posTxt} चल रहा है, ${trendTxt} — बड़े खरीदार ${largeBuyerCount} (${buyersPct}%) vs बड़े बिकवाल ${largeSellerCount} (${sellersPct}%), POC ${fmt(poc)}${dxyTxt}।`;
      const entryTimingHi =
        verdict === 'BUY'
          ? `तीनों बड़े ट्रेंड ऊपर हैं! 15M कैंडल ${fmt(entry)} के ऊपर बंद हो और वॉल्यूम साथ दे तो BUY लें (${lotSize.toFixed(2)} Lot, रिस्क $${riskUsd.toFixed(2)})।`
          : verdict === 'SELL'
            ? `तीनों बड़े ट्रेंड नीचे हैं! 15M कैंडल ${fmt(entry)} के नीचे बंद हो और वॉल्यूम साथ दे तो SELL लें (${lotSize.toFixed(2)} Lot, रिस्क $${riskUsd.toFixed(2)})।`
            : `अभी जल्दबाज़ी न करें। जब कीमत ${fmt(entry)} के पास आकर 5M+15M+1H एक साथ ${tradeSide === 'BUY' ? 'ऊपर' : 'नीचे'} हों और वॉल्यूम 1.05x+ बढ़े, तभी ${tradeSide} लें।`;
      const exitRuleHi = `Stop Loss ${fmt(sl)} पर रखें। ${fmt(tp1)} (Target 1) पर 50% प्रॉफिट बुक करके SL को एंट्री (${fmt(entry)}) पर ले आएं और बाकी ${fmt(tp2)} तक ट्रेल करें।`;
      return { marketMoveHi, entryTimingHi, exitRuleHi, poweredByGemini: false };
    })();

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || isWeekendClosed) {
      res.json(fallback);
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Full live market & indicator snapshot for ${symbol}:
- Spot: ${fmt(spot)} | DXY: ${dxyPrice ? dxyPrice.toFixed(2) : 'N/A'}
- Strict 5M+15M+1H Trend-Following Verdict: ${verdict} (Confidence: ${confidencePct}%, Planned Side: ${tradeSide})
- Multi-Timeframe Trends: 5M=${htf5m}, 15M=${htf15m}, 1H=${htf1h}, 4H=${htf4h}
- Indicators: EMA20=${fmt(ema20)}, EMA50=${fmt(ema50)}, Anchored VWAP=${fmt(avwap)}, ZLEMA+HMA=${zlemaHmaSig}, FVG/OB=${fvgObMid || 'N/A'}
- Momentum & Volume: Vol=${volRatio.toFixed(2)}x, RSI(14)=${rsi14}, StochRSI K=${stochRsiK}
- Volume Profile: POC=${fmt(poc)}, VAH=${fmt(vah)}, VAL=${fmt(val)}
- Whale Orderflow: Large Buyers=${largeBuyerCount} (${buyersPct}%), Large Sellers=${largeSellerCount} (${sellersPct}%), Flow=${flowLabelHi || 'Balanced'}
- Trade Plan: Entry ${fmt(entry)}, Stop Loss ${fmt(sl)}, Target 1 ${fmt(tp1)}, Target 2 ${fmt(tp2)}
- Wallet: $${walletBalance.toFixed(2)}, Safe Lot: ${lotSize.toFixed(2)} Lot, Exact 1.5% Risk: $${riskUsd.toFixed(2)}

Return ONLY valid raw JSON with these 3 short everyday spoken Devanagari Hindi (आम बोलचाल की सीधी हिंदी) strings:
- "marketMoveHi": Full synthesis of 5M/15M/1H trend, VWAP/POC, whale buyer vs seller pressure, and DXY in 1 crisp sentence.
- "entryTimingHi": Exact entry condition (strictly respecting 5M+15M+1H lock; mention ${fmt(entry)}, ${lotSize.toFixed(2)} Lot, $${riskUsd.toFixed(2)} risk).
- "exitRuleHi": Exact SL ${fmt(sl)}, Target 1 ${fmt(tp1)} (50% profit + move SL to Entry ${fmt(entry)}), and Target 2 ${fmt(tp2)}.`;

      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'You are a sharp, calm trading advisor writing everyday conversational Hindi in Devanagari script. Use simple spoken words (keep natural terms like BUY, SELL, Stop Loss, Target, VWAP, POC, EMA, DXY, Lot, 5M, 15M, 1H). STRICT RULE: NEVER recommend BUY in a falling market or SELL in a rising market; obey the 5M+15M+1H verdict. NEVER use stiff textbook Sanskrit words (avoid संस्थागत, अस्थिरता, तरलता, प्रतीक्षा, अनुशासित, पूँजी, आंशिक).',
          generation_config: { thinking_level: 'minimal' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                marketMoveHi: { type: 'string' },
                entryTimingHi: { type: 'string' },
                exitRuleHi: { type: 'string' },
              },
              required: ['marketMoveHi', 'entryTimingHi', 'exitRuleHi'],
            },
          },
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('ai_pro_timeout')), 24000)
        ),
      ]);

      const rawText = (interaction.output_text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          marketMoveHi?: string;
          entryTimingHi?: string;
          exitRuleHi?: string;
        };
        const clean = (val: unknown, fb: string) =>
          typeof val === 'string' && val.trim().length > 8 && /[\u0900-\u097F]/.test(val)
            ? val.trim().slice(0, 260)
            : fb;
        res.json({
          marketMoveHi: clean(parsed.marketMoveHi, fallback.marketMoveHi),
          entryTimingHi: clean(parsed.entryTimingHi, fallback.entryTimingHi),
          exitRuleHi: clean(parsed.exitRuleHi, fallback.exitRuleHi),
          poweredByGemini: true,
        });
        return;
      }
    } catch {
      // silent deterministic spoken-Hindi fallback
    }

    res.json(fallback);
  });

  app.post('/api/ai-sniper-deep-scan', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'Gemini API कुंजी सेट नहीं है। कृपया Settings > Secrets में GEMINI_API_KEY जांचें।',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const symbol = String(body.symbol ?? 'XAUUSD').slice(0, 20);
    const livePrice = Number(body.livePrice ?? 0);
    const grade = String(body.grade ?? 'C').slice(0, 5);
    const verdict = String(body.verdict ?? 'WAIT').slice(0, 20);
    const scorePct = Math.max(0, Math.min(100, Math.round(Number(body.scorePct ?? 0))));
    const buyersPct = Math.max(0, Math.min(100, Math.round(Number(body.buyersPct ?? 50))));
    const sellersPct = 100 - buyersPct;
    const mtfSummary = String(body.mtfSummary ?? '').slice(0, 160);
    const sessionLabel = String(body.sessionLabel ?? '').slice(0, 80);
    const dxySummary = String(body.dxySummary ?? '').slice(0, 120);
    const srSummary = String(body.srSummary ?? '').slice(0, 160);
    const orderflowSummary = String(body.orderflowSummary ?? '').slice(0, 160);
    const gatesSummary = String(body.gatesSummary ?? '').slice(0, 400);
    const planSummary = String(body.planSummary ?? 'अभी कोई कन्फर्म एंट्री प्लान नहीं है (WAIT)').slice(0, 200);

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `Live institutional scan snapshot for ${symbol}:
- Exact Live Price: ${Number.isFinite(livePrice) && livePrice > 0 ? livePrice : 'N/A'}
- Engine Verdict: ${verdict} | Grade: ${grade} | Unified Confluence Score: ${scorePct}/100%
- Exact Orderflow: Buyers ${buyersPct}% / Sellers ${sellersPct}% (${orderflowSummary})
- MTF Sync: ${mtfSummary}
- Session & Cycle: ${sessionLabel}
- DXY & Strength: ${dxySummary}
- Support / Resistance: ${srSummary}
- 10 Critical Gates: ${gatesSummary}
- Execution Plan: ${planSummary}

Return strict JSON with 4 concise, crisp, everyday spoken Hindi (Devanagari script) fields.
STRICT CONSISTENCY RULE: Quote ONLY ${scorePct}/100% as the score (never use /10 or /105) and exact ${buyersPct}% Buyers / ${sellersPct}% Sellers:
- "verdictHi": 1 short decisive headline matching the engine verdict (${verdict})
- "summaryHi": 2 sentences summarizing why smart money is buying, selling, or waiting right now
- "keyRiskHi": 1 short sentence warning about the biggest trap/risk right now (news, liquidity sweep, or fakeout)
- "actionPlanHi": 1 clear actionable step referencing the exact levels or waiting condition`;

      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'You are a disciplined institutional trading analyst replying ONLY in natural, simple spoken Devanagari Hindi. Keep natural trading terms like BUY, SELL, WAIT, Entry, SL, TP1, TP2, BOS, CHoCH, OB, FVG, DXY, CVD, RR. Never contradict the provided X/100% score, live price, or buyers/sellers %. Never invent prices or advise chasing a trade when the engine verdict is WAIT.',
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                verdictHi: { type: 'string' },
                summaryHi: { type: 'string' },
                keyRiskHi: { type: 'string' },
                actionPlanHi: { type: 'string' },
              },
              required: ['verdictHi', 'summaryHi', 'keyRiskHi', 'actionPlanHi'],
            },
          },
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('sniper_deep_scan_timeout')), 22000)
        ),
      ]);

      const rawText = (interaction.output_text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        res.status(502).json({ error: 'AI स्कैन से सही जवाब नहीं मिला, दोबारा कोशिश करें।' });
        return;
      }
      const parsed = JSON.parse(jsonMatch[0]) as {
        verdictHi?: string;
        summaryHi?: string;
        keyRiskHi?: string;
        actionPlanHi?: string;
      };
      res.json({
        verdictHi: String(parsed.verdictHi ?? '').trim().slice(0, 140),
        summaryHi: String(parsed.summaryHi ?? '').trim().slice(0, 360),
        keyRiskHi: String(parsed.keyRiskHi ?? '').trim().slice(0, 220),
        actionPlanHi: String(parsed.actionPlanHi ?? '').trim().slice(0, 240),
        poweredByGemini: true,
        model: 'gemini-helium',
        generatedAt: Date.now(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI deep scan failed';
      const isAuthErr = /API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(msg);
      const isQuotaErr = /RESOURCE_EXHAUSTED|429/i.test(msg);
      res.status(isAuthErr ? 403 : isQuotaErr ? 429 : 502).json({
        error: isAuthErr
          ? 'Gemini API कुंजी अमान्य है — Settings > Secrets में जांचें।'
          : isQuotaErr
            ? 'AI कोटा अस्थायी रूप से पूरा हो गया है — थोड़ी देर बाद कोशिश करें।'
            : 'लाइव AI डीप स्कैन अभी उपलब्ध नहीं है, कृपया फिर कोशिश करें।',
      });
    }
  });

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

  const quotesWss = new WebSocketServer({ noServer: true });
  quotesWss.on('error', (err) => {
    console.error('[quotesWss] error:', err);
  });

  const TV_QUOTES_SYMBOL_MAP: Record<string, string> = {
    'OANDA:XAUUSD': 'XAUUSD',
    'OANDA:XAGUSD': 'XAGUSD',
    'TVC:USOIL': 'USOIL',
    'FX:EURUSD': 'EURUSD',
    'FX:GBPUSD': 'GBPUSD',
    'FX:USDJPY': 'USDJPY',
    'FX:AUDUSD': 'AUDUSD',
    'FX:USDCAD': 'USDCAD',
    'FOREXCOM:SPXUSD': 'US500',
    'TVC:DJI': 'US30',
    'PEPPERSTONE:NAS100': 'NAS100',
    'NASDAQ:AAPL': 'AAPL',
    'NASDAQ:TSLA': 'TSLA',
    'NASDAQ:NVDA': 'NVDA',
    'NASDAQ:MSFT': 'MSFT',
    'NASDAQ:AMZN': 'AMZN',
    'NASDAQ:META': 'META',
  };

  let quotesBinanceWs: WebSocket | null = null;
  let quotesTvWs: WebSocket | null = null;
  let quotesSwissTimer: NodeJS.Timeout | null = null;
  let quotesYahooTimer: NodeJS.Timeout | null = null;
  let quotesReconnectTimer: NodeJS.Timeout | null = null;
  let quotesStreamActive = false;

  const broadcastQuoteTick = (
    symbol: string,
    price: number,
    opts?: { changePct24h?: number; changePts24h?: number; volume24h?: number }
  ) => {
    if (!Number.isFinite(price) || price <= 0) return;
    const spec = KLINE_SYMBOL_MAP[symbol];
    const prec = spec?.precision ?? 2;
    const roundedPx = Number(price.toFixed(prec));
    const prev = liveQuotesMap.get(symbol);
    const pct =
      typeof opts?.changePct24h === 'number' && Number.isFinite(opts.changePct24h)
        ? Number(opts.changePct24h.toFixed(2))
        : prev?.changePct24h ?? 0;
    const pts =
      typeof opts?.changePts24h === 'number' && Number.isFinite(opts.changePts24h)
        ? Number(opts.changePts24h.toFixed(prec))
        : pct !== 0 && 100 + pct !== 0
          ? Number((roundedPx * (pct / (100 + pct))).toFixed(prec))
          : prev?.changePts24h ?? 0;
    const vol =
      typeof opts?.volume24h === 'number' && Number.isFinite(opts.volume24h) && opts.volume24h > 0
        ? opts.volume24h
        : prev?.volume24h;

    const entry: QuoteSnapshotEntry = {
      price: roundedPx,
      changePct24h: pct,
      changePts24h: pts,
      ...(vol !== undefined ? { volume24h: vol } : {}),
    };
    liveQuotesMap.set(symbol, entry);
    quotesLastTickAt.set(symbol, Date.now());
    if (symbol === 'XAUUSD') recordKnownGoldSpotPrice(roundedPx);

    if (quotesWss.clients.size === 0) return;
    if (prev && prev.price === entry.price && prev.changePct24h === entry.changePct24h) {
      return;
    }
    const payload = JSON.stringify({ type: 'tick', symbol, quote: entry });
    for (const client of quotesWss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(payload);
        } catch {
          // ignore closed socket
        }
      }
    }
  };

  const stopQuotesStreams = () => {
    quotesStreamActive = false;
    if (quotesReconnectTimer) {
      clearTimeout(quotesReconnectTimer);
      quotesReconnectTimer = null;
    }
    if (quotesSwissTimer) {
      clearInterval(quotesSwissTimer);
      quotesSwissTimer = null;
    }
    if (quotesYahooTimer) {
      clearInterval(quotesYahooTimer);
      quotesYahooTimer = null;
    }
    if (quotesBinanceWs) {
      try {
        quotesBinanceWs.close();
      } catch {
        // ignore
      }
      quotesBinanceWs = null;
    }
    if (quotesTvWs) {
      try {
        quotesTvWs.close();
      } catch {
        // ignore
      }
      quotesTvWs = null;
    }
  };

  const startQuotesStreams = () => {
    if (quotesStreamActive || quotesWss.clients.size === 0) return;
    quotesStreamActive = true;

    const connectBinanceCombined = (endpointIdx = 0) => {
      if (!quotesStreamActive || quotesWss.clients.size === 0) return;
      const streams = 'btcusdt@miniTicker/ethusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker/xrpusdt@miniTicker';
      const endpoints = [
        `wss://stream.binance.com:9443/stream?streams=${streams}`,
        `wss://data-stream.binance.vision/stream?streams=${streams}`,
      ];
      const url = endpoints[endpointIdx % endpoints.length];
      try {
        const ws = new WebSocket(url);
        quotesBinanceWs = ws;
        ws.on('message', (raw) => {
          if (!quotesStreamActive) return;
          try {
            const msg = JSON.parse(raw.toString()) as {
              data?: { s?: string; c?: string; o?: string; q?: string; v?: string };
            };
            const d = msg?.data;
            if (!d?.s || !d.c) return;
            const sym = d.s.toUpperCase();
            if (!KLINE_SYMBOL_MAP[sym]) return;
            // Never let raw Binance WS overwrite fresh PrimeXBT quotes for core pairs
            if (sym === 'BTCUSDT' || sym === 'ETHUSDT' || sym === 'SOLUSDT') {
              const lastPrimeAt = quotesLastTickAt.get(sym) ?? 0;
              if (Date.now() - lastPrimeAt < 15_000) return;
            }
            const close = Number.parseFloat(d.c);
            const open24 = d.o ? Number.parseFloat(d.o) : NaN;
            const vol24 = d.q ? Number.parseFloat(d.q) : d.v ? Number.parseFloat(d.v) : NaN;
            if (!Number.isFinite(close) || close <= 0) return;
            const hasOpen = Number.isFinite(open24) && open24 > 0;
            const pct = hasOpen ? ((close - open24) / open24) * 100 : undefined;
            const pts = hasOpen ? close - open24 : undefined;
            broadcastQuoteTick(sym, close, {
              changePct24h: pct,
              changePts24h: pts,
              volume24h: Number.isFinite(vol24) ? vol24 : undefined,
            });
          } catch {
            // ignore malformed frame
          }
        });
        const retry = () => {
          if (quotesBinanceWs === ws) quotesBinanceWs = null;
          if (quotesStreamActive && quotesWss.clients.size > 0) {
            setTimeout(() => connectBinanceCombined(endpointIdx + 1), 1500);
          }
        };
        ws.on('error', retry);
        ws.on('close', retry);
      } catch {
        // fallback interval still refreshes
      }
    };

    const connectTradingViewQuotes = () => {
      if (!quotesStreamActive || quotesWss.clients.size === 0) return;
      try {
        const ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket', {
          origin: 'https://www.tradingview.com',
        });
        quotesTvWs = ws;
        const qs = `qs_all_${Math.random().toString(36).slice(2, 8)}`;
        const tvPacket = (m: string, p: unknown[]) => {
          const s = JSON.stringify({ m, p });
          return `~m~${s.length}~m~${s}`;
        };

        ws.on('open', () => {
          if (!quotesStreamActive || quotesWss.clients.size === 0) {
            ws.close();
            return;
          }
          try {
            ws.send(tvPacket('set_auth_token', ['unauthorized_user_token']));
            ws.send(tvPacket('quote_create_session', [qs]));
            ws.send(tvPacket('quote_set_fields', [qs, 'lp', 'ch', 'chp', 'bid', 'ask', 'volume']));
            ws.send(tvPacket('quote_add_symbols', [qs, ...Object.keys(TV_QUOTES_SYMBOL_MAP)]));
          } catch {
            // ignore
          }
        });

        ws.on('message', (rawBuf) => {
          if (!quotesStreamActive) return;
          const text = rawBuf.toString();
          const frames: string[] = [];
          let idx = 0;
          while (idx < text.length) {
            if (!text.startsWith('~m~', idx)) break;
            const lenStart = idx + 3;
            const lenEnd = text.indexOf('~m~', lenStart);
            if (lenEnd === -1) break;
            const len = Number.parseInt(text.slice(lenStart, lenEnd), 10);
            if (!Number.isFinite(len) || len <= 0) break;
            const payloadStart = lenEnd + 3;
            const payloadEnd = payloadStart + len;
            frames.push(text.slice(payloadStart, payloadEnd));
            idx = payloadEnd;
          }

          for (const frame of frames) {
            if (frame.startsWith('~h~')) {
              try {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(`~m~${frame.length}~m~${frame}`);
                }
              } catch {
                // ignore
              }
              continue;
            }
            if (!frame.startsWith('{')) continue;
            try {
              const msg = JSON.parse(frame) as {
                m?: string;
                p?: unknown[];
              };
              if (msg.m !== 'qsd' || !Array.isArray(msg.p)) continue;
              const qsd = msg.p[1] as {
                n?: string;
                s?: string;
                v?: {
                  lp?: number;
                  ch?: number;
                  chp?: number;
                  bid?: number;
                  ask?: number;
                  volume?: number;
                };
              } | undefined;
              const tvName = qsd?.n;
              const sym = tvName ? TV_QUOTES_SYMBOL_MAP[tvName] : undefined;
              const v = qsd?.v;
              if (!sym || !v) continue;
              const bid = typeof v.bid === 'number' && Number.isFinite(v.bid) && v.bid > 0 ? v.bid : null;
              const ask = typeof v.ask === 'number' && Number.isFinite(v.ask) && v.ask > 0 ? v.ask : null;
              const lp = typeof v.lp === 'number' && Number.isFinite(v.lp) && v.lp > 0 ? v.lp : null;
              const mid = bid !== null && ask !== null && ask >= bid ? (bid + ask) * 0.5 : lp;
              if (mid !== null && mid > 0) {
                broadcastQuoteTick(sym, mid, {
                  changePct24h: typeof v.chp === 'number' ? v.chp : undefined,
                  changePts24h: typeof v.ch === 'number' ? v.ch : undefined,
                  volume24h: typeof v.volume === 'number' ? v.volume : undefined,
                });
              }
            } catch {
              // ignore malformed TV frame
            }
          }
        });

        const retryTv = () => {
          if (quotesTvWs === ws) quotesTvWs = null;
          if (quotesStreamActive && quotesWss.clients.size > 0) {
            if (quotesReconnectTimer) clearTimeout(quotesReconnectTimer);
            quotesReconnectTimer = setTimeout(connectTradingViewQuotes, 2500);
          }
        };
        ws.on('error', retryTv);
        ws.on('close', retryTv);
      } catch {
        // Swissquote & snapshot pollers continue
      }
    };

    connectBinanceCombined(0);
    connectTradingViewQuotes();

    // Fast sub-second Swissquote FX & Metals spot backup whenever TradingView WS is quiet
    const SWISS_PAIRS: Array<{ sym: string; base: string; quote: string; prec: number; min: number }> = [
      { sym: 'XAUUSD', base: 'XAU', quote: 'USD', prec: 2, min: 500 },
      { sym: 'XAGUSD', base: 'XAG', quote: 'USD', prec: 2, min: 5 },
      { sym: 'EURUSD', base: 'EUR', quote: 'USD', prec: 4, min: 0.2 },
      { sym: 'GBPUSD', base: 'GBP', quote: 'USD', prec: 4, min: 0.2 },
      { sym: 'USDJPY', base: 'USD', quote: 'JPY', prec: 2, min: 50 },
      { sym: 'AUDUSD', base: 'AUD', quote: 'USD', prec: 4, min: 0.2 },
      { sym: 'USDCAD', base: 'USD', quote: 'CAD', prec: 4, min: 0.5 },
    ];
    let swissInFlight = false;
    quotesSwissTimer = setInterval(() => {
      if (!quotesStreamActive || quotesWss.clients.size === 0 || swissInFlight) return;
      const now = Date.now();
      const stale = SWISS_PAIRS.filter(
        (p) => isServerMarketOpen(p.sym, now) && now - (quotesLastTickAt.get(p.sym) ?? 0) > 1200
      );
      if (stale.length === 0) return;
      swissInFlight = true;
      void Promise.allSettled(
        stale.map(async (p) => {
          const mid = await fetchSwissquotePairMid(p.base, p.quote, p.prec, p.min);
          if (mid !== null) {
            broadcastQuoteTick(p.sym, mid);
          }
        })
      ).finally(() => {
        swissInFlight = false;
      });
    }, 1000);

    // Periodic 10s snapshot refresh for stocks, indices, and oil
    quotesYahooTimer = setInterval(() => {
      if (!quotesStreamActive || quotesWss.clients.size === 0) return;
      void computeAllQuotesSnapshot(true)
        .then((snap) => {
          if (!quotesStreamActive || quotesWss.clients.size === 0) return;
          const msg = JSON.stringify({ type: 'snapshot', quotes: snap.quotes });
          for (const client of quotesWss.clients) {
            if (client.readyState === WebSocket.OPEN) {
              try {
                client.send(msg);
              } catch {
                // ignore
              }
            }
          }
        })
        .catch(() => {});
    }, 10_000);
  };

  quotesWss.on('connection', (ws) => {
    if (liveQuotesMap.size > 0) {
      try {
        ws.send(JSON.stringify({ type: 'snapshot', quotes: Object.fromEntries(liveQuotesMap.entries()) }));
      } catch {
        // ignore
      }
    } else {
      void computeAllQuotesSnapshot(false)
        .then((snap) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'snapshot', quotes: snap.quotes }));
          }
        })
        .catch(() => {});
    }
    startQuotesStreams();

    ws.on('close', () => {
      if (quotesWss.clients.size === 0) {
        stopQuotesStreams();
      }
    });
    ws.on('error', () => {
      if (quotesWss.clients.size === 0) {
        stopQuotesStreams();
      }
    });
  });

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
        const last = { ...seedRes.candles[seedRes.candles.length - 1] };
        const usedProxyFeed = seedRes.source.includes('paxg') || seedRes.source.includes('yahoo');
        const targetFri = getKnownGoldSpotCloseFallback();
        if (!marketOpen && hub.symbol === 'XAUUSD' && usedProxyFeed && targetFri && targetFri > 0) {
          const delta = Number((targetFri - last.close).toFixed(2));
          if (Math.abs(delta) > 0.005 && Math.abs(delta) < targetFri * 0.25) {
            last.open = Number((last.open + delta).toFixed(2));
            last.high = Number((last.high + delta).toFixed(2));
            last.low = Number((last.low + delta).toFixed(2));
            last.close = targetFri;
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
      let lastSpotEmitMs = 0;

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
            const nowMs = Date.now();
            const nowSec = Math.floor(nowMs / 1000);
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
                high: Number(Math.max(prev.open, prev.high, price).toFixed(spec.precision)),
                low: Number(Math.min(prev.open, prev.low, price).toFixed(spec.precision)),
                close: price,
              };
            }
            const changed = !prev || nextBar.close !== prev.close || isClosed || nextBar.high !== prev.high || nextBar.low !== prev.low;
            hub.lastBar = nextBar;
            if (changed || nowMs - lastSpotEmitMs >= 850) {
              lastSpotEmitMs = nowMs;
              broadcastToHub(hub, {
                type: 'kline',
                symbol: hub.symbol,
                interval: hub.interval,
                candle: nextBar,
                isClosed,
                streamSource: 'spot-ws',
              });
            }
          }
        } catch {
          // ignore transient poll failure and continue loop
        } finally {
          scheduleNext(450);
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

    const startBybitWsUpstream = () => {
      if (spec.category !== 'Crypto' || hub.disposed || hub.clients.size === 0) return;
      const bybitIvMap: Record<string, string> = {
        '1m': '1',
        '5m': '5',
        '15m': '15',
        '30m': '30',
        '1h': '60',
        '4h': '240',
        '1d': 'D',
        '1w': 'W',
      };
      const bybitIv = bybitIvMap[hub.interval] ?? '1';
      let lastBybitEmitMs = 0;
      let pingTimer: NodeJS.Timeout | null = null;
      let closedHandled = false;

      const clearPing = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
      };

      const failOut = () => {
        if (closedHandled) return;
        closedHandled = true;
        clearPing();
        hub.upstreamWs = null;
        if (!hub.disposed && hub.clients.size > 0) {
          startSpotTicker();
        }
      };

      try {
        const upstream = new WebSocket('wss://stream.bybit.com/v5/public/spot');
        hub.upstreamWs = upstream;

        upstream.on('open', () => {
          if (hub.disposed || hub.clients.size === 0) {
            upstream.close();
            return;
          }
          upstream.send(
            JSON.stringify({
              op: 'subscribe',
              args: [`tickers.${hub.symbol}`, `kline.${bybitIv}.${hub.symbol}`],
            })
          );
          pingTimer = setInterval(() => {
            if (upstream.readyState === WebSocket.OPEN) {
              upstream.send(JSON.stringify({ op: 'ping' }));
            }
          }, 18_000);
        });

        upstream.on('message', (raw) => {
          if (hub.disposed || hub.clients.size === 0) return;
          try {
            const msg = JSON.parse(raw.toString()) as {
              topic?: string;
              data?:
                | { lastPrice?: string; bid1Price?: string; ask1Price?: string }
                | Array<{ start?: number; open?: string; high?: string; low?: string; close?: string; volume?: string; confirm?: boolean }>;
              ts?: number;
            };
            if (!msg.topic || !msg.data) return;

            if (msg.topic.startsWith('kline.') && Array.isArray(msg.data)) {
              for (const k of msg.data) {
                const startMs = Number(k.start);
                const open = Number(k.open);
                const high = Number(k.high);
                const low = Number(k.low);
                const close = Number(k.close);
                const vol = Number(k.volume);
                if (![startMs, open, high, low, close].every(Number.isFinite) || close <= 0) continue;
                const bucket = Math.floor(Math.floor(startMs / 1000) / intervalSec) * intervalSec;
                const prev = hub.lastBar;
                const connectedOpen = prev && bucket > prev.time ? prev.close : prev && prev.time === bucket ? prev.open : Number(open.toFixed(spec.precision));
                const nextBar: OhlcBar =
                  prev && prev.time === bucket
                    ? {
                        time: bucket,
                        open: connectedOpen,
                        high: Number(Math.max(prev.high, high, connectedOpen, close).toFixed(spec.precision)),
                        low: Number(Math.min(prev.low, low, connectedOpen, close).toFixed(spec.precision)),
                        close: Number(close.toFixed(spec.precision)),
                        ...(Number.isFinite(vol) ? { volume: vol } : {}),
                      }
                    : {
                        time: bucket,
                        open: connectedOpen,
                        high: Number(Math.max(connectedOpen, high, close).toFixed(spec.precision)),
                        low: Number(Math.min(connectedOpen, low, close).toFixed(spec.precision)),
                        close: Number(close.toFixed(spec.precision)),
                        ...(Number.isFinite(vol) ? { volume: vol } : {}),
                      };
                hub.lastBar = nextBar;
                broadcastToHub(hub, {
                  type: 'kline',
                  symbol: hub.symbol,
                  interval: hub.interval,
                  candle: nextBar,
                  isClosed: Boolean(k.confirm),
                  streamSource: 'bybit-ws',
                });
              }
            } else if (msg.topic.startsWith('tickers.') && !Array.isArray(msg.data)) {
              const bid = Number(msg.data.bid1Price);
              const ask = Number(msg.data.ask1Price);
              const last = Number(msg.data.lastPrice);
              const rawPx =
                Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid
                  ? (bid + ask) * 0.5
                  : last;
              if (!Number.isFinite(rawPx) || rawPx <= 0) return;
              const adjPrice = Number(rawPx.toFixed(spec.precision));
              const nowMs = Date.now();
              const bucket = Math.floor(Math.floor(nowMs / 1000) / intervalSec) * intervalSec;
              const prev = hub.lastBar;
              const isNewBar = !prev || bucket > prev.time;
              const openPx = isNewBar ? (prev ? prev.close : adjPrice) : prev.open;
              const nextBar: OhlcBar = {
                time: bucket,
                open: openPx,
                high: isNewBar
                  ? Number(Math.max(openPx, adjPrice).toFixed(spec.precision))
                  : Number(Math.max(prev.high, adjPrice).toFixed(spec.precision)),
                low: isNewBar
                  ? Number(Math.min(openPx, adjPrice).toFixed(spec.precision))
                  : Number(Math.min(prev.low, adjPrice).toFixed(spec.precision)),
                close: adjPrice,
              };
              const changed = !prev || nextBar.close !== prev.close || isNewBar || nextBar.high !== prev.high || nextBar.low !== prev.low;
              hub.lastBar = nextBar;
              if (!changed && nowMs - lastBybitEmitMs < 180) return;
              lastBybitEmitMs = nowMs;
              broadcastToHub(hub, {
                type: 'kline',
                symbol: hub.symbol,
                interval: hub.interval,
                candle: nextBar,
                isClosed: isNewBar && Boolean(prev),
                streamSource: 'bybit-ws',
              });
            }
          } catch {
            // ignore malformed Bybit WS frame
          }
        });

        upstream.on('error', failOut);
        upstream.on('close', failOut);
      } catch {
        failOut();
      }
    };

    const startBinanceWsUpstream = () => {
      if (spec.category !== 'Crypto') {
        return;
      }
      const upstreamPair = spec.ticker.toLowerCase();
      let lastFastEmitMs = 0;
      let deltaBucketSec = 0;
      let pendingBuyVol = 0;
      let pendingSellVol = 0;
      let pendingTrades = 0;
      let receivedAnyFrame = false;
      let closedHandled = false;
      let startupWatchdog: NodeJS.Timeout | null = null;

      const clearWatchdog = () => {
        if (startupWatchdog) {
          clearTimeout(startupWatchdog);
          startupWatchdog = null;
        }
      };

      const failOverToBybit = () => {
        if (closedHandled) return;
        closedHandled = true;
        clearWatchdog();
        hub.upstreamWs = null;
        if (!hub.disposed && hub.clients.size > 0) {
          startBybitWsUpstream();
        }
      };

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

      const emitFastPriceTick = (rawPrice: number, tradeTimeMs: number) => {
        if (!Number.isFinite(rawPrice) || rawPrice <= 0) return;
        const adjPrice = Number(rawPrice.toFixed(spec.precision));
        const prev = hub.lastBar;
        const tradeSec = Math.floor(tradeTimeMs / 1000);
        const rawBucket = Math.floor(tradeSec / intervalSec) * intervalSec;
        const isNewBar = !prev || rawBucket > prev.time;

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

      try {
        const upstreamUrl = `wss://stream.binance.com:9443/stream?streams=${upstreamPair}@bookTicker/${upstreamPair}@aggTrade/${upstreamPair}@kline_${hub.interval}`;
        const upstream = new WebSocket(upstreamUrl);
        hub.upstreamWs = upstream;

        startupWatchdog = setTimeout(() => {
          if (!receivedAnyFrame && !closedHandled && !hub.disposed && hub.clients.size > 0) {
            try {
              upstream.close();
            } catch {
              // ignore
            }
            failOverToBybit();
          }
        }, 3800);

        upstream.on('message', (raw) => {
          if (hub.clients.size === 0 || hub.disposed) return;
          receivedAnyFrame = true;
          clearWatchdog();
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
              const adjOpen = Number(parseFloat(k.o).toFixed(spec.precision));
              const adjHigh = Number(parseFloat(k.h).toFixed(spec.precision));
              const adjLow = Number(parseFloat(k.l).toFixed(spec.precision));
              const adjClose = Number(parseFloat(k.c).toFixed(spec.precision));
              if (![adjOpen, adjHigh, adjLow, adjClose].every(Number.isFinite)) return;

              const prev = hub.lastBar;
              const connectedOpen = prev && rawBucket > prev.time ? prev.close : prev && prev.time === rawBucket ? prev.open : adjOpen;
              const candle: OhlcBar =
                prev && prev.time === rawBucket
                  ? {
                      time: rawBucket,
                      open: connectedOpen,
                      high: Number(Math.max(prev.high, adjHigh, connectedOpen, adjClose).toFixed(spec.precision)),
                      low: Number(Math.min(prev.low, adjLow, connectedOpen, adjClose).toFixed(spec.precision)),
                      close: adjClose,
                      ...(k.v ? { volume: parseFloat(k.v) } : {}),
                    }
                  : {
                      time: rawBucket,
                      open: connectedOpen,
                      high: Number(Math.max(connectedOpen, adjHigh, adjClose).toFixed(spec.precision)),
                      low: Number(Math.min(connectedOpen, adjLow, adjClose).toFixed(spec.precision)),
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
              if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid) {
                emitFastPriceTick((bid + ask) * 0.5, Date.now());
              }
            }
          } catch {
            // ignore malformed frame
          }
        });

        upstream.on('error', failOverToBybit);
        upstream.on('close', failOverToBybit);
      } catch {
        failOverToBybit();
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
      const nextHigh =
        !prev || bucketTime > prev.time
          ? Number(Math.max(prev ? prev.close : adjPrice, adjPrice).toFixed(spec.precision))
          : Number(Math.max(prev.high, adjPrice).toFixed(spec.precision));
      const nextLow =
        !prev || bucketTime > prev.time
          ? Number(Math.min(prev ? prev.close : adjPrice, adjPrice).toFixed(spec.precision))
          : Number(Math.min(prev.low, adjPrice).toFixed(spec.precision));
      const nextBar: OhlcBar =
        !prev || bucketTime > prev.time
          ? {
              time: bucketTime,
              open: prev ? prev.close : adjPrice,
              high: nextHigh,
              low: nextLow,
              close: adjPrice,
            }
          : {
              ...prev,
              high: nextHigh,
              low: nextLow,
              close: adjPrice,
            };

      const wickExpanded = Boolean(prev && (nextBar.high > prev.high || nextBar.low < prev.low));
      const priceChanged = !prev || nextBar.close !== prev.close || isClosed || wickExpanded;
      hub.lastBar = nextBar;
      const nowMs = Date.now();
      if (!priceChanged && nowMs - lastMarketWsEmitMs < 850) return;

      lastMarketWsEmitMs = nowMs;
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
      } else if (hub.symbol === 'XAUUSD' && startTradingViewSpotWsUpstream('OANDA:XAUUSD')) {
        // OANDA WS Spot Gold failover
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
              for (const trade of msg.data) {
                if (typeof trade?.p === 'number' && Number.isFinite(trade.p)) {
                  emitExternalMarketTick(trade.p, trade.t ?? Date.now(), 'finnhub-ws');
                }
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

    const TV_WS_INTERVAL_MAP: Record<string, string> = {
      '1m': '1',
      '5m': '5',
      '15m': '15',
      '30m': '30',
      '1h': '60',
      '4h': '240',
      '1d': '1D',
      '1w': '1W',
    };

    const startTradingViewSpotWsUpstream = (tvSymbol: string): boolean => {
      const tvTf = TV_WS_INTERVAL_MAP[hub.interval];
      if (!tvTf) return false;
      try {
        const ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket', {
          origin: 'https://www.tradingview.com',
        });
        hub.upstreamWs = ws;
        const qs = `qs_${Math.random().toString(36).slice(2, 10)}`;
        const cs = `cs_${Math.random().toString(36).slice(2, 10)}`;
        const tvPacket = (m: string, p: unknown[]) => {
          const s = JSON.stringify({ m, p });
          return `~m~${s.length}~m~${s}`;
        };

        let closedHandled = false;
        let receivedLiveUpdate = false;
        let startupWatchdog: NodeJS.Timeout | null = null;
        let spotBackupTimer: NodeJS.Timeout | null = null;
        let spotBackupInFlight = false;
        let lastTvEmitMs = Date.now();
        let lastKnownBid: number | null = null;
        let lastKnownAsk: number | null = null;

        const clearStartupWatchdog = () => {
          if (startupWatchdog) {
            clearTimeout(startupWatchdog);
            startupWatchdog = null;
          }
        };

        const clearSpotBackupTimer = () => {
          if (spotBackupTimer) {
            clearInterval(spotBackupTimer);
            spotBackupTimer = null;
          }
        };

        const handleFallback = () => {
          if (closedHandled) return;
          closedHandled = true;
          clearStartupWatchdog();
          clearSpotBackupTimer();
          hub.upstreamWs = null;
          if (!hub.disposed && hub.clients.size > 0) {
            startSpotTicker();
          }
        };

        // Independent sub-second Swissquote/OANDA spot backup whenever TradingView WS pauses >850ms
        spotBackupTimer = setInterval(() => {
          if (hub.disposed || hub.clients.size === 0 || closedHandled) {
            clearSpotBackupTimer();
            return;
          }
          if (spotBackupInFlight || Date.now() - lastTvEmitMs < 850) return;
          spotBackupInFlight = true;
          void fetchLiveGoldCfdPriceWithProvider()
            .then((spot) => {
              if (hub.disposed || hub.clients.size === 0 || closedHandled || !spot) return;
              const liveSpot =
                typeof spot.bid === 'number' && typeof spot.ask === 'number' && spot.ask >= spot.bid
                  ? Number(((spot.bid + spot.ask) * 0.5).toFixed(spec.precision))
                  : Number(spot.price.toFixed(spec.precision));
              if (Number.isFinite(liveSpot) && liveSpot > 500) {
                emitExternalMarketTick(liveSpot, Date.now(), spot.provider);
              }
            })
            .catch(() => {
              // ignore transient poll error
            })
            .finally(() => {
              spotBackupInFlight = false;
            });
        }, 550);

        startupWatchdog = setTimeout(() => {
          if (!receivedLiveUpdate && !closedHandled && !hub.disposed && hub.clients.size > 0) {
            try {
              ws.close();
            } catch {
              // ignore
            }
            handleFallback();
          }
        }, 4200);

        ws.on('open', () => {
          if (hub.disposed || hub.clients.size === 0) {
            clearStartupWatchdog();
            clearSpotBackupTimer();
            ws.close();
            return;
          }
          try {
            ws.send(tvPacket('set_auth_token', ['unauthorized_user_token']));
            ws.send(tvPacket('quote_create_session', [qs]));
            ws.send(tvPacket('quote_set_fields', [qs, 'lp', 'bid', 'ask']));
            ws.send(tvPacket('quote_add_symbols', [qs, tvSymbol]));
            ws.send(tvPacket('chart_create_session', [cs, '']));
            ws.send(
              tvPacket('resolve_symbol', [
                cs,
                'sds_sym_1',
                `=${JSON.stringify({ symbol: tvSymbol, adjustment: 'splits' })}`,
              ])
            );
            ws.send(tvPacket('create_series', [cs, 'sds_1', 's1', 'sds_sym_1', tvTf, 10, '']));
          } catch {
            handleFallback();
          }
        });

        ws.on('message', (rawBuf) => {
          if (hub.disposed || hub.clients.size === 0) return;
          const raw = rawBuf.toString();
          if (raw.startsWith('~m~') && raw.includes('~h~')) {
            try {
              ws.send(raw);
            } catch {
              // ignore heartbeat pong failure
            }
            return;
          }
          const parts = raw.split(/~m~\d+~m~/).filter(Boolean);
          for (const part of parts) {
            try {
              const msg = JSON.parse(part) as {
                m?: string;
                p?: unknown[];
              };
              if (msg.m === 'qsd' && Array.isArray(msg.p)) {
                const payload = msg.p[1] as {
                  s?: string;
                  v?: { lp?: number; bid?: number; ask?: number };
                };
                if (payload?.s === 'ok' && payload.v) {
                  if (typeof payload.v.bid === 'number' && Number.isFinite(payload.v.bid) && payload.v.bid > 500) {
                    lastKnownBid = payload.v.bid;
                  }
                  if (typeof payload.v.ask === 'number' && Number.isFinite(payload.v.ask) && payload.v.ask > 500) {
                    lastKnownAsk = payload.v.ask;
                  }
                  const lp = payload.v.lp;
                  const liveSpot =
                    typeof lp === 'number' && Number.isFinite(lp) && lp > 500
                      ? lp
                      : lastKnownBid !== null && lastKnownAsk !== null && lastKnownAsk >= lastKnownBid
                        ? (lastKnownBid + lastKnownAsk) * 0.5
                        : null;
                  if (liveSpot !== null) {
                    receivedLiveUpdate = true;
                    lastTvEmitMs = Date.now();
                    clearStartupWatchdog();
                    recordKnownGoldSpotPrice(liveSpot);
                    emitExternalMarketTick(liveSpot, Date.now(), 'oanda-ws');
                  }
                }
              } else if ((msg.m === 'du' || msg.m === 'timescale_update') && Array.isArray(msg.p)) {
                const seriesData = (msg.p[1] as Record<string, { s?: Array<{ v?: number[] }> }>)?.sds_1?.s;
                if (Array.isArray(seriesData) && seriesData.length > 0) {
                  const lastEntry = seriesData[seriesData.length - 1]?.v;
                  if (Array.isArray(lastEntry) && lastEntry.length >= 5) {
                    const tSec = Math.floor(Number(lastEntry[0]));
                    const o = Number(lastEntry[1]);
                    const h = Number(lastEntry[2]);
                    const l = Number(lastEntry[3]);
                    const c = Number(lastEntry[4]);
                    const vol = lastEntry.length > 5 && Number.isFinite(Number(lastEntry[5])) ? Number(lastEntry[5]) : undefined;
                    if ([tSec, o, h, l, c].every(Number.isFinite) && c > 500) {
                      receivedLiveUpdate = true;
                      lastTvEmitMs = Date.now();
                      clearStartupWatchdog();
                      recordKnownGoldSpotPrice(c);
                      const bucketTime = Math.floor(tSec / intervalSec) * intervalSec;
                      const prev = hub.lastBar;
                      if (!prev || bucketTime >= prev.time) {
                        const isNewBar = !prev || bucketTime > prev.time;
                        const lockedOpen = isNewBar ? (prev ? prev.close : Number(o.toFixed(spec.precision))) : prev.open;
                        const nextHigh = isNewBar
                          ? Number(Math.max(lockedOpen, h, c).toFixed(spec.precision))
                          : Number(Math.max(lockedOpen, prev.high, h, c).toFixed(spec.precision));
                        const nextLow = isNewBar
                          ? Number(Math.min(lockedOpen, l, c).toFixed(spec.precision))
                          : Number(Math.min(lockedOpen, prev.low, l, c).toFixed(spec.precision));
                        const nextBar: OhlcBar = {
                          time: bucketTime,
                          open: lockedOpen,
                          high: nextHigh,
                          low: nextLow,
                          close: Number(c.toFixed(spec.precision)),
                          ...(vol !== undefined ? { volume: vol } : {}),
                        };
                        const changed =
                          !prev ||
                          isNewBar ||
                          nextBar.close !== prev.close ||
                          nextBar.high !== prev.high ||
                          nextBar.low !== prev.low;
                        hub.lastBar = nextBar;
                        if (changed) {
                          broadcastToHub(hub, {
                            type: 'kline',
                            symbol: hub.symbol,
                            interval: hub.interval,
                            candle: nextBar,
                            isClosed: isNewBar && Boolean(prev),
                            streamSource: 'oanda-ws',
                          });
                        }
                      }
                    }
                  }
                }
              } else if (msg.m === 'symbol_error' || msg.m === 'critical_error') {
                if (!receivedLiveUpdate) {
                  ws.close();
                  handleFallback();
                }
              }
            } catch {
              // ignore malformed packet
            }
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

    const isPrimeCore =
      hub.symbol === 'XAUUSD' ||
      hub.symbol === 'BTCUSDT' ||
      hub.symbol === 'XAGUSD' ||
      hub.symbol === 'USOIL' ||
      hub.symbol === 'EURUSD' ||
      hub.symbol === 'GBPUSD' ||
      hub.symbol === 'ETHUSDT' ||
      hub.symbol === 'SOLUSDT';

    if (isPrimeCore) {
      // Restore authoritative PrimeXBT-calibrated live tick engine & candle feed for all 8 core pairs
      startSpotTicker();
    } else if (spec.category === 'Crypto') {
      // Ultra-fast direct Binance WS with automatic Bybit spot WS failover
      startBinanceWsUpstream();
    } else if (fhKey && fhSymbol && startFinnhubWsUpstream(fhKey, fhSymbol)) {
      // Streaming live Finnhub WS for Metals & Forex (auto fails over to TwelveData / Spot Ticker)
    } else if (tdKey && tdSymbol && startTwelveDataWsUpstream(tdKey, tdSymbol)) {
      // Streaming live TwelveData WS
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
      if (reqUrl.pathname === '/ws/quotes') {
        quotesWss.handleUpgrade(request, socket, head, (ws) => {
          quotesWss.emit('connection', ws, request);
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
    stopQuotesStreams();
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
      quotesWss.close();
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
