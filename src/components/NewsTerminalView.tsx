import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, ExternalLink, RefreshCw, Search, ShieldAlert, TrendingDown, TrendingUp, X } from 'lucide-react';
import type { ThemeMode } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import {
  loadCachedCalendarImpact,
  saveCachedCalendarImpact,
  type CalendarImpactResponse,
  type EnrichedCalendarEvent,
  type GoldCryptoPredictor,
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

const IST_OFFSET_MS = 330 * 60 * 1000;
const EST_OFFSET_MS = -300 * 60 * 1000;

function isSafeHttpUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getIstDayKey(ts: number): string {
  const d = new Date(ts + IST_OFFSET_MS);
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

function formatOffsetTime12h(ts: number, offsetMs: number, zoneLabel: string): string {
  const d = new Date(ts + offsetMs);
  const hrs24 = d.getUTCHours();
  const mins = String(d.getUTCMinutes()).padStart(2, '0');
  const suffix = hrs24 >= 12 ? 'PM' : 'AM';
  const hrs12 = hrs24 % 12 === 0 ? 12 : hrs24 % 12;
  return `${hrs12}:${mins} ${suffix} ${zoneLabel}`;
}

function formatIstTimeLabel(ts: number): string {
  return formatOffsetTime12h(ts, IST_OFFSET_MS, 'IST');
}

function formatEstTimeLabel(ts: number): string {
  return formatOffsetTime12h(ts, EST_OFFSET_MS, 'EST');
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

function computeGoldZones(
  xauSpot: number | null | undefined,
  volatility: 'High' | 'Moderate' | 'Low'
): { goldSupport: number | null; goldResistance: number | null } {
  if (typeof xauSpot !== 'number' || !Number.isFinite(xauSpot) || xauSpot <= 100) {
    return { goldSupport: null, goldResistance: null };
  }
  const pct = volatility === 'High' ? 0.0065 : volatility === 'Moderate' ? 0.0038 : 0.0022;
  const delta = Math.max(4, Math.round(xauSpot * pct));
  return {
    goldSupport: Math.round(xauSpot - delta),
    goldResistance: Math.round(xauSpot + delta),
  };
}

function computeBtcZones(
  btcSpot: number | null | undefined,
  volatility: 'High' | 'Moderate' | 'Low'
): { btcSupport: number | null; btcResistance: number | null } {
  if (typeof btcSpot !== 'number' || !Number.isFinite(btcSpot) || btcSpot <= 100) {
    return { btcSupport: null, btcResistance: null };
  }
  const pct = volatility === 'High' ? 0.0175 : volatility === 'Moderate' ? 0.0105 : 0.0055;
  const rawDelta = Math.max(150, btcSpot * pct);
  const delta = Math.round(rawDelta / 50) * 50;
  return {
    btcSupport: Math.round((btcSpot - delta) / 10) * 10,
    btcResistance: Math.round((btcSpot + delta) / 10) * 10,
  };
}

function fallbackBullishPct(
  dir: 'Bullish' | 'Bearish' | 'Neutral',
  vol: 'High' | 'Moderate' | 'Low',
  hasActual: boolean
): number {
  if (dir === 'Neutral') return 50;
  const delta = (vol === 'High' ? 18 : vol === 'Moderate' ? 13 : 9) + (hasActual ? 8 : 3);
  return dir === 'Bullish' ? Math.min(85, 50 + delta) : Math.max(15, 50 - delta);
}

function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) {
    return `${days}d ${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

function resolveGoldCryptoPredictor(
  ev: EnrichedCalendarEvent,
  liveXauSpot: number | null,
  liveBtcSpot: number | null
): Required<GoldCryptoPredictor> {
  const baseVol: 'High' | 'Moderate' | 'Low' =
    ev.goldCryptoPredictor?.volatility ??
    (ev.impact === 'High' ? 'High' : ev.impact === 'Medium' ? 'Moderate' : 'Low');
  const hasActual = Boolean(ev.actual && ev.actual.trim() !== '' && ev.actual !== 'Live');

  const liveGoldZones = computeGoldZones(liveXauSpot, baseVol);
  const liveBtcZones = computeBtcZones(liveBtcSpot, baseVol);

  const goldSupport = liveGoldZones.goldSupport ?? ev.goldCryptoPredictor?.goldSupport ?? null;
  const goldResistance = liveGoldZones.goldResistance ?? ev.goldCryptoPredictor?.goldResistance ?? null;
  const btcSupport = liveBtcZones.btcSupport ?? ev.goldCryptoPredictor?.btcSupport ?? null;
  const btcResistance = liveBtcZones.btcResistance ?? ev.goldCryptoPredictor?.btcResistance ?? null;

  const existing = ev.goldCryptoPredictor;
  const xauSig = ev.pairSignals.find((p) => p.pair.includes('XAU'))?.direction;
  const btcSig = ev.pairSignals.find((p) => p.pair.includes('BTC'))?.direction;
  const usdSig = ev.pairSignals.find((p) => p.pair === 'USD')?.direction;
  const invUsd = usdSig === 'Bullish' ? 'Bearish' : usdSig === 'Bearish' ? 'Bullish' : 'Neutral';
  const cur = ev.currency.toUpperCase();
  const fallbackDir =
    cur === 'USD'
      ? invUsd
      : cur === 'EUR' || cur === 'GBP' || cur === 'AUD' || cur === 'NZD'
        ? ev.outcomeBias
        : 'Neutral';

  const goldDirection = existing?.goldDirection ?? xauSig ?? fallbackDir;
  const btcDirection = existing?.btcDirection ?? btcSig ?? fallbackDir;
  const goldBullishPct =
    typeof existing?.goldBullishPct === 'number' && Number.isFinite(existing.goldBullishPct)
      ? Math.max(15, Math.min(85, Math.round(existing.goldBullishPct)))
      : fallbackBullishPct(goldDirection, baseVol, hasActual);
  const btcBullishPct =
    typeof existing?.btcBullishPct === 'number' && Number.isFinite(existing.btcBullishPct)
      ? Math.max(15, Math.min(85, Math.round(existing.btcBullishPct)))
      : fallbackBullishPct(btcDirection, baseVol, hasActual);

  const reason =
    existing?.reason ||
    (cur === 'USD'
      ? usdSig === 'Bullish'
        ? 'Stronger USD & yields pressure Gold (XAU/USD) and Crypto (BTC/USD) lower.'
        : usdSig === 'Bearish'
          ? 'Weaker USD & yields support upside inflows across Gold (XAU/USD) and Crypto (BTC/USD).'
          : 'Neutral USD data keeps Gold and Crypto waiting for breakout confirmation.'
      : ev.aiAnalysis || 'Macro spillover watched across Dollar liquidity, Gold, and Bitcoin.');

  const expectedOutcome =
    existing?.expectedOutcome ||
    (hasActual
      ? `Actual ${ev.actual} vs ${ev.forecast || 'N/A'} forecast (Prev ${ev.previous || 'N/A'}) drives immediate institutional repricing.`
      : ev.forecast
        ? `Pre-release consensus expects ${ev.forecast} vs ${ev.previous || 'N/A'} prior; surprise deviation triggers breakout.`
        : `Markets await headline print for confirmation of short-term USD and risk-asset direction.`);

  const xauZoneBullet =
    goldSupport !== null && goldResistance !== null
      ? `Gold key zones: Support $${goldSupport.toLocaleString()} · Resistance $${goldResistance.toLocaleString()}.`
      : 'Track XAU/USD reaction against intraday VWAP and NY session highs/lows.';
  const btcZoneBullet =
    btcSupport !== null && btcResistance !== null
      ? `Crypto pivot levels: BTC Support $${btcSupport.toLocaleString()} · Resistance $${btcResistance.toLocaleString()}.`
      : 'Monitor BTC/USD spot absorption alongside DXY 15m close.';

  const guideBullets =
    Array.isArray(existing?.guideBullets) && existing.guideBullets.length > 0
      ? existing.guideBullets.map((b, idx) => {
          if (idx === 1 && goldSupport !== null && goldResistance !== null) return xauZoneBullet;
          if (idx === 2 && btcSupport !== null && btcResistance !== null) return btcZoneBullet;
          return b;
        })
      : [reason, xauZoneBullet, btcZoneBullet];

  const cautionNote =
    existing?.cautionNote ||
    (baseVol === 'High'
      ? 'High-impact fakeout risk: expect sharp 1–5m spread widening and liquidity wick sweeps before trend settles.'
      : baseVol === 'Moderate'
        ? 'Moderate volatility: wait for 5m candle confirmation above/below key S/R before sizing in.'
        : 'Low volatility release: unlikely to break higher-timeframe structure without secondary USD catalysts.');

  return {
    goldDirection,
    btcDirection,
    goldBullishPct,
    btcBullishPct,
    goldSupport,
    goldResistance,
    btcSupport,
    btcResistance,
    volatility: baseVol,
    reason,
    expectedOutcome,
    guideBullets,
    cautionNote,
  };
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

export const NewsTerminalView: React.FC<NewsTerminalViewProps> = ({ livePrices }) => {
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
    const clockTimer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(clockTimer);
  }, []);

  const istTodayStartMs = useMemo(() => {
    const shifted = new Date(nowMs + IST_OFFSET_MS);
    return (
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0, 0) -
      IST_OFFSET_MS
    );
  }, [nowMs]);

  const todayKey = useMemo(() => getIstDayKey(istTodayStartMs), [istTodayStartMs]);
  const tomorrowKey = useMemo(
    () => getIstDayKey(istTodayStartMs + 24 * 60 * 60 * 1000),
    [istTodayStartMs]
  );

  const liveXauSpot = useMemo(() => {
    const clientPx = livePrices?.XAUUSD;
    if (typeof clientPx === 'number' && Number.isFinite(clientPx) && clientPx > 100) {
      return clientPx;
    }
    const serverPx = payload?.xauSpotPrice;
    if (typeof serverPx === 'number' && Number.isFinite(serverPx) && serverPx > 100) {
      return serverPx;
    }
    return null;
  }, [livePrices?.XAUUSD, payload?.xauSpotPrice]);

  const liveBtcSpot = useMemo(() => {
    const clientPx = livePrices?.BTCUSDT;
    if (typeof clientPx === 'number' && Number.isFinite(clientPx) && clientPx > 100) {
      return clientPx;
    }
    const serverPx = payload?.btcSpotPrice;
    if (typeof serverPx === 'number' && Number.isFinite(serverPx) && serverPx > 100) {
      return serverPx;
    }
    return null;
  }, [livePrices?.BTCUSDT, payload?.btcSpotPrice]);

  const filteredEvents = useMemo(() => {
    const events = payload?.events ?? [];
    const q = query.trim().toLowerCase();

    return events
      .filter((ev) => {
        if (ev.kind === 'economic' && ev.timestampMs < istTodayStartMs) return false;
        if (!matchesFilter(ev, filter, nowMs)) return false;
        if (!q) return true;
        return (
          ev.title.toLowerCase().includes(q) ||
          ev.currency.toLowerCase().includes(q) ||
          ev.assetTag.toLowerCase().includes(q) ||
          ev.aiAnalysis.toLowerCase().includes(q) ||
          (ev.goldCryptoPredictor?.reason ?? '').toLowerCase().includes(q) ||
          (ev.goldCryptoPredictor?.expectedOutcome ?? '').toLowerCase().includes(q) ||
          ev.pairSignals.some((p) => p.pair.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => a.timestampMs - b.timestampMs);
  }, [payload?.events, filter, query, istTodayStartMs, nowMs]);

  const groupedDays = useMemo(() => {
    const groups: Array<{ dayKey: string; label: string; items: EnrichedCalendarEvent[] }> = [];
    const map = new Map<string, EnrichedCalendarEvent[]>();

    for (const ev of filteredEvents) {
      const k = ev.kind === 'catalyst' && ev.timestampMs < istTodayStartMs ? todayKey : getIstDayKey(ev.timestampMs);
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
  }, [filteredEvents, istTodayStartMs, todayKey, tomorrowKey]);

  const redCountToday = useMemo(
    () =>
      (payload?.events ?? []).filter(
        (ev) => ev.impact === 'High' && ev.timestampMs >= istTodayStartMs
      ).length,
    [payload?.events, istTodayStartMs]
  );

  // Dashboard Summary Metrics: Sentiment Gauge, Next High-Impact Countdown, Top Affected Assets
  const dashboardStats = useMemo(() => {
    const activePool = (payload?.events ?? []).filter(
      (ev) => ev.kind === 'catalyst' || ev.timestampMs >= istTodayStartMs
    );

    let weightedBull = 0;
    let totalWeight = 0;
    let goldScore = 0;
    let btcScore = 0;
    let usdScore = 0;

    for (const ev of activePool) {
      const weight = ev.impact === 'High' ? 3 : ev.impact === 'Medium' ? 2 : 1;
      const pred = resolveGoldCryptoPredictor(ev, liveXauSpot, liveBtcSpot);
      const avgBull = (pred.goldBullishPct + pred.btcBullishPct) / 2;
      weightedBull += avgBull * weight;
      totalWeight += weight;

      goldScore +=
        (pred.goldDirection === 'Bullish' ? 1 : pred.goldDirection === 'Bearish' ? -1 : 0) * weight;
      btcScore +=
        (pred.btcDirection === 'Bullish' ? 1 : pred.btcDirection === 'Bearish' ? -1 : 0) * weight;
      const usdSig = ev.pairSignals.find((p) => p.pair === 'USD')?.direction;
      const usdBias =
        usdSig === 'Bullish'
          ? 1
          : usdSig === 'Bearish'
            ? -1
            : ev.currency === 'USD'
              ? ev.outcomeBias === 'Bullish'
                ? 1
                : ev.outcomeBias === 'Bearish'
                  ? -1
                  : 0
              : 0;
      usdScore += usdBias * weight;
    }

    const bullishPct = totalWeight > 0 ? Math.round(weightedBull / totalWeight) : 50;
    const bearishPct = 100 - bullishPct;
    const sentimentLabel =
      bullishPct >= 56 ? 'Net Bullish' : bullishPct <= 44 ? 'Net Bearish' : 'Two-Way Balanced';

    const upcomingHigh = activePool
      .filter((ev) => ev.kind === 'economic' && ev.impact === 'High' && ev.timestampMs > nowMs && !ev.actual)
      .sort((a, b) => a.timestampMs - b.timestampMs)[0] ?? null;

    const latestHigh = !upcomingHigh
      ? activePool
          .filter((ev) => ev.kind === 'economic' && ev.impact === 'High')
          .sort((a, b) => b.timestampMs - a.timestampMs)[0] ?? null
      : null;

    const toDir = (score: number): 'Bullish' | 'Bearish' | 'Neutral' =>
      score > 1 ? 'Bullish' : score < -1 ? 'Bearish' : 'Neutral';

    return {
      bullishPct,
      bearishPct,
      sentimentLabel,
      upcomingHigh,
      latestHigh,
      goldNet: toDir(goldScore),
      btcNet: toDir(btcScore),
      usdNet: toDir(usdScore),
    };
  }, [payload?.events, istTodayStartMs, liveXauSpot, liveBtcSpot, nowMs]);

  return (
    <div className="h-full flex-1 min-h-0 w-full bg-[#FFFFFF] text-[#0F172A] flex flex-col overflow-hidden">
      {/* Crisp White Header + Filter Controls */}
      <div className="shrink-0 bg-[#FFFFFF] border-b border-slate-200">
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 py-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
                AI News Analysis Dashboard
              </h2>
              <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
                {formatDayGroupLabel(todayKey, todayKey, tomorrowKey).replace('Today · ', '')}+ · {redCountToday} High Impact · IST
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono-tabular text-slate-500 whitespace-nowrap">
                {payload?.aiPowered ? 'AI Live · IST · Auto 15s' : 'Live Wire · IST · Auto 15s'}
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

      {/* Scrollable AI News Analysis Dashboard + Economic Calendar Stream */}
      <div className="vp-touch-scroll flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF]">
        <div className="mx-auto w-full max-w-5xl px-3 sm:px-5 py-3 pb-10 space-y-4">
          {/* Top Institutional AI News Analysis Dashboard Summary */}
          {(payload?.events?.length ?? 0) > 0 && (
            <section
              aria-label="Institutional AI News Summary"
              className="rounded-xl border border-slate-200 bg-[#FFFFFF] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200"
            >
              {/* 1. Market Sentiment Gauge */}
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Market Sentiment Gauge
                  </span>
                  <span
                    className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                      dashboardStats.bullishPct >= 56
                        ? 'text-[#15803D]'
                        : dashboardStats.bullishPct <= 44
                          ? 'text-[#B91C1C]'
                          : 'text-slate-700'
                    }`}
                  >
                    {dashboardStats.sentimentLabel}
                  </span>
                </div>

                <div
                  className="h-2 w-full rounded-full overflow-hidden bg-slate-100 flex"
                  role="img"
                  aria-label={`Bullish ${dashboardStats.bullishPct}% vs Bearish ${dashboardStats.bearishPct}%`}
                >
                  <div
                    className="h-full bg-[#16A34A] transition-all duration-300"
                    style={{ width: `${dashboardStats.bullishPct}%` }}
                  />
                  <div
                    className="h-full bg-[#DC2626] transition-all duration-300"
                    style={{ width: `${dashboardStats.bearishPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11.5px] font-mono-tabular font-semibold">
                  <span className="text-[#15803D] inline-flex items-center gap-1">
                    <TrendingUp className="h-3 w-3 shrink-0" />
                    ▲ Bullish {dashboardStats.bullishPct}%
                  </span>
                  <span className="text-[#B91C1C] inline-flex items-center gap-1">
                    ▼ Bearish {dashboardStats.bearishPct}%
                    <TrendingDown className="h-3 w-3 shrink-0" />
                  </span>
                </div>
              </div>

              {/* 2. Active High-Impact Countdown */}
              <div className="p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                    High-Impact Countdown
                  </span>
                  {dashboardStats.upcomingHigh ? (
                    <span className="font-mono-tabular text-xs font-bold text-[#DC2626] whitespace-nowrap">
                      {formatCountdown(dashboardStats.upcomingHigh.timestampMs, nowMs)}
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                      Latest Print
                    </span>
                  )}
                </div>

                {dashboardStats.upcomingHigh ? (
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#0F172A] truncate">
                      {dashboardStats.upcomingHigh.currency} · {dashboardStats.upcomingHigh.title}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-slate-500">
                      {formatIstTimeLabel(dashboardStats.upcomingHigh.timestampMs)} (
                      {formatEstTimeLabel(dashboardStats.upcomingHigh.timestampMs)}) · Forecast{' '}
                      {dashboardStats.upcomingHigh.forecast || 'N/A'}
                    </p>
                  </div>
                ) : dashboardStats.latestHigh ? (
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#0F172A] truncate">
                      {dashboardStats.latestHigh.currency} · {dashboardStats.latestHigh.title}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-slate-500">
                      {formatIstTimeLabel(dashboardStats.latestHigh.timestampMs)} · Actual{' '}
                      {dashboardStats.latestHigh.actual || 'Released'}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Monitoring global high-impact macro wires in real time.
                  </p>
                )}
              </div>

              {/* 3. Top Affected Assets */}
              <div className="p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Top Affected Assets
                  </span>
                  <span className="text-[11px] font-mono-tabular text-slate-400 whitespace-nowrap">
                    Pre &amp; Live Bias
                  </span>
                </div>

                <div className="space-y-1 text-xs font-mono-tabular">
                  {[
                    {
                      pair: 'XAU/USD',
                      dir: dashboardStats.goldNet,
                      px: liveXauSpot ? `$${liveXauSpot.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : 'Spot',
                    },
                    {
                      pair: 'BTC/USD',
                      dir: dashboardStats.btcNet,
                      px: liveBtcSpot ? `$${liveBtcSpot.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : 'Spot',
                    },
                    {
                      pair: 'USD (DXY)',
                      dir: dashboardStats.usdNet,
                      px: 'Macro',
                    },
                  ].map((row) => {
                    const isBull = row.dir === 'Bullish';
                    const isBear = row.dir === 'Bearish';
                    return (
                      <div key={row.pair} className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F172A]">
                          {row.pair}{' '}
                          <span className="font-normal text-slate-400">· {row.px}</span>
                        </span>
                        <span
                          className={`font-bold whitespace-nowrap ${
                            isBull
                              ? 'text-[#15803D]'
                              : isBear
                                ? 'text-[#B91C1C]'
                                : 'text-slate-600'
                          }`}
                        >
                          {isBull ? '▲ Bullish' : isBear ? '▼ Bearish' : '• Neutral'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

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

                {/* Institutional Event Cards */}
                <div className="space-y-2.5">
                  {group.items.map((ev) => {
                    const hasActual = Boolean(ev.actual && ev.actual.trim() !== '');
                    const timeStr = formatIstTimeLabel(ev.timestampMs);
                    const estStr = formatEstTimeLabel(ev.timestampMs);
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

                    const predictor = resolveGoldCryptoPredictor(ev, liveXauSpot, liveBtcSpot);
                    const goldBearishPct = 100 - predictor.goldBullishPct;
                    const btcBearishPct = 100 - predictor.btcBullishPct;

                    const volTextCls =
                      predictor.volatility === 'High'
                        ? 'text-[#B91C1C]'
                        : predictor.volatility === 'Moderate'
                          ? 'text-[#C2410C]'
                          : 'text-slate-600';

                    return (
                      <article
                        key={ev.id}
                        className="rounded-xl border border-slate-200 bg-[#FFFFFF] px-3.5 py-3 space-y-2.5 hover:border-slate-300 transition-colors"
                      >
                        {/* Top Forex Factory Row */}
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-mono-tabular text-[11px] font-bold text-[#0F172A] whitespace-nowrap">
                                {timeStr}
                              </span>
                              {ev.kind === 'economic' && (
                                <span className="font-mono-tabular text-[10.5px] font-medium text-slate-400 whitespace-nowrap">
                                  ({estStr})
                                </span>
                              )}
                              <span className="font-mono-tabular text-[10.5px] font-medium text-slate-500 whitespace-nowrap">
                                {relStr}
                              </span>
                              <ImpactBadge impact={ev.impact} />
                              <span className="font-mono-tabular text-[11px] font-bold text-[#0F172A] whitespace-nowrap shrink-0">
                                · {ev.assetTag}
                              </span>
                              {ev.kind === 'catalyst' && (
                                <span className="text-[10.5px] font-medium text-slate-500 whitespace-nowrap">
                                  · {ev.source}
                                </span>
                              )}
                            </div>

                            <div className="flex items-start gap-1.5">
                              <h4 className="text-[13.5px] sm:text-sm font-semibold leading-snug text-[#0F172A] break-words">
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
                          <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11.5px] font-semibold">
                            {ev.pairSignals.map((sig, sIdx) => {
                              const isBull = sig.direction === 'Bullish';
                              const isBear = sig.direction === 'Bearish';
                              const arrow = isBull ? '▲' : isBear ? '▼' : '•';
                              const textCls = isBull
                                ? 'text-[#15803D]'
                                : isBear
                                  ? 'text-[#B91C1C]'
                                  : 'text-slate-700';

                              return (
                                <React.Fragment key={`${ev.id}-sig-${sIdx}`}>
                                  {sIdx > 0 && (
                                    <span aria-hidden="true" className="text-slate-300">
                                      |
                                    </span>
                                  )}
                                  <span className={`whitespace-nowrap ${textCls}`}>
                                    {sig.pair}: {arrow} {sig.direction}
                                  </span>
                                </React.Fragment>
                              );
                            })}
                          </div>

                          <p className="text-xs text-slate-600 leading-snug min-w-0">
                            {ev.aiAnalysis}
                          </p>
                        </div>

                        {/* Institutional Pre-Release & Live AI Breakdown (Gold & Crypto Predictor) */}
                        <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
                          {/* Row 1: Expected Outcome + Volatility & S/R Levels */}
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5">
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                <span className="font-semibold text-[#0F172A]">
                                  {hasActual ? 'Live Outcome Assessment' : 'Expected Outcome'}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className={`font-semibold ${volTextCls}`}>
                                  {predictor.volatility} Volatility
                                </span>
                                {predictor.goldSupport !== null && predictor.goldResistance !== null && (
                                  <>
                                    <span className="text-slate-300" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="font-mono-tabular font-semibold text-slate-700">
                                      XAU S: ${predictor.goldSupport.toLocaleString()} / R: $
                                      {predictor.goldResistance.toLocaleString()}
                                    </span>
                                  </>
                                )}
                              </div>
                              <p className="text-xs text-slate-700 leading-relaxed">
                                {predictor.expectedOutcome}
                              </p>
                            </div>
                          </div>

                          {/* Row 2: Dual Probability Meter Bars for Gold & Crypto */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/70 rounded-lg px-3 py-2">
                            {/* XAU/USD Probability Meter */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                                <span className="font-bold text-[#0F172A]">
                                  XAU/USD{' '}
                                  <span
                                    className={
                                      predictor.goldDirection === 'Bullish'
                                        ? 'text-[#15803D]'
                                        : predictor.goldDirection === 'Bearish'
                                          ? 'text-[#B91C1C]'
                                          : 'text-slate-600'
                                    }
                                  >
                                    {predictor.goldDirection === 'Bullish'
                                      ? '▲ Bullish'
                                      : predictor.goldDirection === 'Bearish'
                                        ? '▼ Bearish'
                                        : '• Neutral'}
                                  </span>
                                </span>
                                <span className="font-semibold text-slate-600">
                                  <span className="text-[#15803D]">{predictor.goldBullishPct}%</span>
                                  {' / '}
                                  <span className="text-[#B91C1C]">{goldBearishPct}%</span>
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-200 flex">
                                <div
                                  className="h-full bg-[#16A34A]"
                                  style={{ width: `${predictor.goldBullishPct}%` }}
                                />
                                <div
                                  className="h-full bg-[#DC2626]"
                                  style={{ width: `${goldBearishPct}%` }}
                                />
                              </div>
                            </div>

                            {/* BTC/USD Probability Meter */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                                <span className="font-bold text-[#0F172A]">
                                  BTC/USD{' '}
                                  <span
                                    className={
                                      predictor.btcDirection === 'Bullish'
                                        ? 'text-[#15803D]'
                                        : predictor.btcDirection === 'Bearish'
                                          ? 'text-[#B91C1C]'
                                          : 'text-slate-600'
                                    }
                                  >
                                    {predictor.btcDirection === 'Bullish'
                                      ? '▲ Bullish'
                                      : predictor.btcDirection === 'Bearish'
                                        ? '▼ Bearish'
                                        : '• Neutral'}
                                  </span>
                                </span>
                                <span className="font-semibold text-slate-600">
                                  <span className="text-[#15803D]">{predictor.btcBullishPct}%</span>
                                  {' / '}
                                  <span className="text-[#B91C1C]">{btcBearishPct}%</span>
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-200 flex">
                                <div
                                  className="h-full bg-[#16A34A]"
                                  style={{ width: `${predictor.btcBullishPct}%` }}
                                />
                                <div
                                  className="h-full bg-[#DC2626]"
                                  style={{ width: `${btcBearishPct}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Row 3: Exact Reason & Market Guide + Caution Note */}
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-slate-800">
                              Exact Reason &amp; Market Guide
                            </div>
                            <ul className="space-y-1 text-xs text-slate-600 pl-3.5 list-disc marker:text-slate-400">
                              {predictor.guideBullets.map((bullet, bIdx) => (
                                <li key={`${ev.id}-gb-${bIdx}`} className="leading-snug">
                                  {bullet}
                                </li>
                              ))}
                            </ul>
                            <p className="flex items-start gap-1.5 text-[11.5px] text-slate-600 pt-0.5 leading-snug">
                              <ShieldAlert className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
                              <span>
                                <strong className="font-semibold text-[#9A3412]">Caution:</strong>{' '}
                                {predictor.cautionNote}
                              </span>
                            </p>
                          </div>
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
