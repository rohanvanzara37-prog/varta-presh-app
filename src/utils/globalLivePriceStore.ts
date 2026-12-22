import type { SmcSymbol } from '../components/ProSmcTerminal';
import { apiUrl } from './apiConfig';
import { DEMO_SYMBOL_SPECS } from './demoAccount';
import { publishSymbolTickDirect } from './liveTickBus';
import { isMarketOpenForSymbol } from './marketHours';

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
  updatedAt: number;
}

export interface LiveStoreSnapshot {
  prices: Partial<Record<SmcSymbol, number>>;
  whaleFlow: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  dxyPrice: number | null;
  dxyChangePct: number;
  updatedAt: number;
  binanceConnected: boolean;
}

type LiveStoreListener = (snapshot: LiveStoreSnapshot) => void;

// Direct Binance WebSocket streams:
// - True tick-by-tick real-time crypto trades & klines (BTCUSDT, ETHUSDT, SOLUSDT @aggTrade + @kline_1m)
// - Real-time basis-calibrated micro-tick proxies (PAXGUSDT -> XAUUSD, EURUSDT -> EURUSD, GBPUSDT -> GBPUSD)
const CRYPTO_WS_ENDPOINTS = [
  'wss://stream.binance.com:9443/stream?streams=btcusdt@aggTrade/btcusdt@kline_1m/ethusdt@aggTrade/ethusdt@kline_1m/solusdt@aggTrade/solusdt@kline_1m/bnbusdt@miniTicker/xrpusdt@miniTicker/paxgusdt@miniTicker/eurusdt@miniTicker/gbpusdt@miniTicker',
  'wss://data-stream.binance.vision/stream?streams=btcusdt@aggTrade/btcusdt@kline_1m/ethusdt@aggTrade/ethusdt@kline_1m/solusdt@aggTrade/solusdt@kline_1m/bnbusdt@miniTicker/xrpusdt@miniTicker/paxgusdt@miniTicker/eurusdt@miniTicker/gbpusdt@miniTicker',
] as const;

const WHALE_NOTIONAL_USD: Partial<Record<SmcSymbol, number>> = {
  BTCUSDT: 25_000,
  ETHUSDT: 15_000,
  SOLUSDT: 8_000,
};

interface AggTradeRecord {
  ts: number;
  usd: number;
  isBuy: boolean;
  isLarge: boolean;
}

const PROXY_TO_SYMBOL: Record<string, SmcSymbol> = {
  PAXGUSDT: 'XAUUSD',
  EURUSDT: 'EURUSD',
  GBPUSDT: 'GBPUSD',
};

const listeners = new Set<LiveStoreListener>();
const prices: Partial<Record<SmcSymbol, number>> = {};
const spotAnchors: Partial<Record<SmcSymbol, number>> = {};
const lastSpotAnchorAt: Partial<Record<SmcSymbol, number>> = {};
const proxyLastPrice: Partial<Record<string, number>> = {};
const proxyAnchorForSpot: Partial<Record<SmcSymbol, number>> = {};
const lastWsTickAt: Partial<Record<SmcSymbol, number>> = {};
const endpointBackoffUntil: Record<string, number> = {};
const aggTradeBuckets: Partial<Record<SmcSymbol, AggTradeRecord[]>> = {};
const whaleFlowMap: Partial<Record<SmcSymbol, WhaleFlowSnapshot>> = {};
const lastWhaleEventRef: Partial<
  Record<SmcSymbol, { side: 'BUY' | 'SELL' | 'NONE'; usd: number; at: number }>
> = {};

let dxyPrice: number | null = null;
let dxyChangePct = 0;
let dxyLastOfficialAt = 0;
let updatedAt = 0;
let binanceConnected = false;

let started = false;
let refCount = 0;
let pollTimer: number | null = null;
let reconnectTimer: number | null = null;
let notifyTimer: number | null = null;
let binanceWs: WebSocket | null = null;
let wsEndpointIdx = 0;

function roundForSymbol(sym: SmcSymbol, raw: number): number {
  const prec = DEMO_SYMBOL_SPECS[sym]?.precision ?? 2;
  return Number(raw.toFixed(prec));
}

function getSnapshot(): LiveStoreSnapshot {
  return {
    prices: { ...prices },
    whaleFlow: { ...whaleFlowMap },
    dxyPrice,
    dxyChangePct,
    updatedAt,
    binanceConnected,
  };
}

function recordAggTrade(sym: SmcSymbol, price: number, qty: number, buyerIsMaker: boolean, ts: number): void {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) return;
  const usd = price * qty;
  const isBuy = !buyerIsMaker;
  const threshold = WHALE_NOTIONAL_USD[sym] ?? 20_000;
  const isLarge = usd >= threshold;

  let list = aggTradeBuckets[sym];
  if (!list) {
    list = [];
    aggTradeBuckets[sym] = list;
  }
  const now = Number.isFinite(ts) && ts > 0 ? ts : Date.now();
  list.push({ ts: now, usd, isBuy, isLarge });

  // Prune records older than 60s and cap memory
  const cutoff = now - 60_000;
  let dropCount = 0;
  while (dropCount < list.length && list[dropCount].ts < cutoff) {
    dropCount += 1;
  }
  if (dropCount > 0) list.splice(0, dropCount);
  if (list.length > 2500) list.splice(0, list.length - 2500);

  if (isLarge) {
    lastWhaleEventRef[sym] = {
      side: isBuy ? 'BUY' : 'SELL',
      usd: Math.round(usd),
      at: now,
    };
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
  const recentWhale = lastW && now - lastW.at <= 45_000 ? lastW : null;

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
    updatedAt: now,
  };
  emitThrottled();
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
  }, 250);
}

function isReasonableJump(prev: number | undefined, next: number, maxJumpPct: number): boolean {
  if (prev === undefined || prev <= 0) return true;
  const pct = Math.abs(next - prev) / prev;
  return pct <= maxJumpPct;
}

function applyPrice(
  sym: SmcSymbol,
  nextRaw: number,
  source: 'WS' | 'PROXY_WS' | 'SPOT_POLL' | 'SERVER_POLL'
): void {
  if (!Number.isFinite(nextRaw) || nextRaw <= 0) return;
  const rounded = roundForSymbol(sym, nextRaw);
  const prev = prices[sym];
  const now = Date.now();

  if (source === 'WS') {
    lastWsTickAt[sym] = now;
    spotAnchors[sym] = rounded;
    lastSpotAnchorAt[sym] = now;
  } else if (source === 'SPOT_POLL' || source === 'SERVER_POLL') {
    // Never overwrite active direct Crypto WebSocket ticks with slower REST polls
    if (now - (lastWsTickAt[sym] ?? 0) < 4000) return;
    // Reject sudden outlier jumps (> 4%) compared to already verified live price
    if (!isReasonableJump(prev, rounded, 0.04)) return;
    // Save real verified spot anchor and calibrate active Binance proxy stream to prevent basis jumps
    spotAnchors[sym] = rounded;
    lastSpotAnchorAt[sym] = now;
    const proxyKey = Object.entries(PROXY_TO_SYMBOL).find(([, s]) => s === sym)?.[0];
    if (proxyKey && typeof proxyLastPrice[proxyKey] === 'number' && proxyLastPrice[proxyKey]! > 0) {
      proxyAnchorForSpot[sym] = proxyLastPrice[proxyKey];
    }
  } else if (source === 'PROXY_WS') {
    // Only emit basis-calibrated proxy deltas against a verified real spot anchor
    if (!isReasonableJump(prev, rounded, 0.008)) return;
  }

  if (prev === rounded) return;
  const isBull = prev === undefined ? true : rounded >= prev;
  prices[sym] = rounded;
  updatedAt = now;
  publishSymbolTickDirect(sym, rounded, isBull);
  emitThrottled();
}

function applyDxy(nextRaw: number, pct?: number, isOfficial = true): void {
  if (!Number.isFinite(nextRaw) || nextRaw < 50 || nextRaw > 150) return;
  const rounded = Number(nextRaw.toFixed(2));
  const now = Date.now();
  // Reject sudden outlier jumps (> 3%) against verified DXY
  if (dxyPrice !== null && !isReasonableJump(dxyPrice, rounded, 0.03)) return;
  // Don't let calculated FX-basket fallback override a fresh official DX-Y.NYB quote
  if (!isOfficial && now - dxyLastOfficialAt < 10_000) return;
  if (isOfficial) dxyLastOfficialAt = now;
  if (typeof pct === 'number' && Number.isFinite(pct)) {
    dxyChangePct = Number(pct.toFixed(2));
  }
  if (dxyPrice !== rounded) {
    dxyPrice = rounded;
    updatedAt = now;
    emitThrottled();
  }
}

/** Handle real-time Binance WebSocket tick proxies via basis-calibrated delta (zero basis jump) */
function handleProxyTick(proxySym: string, proxyPx: number): void {
  proxyLastPrice[proxySym] = proxyPx;
  const targetSym = PROXY_TO_SYMBOL[proxySym];
  if (!targetSym) return;
  // Respect market hours for Forex & Gold so weekend-closed markets hold Friday's real close
  if (!isMarketOpenForSymbol(targetSym, Date.now())) return;
  const spotAnchor = spotAnchors[targetSym];
  if (typeof spotAnchor !== 'number' || spotAnchor <= 0) return;
  let proxyAnchor = proxyAnchorForSpot[targetSym];
  if (typeof proxyAnchor !== 'number' || proxyAnchor <= 0) {
    proxyAnchorForSpot[targetSym] = proxyPx;
    proxyAnchor = proxyPx;
  }
  const relDelta = (proxyPx - proxyAnchor) / proxyAnchor;
  // Only apply clean micro-movements (<= 0.5%) so token/spot basis divergence never jumps price
  if (Math.abs(relDelta) > 0.005) {
    proxyAnchorForSpot[targetSym] = proxyPx;
    return;
  }
  applyPrice(targetSym, spotAnchor * (1 + relDelta), 'PROXY_WS');
}

function connectBinanceWs(): void {
  if (!started) return;
  try {
    if (binanceWs) {
      binanceWs.onclose = null;
      binanceWs.close();
      binanceWs = null;
    }
    const url = CRYPTO_WS_ENDPOINTS[wsEndpointIdx % CRYPTO_WS_ENDPOINTS.length];
    const ws = new WebSocket(url);
    binanceWs = ws;

    ws.onopen = () => {
      binanceConnected = true;
      emitThrottled();
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as {
          stream?: string;
          data?: {
            e?: string;
            s?: string;
            c?: string;
            p?: string;
            q?: string;
            m?: boolean;
            T?: number;
            k?: { s?: string; c?: string };
          };
        };
        const d = msg?.data;
        if (!d) return;

        // Real-time @aggTrade frames for zero-latency price + live Whale Buyer/Seller orderflow
        if (d.e === 'aggTrade' && d.s && d.p && d.q) {
          const symRaw = d.s.toUpperCase();
          const px = Number.parseFloat(d.p);
          const qty = Number.parseFloat(d.q);
          if (
            Number.isFinite(px) &&
            px > 0 &&
            (symRaw === 'BTCUSDT' || symRaw === 'ETHUSDT' || symRaw === 'SOLUSDT')
          ) {
            applyPrice(symRaw as SmcSymbol, px, 'WS');
            recordAggTrade(symRaw as SmcSymbol, px, qty, Boolean(d.m), Number(d.T ?? Date.now()));
          }
          return;
        }

        const symRaw = (d.k?.s ?? d.s ?? '').toUpperCase();
        const pxStr = d.k?.c ?? d.c;
        if (!symRaw || !pxStr) return;
        const px = Number.parseFloat(pxStr);
        if (!Number.isFinite(px) || px <= 0) return;

        if (
          symRaw === 'BTCUSDT' ||
          symRaw === 'ETHUSDT' ||
          symRaw === 'SOLUSDT' ||
          symRaw === 'BNBUSDT' ||
          symRaw === 'XRPUSDT'
        ) {
          applyPrice(symRaw as SmcSymbol, px, 'WS');
        } else if (symRaw in PROXY_TO_SYMBOL) {
          handleProxyTick(symRaw, px);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // let onclose rotate endpoint and reconnect cleanly
    };

    ws.onclose = () => {
      binanceConnected = false;
      wsEndpointIdx = (wsEndpointIdx + 1) % CRYPTO_WS_ENDPOINTS.length;
      if (started && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connectBinanceWs();
        }, 2500);
      }
    };
  } catch {
    binanceConnected = false;
    wsEndpointIdx = (wsEndpointIdx + 1) % CRYPTO_WS_ENDPOINTS.length;
    if (started && reconnectTimer === null) {
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectBinanceWs();
      }, 4000);
    }
  }
}

async function fetchJsonGuarded<T>(url: string, timeoutMs = 1900): Promise<T | null> {
  const now = Date.now();
  if ((endpointBackoffUntil[url] ?? 0) > now) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      endpointBackoffUntil[url] = now + 20_000;
      return null;
    }
    delete endpointBackoffUntil[url];
    return (await res.json()) as T;
  } catch {
    // Temporarily back off unreachable/CORS-blocked endpoint so we never spam errors
    endpointBackoffUntil[url] = now + 20_000;
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Exact ICE US Dollar Index basket calculation from live open.er-api.com USD base rates */
function computeIceDxyFromUsdRates(rates: Record<string, number>): number | null {
  const eurPerUsd = rates.EUR;
  const jpyPerUsd = rates.JPY;
  const gbpPerUsd = rates.GBP;
  const cadPerUsd = rates.CAD;
  const sekPerUsd = rates.SEK;
  const chfPerUsd = rates.CHF;
  if (
    !eurPerUsd ||
    !jpyPerUsd ||
    !gbpPerUsd ||
    !cadPerUsd ||
    !sekPerUsd ||
    !chfPerUsd
  ) {
    return null;
  }
  const eurUsd = 1 / eurPerUsd;
  const gbpUsd = 1 / gbpPerUsd;
  const dxy =
    50.14348112 *
    Math.pow(eurUsd, -0.576) *
    Math.pow(jpyPerUsd, 0.136) *
    Math.pow(gbpUsd, -0.119) *
    Math.pow(cadPerUsd, 0.091) *
    Math.pow(sekPerUsd, 0.042) *
    Math.pow(chfPerUsd, 0.036);
  return Number.isFinite(dxy) && dxy > 60 && dxy < 140 ? dxy : null;
}

async function pollLivePublicSpotEndpoints(): Promise<void> {
  const now = Date.now();
  const [gpRes, xauRes, xagRes, fxUsdRes] = await Promise.all([
    fetchJsonGuarded<{ items?: Array<{ xauPrice?: number; xagPrice?: number }> }>(
      'https://data-asg.goldprice.org/dbXRates/USD'
    ),
    fetchJsonGuarded<{ price?: number }>('https://api.gold-api.com/price/XAU'),
    fetchJsonGuarded<{ price?: number }>('https://api.gold-api.com/price/XAG'),
    fetchJsonGuarded<{ rates?: Record<string, number> }>(
      'https://open.er-api.com/v6/latest/USD'
    ),
  ]);

  // Gold & Silver live spot (only update when market is open or initial verified close is missing)
  const gpItem = gpRes?.items?.[0];
  const xauFromGp =
    typeof gpItem?.xauPrice === 'number' && gpItem.xauPrice > 500 ? gpItem.xauPrice : null;
  const xagFromGp =
    typeof gpItem?.xagPrice === 'number' && gpItem.xagPrice > 5 ? gpItem.xagPrice : null;
  const xauLive =
    xauFromGp ?? (typeof xauRes?.price === 'number' && xauRes.price > 500 ? xauRes.price : null);
  const xagLive =
    xagFromGp ?? (typeof xagRes?.price === 'number' && xagRes.price > 5 ? xagRes.price : null);

  if (xauLive !== null && (isMarketOpenForSymbol('XAUUSD', now) || prices.XAUUSD === undefined)) {
    applyPrice('XAUUSD', xauLive, 'SPOT_POLL');
  }
  if (xagLive !== null && (isMarketOpenForSymbol('XAGUSD', now) || prices.XAGUSD === undefined)) {
    applyPrice('XAGUSD', xagLive, 'SPOT_POLL');
  }

  // Forex & ICE DXY live rates
  const rates = fxUsdRes?.rates;
  if (rates) {
    const eurPerUsd = rates.EUR;
    const gbpPerUsd = rates.GBP;
    if (
      typeof eurPerUsd === 'number' &&
      eurPerUsd > 0.3 &&
      (isMarketOpenForSymbol('EURUSD', now) || prices.EURUSD === undefined)
    ) {
      applyPrice('EURUSD', 1 / eurPerUsd, 'SPOT_POLL');
    }
    if (
      typeof gbpPerUsd === 'number' &&
      gbpPerUsd > 0.3 &&
      (isMarketOpenForSymbol('GBPUSD', now) || prices.GBPUSD === undefined)
    ) {
      applyPrice('GBPUSD', 1 / gbpPerUsd, 'SPOT_POLL');
    }
    const derivedDxy = computeIceDxyFromUsdRates(rates);
    if (derivedDxy !== null) {
      applyDxy(derivedDxy, undefined, false);
    }
  }
}

async function pollLiveQuotes(): Promise<void> {
  if (!started) return;
  const now = Date.now();

  // Run server proxy quotes AND direct zero-key public spot APIs in parallel every 2 seconds.
  // Never wipes or jumps a price: holds last verified real tick if any source delays.
  const [serverQuotes] = await Promise.all([
    fetchJsonGuarded<{
      quotes?: Record<string, { price?: number; changePct24h?: number }>;
    }>(apiUrl('/api/markets/quotes'), 3200),
    pollLivePublicSpotEndpoints(),
  ]);

  const q = serverQuotes?.quotes;
  if (!q) return;

  for (const [sym, entry] of Object.entries(q)) {
    const px = entry?.price;
    if (typeof px !== 'number' || !Number.isFinite(px) || px <= 0) continue;
    if (sym === 'DXY') {
      applyDxy(px, entry?.changePct24h, true);
      continue;
    }
    const smcSym = sym as SmcSymbol;
    // Prefer direct live spot feed for Gold/Silver/EUR/GBP when it just updated in the last 5s
    const directSpotFresh =
      (smcSym === 'XAUUSD' ||
        smcSym === 'XAGUSD' ||
        smcSym === 'EURUSD' ||
        smcSym === 'GBPUSD') &&
      now - (lastSpotAnchorAt[smcSym] ?? 0) < 5000 &&
      typeof prices[smcSym] === 'number';
    if (directSpotFresh && now - (lastWsTickAt[smcSym] ?? 0) >= 4000) {
      continue;
    }
    applyPrice(smcSym, px, 'SERVER_POLL');
  }
}

export function startGlobalLivePriceEngine(): () => void {
  refCount += 1;
  if (!started) {
    started = true;
    connectBinanceWs();
    void pollLiveQuotes();
    pollTimer = window.setInterval(() => void pollLiveQuotes(), 2_000);
  }

  return () => {
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && started) {
      started = false;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (notifyTimer !== null) {
        window.clearTimeout(notifyTimer);
        notifyTimer = null;
      }
      if (binanceWs) {
        binanceWs.onclose = null;
        binanceWs.close();
        binanceWs = null;
      }
      binanceConnected = false;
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
