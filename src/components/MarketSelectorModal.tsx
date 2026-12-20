import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import type { MarketAsset } from '../types/news';
import { apiUrl, wsUrl } from '../utils/apiConfig';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import { publishSymbolTickDirect } from '../utils/liveTickBus';
import type { SmcSymbol } from './ProSmcTerminal';

export type MarketCategoryRaw =
  | 'Metals & Oil'
  | 'Forex'
  | 'Indices'
  | 'US Stocks'
  | 'Indian Stocks'
  | 'Crypto';

export interface MarketSelectorAsset {
  value: SmcSymbol;
  shortLabel: string;
  label: string;
  category: MarketCategoryRaw;
}

type FilterTab = 'Fav' | 'All' | 'Gold' | 'Forex' | 'Crypto' | 'Indices';

const FILTER_TABS: FilterTab[] = ['Fav', 'All', 'Gold', 'Forex', 'Crypto', 'Indices'];
const FAVORITES_STORAGE_KEY = 'tredaura_favorite_markets_v2';
const MODAL_QUOTES_CACHE_KEY = 'tredaura_modal_quotes_v1';
const DEFAULT_FAVORITES: SmcSymbol[] = [
  'XAUUSD',
  'BTCUSDT',
  'XAGUSD',
  'USOIL',
  'EURUSD',
  'NIFTY50',
];

interface LiveQuoteEntry {
  price: number;
  changePct24h: number | null;
  changePts24h?: number | null;
  volume24h?: number | null;
}

function loadCachedModalQuotes(): Partial<Record<SmcSymbol, LiveQuoteEntry>> {
  try {
    const raw = localStorage.getItem(MODAL_QUOTES_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<SmcSymbol, LiveQuoteEntry>> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (!(k in DEMO_SYMBOL_SPECS) || !v || typeof v !== 'object') continue;
        const entry = v as {
          price?: unknown;
          changePct24h?: unknown;
          changePts24h?: unknown;
          volume24h?: unknown;
        };
        if (typeof entry.price === 'number' && Number.isFinite(entry.price) && entry.price > 0) {
          out[k as SmcSymbol] = {
            price: entry.price,
            changePct24h:
              typeof entry.changePct24h === 'number' && Number.isFinite(entry.changePct24h)
                ? entry.changePct24h
                : null,
            changePts24h:
              typeof entry.changePts24h === 'number' && Number.isFinite(entry.changePts24h)
                ? entry.changePts24h
                : null,
            volume24h:
              typeof entry.volume24h === 'number' && Number.isFinite(entry.volume24h) && entry.volume24h > 0
                ? entry.volume24h
                : null,
          };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

let persistedQuotesMap: Partial<Record<SmcSymbol, LiveQuoteEntry>> = loadCachedModalQuotes();
let persistQuotesTimer: number | null = null;

function schedulePersistModalQuotes() {
  if (typeof window === 'undefined') return;
  if (persistQuotesTimer !== null) return;
  persistQuotesTimer = window.setTimeout(() => {
    persistQuotesTimer = null;
    try {
      localStorage.setItem(MODAL_QUOTES_CACHE_KEY, JSON.stringify(persistedQuotesMap));
    } catch {
      // ignore storage quota errors
    }
  }, 1500);
}

function parseQuoteSnapshotRecord(
  quotes: Record<
    string,
    { price?: number; changePct24h?: number; changePts24h?: number; volume24h?: number }
  >
): Partial<Record<SmcSymbol, LiveQuoteEntry>> {
  const nextMap: Partial<Record<SmcSymbol, LiveQuoteEntry>> = {};
  for (const [k, v] of Object.entries(quotes)) {
    if (!(k in DEMO_SYMBOL_SPECS)) continue;
    if (typeof v?.price === 'number' && Number.isFinite(v.price) && v.price > 0) {
      nextMap[k as SmcSymbol] = {
        price: v.price,
        changePct24h:
          typeof v.changePct24h === 'number' && Number.isFinite(v.changePct24h)
            ? v.changePct24h
            : null,
        changePts24h:
          typeof v.changePts24h === 'number' && Number.isFinite(v.changePts24h)
            ? v.changePts24h
            : null,
        volume24h:
          typeof v.volume24h === 'number' && Number.isFinite(v.volume24h) && v.volume24h > 0
            ? v.volume24h
            : null,
      };
    }
  }
  return nextMap;
}

function loadFavoriteSymbols(): SmcSymbol[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return DEFAULT_FAVORITES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((s): s is SmcSymbol => typeof s === 'string' && s in DEMO_SYMBOL_SPECS);
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_FAVORITES;
}

function saveFavoriteSymbols(list: SmcSymbol[]) {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function matchesTab(
  asset: MarketSelectorAsset,
  tab: FilterTab,
  favoritesSet: Set<SmcSymbol>
): boolean {
  if (tab === 'Fav') return favoritesSet.has(asset.value);
  if (tab === 'All') return true;
  if (tab === 'Gold') return asset.value === 'XAUUSD' || asset.value === 'XAGUSD';
  if (tab === 'Forex') return asset.category === 'Forex';
  if (tab === 'Crypto') return asset.category === 'Crypto';
  if (tab === 'Indices') return asset.category === 'Indices';
  return true;
}

function isAssetMarketOpen(asset: MarketSelectorAsset, nowMs = Date.now()): boolean {
  if (asset.category === 'Crypto') return true;
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0=Sun .. 6=Sat
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();

  if (asset.category === 'Indian Stocks' || asset.value === 'NIFTY50' || asset.value === 'BANKNIFTY') {
    if (day === 0 || day === 6) return false;
    // NSE 09:15 - 15:30 IST === 03:45 - 10:00 UTC
    return mins >= 225 && mins <= 600;
  }

  if (asset.category === 'US Stocks') {
    if (day === 0 || day === 6) return false;
    // NYSE regular session 13:30 - 20:00 UTC
    return mins >= 810 && mins <= 1200;
  }

  // Forex, Metals & Oil, US Indices (24/5: Sun 22:00 UTC -> Fri 22:00 UTC)
  if (day === 6) return false;
  if (day === 0) return mins >= 22 * 60;
  if (day === 5) return mins < 22 * 60;
  return true;
}

function formatMarketPrice(price: number, symbol: SmcSymbol): string {
  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  if (prec >= 4) return price.toFixed(4);
  if (price >= 1000) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: prec,
      maximumFractionDigits: prec,
    });
  }
  return price.toFixed(prec);
}

function formatChangePoints(pts: number, symbol: SmcSymbol): string {
  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  const sign = pts >= 0 ? '+' : '-';
  return `${sign}${Math.abs(pts).toFixed(prec)} pts`;
}

interface MarketSelectorModalProps {
  open: boolean;
  selectedSymbol: SmcSymbol;
  assets: MarketSelectorAsset[];
  livePrices?: Partial<Record<SmcSymbol, number>>;
  marketAssets?: MarketAsset[];
  onSelect: (symbol: SmcSymbol) => void;
  onClose: () => void;
}

export const MarketSelectorModal: React.FC<MarketSelectorModalProps> = ({
  open,
  selectedSymbol,
  assets,
  livePrices,
  marketAssets,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('All');
  const [favorites, setFavorites] = useState<SmcSymbol[]>(() => loadFavoriteSymbols());
  const [fetchedQuotes, setFetchedQuotes] = useState<Partial<Record<SmcSymbol, LiveQuoteEntry>>>(() => ({
    ...persistedQuotesMap,
  }));
  const [wsQuotes, setWsQuotes] = useState<Partial<Record<SmcSymbol, LiveQuoteEntry>>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);
  const favoriteOrderMap = useMemo(() => new Map(favorites.map((sym, idx) => [sym, idx])), [favorites]);

  const toggleFavorite = useCallback((sym: SmcSymbol, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const exists = prev.includes(sym);
      const next = exists ? prev.filter((item) => item !== sym) : [sym, ...prev];
      saveFavoriteSymbols(next);
      return next;
    });
  }, []);

  // Warm quote cache silently on mount so opening Select Market renders live prices in 0ms
  useEffect(() => {
    let cancelled = false;
    const warmQuotes = async () => {
      try {
        const res = await fetch(apiUrl('/api/markets/quotes'), { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          quotes?: Record<
            string,
            { price?: number; changePct24h?: number; changePts24h?: number; volume24h?: number }
          >;
        };
        if (json?.quotes && !cancelled) {
          const parsed = parseQuoteSnapshotRecord(json.quotes);
          persistedQuotesMap = { ...persistedQuotesMap, ...parsed };
          schedulePersistModalQuotes();
          setFetchedQuotes((prev) => ({ ...prev, ...parsed }));
        }
      } catch {
        // ignore warm-up errors
      }
    };
    void warmQuotes();
    return () => {
      cancelled = true;
    };
  }, []);

  const prevOpenRef = useRef(open);
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (open && !wasOpen) {
      setQuery('');
      setActiveTab('All');
      setNowMs(Date.now());
      const tid = window.setTimeout(() => {
        if (window.innerWidth >= 768) {
          searchInputRef.current?.focus();
        }
      }, 30);
      return () => window.clearTimeout(tid);
    }
  }, [open]);

  // Connect real-time /ws/quotes (all Forex, Metals, Oil, Indices, Stocks, Crypto) + Binance/Bybit zero-latency Crypto WS
  useEffect(() => {
    if (!open) return;
    let disposed = false;

    const applySnapshotQuotes = (
      rawQuotes: Record<
        string,
        { price?: number; changePct24h?: number; changePts24h?: number; volume24h?: number }
      >
    ) => {
      if (disposed) return;
      const nextMap = parseQuoteSnapshotRecord(rawQuotes);
      if (Object.keys(nextMap).length === 0) return;
      persistedQuotesMap = { ...persistedQuotesMap, ...nextMap };
      schedulePersistModalQuotes();
      setFetchedQuotes((prev) => ({ ...prev, ...nextMap }));
      setNowMs(Date.now());
    };

    const loadQuotes = async () => {
      try {
        const res = await fetch(apiUrl('/api/markets/quotes'), { cache: 'no-store' });
        if (!res.ok || disposed) return;
        const json = (await res.json()) as {
          quotes?: Record<
            string,
            { price?: number; changePct24h?: number; changePts24h?: number; volume24h?: number }
          >;
        };
        if (json?.quotes) {
          applySnapshotQuotes(json.quotes);
        }
      } catch {
        // retain latest quotes
      }
    };

    void loadQuotes();
    const pollId = window.setInterval(() => {
      void loadQuotes();
    }, 8_000);

    // 1) Server Unified Real-Time WebSocket (/ws/quotes): streams XAU/USD, USOIL, EUR/USD, GBP/USD, USD/JPY, AUD/USD, USD/CAD, Indices, Stocks, Crypto
    let appQuotesWs: WebSocket | null = null;
    let appReconnectTimer: number | null = null;

    const cleanupAppQuotesWs = () => {
      if (appReconnectTimer !== null) {
        window.clearTimeout(appReconnectTimer);
        appReconnectTimer = null;
      }
      if (appQuotesWs) {
        try {
          appQuotesWs.close();
        } catch {
          // ignore
        }
        appQuotesWs = null;
      }
    };

    const connectAppQuotesWs = () => {
      if (disposed) return;
      try {
        const qws = new WebSocket(wsUrl('/ws/quotes'));
        appQuotesWs = qws;
        qws.onmessage = (evt) => {
          if (disposed) return;
          try {
            const msg = JSON.parse(evt.data as string) as {
              type?: string;
              symbol?: string;
              quotes?: Record<
                string,
                { price?: number; changePct24h?: number; changePts24h?: number; volume24h?: number }
              >;
              quote?: { price?: number; changePct24h?: number; changePts24h?: number; volume24h?: number };
            };
            if (msg.type === 'snapshot' && msg.quotes) {
              applySnapshotQuotes(msg.quotes);
              return;
            }
            if (msg.type === 'tick' && msg.symbol && msg.quote) {
              const sym = msg.symbol as SmcSymbol;
              if (!(sym in DEMO_SYMBOL_SPECS)) return;
              const px = msg.quote.price;
              if (typeof px !== 'number' || !Number.isFinite(px) || px <= 0) return;
              const entry: LiveQuoteEntry = {
                price: px,
                changePct24h:
                  typeof msg.quote.changePct24h === 'number' && Number.isFinite(msg.quote.changePct24h)
                    ? msg.quote.changePct24h
                    : persistedQuotesMap[sym]?.changePct24h ?? null,
                changePts24h:
                  typeof msg.quote.changePts24h === 'number' && Number.isFinite(msg.quote.changePts24h)
                    ? msg.quote.changePts24h
                    : persistedQuotesMap[sym]?.changePts24h ?? null,
                volume24h:
                  typeof msg.quote.volume24h === 'number' && Number.isFinite(msg.quote.volume24h) && msg.quote.volume24h > 0
                    ? msg.quote.volume24h
                    : persistedQuotesMap[sym]?.volume24h ?? null,
              };
              persistedQuotesMap[sym] = entry;
              schedulePersistModalQuotes();
              setWsQuotes((prev) => ({ ...prev, [sym]: entry }));
            }
          } catch {
            // ignore malformed frame
          }
        };
        const scheduleReconnect = () => {
          if (appQuotesWs === qws) appQuotesWs = null;
          if (!disposed && appReconnectTimer === null) {
            appReconnectTimer = window.setTimeout(() => {
              appReconnectTimer = null;
              connectAppQuotesWs();
            }, 1500);
          }
        };
        qws.onclose = scheduleReconnect;
        qws.onerror = scheduleReconnect;
      } catch {
        // polling remains active
      }
    };

    connectAppQuotesWs();

    // 2) Direct Binance miniTicker WS with Bybit spot WS failover for ultra-low-latency browser Crypto ticks
    let ws: WebSocket | null = null;
    let bybitPingId: number | null = null;
    let wsWatchdogId: number | null = null;

    const cleanupSocket = () => {
      if (bybitPingId !== null) {
        window.clearInterval(bybitPingId);
        bybitPingId = null;
      }
      if (wsWatchdogId !== null) {
        window.clearTimeout(wsWatchdogId);
        wsWatchdogId = null;
      }
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore close error
        }
        ws = null;
      }
    };

    const connectBybitSpotQuotes = () => {
      if (disposed) return;
      cleanupSocket();
      try {
        const bws = new WebSocket('wss://stream.bybit.com/v5/public/spot');
        ws = bws;
        bws.onopen = () => {
          if (disposed) {
            bws.close();
            return;
          }
          bws.send(
            JSON.stringify({
              op: 'subscribe',
              args: [
                'tickers.BTCUSDT',
                'tickers.ETHUSDT',
                'tickers.SOLUSDT',
                'tickers.BNBUSDT',
                'tickers.XRPUSDT',
              ],
            })
          );
          bybitPingId = window.setInterval(() => {
            if (bws.readyState === WebSocket.OPEN) {
              bws.send(JSON.stringify({ op: 'ping' }));
            }
          }, 18_000);
        };
        bws.onmessage = (evt) => {
          if (disposed) return;
          try {
            const msg = JSON.parse(evt.data as string) as {
              topic?: string;
              data?: {
                symbol?: string;
                lastPrice?: string;
                price24hPcnt?: string;
                turnover24h?: string;
                volume24h?: string;
              };
            };
            const d = msg?.data;
            if (!msg.topic?.startsWith('tickers.') || !d?.symbol || !d.lastPrice) return;
            const sym = d.symbol.toUpperCase() as SmcSymbol;
            const close = Number.parseFloat(d.lastPrice);
            const pcntRaw = d.price24hPcnt ? Number.parseFloat(d.price24hPcnt) * 100 : NaN;
            const volRaw = d.turnover24h ? Number.parseFloat(d.turnover24h) : d.volume24h ? Number.parseFloat(d.volume24h) : NaN;
            if (!Number.isFinite(close) || close <= 0) return;
            const prec = DEMO_SYMBOL_SPECS[sym]?.precision ?? 2;
            const pctVal = Number.isFinite(pcntRaw) ? Number(pcntRaw.toFixed(2)) : null;
            const ptsVal =
              pctVal !== null && 100 + pctVal !== 0
                ? Number((close * (pctVal / (100 + pctVal))).toFixed(prec))
                : null;
            setWsQuotes((prev) => {
              const entry: LiveQuoteEntry = {
                price: close,
                changePct24h: pctVal ?? prev[sym]?.changePct24h ?? persistedQuotesMap[sym]?.changePct24h ?? null,
                changePts24h: ptsVal ?? prev[sym]?.changePts24h ?? persistedQuotesMap[sym]?.changePts24h ?? null,
                volume24h:
                  Number.isFinite(volRaw) && volRaw > 0
                    ? volRaw
                    : prev[sym]?.volume24h ?? persistedQuotesMap[sym]?.volume24h ?? null,
              };
              persistedQuotesMap[sym] = entry;
              schedulePersistModalQuotes();
              return { ...prev, [sym]: entry };
            });
          } catch {
            // ignore malformed Bybit frame
          }
        };
        bws.onerror = () => {
          try {
            bws.close();
          } catch {
            // ignore
          }
        };
      } catch {
        // polling + /ws/quotes remain active
      }
    };

    try {
      let receivedBinance = false;
      const bStream = new WebSocket(
        'wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker/xrpusdt@miniTicker'
      );
      ws = bStream;
      wsWatchdogId = window.setTimeout(() => {
        if (!disposed && !receivedBinance) {
          connectBybitSpotQuotes();
        }
      }, 3500);
      bStream.onmessage = (evt) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(evt.data as string) as {
            data?: { s?: string; c?: string; o?: string; q?: string; v?: string };
          };
          const d = msg?.data;
          if (!d?.s || !d.c) return;
          receivedBinance = true;
          const sym = d.s.toUpperCase() as SmcSymbol;
          const close = Number.parseFloat(d.c);
          const open24 = d.o ? Number.parseFloat(d.o) : NaN;
          const vol24 = d.q ? Number.parseFloat(d.q) : d.v ? Number.parseFloat(d.v) : NaN;
          if (!Number.isFinite(close) || close <= 0) return;
          const prec = DEMO_SYMBOL_SPECS[sym]?.precision ?? 2;
          const hasOpen = Number.isFinite(open24) && open24 > 0;
          const pct = hasOpen ? Number((((close - open24) / open24) * 100).toFixed(2)) : null;
          const pts = hasOpen ? Number((close - open24).toFixed(prec)) : null;
          setWsQuotes((prev) => {
            const entry: LiveQuoteEntry = {
              price: close,
              changePct24h: pct,
              changePts24h: pts,
              volume24h:
                Number.isFinite(vol24) && vol24 > 0
                  ? vol24
                  : prev[sym]?.volume24h ?? persistedQuotesMap[sym]?.volume24h ?? null,
            };
            persistedQuotesMap[sym] = entry;
            schedulePersistModalQuotes();
            return { ...prev, [sym]: entry };
          });
        } catch {
          // ignore malformed WS frame
        }
      };
      bStream.onerror = () => {
        if (!disposed && !receivedBinance) {
          connectBybitSpotQuotes();
        }
      };
      bStream.onclose = () => {
        if (!disposed && !receivedBinance) {
          connectBybitSpotQuotes();
        }
      };
    } catch {
      connectBybitSpotQuotes();
    }

    return () => {
      disposed = true;
      window.clearInterval(pollId);
      cleanupAppQuotesWs();
      cleanupSocket();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  // Merge marketAssets prop + fetchedQuotes + livePrices prop + wsQuotes
  const mergedQuotes = useMemo(() => {
    const map: Partial<Record<SmcSymbol, LiveQuoteEntry>> = {};

    const idToSmc: Record<string, SmcSymbol> = {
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

    if (marketAssets) {
      for (const ma of marketAssets) {
        const smcSym = idToSmc[ma.id];
        if (smcSym && Number.isFinite(ma.livePrice) && ma.livePrice > 0) {
          const pct = Number.isFinite(ma.changePct24h) ? ma.changePct24h : null;
          const prec = DEMO_SYMBOL_SPECS[smcSym]?.precision ?? 2;
          const derivedPts =
            pct !== null && 100 + pct !== 0
              ? Number((ma.livePrice * (pct / (100 + pct))).toFixed(prec))
              : null;
          map[smcSym] = {
            price: ma.livePrice,
            changePct24h: pct,
            changePts24h: derivedPts,
          };
        }
      }
    }

    for (const [k, v] of Object.entries(fetchedQuotes)) {
      if (v) {
        const prev = map[k as SmcSymbol];
        map[k as SmcSymbol] = {
          price: v.price,
          changePct24h: v.changePct24h ?? prev?.changePct24h ?? null,
          changePts24h: v.changePts24h ?? prev?.changePts24h ?? null,
          volume24h: v.volume24h ?? prev?.volume24h ?? null,
        };
      }
    }

    if (livePrices) {
      for (const [k, px] of Object.entries(livePrices)) {
        if (typeof px === 'number' && Number.isFinite(px) && px > 0) {
          const prev = map[k as SmcSymbol];
          const prevPct = prev?.changePct24h ?? null;
          const prec = DEMO_SYMBOL_SPECS[k as SmcSymbol]?.precision ?? 2;
          const pts =
            prevPct !== null && 100 + prevPct !== 0
              ? Number((px * (prevPct / (100 + prevPct))).toFixed(prec))
              : prev?.changePts24h ?? null;
          map[k as SmcSymbol] = {
            price: px,
            changePct24h: prevPct,
            changePts24h: pts,
            volume24h: prev?.volume24h ?? null,
          };
        }
      }
    }

    for (const [k, v] of Object.entries(wsQuotes)) {
      if (v) {
        const prev = map[k as SmcSymbol];
        map[k as SmcSymbol] = {
          price: v.price,
          changePct24h: v.changePct24h ?? prev?.changePct24h ?? null,
          changePts24h: v.changePts24h ?? prev?.changePts24h ?? null,
          volume24h: v.volume24h ?? prev?.volume24h ?? null,
        };
      }
    }

    return map;
  }, [marketAssets, fetchedQuotes, livePrices, wsQuotes]);

  // Filter by tab + query AND automatically pin all starred favorites to the very top of the list
  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = assets.filter((asset) => {
      if (!matchesTab(asset, activeTab, favoritesSet)) return false;
      if (!q) return true;
      return (
        asset.shortLabel.toLowerCase().includes(q) ||
        asset.label.toLowerCase().includes(q) ||
        asset.value.toLowerCase().includes(q) ||
        asset.category.toLowerCase().includes(q)
      );
    });

    return filtered.slice().sort((a, b) => {
      const aFavIdx = favoriteOrderMap.get(a.value);
      const bFavIdx = favoriteOrderMap.get(b.value);
      const aFav = aFavIdx !== undefined;
      const bFav = bFavIdx !== undefined;
      if (aFav && bFav) return (aFavIdx ?? 0) - (bFavIdx ?? 0);
      if (aFav) return -1;
      if (bFav) return 1;
      return 0;
    });
  }, [assets, activeTab, favoritesSet, favoriteOrderMap, query]);

  const selectedAssetObj = useMemo(
    () => assets.find((a) => a.value === selectedSymbol) ?? assets[0],
    [assets, selectedSymbol]
  );
  const selectedMarketOpen = selectedAssetObj ? isAssetMarketOpen(selectedAssetObj, nowMs) : true;

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Asset and Market Selector"
      onClick={onClose}
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/35 p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vp-modal-in w-full max-w-lg rounded-2xl border border-[#E2E8F0] dark:border-white/15 bg-[#FFFFFF] dark:bg-[#0F1626] shadow-[0_24px_60px_-14px_rgba(15,23,42,0.22)] text-[#0F172A] dark:text-white overflow-hidden flex flex-col max-h-[84vh]"
      >
        {/* Top Header + Search Bar */}
        <div className="px-3.5 pt-3.5 pb-2.5 border-b border-slate-100 dark:border-white/10 space-y-2.5 bg-[#FFFFFF] dark:bg-[#0F1626]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`inline-flex h-2 w-2 shrink-0 rounded-full ${
                  selectedMarketOpen
                    ? 'bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.65)] animate-pulse'
                    : 'bg-[#F43F5E]'
                }`}
              />
              <h3 className="text-sm font-medium tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                Select Market
              </h3>
              <span className="rounded-md bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-slate-500 dark:text-slate-300">
                {filteredAssets.length}
              </span>
              <span
                title={selectedMarketOpen ? 'Market Open' : 'Market Closed (Weekend)'}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${
                  selectedMarketOpen
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-[#059669] dark:text-[#10B981]'
                    : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-white/15 dark:bg-white/10 dark:text-slate-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    selectedMarketOpen ? 'bg-[#10B981]' : 'bg-slate-400'
                  }`}
                />
                <span>{selectedMarketOpen ? 'Live' : 'Closed'}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close market selector"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search XAU, EUR/USD, Nifty, BTC..."
              aria-label="Search markets"
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 pl-8 pr-8 text-xs font-normal text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-[#10B981] focus:bg-[#FFFFFF] dark:focus:bg-[#141D33] focus:ring-2 focus:ring-[#10B981]/20 transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-200/80 dark:bg-white/15 text-slate-600 dark:text-slate-200 hover:bg-slate-300 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Category Filter Tabs (Compact Single Row, Fits Cleanly Without Clipping) */}
          <div
            role="tablist"
            aria-label="Market categories"
            className="flex items-center justify-between gap-1 w-full overflow-x-auto no-scrollbar"
          >
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab;
              const isFav = tab === 'Fav';
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab)}
                  className={`inline-flex items-center justify-center rounded-full border px-1.5 sm:px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'border-[#10B981] bg-[#10B981] text-[#FFFFFF] shadow-[0_3px_10px_rgba(16,185,129,0.28)]'
                      : 'border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/6 text-slate-600 dark:text-slate-300 hover:border-slate-300 hover:bg-slate-100 dark:hover:bg-white/12'
                  }`}
                >
                  {isFav ? '★ Fav' : tab}
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Single-Tap Institutional Market Cards (Smooth Touch Scroll + Zero-Lag Switch) */}
        <div className="vp-touch-scroll flex-1 overflow-y-auto p-2.5 space-y-1.5 bg-[#F8FAFC] dark:bg-[#0B111E] max-h-[58vh]">
          {filteredAssets.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {activeTab === 'Fav' ? 'No favorite markets yet' : 'No markets found'}
              </p>
              <p className="text-[11px] font-normal text-slate-400">
                {activeTab === 'Fav'
                  ? 'Tap the star icon on any market row to pin it here.'
                  : 'Try searching another symbol or switching category.'}
              </p>
            </div>
          ) : (
            filteredAssets.map((asset) => {
              const isSelected = asset.value === selectedSymbol;
              const isFav = favoritesSet.has(asset.value);
              const quote = mergedQuotes[asset.value];
              const rowOpen = isAssetMarketOpen(asset, nowMs);
              const pct = quote?.changePct24h ?? null;
              const hasPct = pct !== null && Number.isFinite(pct);
              const prec = DEMO_SYMBOL_SPECS[asset.value]?.precision ?? 2;
              const rawPts =
                quote?.changePts24h !== undefined && quote?.changePts24h !== null && Number.isFinite(quote.changePts24h)
                  ? quote.changePts24h
                  : hasPct && quote?.price !== undefined && 100 + pct !== 0
                    ? Number((quote.price * (pct / (100 + pct))).toFixed(prec))
                    : null;
              const hasPts = rawPts !== null && Number.isFinite(rawPts);
              const isPositive = hasPct ? pct >= 0 : (rawPts ?? 0) >= 0;

              const handleSelectRow = () => {
                if (quote?.price !== undefined && Number.isFinite(quote.price) && quote.price > 0) {
                  publishSymbolTickDirect(asset.value, quote.price, isPositive);
                }
                onClose();
                onSelect(asset.value);
              };

              const specDefault = DEMO_SYMBOL_SPECS[asset.value]?.defaultPrice;
              const hasLivePrice = quote?.price !== undefined && quote.price > 0;
              const displayPrice = hasLivePrice ? quote!.price : specDefault;

              return (
                <div
                  key={asset.value}
                  role="button"
                  tabIndex={0}
                  onClick={handleSelectRow}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectRow();
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl border px-2.5 sm:px-3 py-2 text-left transition-colors duration-75 cursor-pointer bg-[#FFFFFF] dark:bg-[#111827] hover:bg-slate-50/70 dark:hover:bg-[#162033] ${
                    isSelected
                      ? 'border-[#0F172A] dark:border-white ring-1 ring-[#0F172A]/12 dark:ring-white/20 shadow-[0_3px_12px_rgba(15,23,42,0.08)]'
                      : 'border-[#E2E8F0] dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {/* Left: Star + Pair Name (flex-1 min-w-0 prevents overlap with price) */}
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(asset.value, e)}
                      aria-label={isFav ? `Remove ${asset.shortLabel} from favorites` : `Add ${asset.shortLabel} to favorites`}
                      aria-pressed={isFav}
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-300 dark:text-slate-600 hover:text-amber-500 cursor-pointer"
                    >
                      <Star className={`w-3.5 h-3.5 shrink-0 ${isFav ? 'fill-amber-400 text-amber-500' : ''}`} />
                    </button>
                    <span className="text-[13px] sm:text-[13.5px] font-bold tracking-tight text-[#0F172A] dark:text-white truncate">
                      {asset.shortLabel}
                    </span>
                    {isSelected && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#16A34A]" />
                    )}
                  </div>

                  {/* Right: Price + Compact Change Pill (shrink-0 text-right) */}
                  <div className="shrink-0 text-right flex flex-col items-end justify-center gap-0.5 font-mono-tabular">
                    <span className="text-[12.5px] sm:text-[13px] font-bold tracking-tight text-[#0F172A] dark:text-white whitespace-nowrap leading-tight">
                      {displayPrice !== undefined && displayPrice > 0
                        ? formatMarketPrice(displayPrice, asset.value)
                        : '--'}
                    </span>
                    {hasLivePrice && hasPct ? (
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold leading-none whitespace-nowrap shrink-0 ${
                          isPositive
                            ? 'border-[#16A34A]/25 bg-[#16A34A]/10 text-[#16A34A]'
                            : 'border-[#DC2626]/25 bg-[#DC2626]/10 text-[#DC2626]'
                        }`}
                      >
                        {hasPts ? `${formatChangePoints(rawPts, asset.value)} (` : ''}
                        {isPositive ? '+' : ''}
                        {pct.toFixed(2)}%
                        {hasPts ? ')' : ''}
                      </span>
                    ) : (
                      <span className="inline-block rounded-md border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-500 leading-none whitespace-nowrap shrink-0">
                        {hasLivePrice && rowOpen ? 'LIVE' : 'CLOSE'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

