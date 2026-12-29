import type { SmcSymbol } from '../components/ProSmcTerminal';
import { apiUrl } from './apiConfig';
import { DEMO_SYMBOL_SPECS } from './demoAccount';
import { publishSymbolTickDirect } from './liveTickBus';
import { isMarketOpenForSymbol } from './marketHours';

export type FeedStatusBadge = 'LIVE' | 'MARKET CLOSED' | 'FEED DELAYED';

export interface WhaleTradeEvent {
  side: 'BUY' | 'SELL';
  price: number;
  qty: number;
  usd: number;
  ts: number;
}

export interface OrderbookLevel {
  price: number;
  qty: number;
  usd: number;
}

export interface OrderbookWallsSnapshot {
  symbol: SmcSymbol;
  bids: OrderbookLevel[];
  asks: OrderbookLevel[];
  topBidWall: OrderbookLevel | null;
  topAskWall: OrderbookLevel | null;
  bidTotalUsd: number;
  askTotalUsd: number;
  updatedAt: number;
}

export interface WhaleFlowSnapshot {
  symbol: SmcSymbol;
  largeBuyerCount: number;
  largeSellerCount: number;
  largeBuyVol: number;
  largeSellVol: number;
  totalBuyVol: number;
  totalSellVol: number;
  buyersPct: number;
  sellersPct: number;
  largeBuyersPct: number;
  largeSellersPct: number;
  lastWhaleSide: 'BUY' | 'SELL' | 'NONE';
  lastWhaleUsd: number;
  lastWhaleAt: number;
  tradeCount: number;
  isRealOrderflow: boolean;
  cvdDeltaUsd: number;
  cvdTrend: 'RISING' | 'FALLING' | 'FLAT';
  cvdSeries: number[];
  recentWhales: WhaleTradeEvent[];
  updatedAt: number;
}

export interface LiveStoreSnapshot {
  prices: Partial<Record<SmcSymbol, number>>;
  whaleFlow: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  orderbookWalls: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>>;
  feedStatus: Partial<Record<SmcSymbol, FeedStatusBadge>>;
  symbolLastTickAt: Partial<Record<SmcSymbol, number>>;
  dxyPrice: number | null;
  dxyChangePct: number;
  updatedAt: number;
  binanceConnected: boolean; // Kept for prop compatibility; reflects live Coinbase WS connection
  feedSourceMap: Partial<Record<SmcSymbol, string>>;
}

type LiveStoreListener = (snapshot: LiveStoreSnapshot) => void;

const ALL_TRACKED_SYMBOLS: readonly SmcSymbol[] = [
  'XAUUSD',
  'BTCUSDT',
  'XAGUSD',
  'USOIL',
  'EURUSD',
  'GBPUSD',
  'ETHUSDT',
  'SOLUSDT',
];

const BYBIT_SYMBOL_MAP: Partial<Record<SmcSymbol, string>> = {
  BTCUSDT: 'BTCUSDT',
  ETHUSDT: 'ETHUSDT',
  SOLUSDT: 'SOLUSDT',
};

const BYBIT_TO_SYMBOL: Record<string, SmcSymbol> = {
  BTCUSDT: 'BTCUSDT',
  ETHUSDT: 'ETHUSDT',
  SOLUSDT: 'SOLUSDT',
};

const COINBASE_PRODUCT_MAP: Partial<Record<SmcSymbol, string>> = {
  BTCUSDT: 'BTC-USD',
  ETHUSDT: 'ETH-USD',
  SOLUSDT: 'SOL-USD',
};

const KRAKEN_TO_SYMBOL: Record<string, SmcSymbol> = {
  XXBTZUSD: 'BTCUSDT',
  XBTUSD: 'BTCUSDT',
  XETHZUSD: 'ETHUSDT',
  ETHUSD: 'ETHUSDT',
  SOLUSD: 'SOLUSDT',
};

const BYBIT_WS_URL = 'wss://stream.bybit.com/v5/public/spot';
const WHALE_THRESHOLD_USD = 25_000;

function isCryptoSymbol(sym: string): sym is SmcSymbol {
  return sym === 'BTCUSDT' || sym === 'ETHUSDT' || sym === 'SOLUSDT';
}

interface TradeRecord {
  ts: number;
  usd: number;
  isBuy: boolean;
  isLarge: boolean;
}

const listeners = new Set<LiveStoreListener>();
const prices: Partial<Record<SmcSymbol, number>> = {};
const feedSourceMap: Partial<Record<SmcSymbol, string>> = {};
const symbolLastTickAt: Partial<Record<SmcSymbol, number>> = {};
const lastWsTickAt: Partial<Record<SmcSymbol, number>> = {};
const endpointBackoffUntil: Record<string, number> = {};
const tradeBuckets: Partial<Record<SmcSymbol, TradeRecord[]>> = {};
const whaleFlowMap: Partial<Record<SmcSymbol, WhaleFlowSnapshot>> = {};
const recentWhalesMap: Partial<Record<SmcSymbol, WhaleTradeEvent[]>> = {};
const orderbookWallsMap: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>> = {};
const cvdRunningMap: Partial<Record<SmcSymbol, number>> = {};
const cvdSeriesMap: Partial<Record<SmcSymbol, number[]>> = {};
const cvdLastSampleAt: Partial<Record<SmcSymbol, number>> = {};
const lastWhaleEventRef: Partial<
  Record<SmcSymbol, { side: 'BUY' | 'SELL' | 'NONE'; usd: number; at: number }>
> = {};

let dxyPrice: number | null = null;
let dxyChangePct = 0;
let updatedAt = 0;
let wsConnected = false;

let started = false;
let refCount = 0;
let cryptoPollTimer: number | null = null;
let metalsFxPollTimer: number | null = null;
let depthPollTimer: number | null = null;
let reconnectTimer: number | null = null;
let pingTimer: number | null = null;
let notifyTimer: number | null = null;
let bybitWs: WebSocket | null = null;

function roundForSymbol(sym: SmcSymbol, raw: number): number {
  const prec = DEMO_SYMBOL_SPECS[sym]?.precision ?? 2;
  return Number(raw.toFixed(prec));
}

function computeFeedStatus(sym: SmcSymbol, now: number): FeedStatusBadge {
  if (!isCryptoSymbol(sym) && !isMarketOpenForSymbol(sym, now)) {
    return 'MARKET CLOSED';
  }
  const lastAt = symbolLastTickAt[sym] ?? 0;
  if (lastAt === 0 || !prices[sym]) return 'FEED DELAYED';
  const staleMs = isCryptoSymbol(sym) ? 12_000 : 25_000;
  return now - lastAt <= staleMs ? 'LIVE' : 'FEED DELAYED';
}

function buildFeedStatusMap(now = Date.now()): Partial<Record<SmcSymbol, FeedStatusBadge>> {
  const out: Partial<Record<SmcSymbol, FeedStatusBadge>> = {};
  for (const sym of ALL_TRACKED_SYMBOLS) {
    out[sym] = computeFeedStatus(sym, now);
  }
  return out;
}

function getSnapshot(): LiveStoreSnapshot {
  return {
    prices: { ...prices },
    whaleFlow: { ...whaleFlowMap },
    orderbookWalls: { ...orderbookWallsMap },
    feedStatus: buildFeedStatusMap(),
    symbolLastTickAt: { ...symbolLastTickAt },
    dxyPrice,
    dxyChangePct,
    updatedAt,
    binanceConnected: wsConnected,
    feedSourceMap: { ...feedSourceMap },
  };
}

function emitThrottled(): void {
  if (notifyTimer !== null) return;
  notifyTimer = window.setTimeout(() => {
    notifyTimer = null;
    const snap = getSnapshot();
    listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    });
  }, 200);
}

function applyRealPrice(
  sym: SmcSymbol,
  nextRaw: number,
  source: string,
  isWs = false
): void {
  if (!Number.isFinite(nextRaw) || nextRaw <= 0) return;
  const rounded = roundForSymbol(sym, nextRaw);
  const now = Date.now();

  if (isWs) {
    lastWsTickAt[sym] = now;
  } else if (isCryptoSymbol(sym) && now - (lastWsTickAt[sym] ?? 0) < 4_000) {
    // Active Coinbase WS tick owns live crypto price
    return;
  }

  const prev = prices[sym];
  symbolLastTickAt[sym] = now;
  feedSourceMap[sym] = source;

  if (prev === rounded) return;
  const isBull = prev === undefined ? true : rounded >= prev;
  prices[sym] = rounded;
  updatedAt = now;
  publishSymbolTickDirect(sym, rounded, isBull);
  emitThrottled();
}

function computeCvdTrend(series: number[]): 'RISING' | 'FALLING' | 'FLAT' {
  if (series.length < 4) return 'FLAT';
  const head = series.slice(0, Math.min(4, Math.floor(series.length / 2)));
  const tail = series.slice(-Math.min(4, Math.floor(series.length / 2)));
  const headAvg = head.reduce((s, v) => s + v, 0) / head.length;
  const tailAvg = tail.reduce((s, v) => s + v, 0) / tail.length;
  const diff = tailAvg - headAvg;
  if (diff >= 10_000) return 'RISING';
  if (diff <= -10_000) return 'FALLING';
  return 'FLAT';
}

function recordLiveTrade(
  sym: SmcSymbol,
  price: number,
  qty: number,
  isBuy: boolean,
  ts: number
): void {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) return;
  const usd = price * qty;
  const isLarge = usd >= WHALE_THRESHOLD_USD;
  const now = Number.isFinite(ts) && ts > 0 ? ts : Date.now();

  let list = tradeBuckets[sym];
  if (!list) {
    list = [];
    tradeBuckets[sym] = list;
  }
  list.push({ ts: now, usd, isBuy, isLarge });

  // Running live CVD in USD
  const nextCvd = (cvdRunningMap[sym] ?? 0) + (isBuy ? usd : -usd);
  cvdRunningMap[sym] = nextCvd;
  let series = cvdSeriesMap[sym];
  if (!series) {
    series = [Math.round(nextCvd)];
    cvdSeriesMap[sym] = series;
    cvdLastSampleAt[sym] = now;
  } else if (now - (cvdLastSampleAt[sym] ?? 0) >= 2_000) {
    series.push(Math.round(nextCvd));
    if (series.length > 24) series.splice(0, series.length - 24);
    cvdLastSampleAt[sym] = now;
  } else {
    series[series.length - 1] = Math.round(nextCvd);
  }

  // Rolling 90s trade window for responsive institutional Buyers % vs Sellers %
  const cutoff = now - 90_000;
  let dropCount = 0;
  while (dropCount < list.length && list[dropCount].ts < cutoff) dropCount += 1;
  if (dropCount > 0) list.splice(0, dropCount);
  if (list.length > 2500) list.splice(0, list.length - 2500);

  if (isLarge) {
    lastWhaleEventRef[sym] = {
      side: isBuy ? 'BUY' : 'SELL',
      usd: Math.round(usd),
      at: now,
    };
    let whales = recentWhalesMap[sym];
    if (!whales) {
      whales = [];
      recentWhalesMap[sym] = whales;
    }
    whales.unshift({
      side: isBuy ? 'BUY' : 'SELL',
      price,
      qty,
      usd: Math.round(usd),
      ts: now,
    });
    if (whales.length > 14) whales.length = 14;
  }

  let largeBuyerCount = 0;
  let largeSellerCount = 0;
  let largeBuyVol = 0;
  let largeSellVol = 0;
  let totalBuyVol = 0;
  let totalSellVol = 0;
  for (let i = 0; i < list.length; i += 1) {
    const r = list[i];
    if (r.isBuy) {
      totalBuyVol += r.usd;
      if (r.isLarge) {
        largeBuyerCount += 1;
        largeBuyVol += r.usd;
      }
    } else {
      totalSellVol += r.usd;
      if (r.isLarge) {
        largeSellerCount += 1;
        largeSellVol += r.usd;
      }
    }
  }

  const totalVol = totalBuyVol + totalSellVol;
  const largeTotalVol = largeBuyVol + largeSellVol;
  const buyersPct = totalVol > 0 ? Math.round((totalBuyVol / totalVol) * 100) : 50;
  const sellersPct = 100 - buyersPct;
  const largeBuyersPct =
    largeTotalVol > 0 ? Math.round((largeBuyVol / largeTotalVol) * 100) : buyersPct;
  const largeSellersPct = 100 - largeBuyersPct;
  const lastW = lastWhaleEventRef[sym];
  const recentWhale = lastW && now - lastW.at <= 60_000 ? lastW : null;

  whaleFlowMap[sym] = {
    symbol: sym,
    largeBuyerCount,
    largeSellerCount,
    largeBuyVol: Math.round(largeBuyVol),
    largeSellVol: Math.round(largeSellVol),
    totalBuyVol: Math.round(totalBuyVol),
    totalSellVol: Math.round(totalSellVol),
    buyersPct,
    sellersPct,
    largeBuyersPct,
    largeSellersPct,
    lastWhaleSide: recentWhale ? recentWhale.side : 'NONE',
    lastWhaleUsd: recentWhale ? recentWhale.usd : 0,
    lastWhaleAt: recentWhale ? recentWhale.at : 0,
    tradeCount: list.length,
    isRealOrderflow: true,
    cvdDeltaUsd: Math.round(nextCvd),
    cvdTrend: computeCvdTrend(series),
    cvdSeries: series.slice(),
    recentWhales: (recentWhalesMap[sym] ?? []).slice(),
    updatedAt: now,
  };
  emitThrottled();
}

async function fetchJsonGuarded<T>(url: string, timeoutMs = 3500): Promise<T | null> {
  const now = Date.now();
  if ((endpointBackoffUntil[url] ?? 0) > now) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      endpointBackoffUntil[url] = now + 15_000;
      return null;
    }
    delete endpointBackoffUntil[url];
    return (await res.json()) as T;
  } catch {
    endpointBackoffUntil[url] = now + 15_000;
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function connectBybitWs(): void {
  if (!started) return;
  try {
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    if (bybitWs) {
      bybitWs.onclose = null;
      bybitWs.close();
      bybitWs = null;
    }
    const ws = new WebSocket(BYBIT_WS_URL);
    bybitWs = ws;

    ws.onopen = () => {
      wsConnected = true;
      ws.send(
        JSON.stringify({
          op: 'subscribe',
          args: [
            'tickers.BTCUSDT',
            'tickers.ETHUSDT',
            'tickers.SOLUSDT',
            'publicTrade.BTCUSDT',
            'publicTrade.ETHUSDT',
            'publicTrade.SOLUSDT',
          ],
        })
      );
      if (pingTimer !== null) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ op: 'ping' }));
          } catch {
            // ignore send failures
          }
        }
      }, 20_000);
      emitThrottled();
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          topic?: string;
          data?: unknown;
        };
        const topic = msg?.topic;
        if (!topic || !msg.data) return;

        if (topic.startsWith('tickers.')) {
          const symKey = topic.slice('tickers.'.length);
          const sym = BYBIT_TO_SYMBOL[symKey];
          if (!sym) return;
          const d = msg.data as { lastPrice?: string };
          const px = d.lastPrice ? Number.parseFloat(d.lastPrice) : NaN;
          if (Number.isFinite(px) && px > 0) {
            applyRealPrice(sym, px, 'BYBIT WS', true);
          }
          return;
        }

        if (topic.startsWith('publicTrade.')) {
          const symKey = topic.slice('publicTrade.'.length);
          const sym = BYBIT_TO_SYMBOL[symKey];
          if (!sym || !Array.isArray(msg.data)) return;
          for (const row of msg.data as Array<{
            p?: string;
            v?: string;
            S?: 'Buy' | 'Sell' | string;
            T?: number;
          }>) {
            const px = row.p ? Number.parseFloat(row.p) : NaN;
            const sz = row.v ? Number.parseFloat(row.v) : NaN;
            if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(sz) || sz <= 0) continue;
            applyRealPrice(sym, px, 'BYBIT WS', true);
            const ts = typeof row.T === 'number' && row.T > 0 ? row.T : Date.now();
            recordLiveTrade(sym, px, sz, row.S === 'Buy', ts);
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // let onclose reconnect cleanly
    };

    ws.onclose = () => {
      wsConnected = false;
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      emitThrottled();
      if (started && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connectBybitWs();
        }, 2500);
      }
    };
  } catch {
    wsConnected = false;
    if (started && reconnectTimer === null) {
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectBybitWs();
      }, 3500);
    }
  }
}

async function pollBybitAndFallbackCrypto(): Promise<void> {
  if (!started) return;

  // Primary: Bybit Public V5 REST Tickers (spot)
  const bybitRes = await fetchJsonGuarded<{
    retCode?: number;
    result?: { list?: Array<{ symbol?: string; lastPrice?: string }> };
  }>('https://api.bybit.com/v5/market/tickers?category=spot', 3500);

  let gotAnyBybit = false;
  if (bybitRes?.retCode === 0 && Array.isArray(bybitRes.result?.list)) {
    for (const item of bybitRes.result.list) {
      const sym = item.symbol ? BYBIT_TO_SYMBOL[item.symbol] : undefined;
      if (!sym) continue;
      const px = item.lastPrice ? Number.parseFloat(item.lastPrice) : NaN;
      if (Number.isFinite(px) && px > 0) {
        applyRealPrice(sym, px, 'BYBIT LIVE', false);
        gotAnyBybit = true;
      }
    }
  }

  if (gotAnyBybit) return;

  // Secondary real-feed fallback: Kraken & CoinGecko (never fake prices)
  const [cgRes, krakenRes] = await Promise.all([
    fetchJsonGuarded<{
      bitcoin?: { usd?: number };
      ethereum?: { usd?: number };
      solana?: { usd?: number };
    }>(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true',
      3500
    ),
    fetchJsonGuarded<{
      result?: Record<string, { c?: [string, string] }>;
    }>('https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD', 3500),
  ]);

  if (krakenRes?.result) {
    for (const [kPair, data] of Object.entries(krakenRes.result)) {
      const sym = KRAKEN_TO_SYMBOL[kPair];
      const px = data?.c?.[0] ? Number.parseFloat(data.c[0]) : NaN;
      if (sym && Number.isFinite(px) && px > 0) {
        applyRealPrice(sym, px, 'KRAKEN LIVE', false);
      }
    }
  }

  if (cgRes) {
    if (typeof cgRes.bitcoin?.usd === 'number' && cgRes.bitcoin.usd > 0) {
      applyRealPrice('BTCUSDT', cgRes.bitcoin.usd, 'COINGECKO LIVE', false);
    }
    if (typeof cgRes.ethereum?.usd === 'number' && cgRes.ethereum.usd > 0) {
      applyRealPrice('ETHUSDT', cgRes.ethereum.usd, 'COINGECKO LIVE', false);
    }
    if (typeof cgRes.solana?.usd === 'number' && cgRes.solana.usd > 0) {
      applyRealPrice('SOLUSDT', cgRes.solana.usd, 'COINGECKO LIVE', false);
    }
  }
}

async function pollBybitOrderbookDepth(): Promise<void> {
  if (!started) return;
  const entries = Object.entries(BYBIT_SYMBOL_MAP) as Array<[SmcSymbol, string]>;
  await Promise.all(
    entries.map(async ([sym, bybitSym]) => {
      const res = await fetchJsonGuarded<{
        retCode?: number;
        result?: {
          b?: Array<[string, string]>;
          a?: Array<[string, string]>;
        };
      }>(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${bybitSym}&limit=25`, 3500);
      if (res?.retCode !== 0 || !res?.result?.b || !res?.result?.a) return;
      const parseLevels = (rows: Array<[string, string]>): OrderbookLevel[] =>
        rows
          .slice(0, 25)
          .map((r) => {
            const price = Number.parseFloat(r[0]);
            const qty = Number.parseFloat(r[1]);
            if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) return null;
            return { price, qty, usd: Math.round(price * qty) };
          })
          .filter((x): x is OrderbookLevel => x !== null);

      const bids = parseLevels(res.result.b);
      const asks = parseLevels(res.result.a);
      if (bids.length === 0 && asks.length === 0) return;

      const sortedBids = [...bids].sort((a, b) => b.usd - a.usd);
      const sortedAsks = [...asks].sort((a, b) => b.usd - a.usd);
      orderbookWallsMap[sym] = {
        symbol: sym,
        bids: sortedBids.slice(0, 6),
        asks: sortedAsks.slice(0, 6),
        topBidWall: sortedBids[0] ?? null,
        topAskWall: sortedAsks[0] ?? null,
        bidTotalUsd: bids.reduce((s, b) => s + b.usd, 0),
        askTotalUsd: asks.reduce((s, a) => s + a.usd, 0),
        updatedAt: Date.now(),
      };
      emitThrottled();
    })
  );
}

async function pollMetalsOilAndForex(): Promise<void> {
  if (!started) return;

  // 1. Direct CORS-friendly Gold-API for real XAU/USD & XAG/USD
  const [xauRes, xagRes, backendRes] = await Promise.all([
    fetchJsonGuarded<{ price?: number }>('https://api.gold-api.com/price/XAU', 3500),
    fetchJsonGuarded<{ price?: number }>('https://api.gold-api.com/price/XAG', 3500),
    fetchJsonGuarded<{
      quotes?: Record<string, { price?: number; changePct24h?: number }>;
    }>(apiUrl('/api/markets/quotes'), 3500),
  ]);

  if (typeof xauRes?.price === 'number' && Number.isFinite(xauRes.price) && xauRes.price > 0) {
    applyRealPrice('XAUUSD', xauRes.price, 'GOLD-API', false);
  }
  if (typeof xagRes?.price === 'number' && Number.isFinite(xagRes.price) && xagRes.price > 0) {
    applyRealPrice('XAGUSD', xagRes.price, 'GOLD-API', false);
  }

  // 2. Backend live Yahoo Finance / FX feed for USOIL, EURUSD, GBPUSD, DXY (+ XAU/XAG fallback)
  const q = backendRes?.quotes;
  if (q) {
    for (const [sym, entry] of Object.entries(q)) {
      const px = entry?.price;
      if (typeof px !== 'number' || !Number.isFinite(px) || px <= 0) continue;
      if (sym === 'DXY') {
        dxyPrice = Number(px.toFixed(2));
        if (typeof entry.changePct24h === 'number' && Number.isFinite(entry.changePct24h)) {
          dxyChangePct = Number(entry.changePct24h.toFixed(2));
        }
        updatedAt = Date.now();
        emitThrottled();
        continue;
      }
      if (isCryptoSymbol(sym)) continue; // Strictly owned by Bybit WS / REST
      if ((sym === 'XAUUSD' && xauRes?.price) || (sym === 'XAGUSD' && xagRes?.price)) continue;
      if (ALL_TRACKED_SYMBOLS.includes(sym as SmcSymbol)) {
        applyRealPrice(sym as SmcSymbol, px, 'LIVE SPOT', false);
      }
    }
  }
}

export function startGlobalLivePriceEngine(): () => void {
  refCount += 1;
  if (!started) {
    started = true;
    connectBybitWs();
    void pollBybitAndFallbackCrypto();
    void pollBybitOrderbookDepth();
    void pollMetalsOilAndForex();
    cryptoPollTimer = window.setInterval(() => void pollBybitAndFallbackCrypto(), 3_000);
    depthPollTimer = window.setInterval(() => void pollBybitOrderbookDepth(), 6_000);
    metalsFxPollTimer = window.setInterval(() => void pollMetalsOilAndForex(), 5_000);
  }

  return () => {
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && started) {
      started = false;
      if (cryptoPollTimer !== null) {
        window.clearInterval(cryptoPollTimer);
        cryptoPollTimer = null;
      }
      if (depthPollTimer !== null) {
        window.clearInterval(depthPollTimer);
        depthPollTimer = null;
      }
      if (metalsFxPollTimer !== null) {
        window.clearInterval(metalsFxPollTimer);
        metalsFxPollTimer = null;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (notifyTimer !== null) {
        window.clearTimeout(notifyTimer);
        notifyTimer = null;
      }
      if (bybitWs) {
        bybitWs.onclose = null;
        bybitWs.close();
        bybitWs = null;
      }
      wsConnected = false;
    }
  };
}

export function subscribeLiveStore(fn: LiveStoreListener): () => void {
  listeners.add(fn);
  fn(getSnapshot());
  return () => {
    listeners.delete(fn);
  };
}

export function getLiveStoreSnapshot(): LiveStoreSnapshot {
  return getSnapshot();
}

export function getWhaleFlowSnapshot(sym: SmcSymbol): WhaleFlowSnapshot | null {
  return whaleFlowMap[sym] ?? null;
}

export function getOrderbookWallsSnapshot(sym: SmcSymbol): OrderbookWallsSnapshot | null {
  return orderbookWallsMap[sym] ?? null;
}

export function getSymbolFeedStatus(sym: SmcSymbol): FeedStatusBadge {
  return computeFeedStatus(sym, Date.now());
}

/**
 * Fetch real historical OHLCV candles directly from Bybit Public V5 REST API (CORS-friendly)
 * for BTCUSDT/ETHUSDT/SOLUSDT with silent real-feed fallback to Coinbase/Kraken if unavailable.
 */
export async function fetchBybitCandles(
  sym: SmcSymbol,
  interval: '1m' | '5m' | '15m' | '1h' | '4h',
  limit = 100
): Promise<Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>> {
  const bybitSym = BYBIT_SYMBOL_MAP[sym];
  if (!bybitSym) return [];
  const ivMap: Record<typeof interval, string> = {
    '1m': '1',
    '5m': '5',
    '15m': '15',
    '1h': '60',
    '4h': '240',
  };
  const res = await fetchJsonGuarded<{
    retCode?: number;
    result?: { list?: Array<[string, string, string, string, string, string, string]> };
  }>(
    `https://api.bybit.com/v5/market/kline?category=spot&symbol=${bybitSym}&interval=${ivMap[interval]}&limit=${Math.min(1000, Math.max(20, limit))}`,
    5500
  );
  const rows = res?.retCode === 0 ? res.result?.list : undefined;
  if (Array.isArray(rows) && rows.length > 0) {
    // Bybit returns [startMs, open, high, low, close, volume, turnover] newest-first
    return rows
      .filter((r) => Array.isArray(r) && r.length >= 6)
      .map((r) => ({
        time: Math.floor(Number(r[0]) / 1000),
        open: Number.parseFloat(r[1]),
        high: Number.parseFloat(r[2]),
        low: Number.parseFloat(r[3]),
        close: Number.parseFloat(r[4]),
        volume: Number.parseFloat(r[5]),
      }))
      .filter((c) => Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.time - b.time)
      .slice(-limit);
  }

  const cbFallback = await fetchCoinbaseCandles(sym, interval, limit);
  if (cbFallback.length > 0) return cbFallback;
  if (interval !== '1m') {
    return fetchKrakenOrCoinGeckoCandles(sym, interval, limit);
  }
  return [];
}

/**
 * Fetch real historical OHLCV candles directly from Coinbase Exchange Public API (CORS-friendly)
 * as secondary backup for crypto.
 */
export async function fetchCoinbaseCandles(
  sym: SmcSymbol,
  interval: '1m' | '5m' | '15m' | '1h' | '4h',
  limit = 120
): Promise<Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>> {
  const prod = COINBASE_PRODUCT_MAP[sym];
  if (!prod) return [];
  const granularityMap: Record<typeof interval, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1h': 3600,
    '4h': 14400,
  };
  const gran = granularityMap[interval] === 14400 ? 3600 : granularityMap[interval];
  const raw = await fetchJsonGuarded<Array<[number, number, number, number, number, number]>>(
    `https://api.exchange.coinbase.com/products/${prod}/candles?granularity=${gran}`,
    4500
  );
  if (!Array.isArray(raw) || raw.length === 0) return [];
  // Coinbase returns [time, low, high, open, close, volume] newest-first
  const sorted = raw
    .filter((r) => Array.isArray(r) && r.length >= 6 && r[4] > 0)
    .map((r) => ({
      time: Math.floor(Number(r[0])),
      low: Number(r[1]),
      high: Number(r[2]),
      open: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
    }))
    .sort((a, b) => a.time - b.time);

  if (interval === '4h') {
    const buckets = new Map<number, { time: number; open: number; high: number; low: number; close: number; volume: number }>();
    for (const c of sorted) {
      const bTime = Math.floor(c.time / 14400) * 14400;
      const existing = buckets.get(bTime);
      if (!existing) {
        buckets.set(bTime, { ...c, time: bTime });
      } else {
        existing.high = Math.max(existing.high, c.high);
        existing.low = Math.min(existing.low, c.low);
        existing.close = c.close;
        existing.volume += c.volume;
      }
    }
    return Array.from(buckets.values()).sort((a, b) => a.time - b.time).slice(-limit);
  }
  return sorted.slice(-limit);
}

const COINGECKO_ID_MAP: Partial<Record<SmcSymbol, string>> = {
  BTCUSDT: 'bitcoin',
  ETHUSDT: 'ethereum',
  SOLUSDT: 'solana',
};

const KRAKEN_OHLC_PAIR_MAP: Partial<Record<SmcSymbol, string>> = {
  BTCUSDT: 'XBTUSD',
  ETHUSDT: 'ETHUSD',
  SOLUSDT: 'SOLUSD',
};

/**
 * Fetch real OHLC candles directly from Kraken Public OHLC API (CORS-friendly)
 * with CoinGecko OHLC fallback.
 */
export async function fetchKrakenOrCoinGeckoCandles(
  sym: SmcSymbol,
  interval: '5m' | '15m' | '1h' | '4h',
  limit = 120
): Promise<Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>> {
  const kPair = KRAKEN_OHLC_PAIR_MAP[sym];
  if (kPair) {
    const mins = interval === '5m' ? 5 : interval === '15m' ? 15 : interval === '1h' ? 60 : 240;
    const kr = await fetchJsonGuarded<{
      result?: Record<string, Array<[number, string, string, string, string, string, string, number]>>;
    }>(`https://api.kraken.com/0/public/OHLC?pair=${kPair}&interval=${mins}`, 4500);
    if (kr?.result) {
      const key = Object.keys(kr.result).find((k) => k !== 'last');
      const rows = key ? kr.result[key] : undefined;
      if (Array.isArray(rows) && rows.length > 0) {
        return rows
          .map((r) => ({
            time: Math.floor(Number(r[0])),
            open: Number.parseFloat(r[1]),
            high: Number.parseFloat(r[2]),
            low: Number.parseFloat(r[3]),
            close: Number.parseFloat(r[4]),
            volume: Number.parseFloat(r[6]),
          }))
          .filter((c) => Number.isFinite(c.close) && c.close > 0)
          .slice(-limit);
      }
    }
  }

  const cgId = COINGECKO_ID_MAP[sym];
  if (!cgId) return [];
  const cg = await fetchJsonGuarded<Array<[number, number, number, number, number]>>(
    `https://api.coingecko.com/api/v3/coins/${cgId}/ohlc?vs_currency=usd&days=1`,
    4500
  );
  if (!Array.isArray(cg) || cg.length === 0) return [];
  return cg
    .map((r) => ({
      time: Math.floor(Number(r[0]) / 1000),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: 1,
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .slice(-limit);
}
