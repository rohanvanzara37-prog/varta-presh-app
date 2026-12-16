import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, RefreshCw, Search, X } from 'lucide-react';
import type { ThemeMode } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import {
  loadCachedCalendarImpact,
  saveCachedCalendarImpact,
  type CalendarImpactResponse,
  type EnrichedCalendarEvent,
} from '../utils/newsCalendarFallback';
import { apiUrl } from '../utils/apiConfig';

interface NewsTerminalViewProps {
  themeMode?: ThemeMode;
  livePrices?: Partial<Record<SmcSymbol, number>>;
}

type CalendarFilter = 'ALL' | 'RED_IMPACT' | 'GOLD_USD' | 'CRYPTO' | 'UPCOMING';

const AUTO_POLL_MS = 15_000;

const FILTER_PILLS: { id: CalendarFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'RED_IMPACT', label: 'Red Impact' },
  { id: 'GOLD_USD', label: 'Gold / USD' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'UPCOMING', label: 'Upcoming' },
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

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isSafeHttpUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getUtcDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayGroupLabel(dayKey: string, todayKey: string, tomorrowKey: string): string {
  const [yStr, mStr, dStr] = dayKey.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
  const dayName = DAYS_SHORT[d.getUTCDay()] ?? '';
  const monName = MONTHS_SHORT[d.getUTCMonth()] ?? '';
  const base = `${dayName}, ${monName} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  if (dayKey === todayKey) return `Today · ${base}`;
  if (dayKey === tomorrowKey) return `Tomorrow · ${base}`;
  return base;
}

function formatUtcTimeLabel(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

function formatRelativeStatus(ts: number, actual: string, kind: 'economic' | 'catalyst', nowMs: number): string {
  const diff = ts - nowMs;
  if (kind === 'catalyst') {
    const agoMins = Math.max(1, Math.round((nowMs - ts) / 60_000));
    if (agoMins < 60) return `${agoMins}m ago`;
    const agoHours = Math.round(agoMins / 60);
    if (agoHours < 24) return `${agoHours}h ago`;
    return `${Math.round(agoHours / 24)}d ago`;
  }
  if (diff > 0) {
    const mins = Math.ceil(diff / 60_000);
    if (mins < 60) return `in ${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    if (hrs < 24) return remM > 0 ? `in ${hrs}h ${remM}m` : `in ${hrs}h`;
    const days = Math.floor(hrs / 24);
    return `in ${days}d ${hrs % 24}h`;
  }
  return actual && actual.trim() !== '' ? 'Released' : 'Published';
}

function matchesFilter(ev: EnrichedCalendarEvent, filter: CalendarFilter, nowMs: number): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'RED_IMPACT') return ev.impact === 'High';
  if (filter === 'UPCOMING') return ev.kind === 'economic' && ev.timestampMs > nowMs && !ev.actual;
  if (filter === 'GOLD_USD') {
    return (
      ev.currency === 'USD' ||
      ev.currency === 'XAU' ||
      ev.assetTag.includes('XAU') ||
      ev.assetTag === 'USD' ||
      ev.pairSignals.some((p) => p.pair.includes('XAU') || p.pair === 'USD')
    );
  }
  if (filter === 'CRYPTO') {
    return (
      ev.currency === 'BTC' ||
      ev.currency === 'ETH' ||
      ev.assetTag.includes('BTC') ||
      ev.assetTag.includes('ETH') ||
      ev.pairSignals.some((p) => p.pair.includes('BTC') || p.pair.includes('ETH')) ||
      (ev.currency === 'USD' && ev.impact === 'High' && /cpi|pce|fomc|rate|retail|payroll/i.test(ev.title))
    );
  }
  return true;
}

const ImpactBadge: React.FC<{ impact: EnrichedCalendarEvent['impact'] }> = ({ impact }) => {
  const isHigh = impact === 'High';
  const isMed = impact === 'Medium';
  const color = isHigh ? '#DC2626' : isMed ? '#EA580C' : '#CA8A04';
  const label = isHigh ? 'High' : isMed ? 'Med' : 'Low';
  const activeBars = isHigh ? 3 : isMed ? 2 : 1;

  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
      style={{ color }}
      title={`${impact} Impact`}
    >
      <svg
        width="12"
        height="11"
        viewBox="0 0 12 11"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="0.5" y="6" width="2.5" height="4.5" rx="0.6" fill={color} />
        <rect
          x="4.5"
          y="3.5"
          width="2.5"
          height="7"
          rx="0.6"
          fill={activeBars >= 2 ? color : '#E2E8F0'}
        />
        <rect
          x="8.5"
          y="1"
          width="2.5"
          height="9.5"
          rx="0.6"
          fill={activeBars >= 3 ? color : '#E2E8F0'}
        />
      </svg>
      <span>{label}</span>
    </span>
  );
};

export const NewsTerminalView: React.FC<NewsTerminalViewProps> = () => {
  const [filter, setFilter] = useState<CalendarFilter>('ALL');
  const [query, setQuery] = useState('');
  const [payload, setPayload] = useState<CalendarImpactResponse | null>(() => loadCachedCalendarImpact());
  const [loading, setLoading] = useState<boolean>(() => !loadCachedCalendarImpact());
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const lastFetchAtRef = useRef<number>(0);

  const fetchCalendarImpact = useCallback(async (force = false, silent = false) => {
    if (force) setRefreshing(true);
    else if (!silent) setLoading((prev) => prev || !loadCachedCalendarImpact());

    try {
      const endpoint = apiUrl(force ? '/api/calendar-impact?refresh=1' : '/api/calendar-impact');
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as CalendarImpactResponse;
      if (json && Array.isArray(json.events) && json.events.length > 0) {
        setPayload(json);
        saveCachedCalendarImpact(json);
        lastFetchAtRef.current = Date.now();
        setNowMs(Date.now());
      }
    } catch {
      // keep existing live cached data
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchCalendarImpact(false, Boolean(payload?.events?.length));
    const pollTimer = window.setInterval(() => {
      void fetchCalendarImpact(false, true);
    }, AUTO_POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchAtRef.current >= 12_000) {
        void fetchCalendarImpact(false, true);
      }
    };
    const onGlobalRefresh = () => {
      void fetchCalendarImpact(true, true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('tredaura-refresh-charts', onGlobalRefresh);
    return () => {
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('tredaura-refresh-charts', onGlobalRefresh);
    };
  }, [fetchCalendarImpact]);

  useEffect(() => {
    const clockTimer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(clockTimer);
  }, []);

  const utcTodayStartMs = useMemo(() => {
    const d = new Date(nowMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);
  }, [nowMs]);

  const todayKey = useMemo(() => getUtcDayKey(utcTodayStartMs), [utcTodayStartMs]);
  const tomorrowKey = useMemo(
    () => getUtcDayKey(utcTodayStartMs + 24 * 60 * 60 * 1000),
    [utcTodayStartMs]
  );

  const filteredEvents = useMemo(() => {
    const events = payload?.events ?? [];
    const q = query.trim().toLowerCase();

    return events
      .filter((ev) => {
        // Focus strictly on today (Dec 16, 2026) onwards for economic events, plus live breaking catalysts
        if (ev.kind === 'economic' && ev.timestampMs < utcTodayStartMs) return false;
        if (!matchesFilter(ev, filter, nowMs)) return false;
        if (!q) return true;
        return (
          ev.title.toLowerCase().includes(q) ||
          ev.currency.toLowerCase().includes(q) ||
          ev.assetTag.toLowerCase().includes(q) ||
          ev.aiAnalysis.toLowerCase().includes(q) ||
          ev.pairSignals.some((p) => p.pair.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => a.timestampMs - b.timestampMs);
  }, [payload?.events, filter, query, utcTodayStartMs, nowMs]);

  const groupedDays = useMemo(() => {
    const groups: Array<{ dayKey: string; label: string; items: EnrichedCalendarEvent[] }> = [];
    const map = new Map<string, EnrichedCalendarEvent[]>();

    for (const ev of filteredEvents) {
      const k = ev.kind === 'catalyst' && ev.timestampMs < utcTodayStartMs ? todayKey : getUtcDayKey(ev.timestampMs);
      const list = map.get(k);
      if (list) list.push(ev);
      else map.set(k, [ev]);
    }

    const sortedKeys = Array.from(map.keys()).sort();
    for (const k of sortedKeys) {
      groups.push({
        dayKey: k,
        label: formatDayGroupLabel(k, todayKey, tomorrowKey),
        items: map.get(k) ?? [],
      });
    }
    return groups;
  }, [filteredEvents, utcTodayStartMs, todayKey, tomorrowKey]);

  const redCountToday = useMemo(
    () =>
      (payload?.events ?? []).filter(
        (ev) => ev.impact === 'High' && ev.timestampMs >= utcTodayStartMs
      ).length,
    [payload?.events, utcTodayStartMs]
  );

  return (
    <div className="h-full flex-1 min-h-0 w-full bg-[#FFFFFF] text-[#0F172A] flex flex-col overflow-hidden">
      {/* Crisp White Header + Filter Controls */}
      <div className="shrink-0 bg-[#FFFFFF] border-b border-slate-200">
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 py-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
                Economic Calendar &amp; AI Impact
              </h2>
              <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
                {formatDayGroupLabel(todayKey, todayKey, tomorrowKey).replace('Today · ', '')}+ · {redCountToday} High Impact
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono-tabular text-slate-500 whitespace-nowrap">
                {payload?.aiPowered ? 'AI Live · Auto 15s' : 'Live Wire · Auto 15s'}
              </span>
              <button
                type="button"
                onClick={() => void fetchCalendarImpact(true, true)}
                disabled={refreshing}
                aria-label="Refresh economic calendar"
                title="Refresh live calendar & AI impact"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {/* Search Box */}
            <div className="relative flex items-center sm:w-64 shrink-0">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search USD, XAU/USD, CPI, BTC..."
                aria-label="Search calendar events"
                className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-slate-400 focus:bg-white transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Clean Working Filter Pills */}
            <div
              role="tablist"
              aria-label="Economic calendar filters"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0"
            >
              {FILTER_PILLS.map((pill) => {
                const active = filter === pill.id;
                const isRedPill = pill.id === 'RED_IMPACT';
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(pill.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? isRedPill
                          ? 'border-[#DC2626] bg-[#DC2626] text-white'
                          : 'border-[#0F172A] bg-[#0F172A] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {isRedPill && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          active ? 'bg-white' : 'bg-[#DC2626]'
                        }`}
                      />
                    )}
                    <span>{pill.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable Forex Factory Calendar + AI Market Impact List */}
      <div className="vp-touch-scroll flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF]">
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 py-3 pb-10 space-y-4">
          {loading && filteredEvents.length === 0 ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 animate-pulse"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-3.5 w-48 rounded bg-slate-100" />
                    <div className="h-3.5 w-36 rounded bg-slate-100" />
                  </div>
                  <div className="h-3 w-full rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : groupedDays.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white py-12 px-4 text-center space-y-2">
              <p className="text-xs font-semibold text-slate-800">
                No calendar events match your current filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilter('ALL');
                  setQuery('');
                }}
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Show All Events
              </button>
            </div>
          ) : (
            groupedDays.map((group) => (
              <section key={group.dayKey} className="space-y-2">
                {/* Sticky Day Subheader */}
                <div className="sticky top-0 z-10 flex items-center justify-between bg-slate-50/95 backdrop-blur-xs border border-slate-200 rounded-lg px-3 py-1.5">
                  <h3 className="text-xs font-bold tracking-tight text-slate-900">
                    {group.label}
                  </h3>
                  <span className="text-[11px] font-mono-tabular text-slate-500">
                    {group.items.length} events
                  </span>
                </div>

                {/* Compact Event Cards */}
                <div className="space-y-2">
                  {group.items.map((ev) => {
                    const hasActual = Boolean(ev.actual && ev.actual.trim() !== '');
                    const timeStr = formatUtcTimeLabel(ev.timestampMs);
                    const relStr = formatRelativeStatus(ev.timestampMs, ev.actual, ev.kind, nowMs);
                    const hasUrl = isSafeHttpUrl(ev.url);
                    const actualColorClass =
                      !hasActual
                        ? 'text-slate-400'
                        : ev.outcomeBias === 'Bullish'
                          ? 'text-[#15803D]'
                          : ev.outcomeBias === 'Bearish'
                            ? 'text-[#B91C1C]'
                            : 'text-slate-900';

                    return (
                      <article
                        key={ev.id}
                        className="rounded-xl border border-slate-200 bg-[#FFFFFF] px-3 py-2.5 sm:px-3.5 sm:py-3 space-y-2 hover:border-slate-300 transition-colors"
                      >
                        {/* Top Forex Factory Row */}
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-mono-tabular text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                                {timeStr}
                              </span>
                              <span className="font-mono-tabular text-[10.5px] font-medium text-slate-500 whitespace-nowrap">
                                {relStr}
                              </span>
                              <ImpactBadge impact={ev.impact} />
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold text-[#0F172A] whitespace-nowrap shrink-0">
                                {ev.assetTag}
                              </span>
                              {ev.kind === 'catalyst' && (
                                <span className="text-[10.5px] font-medium text-slate-500 whitespace-nowrap">
                                  {ev.source}
                                </span>
                              )}
                            </div>

                            <div className="flex items-start gap-1.5">
                              <h4 className="text-[13px] sm:text-[13.5px] font-semibold leading-snug text-[#0F172A] break-words">
                                {ev.title}
                              </h4>
                              {hasUrl && (
                                <a
                                  href={ev.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open source link for ${ev.title}`}
                                  className="mt-0.5 text-slate-400 hover:text-slate-800 shrink-0"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              )}
                            </div>
                          </div>

                          {/* Side-by-Side Actual / Forecast / Previous */}
                          <div className="grid grid-cols-3 gap-2 md:gap-3 shrink-0 md:w-[250px] pt-1 md:pt-0 border-t border-slate-100 md:border-t-0 font-mono-tabular">
                            <div className="flex flex-col">
                              <span className="text-[10px] font-medium text-slate-400 leading-none">
                                Actual
                              </span>
                              <span className={`mt-1 text-xs font-bold whitespace-nowrap ${actualColorClass}`}>
                                {hasActual ? ev.actual : 'Pending'}
                              </span>
                            </div>
                            <div className="flex flex-col">
                              <span className="text-[10px] font-medium text-slate-400 leading-none">
                                Forecast
                              </span>
                              <span className="mt-1 text-xs font-semibold text-slate-700 whitespace-nowrap">
                                {ev.forecast || 'N/A'}
                              </span>
                            </div>
                            <div className="flex flex-col">
                              <span className="text-[10px] font-medium text-slate-400 leading-none">
                                Previous
                              </span>
                              <span className="mt-1 text-xs font-medium text-slate-500 whitespace-nowrap">
                                {ev.previous || 'N/A'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Built-In AI Market Direction & Sharp 1-Line Analysis */}
                        <div className="border-t border-slate-100 pt-2 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5">
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {ev.pairSignals.map((sig, sIdx) => {
                              const isBull = sig.direction === 'Bullish';
                              const isBear = sig.direction === 'Bearish';
                              const arrow = isBull ? '▲' : isBear ? '▼' : '•';
                              const pillClasses = isBull
                                ? 'border-[#16A34A]/25 bg-[#16A34A]/10 text-[#15803D]'
                                : isBear
                                  ? 'border-[#DC2626]/25 bg-[#DC2626]/10 text-[#B91C1C]'
                                  : 'border-slate-200 bg-slate-50 text-slate-700';

                              return (
                                <React.Fragment key={`${ev.id}-sig-${sIdx}`}>
                                  {sIdx > 0 && (
                                    <span aria-hidden="true" className="text-slate-300 text-[11px]">
                                      |
                                    </span>
                                  )}
                                  <span
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold leading-none whitespace-nowrap ${pillClasses}`}
                                  >
                                    <span>{sig.pair}</span>
                                    <span>
                                      {arrow} {sig.direction}
                                    </span>
                                  </span>
                                </React.Fragment>
                              );
                            })}
                          </div>

                          <p className="text-xs text-slate-600 leading-snug min-w-0">
                            {ev.aiAnalysis}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
