import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SmcSymbol, SmcTimeframe } from '../components/ProSmcTerminal';
import type { QuantCandle } from '../utils/apexQuantEngine';
import { apiUrl } from '../utils/apiConfig';
import { aggregateCandles } from '../utils/fullAnalysisEngine';
import {
  fetchBybitCandles,
  type OrderbookWallsSnapshot,
  type WhaleFlowSnapshot,
} from '../utils/globalLivePriceStore';
import { isMarketOpenForSymbol } from '../utils/marketHours';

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

export interface MarketDataContextValue {
  activeSymbol: SmcSymbol;
  activeChartTimeframe: SmcTimeframe;
  setActiveSymbol: (sym: SmcSymbol) => void;
  livePrices: Partial<Record<SmcSymbol, number>>;
  getLivePrice: (sym: SmcSymbol) => number;
  candlesBySymbol: Partial<Record<SmcSymbol, UnifiedCandlePack>>;
  activeCandles: UnifiedCandlePack;
  whaleFlow: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  orderbookWalls: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>>;
  dxyPrice: number | null;
  dxyChangePct: number;
  isWeekendClosed: (sym: SmcSymbol) => boolean;
  isLoadingCandles: boolean;
  updatedAt: number;
}

const MarketDataContext = createContext<MarketDataContextValue | null>(null);

function isCryptoSymbol(sym: SmcSymbol): boolean {
  return sym === 'BTCUSDT' || sym === 'ETHUSDT' || sym === 'SOLUSDT';
}

function normalizeCandles(raw: unknown): QuantCandle[] {
  if (!Array.isArray(raw)) return [];
  const out: QuantCandle[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const item = r as Record<string, unknown>;
    const time = Number(item.time);
    const open = Number(item.open);
    const high = Number(item.high);
    const low = Number(item.low);
    const close = Number(item.close);
    const volume = Number(item.volume ?? 0);
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      close <= 0
    ) {
      continue;
    }
    out.push({
      time: time > 1e12 ? Math.floor(time / 1000) : Math.floor(time),
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  out.sort((a, b) => a.time - b.time);
  // Deduplicate by timestamp keeping latest
  const dedup: QuantCandle[] = [];
  for (const c of out) {
    if (dedup.length > 0 && dedup[dedup.length - 1].time === c.time) {
      dedup[dedup.length - 1] = c;
    } else {
      dedup.push(c);
    }
  }
  return dedup;
}

function applyLivePriceToTail(bars: QuantCandle[], spot: number): QuantCandle[] {
  if (!bars.length || !Number.isFinite(spot) || spot <= 0) return bars;
  const last = bars[bars.length - 1];
  if (last.close === spot && last.high >= spot && last.low <= spot) return bars;
  const next = bars.slice();
  next[next.length - 1] = {
    ...last,
    close: spot,
    high: Math.max(last.high, spot),
    low: Math.min(last.low, spot),
  };
  return next;
}

async function fetchKlineInterval(
  sym: SmcSymbol,
  interval: '1m' | '5m' | '15m' | '1h' | '4h',
  limit: number
): Promise<QuantCandle[]> {
  if (isCryptoSymbol(sym)) {
    const bybit = await fetchBybitCandles(sym, interval, limit);
    if (bybit.length > 0) return normalizeCandles(bybit);
  }
  try {
    const res = await fetch(
      apiUrl(`/api/klines?symbol=${encodeURIComponent(sym)}&interval=${interval}&limit=${limit}`)
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { candles?: unknown[] };
    return normalizeCandles(data.candles);
  } catch {
    return [];
  }
}

export interface MarketDataProviderProps {
  activeSymbol: SmcSymbol;
  onSelectSymbol: (sym: SmcSymbol) => void;
  livePrices: Partial<Record<SmcSymbol, number>>;
  whaleFlow: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  orderbookWalls: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>>;
  dxyPrice: number | null;
  dxyChangePct: number;
  children: React.ReactNode;
}

export const MarketDataProvider: React.FC<MarketDataProviderProps> = ({
  activeSymbol,
  onSelectSymbol,
  livePrices,
  whaleFlow,
  orderbookWalls,
  dxyPrice,
  dxyChangePct,
  children,
}) => {
  const [candlesBySymbol, setCandlesBySymbol] = useState<Partial<Record<SmcSymbol, UnifiedCandlePack>>>({});
  const [activeChartTimeframe, setActiveChartTimeframe] = useState<SmcTimeframe>('5m');
  const [isLoadingCandles, setIsLoadingCandles] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number>(() => Date.now());
  const inflightRef = useRef<Partial<Record<SmcSymbol, boolean>>>({});

  // Sync active timeframe dispatched by ProSmcTerminal
  useEffect(() => {
    const onTfChange = (evt: Event) => {
      const detail = (evt as CustomEvent<{ symbol?: SmcSymbol; timeframe?: SmcTimeframe }>).detail;
      if (detail?.timeframe) setActiveChartTimeframe(detail.timeframe);
    };
    window.addEventListener('tredaura-active-tf-change', onTfChange);
    return () => window.removeEventListener('tredaura-active-tf-change', onTfChange);
  }, []);

  const loadSymbolPack = useCallback(async (sym: SmcSymbol, showLoader: boolean) => {
    if (inflightRef.current[sym]) return;
    inflightRef.current[sym] = true;
    if (showLoader) setIsLoadingCandles(true);
    try {
      const [r1m, r5m, r15m, r1h, r4h] = await Promise.all([
        fetchKlineInterval(sym, '1m', 80),
        fetchKlineInterval(sym, '5m', 180),
        fetchKlineInterval(sym, '15m', 220),
        fetchKlineInterval(sym, '1h', 120),
        fetchKlineInterval(sym, '4h', 80),
      ]);

      // Cleanly synthesize missing/short timeframes from real 15m/5m bars
      const base5m = r5m.length > 0 ? r5m : r1m.length >= 10 ? aggregateCandles(r1m, 300) : [];
      const base15m = r15m.length > 0 ? r15m : base5m.length >= 6 ? aggregateCandles(base5m, 900) : [];
      const base30m = base15m.length >= 4 ? aggregateCandles(base15m, 1800) : [];
      const base1h = r1h.length >= 12 ? r1h : base15m.length >= 8 ? aggregateCandles(base15m, 3600) : r1h;
      const base4h = r4h.length >= 8 ? r4h : base1h.length >= 8 ? aggregateCandles(base1h, 14400) : base15m.length >= 32 ? aggregateCandles(base15m, 14400) : r4h;

      if (base5m.length > 0 || base15m.length > 0 || base1h.length > 0) {
        setCandlesBySymbol((prev) => ({
          ...prev,
          [sym]: {
            c1m: r1m.length > 0 ? r1m : prev[sym]?.c1m ?? [],
            c5m: base5m.length > 0 ? base5m : prev[sym]?.c5m ?? [],
            c15m: base15m.length > 0 ? base15m : prev[sym]?.c15m ?? [],
            c30m: base30m.length > 0 ? base30m : prev[sym]?.c30m ?? [],
            c1h: base1h.length > 0 ? base1h : prev[sym]?.c1h ?? [],
            c4h: base4h.length > 0 ? base4h : prev[sym]?.c4h ?? [],
          },
        }));
        setUpdatedAt(Date.now());
      }
    } finally {
      inflightRef.current[sym] = false;
      if (showLoader) setIsLoadingCandles(false);
    }
  }, []);

  useEffect(() => {
    const hasExisting = Boolean(candlesBySymbol[activeSymbol]?.c5m?.length);
    void loadSymbolPack(activeSymbol, !hasExisting);
    const id = window.setInterval(() => {
      void loadSymbolPack(activeSymbol, false);
    }, 10_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol, loadSymbolPack]);

  const isWeekendClosedFn = useCallback((sym: SmcSymbol): boolean => {
    if (isCryptoSymbol(sym)) return false;
    return !isMarketOpenForSymbol(sym);
  }, []);

  const getLivePrice = useCallback(
    (sym: SmcSymbol): number => {
      const p = livePrices[sym];
      if (typeof p === 'number' && Number.isFinite(p) && p > 0) return p;
      const pack = candlesBySymbol[sym];
      if (pack?.c5m.length) return pack.c5m[pack.c5m.length - 1].close;
      if (pack?.c15m.length) return pack.c15m[pack.c15m.length - 1].close;
      if (pack?.c1h.length) return pack.c1h[pack.c1h.length - 1].close;
      return 0;
    },
    [livePrices, candlesBySymbol]
  );

  // Sync live tick into the forming bar of every timeframe so all 4 tabs match millisecond-for-millisecond
  const activeCandles = useMemo<UnifiedCandlePack>(() => {
    const raw = candlesBySymbol[activeSymbol];
    if (!raw) return EMPTY_PACK;
    const spot = getLivePrice(activeSymbol);
    if (!spot || !Number.isFinite(spot) || spot <= 0) return raw;
    return {
      c1m: applyLivePriceToTail(raw.c1m, spot),
      c5m: applyLivePriceToTail(raw.c5m, spot),
      c15m: applyLivePriceToTail(raw.c15m, spot),
      c30m: applyLivePriceToTail(raw.c30m, spot),
      c1h: applyLivePriceToTail(raw.c1h, spot),
      c4h: applyLivePriceToTail(raw.c4h, spot),
    };
  }, [candlesBySymbol, activeSymbol, getLivePrice]);

  const value = useMemo<MarketDataContextValue>(
    () => ({
      activeSymbol,
      activeChartTimeframe,
      setActiveSymbol: onSelectSymbol,
      livePrices,
      getLivePrice,
      candlesBySymbol,
      activeCandles,
      whaleFlow,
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
      livePrices,
      getLivePrice,
      candlesBySymbol,
      activeCandles,
      whaleFlow,
      orderbookWalls,
      dxyPrice,
      dxyChangePct,
      isWeekendClosedFn,
      isLoadingCandles,
      updatedAt,
    ]
  );

  return <MarketDataContext.Provider value={value}>{children}</MarketDataContext.Provider>;
};

export function useMarketData(): MarketDataContextValue {
  const ctx = useContext(MarketDataContext);
  if (!ctx) {
    throw new Error('useMarketData must be used inside <MarketDataProvider>');
  }
  return ctx;
}
