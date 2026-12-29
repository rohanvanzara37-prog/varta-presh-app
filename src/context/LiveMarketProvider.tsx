import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SmcSymbol, SmcTimeframe } from '../components/ProSmcTerminal';
import type { QuantCandle } from '../utils/apexQuantEngine';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import { aggregateCandles } from '../utils/fullAnalysisEngine';
import type { OrderbookWallsSnapshot, WhaleFlowSnapshot } from '../utils/globalLivePriceStore';
import { publishSymbolTickDirect } from '../utils/liveTickBus';
import { isMarketOpenForSymbol } from '../utils/marketHours';

export interface LiveTickEntry {
  price: number;
  prevPrice: number;
  realVolume: number;
  tickDelta: number;
  qty: number;
  hasRealVolume: boolean;
  side: 'BUY' | 'SELL';
  source: 'BINANCE' | 'BYBIT';
  ts: number;
}

export interface UnifiedCandlePack {
  c1m: QuantCandle[];
  c5m: QuantCandle[];
  c15m: QuantCandle[];
  c30m: QuantCandle[];
  c1h: QuantCandle[];
  c4h: QuantCandle[];
}

const EMPTY_PACK: UnifiedCandlePack = {
  c1m: [],
  c5m: [],
  c15m: [],
  c30m: [],
  c1h: [],
  c4h: [],
};

// 100% CORS-free browser-direct institutional WebSockets (zero gold-api, zero Deriv, zero hardcoded prices)
const BINANCE_WS_URL =
  'wss://stream.binance.com:9443/ws/btcusdt@aggTrade/ethusdt@aggTrade/solusdt@aggTrade/paxgusdt@aggTrade/eurusdt@aggTrade/gbpusdt@aggTrade';
const BYBIT_LINEAR_WS_URL = 'wss://stream.bybit.com/v5/public/linear';

const BYBIT_SUB_ARGS = [
  'publicTrade.BTCUSDT',
  'publicTrade.ETHUSDT',
  'publicTrade.SOLUSDT',
  'tickers.XAUUSDT',
  'tickers.XAGUSDT',
  'tickers.USOILUSDT',
  'publicTrade.XAUUSDT',
  'publicTrade.XAGUSDT',
  'publicTrade.USOILUSDT',
];

const BINANCE_STREAM_TO_SYMBOL: Record<string, SmcSymbol> = {
  BTCUSDT: 'BTCUSDT',
  ETHUSDT: 'ETHUSDT',
  SOLUSDT: 'SOLUSDT',
  PAXGUSDT: 'XAUUSD', // Live 1:1 physical gold spot fallback when Bybit XAUUSDT isn't ticking
  EURUSDT: 'EURUSD',
  GBPUSDT: 'GBPUSD',
};

const BYBIT_SYM_TO_APP: Record<string, SmcSymbol> = {
  BTCUSDT: 'BTCUSDT',
  ETHUSDT: 'ETHUSDT',
  SOLUSDT: 'SOLUSDT',
  XAUUSDT: 'XAUUSD',
  XAGUSDT: 'XAGUSD',
  USOILUSDT: 'USOIL',
};

const BINANCE_REST_SYMBOL: Partial<Record<SmcSymbol, string>> = {
  BTCUSDT: 'BTCUSDT',
  ETHUSDT: 'ETHUSDT',
  SOLUSDT: 'SOLUSDT',
  XAUUSD: 'PAXGUSDT',
  EURUSD: 'EURUSDT',
  GBPUSD: 'GBPUSDT',
};

const BYBIT_REST_SYMBOL: Partial<Record<SmcSymbol, string>> = {
  BTCUSDT: 'BTCUSDT',
  ETHUSDT: 'ETHUSDT',
  SOLUSDT: 'SOLUSDT',
  XAUUSD: 'XAUUSDT',
  XAGUSD: 'XAGUSDT',
  USOIL: 'USOILUSDT',
};

const BYBIT_IV_MAP: Record<'1m' | '5m' | '15m' | '1h' | '4h', string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
};

const RECONNECT_MS = 300;
const MAX_TICK_BUFFER = 100;
const EMPTY_TICKS: LiveTickEntry[] = [];

export interface MarketDataContextValue {
  activeSymbol: SmcSymbol;
  activeChartTimeframe: SmcTimeframe;
  setActiveSymbol: (sym: SmcSymbol) => void;
  livePrices: Partial<Record<SmcSymbol, number>>;
  getLivePrice: (sym: SmcSymbol) => number;
  candlesBySymbol: Partial<Record<SmcSymbol, UnifiedCandlePack>>;
  activeCandles: UnifiedCandlePack;
  liveTicks: LiveTickEntry[];
  lastTickFlash: 'UP' | 'DOWN' | 'FLAT';
  whaleFlow: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  orderbookWalls: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>>;
  dxyPrice: number | null;
  dxyChangePct: number;
  isWeekendClosed: (sym: SmcSymbol) => boolean;
  isLoadingCandles: boolean;
  updatedAt: number;
}

const LiveMarketContext = createContext<MarketDataContextValue | null>(null);

function isCryptoSymbol(sym: SmcSymbol): boolean {
  return sym === 'BTCUSDT' || sym === 'ETHUSDT' || sym === 'SOLUSDT';
}

function mutateBarWithRealTick(
  bars: QuantCandle[],
  bucketSec: number,
  price: number,
  realVolume: number,
  tsSec: number
): QuantCandle[] {
  if (!bars.length || !Number.isFinite(price) || price <= 0) return bars;
  const bucketTime = Math.floor(tsSec / bucketSec) * bucketSec;
  const last = bars[bars.length - 1];
  if (bucketTime > last.time) {
    const next = bars.slice(-219);
    next.push({
      time: bucketTime,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: realVolume > 0 ? realVolume : 0,
    });
    return next;
  }
  if (last.close === price && last.high >= price && last.low <= price && realVolume <= 0) {
    return bars;
  }
  const next = bars.slice();
  next[next.length - 1] = {
    ...last,
    close: price,
    high: Math.max(last.high, price),
    low: Math.min(last.low, price),
    volume: (last.volume ?? 0) + (realVolume > 0 ? realVolume : 0),
  };
  return next;
}

function buildWhaleFlowFromRealTicks(
  sym: SmcSymbol,
  ticks: LiveTickEntry[],
  fallback?: WhaleFlowSnapshot
): WhaleFlowSnapshot {
  let buyWeight = 0;
  let sellWeight = 0;
  let largeBuyCount = 0;
  let largeSellCount = 0;
  let largeBuyVol = 0;
  let largeSellVol = 0;
  let cvdDeltaUsd = 0;
  let lastWhaleSide: 'BUY' | 'SELL' | 'NONE' = 'NONE';
  let lastWhaleUsd = 0;
  let lastWhaleAt = 0;

  for (const t of ticks) {
    const w = t.hasRealVolume ? t.realVolume : 1;
    const notional = t.hasRealVolume ? t.price * t.realVolume : 0;
    const isLarge = notional >= 25_000;
    if (t.side === 'BUY') {
      buyWeight += w;
      cvdDeltaUsd += notional;
      if (isLarge) {
        largeBuyCount += 1;
        largeBuyVol += t.realVolume;
        lastWhaleSide = 'BUY';
        lastWhaleUsd = notional;
        lastWhaleAt = t.ts;
      }
    } else {
      sellWeight += w;
      cvdDeltaUsd -= notional;
      if (isLarge) {
        largeSellCount += 1;
        largeSellVol += t.realVolume;
        lastWhaleSide = 'SELL';
        lastWhaleUsd = notional;
        lastWhaleAt = t.ts;
      }
    }
  }

  const total = buyWeight + sellWeight;
  const buyersPct = total > 0 ? Math.round((buyWeight / total) * 100) : 50;
  const sellersPct = 100 - buyersPct;
  const lTotal = largeBuyVol + largeSellVol;
  const largeBuyersPct = lTotal > 0 ? Math.round((largeBuyVol / lTotal) * 100) : buyersPct;

  return {
    symbol: sym,
    largeBuyerCount: largeBuyCount,
    largeSellerCount: largeSellCount,
    largeBuyVol,
    largeSellVol,
    totalBuyVol: buyWeight,
    totalSellVol: sellWeight,
    buyersPct,
    sellersPct,
    largeBuyersPct,
    largeSellersPct: 100 - largeBuyersPct,
    lastWhaleSide,
    lastWhaleUsd,
    lastWhaleAt,
    tradeCount: ticks.length,
    isRealOrderflow: ticks.length > 0,
    cvdDeltaUsd,
    cvdTrend: buyersPct >= 54 ? 'RISING' : sellersPct >= 54 ? 'FALLING' : 'FLAT',
    cvdSeries: fallback?.cvdSeries ?? [],
    recentWhales: fallback?.recentWhales ?? [],
    updatedAt: Date.now(),
  };
}

async function fetchBinanceRestKlines(
  pair: string,
  interval: '1m' | '5m' | '15m' | '1h' | '4h',
  limit: number
): Promise<QuantCandle[]> {
  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${interval}&limit=${Math.min(500, limit)}`
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as unknown[];
    if (!Array.isArray(rows)) return [];
    const out: QuantCandle[] = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 6) continue;
      const time = Math.floor(Number(r[0]) / 1000);
      const open = Number(r[1]);
      const high = Number(r[2]);
      const low = Number(r[3]);
      const close = Number(r[4]);
      const volume = Number(r[5]);
      if (!Number.isFinite(time) || !Number.isFinite(close) || close <= 0) continue;
      out.push({
        time,
        open,
        high: Math.max(high, open, close),
        low: Math.min(low, open, close),
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchBybitLinearRestKlines(
  pair: string,
  interval: '1m' | '5m' | '15m' | '1h' | '4h',
  limit: number
): Promise<QuantCandle[]> {
  try {
    const iv = BYBIT_IV_MAP[interval];
    const res = await fetch(
      `https://api.bybit.com/v5/market/kline?category=linear&symbol=${pair}&interval=${iv}&limit=${Math.min(200, limit)}`
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      retCode?: number;
      result?: { list?: Array<[string, string, string, string, string, string]> };
    };
    const rows = json.retCode === 0 ? json.result?.list : undefined;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    // Bybit returns newest-first -> reverse to ascending time order
    const out: QuantCandle[] = [];
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const r = rows[i];
      if (!Array.isArray(r) || r.length < 6) continue;
      const time = Math.floor(Number(r[0]) / 1000);
      const open = Number(r[1]);
      const high = Number(r[2]);
      const low = Number(r[3]);
      const close = Number(r[4]);
      const volume = Number(r[5]);
      if (!Number.isFinite(time) || !Number.isFinite(close) || close <= 0) continue;
      out.push({
        time,
        open,
        high: Math.max(high, open, close),
        low: Math.min(low, open, close),
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchInitialRealKlines(
  sym: SmcSymbol,
  interval: '1m' | '5m' | '15m' | '1h' | '4h',
  limit: number
): Promise<QuantCandle[]> {
  // 1. Prefer Bybit V5 Linear REST for XAU/XAG/USOIL and crypto perps
  const bybitPair = BYBIT_REST_SYMBOL[sym];
  if (bybitPair && (sym === 'XAUUSD' || sym === 'XAGUSD' || sym === 'USOIL')) {
    const bybitBars = await fetchBybitLinearRestKlines(bybitPair, interval, limit);
    if (bybitBars.length > 0) return bybitBars;
  }
  // 2. Direct CORS-free Binance public REST klines (BTC, ETH, SOL, PAXG->XAU, EURUSDT->EURUSD, GBPUSDT->GBPUSD)
  const binancePair = BINANCE_REST_SYMBOL[sym];
  if (binancePair) {
    const binanceBars = await fetchBinanceRestKlines(binancePair, interval, limit);
    if (binanceBars.length > 0) return binanceBars;
  }
  // 3. Bybit fallback for crypto
  if (bybitPair) {
    return fetchBybitLinearRestKlines(bybitPair, interval, limit);
  }
  return [];
}

export interface LiveMarketProviderProps {
  activeSymbol: SmcSymbol;
  onSelectSymbol: (sym: SmcSymbol) => void;
  livePrices: Partial<Record<SmcSymbol, number>>;
  whaleFlow: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  orderbookWalls: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>>;
  dxyPrice: number | null;
  dxyChangePct: number;
  children: React.ReactNode;
}

export const LiveMarketProvider: React.FC<LiveMarketProviderProps> = ({
  activeSymbol,
  onSelectSymbol,
  livePrices: propPrices,
  whaleFlow: propWhaleFlow,
  orderbookWalls,
  dxyPrice,
  dxyChangePct,
  children,
}) => {
  const [wsPrices, setWsPrices] = useState<Partial<Record<SmcSymbol, number>>>({});
  const [candlesBySymbol, setCandlesBySymbol] = useState<Partial<Record<SmcSymbol, UnifiedCandlePack>>>({});
  const [activeChartTimeframe, setActiveChartTimeframe] = useState<SmcTimeframe>('5m');
  const [isLoadingCandles, setIsLoadingCandles] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number>(() => Date.now());
  const [tickVersion, setTickVersion] = useState<number>(0);
  const [lastTickFlash, setLastTickFlash] = useState<'UP' | 'DOWN' | 'FLAT'>('FLAT');

  const tickBufferRef = useRef<Partial<Record<SmcSymbol, LiveTickEntry[]>>>({});
  const livePricesRef = useRef<Partial<Record<SmcSymbol, number>>>({});
  const prevPriceRef = useRef<Partial<Record<SmcSymbol, number>>>({});
  const bybitActiveGoldAtRef = useRef<number>(0);
  const candlesRef = useRef<Partial<Record<SmcSymbol, UnifiedCandlePack>>>({});
  const activeSymbolRef = useRef<SmcSymbol>(activeSymbol);
  activeSymbolRef.current = activeSymbol;
  const inflightRef = useRef<Partial<Record<SmcSymbol, boolean>>>({});
  const rafPendingRef = useRef<number | null>(null);
  const dirtyPricesRef = useRef(false);
  const dirtyActiveCandlesRef = useRef(false);

  const flushTickFrame = useCallback(() => {
    rafPendingRef.current = null;
    if (dirtyPricesRef.current) {
      dirtyPricesRef.current = false;
      setWsPrices({ ...livePricesRef.current });
    }
    if (dirtyActiveCandlesRef.current) {
      dirtyActiveCandlesRef.current = false;
      const sym = activeSymbolRef.current;
      const pack = candlesRef.current[sym];
      if (pack) {
        setCandlesBySymbol((prev) => ({ ...prev, [sym]: pack }));
      }
    }
    setTickVersion((v) => v + 1);
    setUpdatedAt(Date.now());
  }, []);

  const scheduleFlush = useCallback(() => {
    if (rafPendingRef.current !== null) return;
    rafPendingRef.current = window.requestAnimationFrame(flushTickFrame);
  }, [flushTickFrame]);

  const ingestRealTick = useCallback(
    (
      sym: SmcSymbol,
      rawPrice: number,
      realVolume: number,
      hasRealVolume: boolean,
      sideHint: 'BUY' | 'SELL' | null,
      source: 'BINANCE' | 'BYBIT',
      tsMs: number
    ) => {
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) return;
      const spec = DEMO_SYMBOL_SPECS[sym];
      const prec = spec?.precision ?? 2;
      const price = Number(rawPrice.toFixed(prec));
      const prevPrice = prevPriceRef.current[sym] ?? livePricesRef.current[sym] ?? price;
      const tickDelta = Math.abs(price - prevPrice);
      const side: 'BUY' | 'SELL' = sideHint ?? (price >= prevPrice ? 'BUY' : 'SELL');
      const isBull = side === 'BUY';

      prevPriceRef.current[sym] = price;
      livePricesRef.current[sym] = price;

      const safeVol = hasRealVolume && Number.isFinite(realVolume) && realVolume > 0 ? realVolume : 0;
      const buf = tickBufferRef.current[sym] ?? [];
      buf.push({
        price,
        prevPrice,
        realVolume: safeVol,
        tickDelta,
        qty: hasRealVolume ? safeVol : 1,
        hasRealVolume,
        side,
        source,
        ts: tsMs > 0 ? tsMs : Date.now(),
      });
      if (buf.length > MAX_TICK_BUFFER) {
        buf.splice(0, buf.length - MAX_TICK_BUFFER);
      }
      tickBufferRef.current[sym] = buf;

      publishSymbolTickDirect(sym, price, isBull);

      const curPack = candlesRef.current[sym];
      const tsSec = Math.floor((tsMs > 0 ? tsMs : Date.now()) / 1000);
      if (curPack) {
        candlesRef.current[sym] = {
          c1m: mutateBarWithRealTick(curPack.c1m, 60, price, safeVol, tsSec),
          c5m: mutateBarWithRealTick(curPack.c5m, 300, price, safeVol, tsSec),
          c15m: mutateBarWithRealTick(curPack.c15m, 900, price, safeVol, tsSec),
          c30m: mutateBarWithRealTick(curPack.c30m, 1800, price, safeVol, tsSec),
          c1h: mutateBarWithRealTick(curPack.c1h, 3600, price, safeVol, tsSec),
          c4h: mutateBarWithRealTick(curPack.c4h, 14400, price, safeVol, tsSec),
        };
        if (sym === activeSymbolRef.current) {
          dirtyActiveCandlesRef.current = true;
        }
      }

      if (sym === activeSymbolRef.current) {
        setLastTickFlash(price > prevPrice ? 'UP' : price < prevPrice ? 'DOWN' : isBull ? 'UP' : 'DOWN');
      }

      dirtyPricesRef.current = true;
      scheduleFlush();
    },
    [scheduleFlush]
  );

  // WEBSOCKET #1: Direct CORS-free Binance public `@aggTrade` (BTC, ETH, SOL, PAXG->XAU, EURUSDT->EURUSD, GBPUSDT->GBPUSD)
  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connectBinance = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(BINANCE_WS_URL);
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as {
              s?: string;
              p?: string;
              q?: string;
              m?: boolean;
              T?: number;
            };
            const key = msg.s?.toUpperCase();
            if (!key) return;
            const sym = BINANCE_STREAM_TO_SYMBOL[key];
            if (!sym) return;
            // If Bybit XAUUSDT linear stream is actively ticking within last 5s, let Bybit drive XAUUSD
            if (sym === 'XAUUSD' && Date.now() - bybitActiveGoldAtRef.current < 5_000) return;
            const price = Number(msg.p);
            const qty = Number(msg.q ?? 0);
            const side: 'BUY' | 'SELL' = msg.m ? 'SELL' : 'BUY';
            const ts = Number(msg.T ?? Date.now());
            ingestRealTick(sym, price, qty, qty > 0, side, 'BINANCE', ts);
          } catch {
            // ignore malformed packet
          }
        };
        ws.onclose = () => {
          if (!disposed) reconnectTimer = window.setTimeout(connectBinance, RECONNECT_MS);
        };
        ws.onerror = () => {
          try {
            ws?.close();
          } catch {
            // ignore
          }
        };
      } catch {
        if (!disposed) reconnectTimer = window.setTimeout(connectBinance, RECONNECT_MS);
      }
    };

    connectBinance();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [ingestRealTick]);

  // WEBSOCKET #2: Direct CORS-free Bybit V5 Public Linear (`tickers.*` + `publicTrade.*` for BTC, ETH, SOL, XAU, XAG, USOIL)
  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connectBybit = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(BYBIT_LINEAR_WS_URL);
        ws.onopen = () => {
          try {
            ws?.send(JSON.stringify({ op: 'subscribe', args: BYBIT_SUB_ARGS }));
          } catch {
            // ignore
          }
        };
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as {
              topic?: string;
              data?:
                | Array<{ s?: string; p?: string; v?: string; S?: string; T?: number }>
                | { symbol?: string; lastPrice?: string; markPrice?: string };
              ts?: number;
            };
            const topic = msg.topic ?? '';

            if (topic.startsWith('publicTrade.') && Array.isArray(msg.data)) {
              for (const row of msg.data) {
                const key = row.s?.toUpperCase();
                if (!key) continue;
                const sym = BYBIT_SYM_TO_APP[key];
                if (!sym) continue;
                if (sym === 'XAUUSD') bybitActiveGoldAtRef.current = Date.now();
                const p = Number(row.p);
                const v = Number(row.v ?? 0);
                const side: 'BUY' | 'SELL' = row.S === 'Sell' ? 'SELL' : 'BUY';
                const ts = Number(row.T ?? msg.ts ?? Date.now());
                ingestRealTick(sym, p, v, v > 0, side, 'BYBIT', ts);
              }
            } else if (topic.startsWith('tickers.') && msg.data && !Array.isArray(msg.data)) {
              const key = (msg.data.symbol ?? topic.replace('tickers.', '')).toUpperCase();
              const sym = BYBIT_SYM_TO_APP[key];
              if (!sym) return;
              const rawPx = Number(msg.data.lastPrice ?? msg.data.markPrice);
              if (!Number.isFinite(rawPx) || rawPx <= 0) return;
              if (sym === 'XAUUSD') bybitActiveGoldAtRef.current = Date.now();
              ingestRealTick(sym, rawPx, 0, false, null, 'BYBIT', Number(msg.ts ?? Date.now()));
            }
          } catch {
            // ignore malformed packet
          }
        };
        ws.onclose = () => {
          if (!disposed) reconnectTimer = window.setTimeout(connectBybit, RECONNECT_MS);
        };
        ws.onerror = () => {
          try {
            ws?.close();
          } catch {
            // ignore
          }
        };
      } catch {
        if (!disposed) reconnectTimer = window.setTimeout(connectBybit, RECONNECT_MS);
      }
    };

    connectBybit();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [ingestRealTick]);

  useEffect(() => {
    return () => {
      if (rafPendingRef.current !== null) {
        window.cancelAnimationFrame(rafPendingRef.current);
        rafPendingRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onTfChange = (evt: Event) => {
      const detail = (evt as CustomEvent<{ symbol?: SmcSymbol; timeframe?: SmcTimeframe }>).detail;
      if (detail?.timeframe) setActiveChartTimeframe(detail.timeframe);
    };
    window.addEventListener('tredaura-active-tf-change', onTfChange);
    return () => window.removeEventListener('tredaura-active-tf-change', onTfChange);
  }, []);

  // Load initial real historical candles directly from Binance/Bybit public REST (zero hardcoded prices!)
  const loadSymbolPackOnce = useCallback(async (sym: SmcSymbol) => {
    if (inflightRef.current[sym] || candlesRef.current[sym]?.c5m?.length) return;
    inflightRef.current[sym] = true;
    setIsLoadingCandles(true);
    try {
      const [r1m, r5m, r15m, r1h, r4h] = await Promise.all([
        fetchInitialRealKlines(sym, '1m', 80),
        fetchInitialRealKlines(sym, '5m', 180),
        fetchInitialRealKlines(sym, '15m', 220),
        fetchInitialRealKlines(sym, '1h', 120),
        fetchInitialRealKlines(sym, '4h', 80),
      ]);
      const base5m = r5m.length > 0 ? r5m : r1m.length >= 10 ? aggregateCandles(r1m, 300) : [];
      const base15m = r15m.length > 0 ? r15m : base5m.length >= 6 ? aggregateCandles(base5m, 900) : [];
      const base30m = base15m.length >= 4 ? aggregateCandles(base15m, 1800) : [];
      const base1h = r1h.length >= 12 ? r1h : base15m.length >= 8 ? aggregateCandles(base15m, 3600) : r1h;
      const base4h =
        r4h.length >= 8
          ? r4h
          : base1h.length >= 8
            ? aggregateCandles(base1h, 14400)
            : base15m.length >= 32
              ? aggregateCandles(base15m, 14400)
              : r4h;

      if (base5m.length > 0 || base15m.length > 0 || base1h.length > 0) {
        const pack: UnifiedCandlePack = {
          c1m: r1m,
          c5m: base5m,
          c15m: base15m,
          c30m: base30m,
          c1h: base1h,
          c4h: base4h,
        };
        candlesRef.current[sym] = pack;
        // Seed live price immediately from the TRUE last real exchange candle close if WS hasn't ticked yet
        const lastClose = base5m[base5m.length - 1]?.close ?? base15m[base15m.length - 1]?.close ?? 0;
        if (lastClose > 0 && !livePricesRef.current[sym]) {
          const prec = DEMO_SYMBOL_SPECS[sym]?.precision ?? 2;
          const clean = Number(lastClose.toFixed(prec));
          livePricesRef.current[sym] = clean;
          prevPriceRef.current[sym] = clean;
          setWsPrices({ ...livePricesRef.current });
          publishSymbolTickDirect(sym, clean, true);
        }
        setCandlesBySymbol((prev) => ({ ...prev, [sym]: pack }));
        setUpdatedAt(Date.now());
      }
    } finally {
      inflightRef.current[sym] = false;
      setIsLoadingCandles(false);
    }
  }, []);

  useEffect(() => {
    void loadSymbolPackOnce(activeSymbol);
  }, [activeSymbol, loadSymbolPackOnce]);

  // Prefer live WS price over any stale prop price
  const mergedPrices = useMemo<Partial<Record<SmcSymbol, number>>>(
    () => ({ ...propPrices, ...wsPrices }),
    [propPrices, wsPrices]
  );

  const isWeekendClosedFn = useCallback((sym: SmcSymbol): boolean => {
    if (isCryptoSymbol(sym) || sym === 'XAUUSD' || sym === 'EURUSD' || sym === 'GBPUSD') return false;
    return !isMarketOpenForSymbol(sym);
  }, []);

  const getLivePrice = useCallback(
    (sym: SmcSymbol): number => {
      const p = wsPrices[sym];
      if (typeof p === 'number' && Number.isFinite(p) && p > 0) return p;
      const pack = candlesBySymbol[sym];
      if (pack?.c5m.length) return pack.c5m[pack.c5m.length - 1].close;
      if (pack?.c15m.length) return pack.c15m[pack.c15m.length - 1].close;
      if (pack?.c1h.length) return pack.c1h[pack.c1h.length - 1].close;
      const fallbackProp = propPrices[sym];
      return typeof fallbackProp === 'number' && Number.isFinite(fallbackProp) && fallbackProp > 0 ? fallbackProp : 0;
    },
    [wsPrices, propPrices, candlesBySymbol]
  );

  const activeCandles = useMemo<UnifiedCandlePack>(
    () => candlesBySymbol[activeSymbol] ?? EMPTY_PACK,
    [candlesBySymbol, activeSymbol]
  );

  const liveTicks = useMemo<LiveTickEntry[]>(() => {
    const buf = tickBufferRef.current[activeSymbol];
    return buf ? buf.slice() : EMPTY_TICKS;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol, tickVersion]);

  const mergedWhaleFlow = useMemo<Partial<Record<SmcSymbol, WhaleFlowSnapshot>>>(() => {
    const out: Partial<Record<SmcSymbol, WhaleFlowSnapshot>> = { ...propWhaleFlow };
    const buf = tickBufferRef.current[activeSymbol];
    if (buf && buf.length > 0) {
      out[activeSymbol] = buildWhaleFlowFromRealTicks(activeSymbol, buf, propWhaleFlow[activeSymbol]);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propWhaleFlow, activeSymbol, tickVersion]);

  const value = useMemo<MarketDataContextValue>(
    () => ({
      activeSymbol,
      activeChartTimeframe,
      setActiveSymbol: onSelectSymbol,
      livePrices: mergedPrices,
      getLivePrice,
      candlesBySymbol,
      activeCandles,
      liveTicks,
      lastTickFlash,
      whaleFlow: mergedWhaleFlow,
      orderbookWalls,
      dxyPrice,
      dxyChangePct,
      isWeekendClosed: isWeekendClosedFn,
      isLoadingCandles,
      updatedAt,
    }),
    [
      activeSymbol,
      activeChartTimeframe,
      onSelectSymbol,
      mergedPrices,
      getLivePrice,
      candlesBySymbol,
      activeCandles,
      liveTicks,
      lastTickFlash,
      mergedWhaleFlow,
      orderbookWalls,
      dxyPrice,
      dxyChangePct,
      isWeekendClosedFn,
      isLoadingCandles,
      updatedAt,
    ]
  );

  return <LiveMarketContext.Provider value={value}>{children}</LiveMarketContext.Provider>;
};

export function useMarketData(): MarketDataContextValue {
  const ctx = useContext(LiveMarketContext);
  if (!ctx) {
    throw new Error('useMarketData must be used inside <LiveMarketProvider>');
  }
  return ctx;
}

export const MarketDataProvider = LiveMarketProvider;
