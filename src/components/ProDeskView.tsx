import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Calculator,
  Check,
  Download,
  FileText,
  Radio,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { AppTab, ThemeMode } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import {
  DEMO_SYMBOL_SPECS,
  LOCKED_DEMO_LEVERAGE,
  calcRequiredMargin,
  computeDemoPerformanceStats,
  formatUsd,
  type DemoAccountMetrics,
  type DemoAccountState,
} from '../utils/demoAccount';
import { apiUrl } from '../utils/apiConfig';
import { buildFallbackCalendarEvents, type FallbackCalendarEvent } from '../utils/newsCalendarFallback';

interface ProDeskViewProps {
  demoAccount: DemoAccountState;
  demoMetrics: DemoAccountMetrics;
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  themeMode?: ThemeMode;
  onChangeDemoDefaultLot: (lots: number) => void;
  onNavigateTab: (tab: AppTab) => void;
  onOpenDemoDrawer: () => void;
  onOpenTerms: () => void;
}

interface KillzoneSession {
  id: string;
  name: string;
  utcWindow: string;
  istWindow: string;
  startUtcMin: number;
  endUtcMin: number;
  liquidityLabel: string;
}

const KILLZONE_SESSIONS: KillzoneSession[] = [
  {
    id: 'asian',
    name: 'Asian Accumulation',
    utcWindow: '00:00 – 05:00 UTC',
    istWindow: '05:30 – 10:30 IST',
    startUtcMin: 0,
    endUtcMin: 300,
    liquidityLabel: 'Range · Low-Med Vol',
  },
  {
    id: 'london',
    name: 'London Open Killzone',
    utcWindow: '07:00 – 10:00 UTC',
    istWindow: '12:30 – 15:30 IST',
    startUtcMin: 420,
    endUtcMin: 600,
    liquidityLabel: 'High Institutional Flow',
  },
  {
    id: 'ny_open',
    name: 'New York AM Killzone',
    utcWindow: '12:00 – 15:00 UTC',
    istWindow: '17:30 – 20:30 IST',
    startUtcMin: 720,
    endUtcMin: 900,
    liquidityLabel: 'Peak Macro & Gold Vol',
  },
  {
    id: 'overlap',
    name: 'London / NY Overlap',
    utcWindow: '12:00 – 16:00 UTC',
    istWindow: '17:30 – 21:30 IST',
    startUtcMin: 720,
    endUtcMin: 960,
    liquidityLabel: 'Maximum Daily Liquidity',
  },
];

const CALCULATOR_SYMBOLS: SmcSymbol[] = [
  'XAUUSD',
  'BTCUSDT',
  'USOIL',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'ETHUSDT',
  'XAGUSD',
  'NAS100',
  'US500',
];

function formatCountdownSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function defaultSlDistanceForSymbol(sym: SmcSymbol): string {
  if (sym === 'XAUUSD') return '10';
  if (sym === 'BTCUSDT') return '450';
  if (sym === 'ETHUSDT') return '25';
  if (sym === 'USOIL') return '0.60';
  if (sym === 'XAGUSD') return '0.35';
  if (sym === 'EURUSD' || sym === 'GBPUSD' || sym === 'AUDUSD' || sym === 'USDCAD') return '20';
  if (sym === 'USDJPY') return '25';
  if (sym === 'NAS100' || sym === 'US30') return '60';
  return '15';
}

function isPipBasedFx(sym: SmcSymbol): boolean {
  return sym === 'EURUSD' || sym === 'GBPUSD' || sym === 'AUDUSD' || sym === 'USDCAD' || sym === 'USDJPY';
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ProDeskView: React.FC<ProDeskViewProps> = ({
  demoAccount,
  demoMetrics,
  activeSymbol,
  liveSymbolPrices,
  onChangeDemoDefaultLot,
  onNavigateTab,
  onOpenDemoDrawer,
  onOpenTerms,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [calendarEvents, setCalendarEvents] = useState<FallbackCalendarEvent[]>(() =>
    buildFallbackCalendarEvents()
  );

  // Calculator state
  const [calcSymbol, setCalcSymbol] = useState<SmcSymbol>(() =>
    CALCULATOR_SYMBOLS.includes(activeSymbol) ? activeSymbol : 'XAUUSD'
  );
  const [calcRiskPct, setCalcRiskPct] = useState<number>(1);
  const [calcSlInput, setCalcSlInput] = useState<string>(() =>
    defaultSlDistanceForSymbol(CALCULATOR_SYMBOLS.includes(activeSymbol) ? activeSymbol : 'XAUUSD')
  );
  const [lotAppliedFeedback, setLotAppliedFeedback] = useState<boolean>(false);
  const [csvExportedFeedback, setCsvExportedFeedback] = useState<boolean>(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadCalendar = async () => {
      try {
        const res = await fetch(apiUrl('/api/economic-calendar'), { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { events?: FallbackCalendarEvent[] };
        if (Array.isArray(json.events) && json.events.length > 0 && !cancelled) {
          setCalendarEvents(json.events);
        }
      } catch {
        // Keep local fallback calendar events
      }
    };
    void loadCalendar();
    const timer = window.setInterval(() => void loadCalendar(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // 1. Killzone Session Radar status
  const sessionRadar = useMemo(() => {
    const d = new Date(nowMs);
    const utcMins = d.getUTCHours() * 60 + d.getUTCMinutes();
    const utcSecs = d.getUTCSeconds();
    const nowTotalSecs = utcMins * 60 + utcSecs;

    const sessions = KILLZONE_SESSIONS.map((s) => {
      const isActive = utcMins >= s.startUtcMin && utcMins < s.endUtcMin;
      const startSecs = s.startUtcMin * 60;
      const endSecs = s.endUtcMin * 60;
      const remainingSecs = isActive
        ? endSecs - nowTotalSecs
        : utcMins < s.startUtcMin
          ? startSecs - nowTotalSecs
          : 24 * 3600 - nowTotalSecs + startSecs;
      return {
        ...s,
        isActive,
        countdown: formatCountdownSeconds(remainingSecs),
      };
    });

    const activeList = sessions.filter((s) => s.isActive);
    const volatilityScore =
      activeList.some((s) => s.id === 'overlap')
        ? 92
        : activeList.some((s) => s.id === 'ny_open' || s.id === 'london')
          ? 78
          : activeList.some((s) => s.id === 'asian')
            ? 38
            : 28;
    const volatilityLabel =
      volatilityScore >= 85
        ? 'Peak Liquidity (Overlap)'
        : volatilityScore >= 70
          ? 'High Institutional Flow'
          : 'Off-Peak / Consolidation';

    return { sessions, activeList, volatilityScore, volatilityLabel };
  }, [nowMs]);

  // 2. Next High-Impact News Spike Shield (from real live/upcoming calendar)
  const spikeShield = useMemo(() => {
    const cutoff = nowMs - 15 * 60_000;
    const upcomingHigh = calendarEvents
      .filter((ev) => ev.impact === 'High' && (ev.timestampMs ?? 0) >= cutoff)
      .sort((a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0));
    const nextEvent = upcomingHigh[0] ?? calendarEvents[0] ?? null;
    const eventMs = nextEvent?.timestampMs ?? nowMs + 3600_000;
    const diffSec = Math.round((eventMs - nowMs) / 1000);
    const isImminent = diffSec > -900 && diffSec <= 1800; // within 30m before or 15m after release
    const isLiveWindow = diffSec <= 0 && diffSec > -900;
    return {
      nextEvent,
      diffSec,
      countdownText: diffSec <= 0 ? 'RELEASE WINDOW' : formatCountdownSeconds(diffSec),
      isImminent,
      isLiveWindow,
    };
  }, [calendarEvents, nowMs]);

  // 3. 1-Tap Smart Risk & Lot Size Calculator
  const calcResult = useMemo(() => {
    const spec = DEMO_SYMBOL_SPECS[calcSymbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    const equity = Math.max(1, demoMetrics.equity > 0 ? demoMetrics.equity : demoAccount.balance);
    const parsedSl = Math.max(0.0001, Number.parseFloat(calcSlInput) || 1);
    const priceMove = isPipBasedFx(calcSymbol) ? parsedSl * spec.pipSize : parsedSl;
    const dollarRisk = (equity * calcRiskPct) / 100;
    const rawLots = dollarRisk / Math.max(1e-6, priceMove * spec.contractSize);
    const safeLots = Math.max(0.01, Math.min(100, Number(rawLots.toFixed(2))));
    const markPrice = liveSymbolPrices[calcSymbol] ?? spec.defaultPrice;
    const requiredMargin = calcRequiredMargin(calcSymbol, safeLots, markPrice, LOCKED_DEMO_LEVERAGE);
    const fitsMargin = requiredMargin <= Math.max(0, demoMetrics.freeMargin);
    const actualRiskUsd = Number((safeLots * spec.contractSize * priceMove).toFixed(2));
    const target2RUsd = Number((actualRiskUsd * 2).toFixed(2));
    const target3RUsd = Number((actualRiskUsd * 3).toFixed(2));
    return {
      spec,
      equity,
      priceMove,
      safeLots,
      requiredMargin,
      fitsMargin,
      actualRiskUsd,
      target2RUsd,
      target3RUsd,
      markPrice,
    };
  }, [calcSymbol, calcRiskPct, calcSlInput, demoMetrics.equity, demoMetrics.freeMargin, demoAccount.balance, liveSymbolPrices]);

  const handleSelectCalcSymbol = (sym: SmcSymbol) => {
    setCalcSymbol(sym);
    setCalcSlInput(defaultSlDistanceForSymbol(sym));
    setLotAppliedFeedback(false);
  };

  const handleApplyLot = () => {
    onChangeDemoDefaultLot(calcResult.safeLots);
    setLotAppliedFeedback(true);
    window.setTimeout(() => setLotAppliedFeedback(false), 2200);
  };

  // 4. Pro Performance Analytics & CSV Export
  const perfStats = useMemo(
    () => computeDemoPerformanceStats(demoAccount.history, demoAccount.balance),
    [demoAccount.history, demoAccount.balance]
  );

  const avgRMultiple = useMemo(() => {
    const rList = demoAccount.history
      .map((t) => t.rMultiple)
      .filter((r): r is number => typeof r === 'number' && Number.isFinite(r));
    if (rList.length === 0) return 0;
    return Number((rList.reduce((s, r) => s + r, 0) / rList.length).toFixed(2));
  }, [demoAccount.history]);

  const handleExportCsv = () => {
    const headers = [
      'TradeID',
      'Symbol',
      'Side',
      'Lots',
      'EntryPrice',
      'ClosePrice',
      'NetPnL_USD',
      'RMultiple',
      'OpenedAt_IST',
      'ClosedAt_IST',
      'Note',
    ];
    const fmtIst = (ts?: number) =>
      ts
        ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })
        : '';

    const rows = demoAccount.history.map((tr) =>
      [
        tr.id,
        tr.symbol,
        tr.side,
        tr.lots.toFixed(2),
        tr.entryPrice,
        tr.closePrice,
        tr.pnl.toFixed(2),
        tr.rMultiple ?? '',
        fmtIst(tr.openedAt),
        fmtIst(tr.closedAt),
        tr.note ?? tr.aiReview ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tredaura_trades_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setCsvExportedFeedback(true);
    window.setTimeout(() => setCsvExportedFeedback(false), 2200);
  };

  const istNowLabel = new Date(nowMs).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  return (
    <main className="flex-1 min-h-0 overflow-y-auto bg-white text-slate-900 pb-24">
      <div className="mx-auto max-w-5xl px-3 sm:px-5 py-3.5 sm:py-5 space-y-4">
        {/* Clean Institutional Header */}
        <section className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                TREDAURA Pro Desk
              </h1>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-slate-600">
                {istNowLabel} IST
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Killzone Radar · News Spike Shield · Smart Risk Calculator · Performance &amp; CSV Export
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenDemoDrawer}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 text-xs font-medium text-slate-800 cursor-pointer whitespace-nowrap"
            >
              <span className="text-slate-500">Equity</span>
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatUsd(demoMetrics.equity)}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenTerms}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-slate-500" />
              <span>Terms</span>
            </button>
          </div>
        </section>

        {/* 1. News Spike Shield & Killzone Session Radar */}
        <section
          aria-label="News Spike Shield and Killzone Session Radar"
          className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#2563EB] shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                News Spike Shield &amp; Killzone Session Radar
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono-tabular text-[11px] font-semibold ${
                  sessionRadar.volatilityScore >= 70
                    ? 'bg-emerald-50 text-[#059669]'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                <Activity className="h-3 w-3 shrink-0" />
                <span>{sessionRadar.volatilityLabel}</span>
              </span>
            </div>
          </div>

          {/* Live Volatility Meter Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono-tabular">
              <span className="text-slate-500">Session Institutional Liquidity Index</span>
              <span className="font-semibold text-slate-900">{sessionRadar.volatilityScore}/100</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  sessionRadar.volatilityScore >= 75
                    ? 'bg-[#059669]'
                    : sessionRadar.volatilityScore >= 50
                      ? 'bg-[#F59E0B]'
                      : 'bg-slate-400'
                }`}
                style={{ width: `${sessionRadar.volatilityScore}%` }}
              />
            </div>
          </div>

          {/* 4-Column Killzone Session Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {sessionRadar.sessions.map((s) => (
              <div
                key={s.id}
                className={`rounded-xl border p-2.5 space-y-1 transition-colors ${
                  s.isActive
                    ? 'border-emerald-300 bg-emerald-50/60'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-slate-900 truncate">{s.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono-tabular text-[9.5px] font-bold uppercase whitespace-nowrap ${
                      s.isActive ? 'bg-[#059669] text-white' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {s.isActive ? 'ACTIVE' : 'NEXT'}
                  </span>
                </div>
                <div className="font-mono-tabular text-[11px] text-slate-600">{s.istWindow}</div>
                <div className="flex items-center justify-between gap-1 pt-0.5 text-[10.5px] font-mono-tabular">
                  <span className="text-slate-500 truncate">{s.liquidityLabel}</span>
                  <span className="font-semibold text-slate-900 shrink-0">{s.countdown}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Active High-Impact News Spike Shield Banner */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 ${
              spikeShield.isImminent
                ? 'border-rose-200 bg-rose-50/70'
                : 'border-slate-200 bg-slate-50/80'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <ShieldAlert
                className={`h-4 w-4 mt-0.5 shrink-0 ${
                  spikeShield.isImminent ? 'text-[#E11D48]' : 'text-[#059669]'
                }`}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-[10.5px] font-bold uppercase tracking-wide ${
                      spikeShield.isImminent ? 'text-[#E11D48]' : 'text-[#059669]'
                    }`}
                  >
                    {spikeShield.isImminent
                      ? 'Spike Shield Active · High Spread Risk'
                      : 'News Spike Shield · Clear Window'}
                  </span>
                  {spikeShield.nextEvent && (
                    <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-slate-700">
                      {spikeShield.nextEvent.currency} ·{' '}
                      {new Date(spikeShield.nextEvent.timestampMs).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })}{' '}
                      IST
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs font-medium text-slate-800 truncate">
                  {spikeShield.nextEvent
                    ? `Next Red Impact: ${spikeShield.nextEvent.title} (Fcst: ${spikeShield.nextEvent.forecast ?? 'TBD'} · Prev: ${spikeShield.nextEvent.previous ?? 'TBD'})`
                    : 'No immediate High-Impact releases detected.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono-tabular text-xs font-bold text-slate-900">
                {spikeShield.countdownText}
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('news')}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
              >
                <span>News Feed</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* 2. 1-Tap Smart Risk & Lot Size Calculator */}
        <section
          aria-label="1-Tap Smart Risk and Lot Size Calculator"
          className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[#059669] shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                1-Tap Smart Risk &amp; Lot Size Calculator
              </h2>
            </div>
            <span className="font-mono-tabular text-[11px] text-slate-500">
              Current Terminal Lot: <strong className="text-slate-900">{demoAccount.defaultLot.toFixed(2)}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Symbol Picker */}
            <div className="space-y-1">
              <label htmlFor="prodesk-symbol" className="block text-[11px] font-semibold uppercase text-slate-500">
                Instrument
              </label>
              <select
                id="prodesk-symbol"
                value={calcSymbol}
                onChange={(e) => handleSelectCalcSymbol(e.target.value as SmcSymbol)}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-slate-400"
              >
                {CALCULATOR_SYMBOLS.map((sym) => (
                  <option key={sym} value={sym}>
                    {DEMO_SYMBOL_SPECS[sym].shortLabel} (Live ${ (liveSymbolPrices[sym] ?? DEMO_SYMBOL_SPECS[sym].defaultPrice).toFixed(DEMO_SYMBOL_SPECS[sym].precision) })
                  </option>
                ))}
              </select>
            </div>

            {/* Risk % Selector */}
            <div className="space-y-1">
              <span className="block text-[11px] font-semibold uppercase text-slate-500">
                Account Risk % ({formatUsd(calcResult.equity)})
              </span>
              <div className="grid grid-cols-5 gap-1">
                {[0.25, 0.5, 1, 1.5, 2].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setCalcRiskPct(pct)}
                    className={`h-9 rounded-lg border font-mono-tabular text-xs font-semibold cursor-pointer transition-colors ${
                      calcRiskPct === pct
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* SL Points Input */}
            <div className="space-y-1">
              <label htmlFor="prodesk-sl" className="block text-[11px] font-semibold uppercase text-slate-500">
                Stop-Loss Distance ({isPipBasedFx(calcSymbol) ? 'Pips' : 'Price Pts'})
              </label>
              <input
                id="prodesk-sl"
                type="number"
                min="0.01"
                step="any"
                value={calcSlInput}
                onChange={(e) => setCalcSlInput(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono-tabular text-xs font-semibold text-slate-900 focus:outline-none focus:border-slate-400"
              />
            </div>
          </div>

          {/* Calculated Output Summary + 1-Tap Apply */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 min-w-[220px] font-mono-tabular">
              <div>
                <span className="block text-[10px] uppercase text-slate-500">Safe Lot Size</span>
                <span className="text-base font-bold text-slate-900">{calcResult.safeLots.toFixed(2)} Lots</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-slate-500">Max Risk ($)</span>
                <span className="text-sm font-semibold text-[#E11D48]">-{formatUsd(calcResult.actualRiskUsd)}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-slate-500">Target (1:2R / 1:3R)</span>
                <span className="text-sm font-semibold text-[#059669]">
                  +{formatUsd(calcResult.target2RUsd)} / +{formatUsd(calcResult.target3RUsd)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-slate-500">Est. Margin</span>
                <span
                  className={`text-sm font-semibold ${
                    calcResult.fitsMargin ? 'text-slate-900' : 'text-[#E11D48]'
                  }`}
                >
                  {formatUsd(calcResult.requiredMargin)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleApplyLot}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#059669] hover:brightness-105 px-4 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              {lotAppliedFeedback ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Lot {calcResult.safeLots.toFixed(2)} Applied</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>1-Tap Apply {calcResult.safeLots.toFixed(2)} Lot</span>
                </>
              )}
            </button>
          </div>
        </section>

        {/* 3. Pro Performance Analytics & CSV Trade Export */}
        <section
          aria-label="Pro Performance Analytics and CSV Export"
          className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-slate-900 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                Pro Performance Analytics &amp; CSV Trade Export
              </h2>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-900 hover:bg-slate-800 px-3 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              {csvExportedFeedback ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>CSV Downloaded</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Trades CSV ({demoAccount.history.length})</span>
                </>
              )}
            </button>
          </div>

          {/* 5-Metric Analytics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono-tabular">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <span className="block text-[10px] uppercase text-slate-500">Net Realized PnL</span>
              <span
                className={`text-sm font-bold ${
                  perfStats.netPnl >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                }`}
              >
                {formatUsd(perfStats.netPnl, true)}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <span className="block text-[10px] uppercase text-slate-500">Win Rate</span>
              <span className="text-sm font-bold text-slate-900">
                {perfStats.winRatePct.toFixed(1)}% ({perfStats.wins}W/{perfStats.losses}L)
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <span className="block text-[10px] uppercase text-slate-500">Profit Factor</span>
              <span className="text-sm font-bold text-slate-900">{perfStats.profitFactor.toFixed(2)}</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <span className="block text-[10px] uppercase text-slate-500">Avg R-Multiple</span>
              <span className="text-sm font-bold text-slate-900">
                {avgRMultiple >= 0 ? `+${avgRMultiple}R` : `${avgRMultiple}R`}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 col-span-2 sm:col-span-1">
              <span className="block text-[10px] uppercase text-slate-500">Peak Drawdown</span>
              <span className="text-sm font-bold text-[#E11D48]">
                {demoMetrics.drawdownFromPeakPct.toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Recent Closed Trades Log */}
          {demoAccount.history.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs font-mono-tabular">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 font-semibold">Pair</th>
                    <th className="py-2 px-2.5 font-semibold">Side</th>
                    <th className="py-2 px-2.5 font-semibold">Lot</th>
                    <th className="py-2 px-2.5 font-semibold">Entry → Close</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Net PnL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {demoAccount.history.slice(0, 6).map((tr) => {
                    const prec = DEMO_SYMBOL_SPECS[tr.symbol]?.precision ?? 2;
                    return (
                      <tr key={tr.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-2.5 font-semibold text-slate-900 whitespace-nowrap">
                          {DEMO_SYMBOL_SPECS[tr.symbol]?.shortLabel ?? tr.symbol}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              tr.side === 'BUY' ? 'text-[#059669]' : 'text-[#E11D48]'
                            }`}
                          >
                            {tr.side}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-slate-700">{tr.lots.toFixed(2)}</td>
                        <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                          {tr.entryPrice.toFixed(prec)} → {tr.closePrice.toFixed(prec)}
                        </td>
                        <td
                          className={`py-2 px-2.5 text-right font-bold whitespace-nowrap ${
                            tr.pnl >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                          }`}
                        >
                          {formatUsd(tr.pnl, true)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-5 px-4 text-center text-xs text-slate-500">
              No closed trades recorded yet. Execute a 1-Tap AI Signal or Terminal order to track live Win Rate, Profit Factor, and CSV exports.
            </div>
          )}

          {/* Institutional Terms & Disclosure Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
            <span>Simulated execution desk · Risk &amp; compliance terms apply.</span>
            <button
              type="button"
              onClick={onOpenTerms}
              className="font-semibold text-slate-800 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
            >
              Read TREDAURA Terms &amp; Conditions
            </button>
          </div>
        </section>
      </div>
    </main>
  );
};
