import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Search, X } from 'lucide-react';
import type { ThemeMode } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import {
  buildFallbackNewsWire,
  loadCachedNewsWire,
  saveCachedNewsWire,
} from '../utils/newsCalendarFallback';
import { apiUrl } from '../utils/apiConfig';
import type { TickerTopic } from './MarketNewsTicker';

interface NewsTerminalViewProps {
  themeMode?: ThemeMode;
  livePrices?: Partial<Record<SmcSymbol, number>>;
}

interface NewsWireItem {
  id: string;
  headline: string;
  category: Exclude<TickerTopic, 'ALL'>;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  source: string;
  url: string;
  publishedAt: string;
  publishedAtMs?: number;
}

interface NewsWireResponse {
  updatedAt: string;
  filteredByGemini: boolean;
  globalSentiment: {
    label: 'Risk-On' | 'Risk-Off' | 'Cautious' | 'Mixed';
    summary: string;
  };
  items: NewsWireItem[];
  error?: string;
}

type CategoryFilter = 'ALL' | 'GOLD' | 'FOREX' | 'CRYPTO' | 'FOMC';

const AUTO_POLL_MS = 30_000;

const CATEGORY_BUTTONS: { id: CategoryFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'GOLD', label: 'Gold' },
  { id: 'FOREX', label: 'Forex' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'FOMC', label: 'FOMC' },
];

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolveArticleMs(
  publishedAtMs: number | undefined,
  publishedAt: string,
  nowMs: number
): number {
  if (typeof publishedAtMs === 'number' && Number.isFinite(publishedAtMs)) {
    return publishedAtMs;
  }
  if (publishedAt) {
    const parsed = Date.parse(publishedAt);
    if (Number.isFinite(parsed)) return parsed;
    const rel = publishedAt.trim().match(/^(\d+)\s*([mhd])\s+ago$/i);
    if (rel) {
      const val = Number.parseInt(rel[1], 10);
      const unit = rel[2].toLowerCase();
      const mult = unit === 'd' ? 86_400_000 : unit === 'h' ? 3_600_000 : 60_000;
      return nowMs - val * mult;
    }
  }
  return nowMs;
}

function formatTimeLabel(ms: number): string {
  const d = new Date(ms);
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getUTCMonth()] ?? 'Jan';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day} ${mon}, ${hh}:${mm}`;
}

function getNewsCategory(item: NewsWireItem): Exclude<CategoryFilter, 'ALL'> {
  const hay = `${item.category} ${item.headline} ${item.source}`;
  if (/\b(fomc|federal reserve|fed chair|powell|rate decision|fed)\b/i.test(hay) || item.category === 'FOMC') {
    return 'FOMC';
  }
  if (/\b(gold|xau|silver|xag|bullion|lbma)\b/i.test(hay) || item.category === 'GOLD') {
    return 'GOLD';
  }
  if (
    /\b(btc|bitcoin|etf|sec|whale|eth|ethereum|crypto|usdt|solana|on-chain)\b/i.test(hay) ||
    item.category === 'CRYPTO' ||
    item.category === 'USDT' ||
    item.category === 'NFT'
  ) {
    return 'CRYPTO';
  }
  return 'FOREX';
}

export const NewsTerminalView: React.FC<NewsTerminalViewProps> = () => {
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const [query, setQuery] = useState('');

  const [data, setData] = useState<NewsWireResponse | null>(() => loadCachedNewsWire());
  const [loading, setLoading] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const lastPollAtRef = useRef<number>(0);

  const loadFeed = useCallback(async (force = false, silent = false) => {
    if (!silent) {
      setLoading(true);
    }

    try {
      const url = apiUrl(force ? '/api/news-ticker?refresh=1' : '/api/news-ticker');
      const res = await fetch(url, { cache: 'no-store' });
      const text = await res.text();
      const json = JSON.parse(text) as NewsWireResponse;
      if (res.ok && !json.error && Array.isArray(json.items) && json.items.length > 0) {
        setData(json);
        saveCachedNewsWire(json);
        lastPollAtRef.current = Date.now();
        return;
      }
    } catch {
      // Fall through to cached or fallback items
    } finally {
      setLoading(false);
    }

    setData((prev) => {
      if (prev && prev.items.length > 0) return prev;
      const fb = buildFallbackNewsWire();
      saveCachedNewsWire(fb);
      return fb;
    });
  }, []);

  useEffect(() => {
    void loadFeed(false, false);
    const pollTimer = window.setInterval(() => {
      void loadFeed(false, true);
    }, AUTO_POLL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPollAtRef.current >= 25_000) {
        void loadFeed(false, true);
      }
    };
    const handleRefreshCharts = () => {
      void loadFeed(true, true);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('tredaura-refresh-charts', handleRefreshCharts);

    return () => {
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('tredaura-refresh-charts', handleRefreshCharts);
    };
  }, [loadFeed]);

  useEffect(() => {
    const tickTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(tickTimer);
  }, []);

  const filteredItems = useMemo(() => {
    const baseItems = data?.items?.length ? data.items : buildFallbackNewsWire(nowMs).items;
    const fallbackItems = buildFallbackNewsWire(nowMs).items;
    const merged: NewsWireItem[] = [...baseItems];
    const seen = new Set(
      merged.map((w) => w.headline.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 22))
    );
    for (const fb of fallbackItems) {
      const key = fb.headline.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 22);
      if (!seen.has(key)) {
        merged.push(fb);
        seen.add(key);
      }
    }

    const q = query.trim().toLowerCase();
    return merged
      .filter((item) => {
        const itemCat = getNewsCategory(item);
        const catOk = category === 'ALL' || itemCat === category;
        const queryOk =
          !q ||
          item.headline.toLowerCase().includes(q) ||
          item.source.toLowerCase().includes(q) ||
          itemCat.toLowerCase().includes(q);
        return catOk && queryOk;
      })
      .sort(
        (a, b) =>
          resolveArticleMs(b.publishedAtMs, b.publishedAt, nowMs) -
          resolveArticleMs(a.publishedAtMs, a.publishedAt, nowMs)
      );
  }, [data?.items, category, query, nowMs]);

  return (
    <div className="h-full flex-1 min-h-0 w-full bg-white text-slate-900 flex flex-col overflow-hidden">
      {/* Simple Search & Category Filter Row */}
      <div className="shrink-0 bg-white border-b border-slate-200">
        <div className="mx-auto w-full max-w-4xl px-3 sm:px-4 py-2.5 space-y-2.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search market news..."
              aria-label="Search market news"
              className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-8 text-xs font-normal text-slate-900 placeholder:text-slate-400 outline-none focus:border-slate-400 focus:bg-white transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="News categories"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            {CATEGORY_BUTTONS.map((btn) => {
              const active = category === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(btn.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Straightforward Vertical List of Clean White News Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain bg-white">
        <div className="mx-auto w-full max-w-4xl px-3 sm:px-4 py-3 space-y-3 pb-8">
        {loading && filteredItems.length === 0 ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5 animate-pulse"
              >
                <div className="h-3 w-44 rounded bg-slate-100" />
                <div className="h-4 w-full rounded bg-slate-100" />
                <div className="h-3 w-24 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-xs font-medium text-slate-700">No articles match this filter.</p>
            <button
              type="button"
              onClick={() => {
                setCategory('ALL');
                setQuery('');
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Show All News
            </button>
          </div>
        ) : (
          filteredItems.map((item) => {
            const cat = getNewsCategory(item);
            const ts = resolveArticleMs(item.publishedAtMs, item.publishedAt, nowMs);
            const timeLabel = formatTimeLabel(ts);
            const hasUrl = isSafeHttpUrl(item.url);

            return (
              <article
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-medium text-slate-800">{cat}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-normal text-slate-600">{item.source}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums whitespace-nowrap">{timeLabel}</span>
                </div>

                <h3 className="text-sm font-medium leading-snug text-slate-900 break-words">
                  {item.headline}
                </h3>

                {hasUrl && (
                  <div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                    >
                      <span>Read Article</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </article>
            );
          })
        )}
        </div>
      </div>
    </div>
  );
};
