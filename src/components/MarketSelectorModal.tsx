import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, Star, X } from 'lucide-react';
import type { MarketAsset } from '../types/news';
import { apiUrl } from '../utils/apiConfig';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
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
const FAVORITES_STORAGE_KEY = 'tredaura_favorite_markets_v1';
const DEFAULT_FAVORITES: SmcSymbol[] = ['XAUUSD', 'BTCUSDT', 'EURUSD'];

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

function getAssetBadgeStyle(asset: MarketSelectorAsset): {
  code: string;
  bg: string;
  text: string;
  border: string;
} {
  const sym = asset.value;
  if (sym === 'XAUUSD') {
    return { code: 'Au', bg: 'bg-amber-50', text: 'text-amber-600', border: 'border-amber-200' };
  }
  if (sym === 'XAGUSD') {
    return { code: 'Ag', bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-300' };
  }
  if (sym === 'USOIL') {
    return { code: 'OIL', bg: 'bg-stone-100', text: 'text-stone-700', border: 'border-stone-300' };
  }
  if (asset.category === 'Forex') {
    return {
      code: sym.slice(0, 3),
      bg: 'bg-emerald-50',
      text: 'text-[#059669]',
      border: 'border-emerald-200',
    };
  }
  if (asset.category === 'Indices') {
    const code = sym === 'NIFTY50' ? 'N50' : sym === 'BANKNIFTY' ? 'BNK' : sym.replace('US', '');
    return { code, bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' };
  }
  if (asset.category === 'US Stocks') {
    return {
      code: sym.slice(0, 4),
      bg: 'bg-sky-50',
      text: 'text-sky-700',
      border: 'border-sky-200',
    };
  }
  if (asset.category === 'Indian Stocks') {
    const code = sym === 'HDFCBANK' ? 'HDFC' : sym === 'TATAMOTORS' ? 'TATA' : sym.slice(0, 4);
    return { code, bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' };
  }
  if (sym === 'BTCUSDT') {
    return { code: '₿', bg: 'bg-orange-50', text: 'text-orange-600', border: 'border-orange-200' };
  }
  if (sym === 'ETHUSDT') {
    return { code: 'Ξ', bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200' };
  }
  return {
    code: sym.replace('USDT', ''),
    bg: 'bg-emerald-50',
    text: 'text-[#059669]',
    border: 'border-emerald-200',
  };
}

function getDisplaySubtitle(asset: MarketSelectorAsset): string {
  const parts = asset.label.split('·');
  if (parts.length > 1) {
    return parts.slice(1).join('·').trim();
  }
  return asset.category;
}

function formatChangePoints(pts: number, symbol: SmcSymbol): string {
  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  const sign = pts >= 0 ? '+' : '-';
  return `${sign}${Math.abs(pts).toFixed(prec)} pts`;
}

function formatCompactVolume(vol: number | null | undefined, isUsd = false): string | null {
  if (typeof vol !== 'number' || !Number.isFinite(vol) || vol <= 0) return null;
  const prefix = isUsd ? '$' : '';
  if (vol >= 1_000_000_000) return `${prefix}${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `${prefix}${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${prefix}${(vol / 1_000).toFixed(1)}K`;
  return `${prefix}${vol.toFixed(0)}`;
}

interface LiveQuoteEntry {
  price: number;
  changePct24h: number | null;
  changePts24h?: number | null;
  volume24h?: number | null;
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
  const [fetchedQuotes, setFetchedQuotes] = useState<Partial<Record<SmcSymbol, LiveQuoteEntry>>>({});
  const [wsQuotes, setWsQuotes] = useState<Partial<Record<SmcSymbol, LiveQuoteEntry>>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);

  const toggleFavorite = useCallback((sym: SmcSymbol, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const exists = prev.includes(sym);
      const next = exists ? prev.filter((item) => item !== sym) : [sym, ...prev];
      saveFavoriteSymbols(next);
      return next;
    });
  }, []);

  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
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
    prevOpenRef.current = open;
  }, [open]);

  // Fetch real live prices & 24h % changes when modal opens + subscribe to Binance real-time miniTicker WS
  useEffect(() => {
    if (!open) return;
    let disposed = false;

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
        if (json?.quotes && !disposed) {
          const nextMap: Partial<Record<SmcSymbol, LiveQuoteEntry>> = {};
          for (const [k, v] of Object.entries(json.quotes)) {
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
          setFetchedQuotes(nextMap);
          setNowMs(Date.now());
        }
      } catch {
        // retain latest quotes
      }
    };

    void loadQuotes();
    const pollId = window.setInterval(() => {
      void loadQuotes();
    }, 8_000);

    // Real-time Binance miniTicker WS with automatic Bybit spot WS failover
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
            setWsQuotes((prev) => ({
              ...prev,
              [sym]: {
                price: close,
                changePct24h: pctVal ?? prev[sym]?.changePct24h ?? null,
                changePts24h: ptsVal ?? prev[sym]?.changePts24h ?? null,
                volume24h: Number.isFinite(volRaw) && volRaw > 0 ? volRaw : prev[sym]?.volume24h ?? null,
              },
            }));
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
        // polling remains active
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
          setWsQuotes((prev) => ({
            ...prev,
            [sym]: {
              price: close,
              changePct24h: pct,
              changePts24h: pts,
              volume24h: Number.isFinite(vol24) && vol24 > 0 ? vol24 : prev[sym]?.volume24h ?? null,
            },
          }));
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

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter((asset) => {
      if (!matchesTab(asset, activeTab, favoritesSet)) return false;
      if (!q) return true;
      return (
        asset.shortLabel.toLowerCase().includes(q) ||
        asset.label.toLowerCase().includes(q) ||
        asset.value.toLowerCase().includes(q) ||
        asset.category.toLowerCase().includes(q)
      );
    });
  }, [assets, activeTab, favoritesSet, query]);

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
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/35 backdrop-blur-[2px] p-3 sm:p-4"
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
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 pl-8 pr-8 text-xs font-normal text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-[#10B981] focus:bg-[#FFFFFF] dark:focus:bg-[#141D33] focus:ring-2 focus:ring-[#10B981]/20 transition-all"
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
            className="flex items-center justify-between gap-1 w-full"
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
                  className={`inline-flex items-center justify-center rounded-full border px-1.5 sm:px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-all ${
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

        {/* Scrollable Institutional Market Cards */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2 bg-[#F8FAFC] dark:bg-[#0B111E] max-h-[56vh]">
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
              const badge = getAssetBadgeStyle(asset);
              const subtitle = getDisplaySubtitle(asset);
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
              const volLabel = formatCompactVolume(
                quote?.volume24h,
                asset.category === 'Crypto'
              );

              return (
                <div
                  key={asset.value}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onSelect(asset.value);
                    onClose();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(asset.value);
                      onClose();
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer bg-[#FFFFFF] dark:bg-[#111827] ${
                    isSelected
                      ? 'border-[#0F172A] dark:border-white ring-1 ring-[#0F172A]/12 dark:ring-white/20 shadow-[0_4px_14px_rgba(15,23,42,0.08)]'
                      : 'border-[#E2E8F0] dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                  }`}
                >
                  {/* Left: Icon + Pair + Vol */}
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono-tabular text-[11px] font-semibold ${badge.bg} ${badge.text} ${badge.border}`}
                    >
                      {badge.code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-bold tracking-tight text-[#0F172A] dark:text-white truncate">
                          {asset.shortLabel}
                        </span>
                        <span
                          title={rowOpen ? 'Market Open' : 'Market Closed'}
                          className={`inline-flex h-1.5 w-1.5 shrink-0 rounded-full ${
                            rowOpen ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        />
                        {isSelected && (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]">
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 truncate font-mono-tabular">
                        {volLabel ? `${asset.category} · Vol ${volLabel}` : `${subtitle} · ${asset.category}`}
                      </p>
                    </div>
                  </div>

                  {/* Right: Bold Price + Points/% Pill + Star */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono-tabular min-w-0">
                      <span className="block text-[13px] font-bold tracking-tight text-[#0F172A] dark:text-white leading-tight whitespace-nowrap">
                        {quote?.price !== undefined
                          ? formatMarketPrice(quote.price, asset.value)
                          : '—'}
                      </span>
                      {hasPct ? (
                        <span
                          className={`mt-1 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap ${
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
                        <span className="mt-1 inline-block text-[10px] font-medium text-slate-400 whitespace-nowrap">
                          {rowOpen ? 'LIVE' : 'CLOSED'}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(asset.value, e)}
                      aria-label={isFav ? `Remove ${asset.shortLabel} from favorites` : `Add ${asset.shortLabel} to favorites`}
                      aria-pressed={isFav}
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                        isFav
                          ? 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/15 text-amber-500'
                          : 'border-[#E2E8F0] dark:border-slate-800 text-slate-300 dark:text-slate-600 hover:text-amber-500 hover:bg-slate-50 dark:hover:bg-white/10'
                      }`}
                    >
                      <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400 text-amber-500' : ''}`} />
                    </button>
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
