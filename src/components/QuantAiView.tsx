import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Flame,
  RefreshCw,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react';
import type { AppTab } from '../types/news';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import { apiUrl } from '../utils/apiConfig';
import {
  getUnifiedSignal,
  subscribeUnifiedSignal,
  type GoldBotSignalOutput,
} from '../utils/goldBotEngine';
import {
  runApexQuantEngine,
  type QuantCandle,
  type QuantDepthLevel,
} from '../utils/apexQuantEngine';
import type { ExecuteOrderOptions, SmcSymbol } from './ProSmcTerminal';

interface QuantAiViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  demoDefaultLot: number;
  onExecuteDemoOrder: (
    sym: SmcSymbol,
    side: 'BUY' | 'SELL',
    lots: number,
    opts?: ExecuteOrderOptions
  ) => string | null;
  onSelectSymbol: (symbol: SmcSymbol) => void;
  onNavigateTab: (tab: AppTab) => void;
}

const QUANT_SYMBOLS: SmcSymbol[] = [
  'XAUUSD',
  'BTCUSDT',
  'XAGUSD',
  'USOIL',
  'EURUSD',
  'NIFTY50',
];

const CRYPTO_DEPTH_SYMBOLS = new Set<SmcSymbol>([
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
]);

function tvToSmcLabel(sym: SmcSymbol): string {
  return DEMO_SYMBOL_SPECS[sym]?.shortLabel ?? sym;
}

export const QuantAiView: React.FC<QuantAiViewProps> = ({
  activeSymbol,
  liveSymbolPrices,
  demoDefaultLot,
  onExecuteDemoOrder,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [symbol, setSymbol] = useState<SmcSymbol>(() =>
    QUANT_SYMBOLS.includes(activeSymbol) ? activeSymbol : 'XAUUSD'
  );
  const [candles, setCandles] = useState<QuantCandle[]>([]);
  const [eurCandles, setEurCandles] = useState<QuantCandle[]>([]);
  const [dxySpot, setDxySpot] = useState<number | null>(null);
  const [realBids, setRealBids] = useState<QuantDepthLevel[]>([]);
  const [realAsks, setRealAsks] = useState<QuantDepthLevel[]>([]);
  const [depthSource, setDepthSource] = useState<'BINANCE_L2' | 'FLOW_EST'>('FLOW_EST');
  const [loading, setLoading] = useState<boolean>(false);
  const [executedFlash, setExecutedFlash] = useState<'BUY' | 'SELL' | null>(null);
  const [unifiedSig, setUnifiedSig] = useState<GoldBotSignalOutput | null>(() =>
    getUnifiedSignal(`${symbol}:15m`) ??
    getUnifiedSignal(`${symbol}:5m`) ??
    getUnifiedSignal(`${symbol}:1h`) ??
    getUnifiedSignal(`${symbol}:1m`) ??
    null
  );

  // Sync if user changes activeSymbol elsewhere
  useEffect(() => {
    if (QUANT_SYMBOLS.includes(activeSymbol) && activeSymbol !== symbol) {
      setSymbol(activeSymbol);
    }
  }, [activeSymbol, symbol]);

  // Subscribe to AI Analysis unified 12-indicator signal store in real time
  useEffect(() => {
    const pickBest = () =>
      getUnifiedSignal(`${symbol}:15m`) ??
      getUnifiedSignal(`${symbol}:5m`) ??
      getUnifiedSignal(`${symbol}:1h`) ??
      getUnifiedSignal(`${symbol}:1m`) ??
      null;

    setUnifiedSig(pickBest());
    return subscribeUnifiedSignal((key, sig) => {
      if (key.startsWith(`${symbol}:`)) {
        setUnifiedSig(sig);
      }
    });
  }, [symbol]);

  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const scheduleFlush = useCallback((fn: () => void) => {
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      fn();
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const fetchQuantFeeds = useCallback(
    async (targetSym: SmcSymbol, showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const [symRes, eurRes, calRes] = await Promise.allSettled([
          fetch(apiUrl(`/api/klines?symbol=${encodeURIComponent(targetSym)}&interval=15m&limit=120`), {
            cache: 'no-store',
          }),
          fetch(apiUrl('/api/klines?symbol=EURUSD&interval=15m&limit=60'), { cache: 'no-store' }),
          fetch(apiUrl('/api/calendar-impact'), { cache: 'no-store' }),
        ]);

        let nextCandles: QuantCandle[] = [];
        if (symRes.status === 'fulfilled' && symRes.value.ok) {
          const json = (await symRes.value.json()) as { candles?: QuantCandle[] };
          if (Array.isArray(json.candles)) nextCandles = json.candles;
        }

        let nextEur: QuantCandle[] = [];
        if (eurRes.status === 'fulfilled' && eurRes.value.ok) {
          const json = (await eurRes.value.json()) as { candles?: QuantCandle[] };
          if (Array.isArray(json.candles)) nextEur = json.candles;
        }

        let nextDxySpot: number | null = null;
        if (calRes.status === 'fulfilled' && calRes.value.ok) {
          const json = (await calRes.value.json()) as { dxySpotPrice?: number | null };
          if (
            typeof json.dxySpotPrice === 'number' &&
            Number.isFinite(json.dxySpotPrice) &&
            json.dxySpotPrice > 0
          ) {
            nextDxySpot = json.dxySpotPrice;
          }
        }

        let fetchedBids: QuantDepthLevel[] = [];
        let fetchedAsks: QuantDepthLevel[] = [];
        let src: 'BINANCE_L2' | 'FLOW_EST' = 'FLOW_EST';

        if (CRYPTO_DEPTH_SYMBOLS.has(targetSym)) {
          try {
            const dRes = await fetch(
              `https://api.binance.com/api/v3/depth?symbol=${targetSym}&limit=8`,
              { cache: 'no-store' }
            );
            if (dRes.ok) {
              const dJson = (await dRes.json()) as {
                bids?: Array<[string, string]>;
                asks?: Array<[string, string]>;
              };
              const bRaw = (dJson.bids ?? []).slice(0, 6).map(([p, q]) => ({
                price: Number.parseFloat(p),
                qty: Number.parseFloat(q),
              }));
              const aRaw = (dJson.asks ?? []).slice(0, 6).map(([p, q]) => ({
                price: Number.parseFloat(p),
                qty: Number.parseFloat(q),
              }));
              const maxQ = Math.max(
                1e-6,
                ...bRaw.map((x) => x.qty),
                ...aRaw.map((x) => x.qty)
              );
              if (bRaw.length > 0 && aRaw.length > 0) {
                fetchedBids = bRaw.map((x) => ({
                  ...x,
                  pct: Math.round((x.qty / maxQ) * 100),
                }));
                fetchedAsks = aRaw.map((x) => ({
                  ...x,
                  pct: Math.round((x.qty / maxQ) * 100),
                }));
                src = 'BINANCE_L2';
              }
            }
          } catch {
            // Silent fallback to candle-based flow engine
          }
        }

        scheduleFlush(() => {
          if (nextCandles.length > 0) setCandles(nextCandles);
          if (nextEur.length > 0) setEurCandles(nextEur);
          if (nextDxySpot !== null) setDxySpot(nextDxySpot);
          setRealBids(fetchedBids);
          setRealAsks(fetchedAsks);
          setDepthSource(src);
        });
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [scheduleFlush]
  );

  useEffect(() => {
    void fetchQuantFeeds(symbol, true);
    const id = window.setInterval(() => void fetchQuantFeeds(symbol, false), 12_000);
    return () => window.clearInterval(id);
  }, [symbol, fetchQuantFeeds]);

  const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const prec = spec.precision;
  const lastCandleClose = candles.length > 0 ? candles[candles.length - 1].close : null;
  const liveSpot =
    (typeof liveSymbolPrices[symbol] === 'number' &&
    Number.isFinite(liveSymbolPrices[symbol]) &&
    (liveSymbolPrices[symbol] as number) > 0
      ? (liveSymbolPrices[symbol] as number)
      : lastCandleClose) ?? null;

  // Run all 26 institutional algorithms silently in background
  const apex = useMemo(
    () =>
      runApexQuantEngine({
        symbol,
        precision: prec,
        liveSpot,
        candles,
        eurCandles,
        dxySpot,
        realBids,
        realAsks,
        depthSource,
        unifiedSig,
      }),
    [symbol, prec, liveSpot, candles, eurCandles, dxySpot, realBids, realAsks, depthSource, unifiedSig]
  );

  const executeSide: 'BUY' | 'SELL' | null =
    apex.quantSide === 'BUY' || apex.quantSide === 'SELL'
      ? apex.quantSide
      : apex.bullishAlgos > apex.bearishAlgos
        ? 'BUY'
        : apex.bearishAlgos > apex.bullishAlgos
          ? 'SELL'
          : null;

  const canExecute = apex.hasData && apex.entry > 0 && executeSide !== null;

  const handleOneTapExecute = () => {
    if (!canExecute || !executeSide) return;
    const ok = onExecuteDemoOrder(symbol, executeSide, demoDefaultLot, {
      executionPrice: apex.entry,
      sl: apex.sl,
      tp: apex.tp1,
      tp2: apex.tp2,
      partialAtTp1: true,
      autoBreakeven: true,
      note: apex.godModeConfirmed
        ? `GOD-MODE A+ Quant (${apex.confluencePct}%)`
        : `Quant AI (${apex.confluencePct}%)`,
    });
    if (ok) {
      setExecutedFlash(executeSide);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setExecutedFlash(null), 2200);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#0F172A] pb-6">
      <div className="mx-auto max-w-2xl px-3 sm:px-4 py-3 space-y-3">
        {/* Slim Header */}
        <header className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0">
              <BrainCircuit className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                  Quant AI
                </h1>
                <span className="font-mono-tabular text-xs font-bold text-slate-900">
                  {liveSpot !== null ? liveSpot.toFixed(prec) : 'Syncing...'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {apex.algoCount} Institutional Algos Running Silently
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchQuantFeeds(symbol, true)}
              disabled={loading}
              aria-label="Refresh Quant AI"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectSymbol(symbol);
                onNavigateTab('terminal');
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              <span>Chart</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Compact Symbol Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {QUANT_SYMBOLS.map((sym) => {
            const active = sym === symbol;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  setSymbol(sym);
                  onSelectSymbol(sym);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {tvToSmcLabel(sym)}
              </button>
            );
          })}
        </div>

        {/* CARD 1: Dual-AI Master Verdict */}
        <section
          aria-label="Dual-AI Master Verdict"
          className={`rounded-2xl border p-4 space-y-3 transition-colors ${
            apex.godModeConfirmed
              ? apex.quantSide === 'BUY'
                ? 'border-emerald-300 bg-emerald-50/50'
                : 'border-rose-300 bg-rose-50/50'
              : apex.isDivergent
                ? 'border-amber-300 bg-amber-50/40'
                : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${
                    apex.godModeConfirmed
                      ? apex.quantSide === 'BUY'
                        ? 'text-[#059669]'
                        : 'text-[#E11D48]'
                      : 'text-slate-500'
                  }`}
                />
                <span>Dual-AI Master Verdict</span>
              </div>
              <h2
                className={`mt-1 text-base sm:text-lg font-extrabold tracking-tight leading-tight ${
                  apex.godModeConfirmed
                    ? apex.quantSide === 'BUY'
                      ? 'text-[#059669]'
                      : 'text-[#E11D48]'
                    : apex.isDivergent
                      ? 'text-amber-700'
                      : 'text-slate-900'
                }`}
              >
                {apex.godModeConfirmed
                  ? `GOD-MODE A+ CONFIRMED · ${apex.quantSide}`
                  : apex.isDivergent
                    ? 'DIVERGENT — WAIT CONFIRMATION'
                    : apex.quantSide !== 'WAIT'
                      ? `QUANT BIAS: ${apex.quantSide} (SYNC 1H)`
                      : 'WAITING A+ CONFLUENCE'}
              </h2>
            </div>

            <div className="text-right shrink-0">
              <span className="block text-[10px] font-semibold uppercase text-slate-500">
                Confluence
              </span>
              <span className="font-mono-tabular text-lg font-extrabold text-slate-900">
                {apex.hasData ? `${apex.confluencePct}%` : '--'}
              </span>
            </div>
          </div>

          {/* 3 Compact Sync Indicators */}
          <div className="grid grid-cols-3 gap-2 font-mono-tabular text-[11px]">
            <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-center">
              <span className="block text-[9px] uppercase text-slate-500">AI Analysis</span>
              <span
                className={`font-bold ${
                  apex.aiSide === 'BUY'
                    ? 'text-[#059669]'
                    : apex.aiSide === 'SELL'
                      ? 'text-[#E11D48]'
                      : 'text-slate-700'
                }`}
              >
                {apex.aiSide}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-center">
              <span className="block text-[9px] uppercase text-slate-500">Quant ({apex.algoCount})</span>
              <span
                className={`font-bold ${
                  apex.quantSide === 'BUY'
                    ? 'text-[#059669]'
                    : apex.quantSide === 'SELL'
                      ? 'text-[#E11D48]'
                      : 'text-slate-700'
                }`}
              >
                {apex.quantSide}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-center">
              <span className="block text-[9px] uppercase text-slate-500">1H HTF</span>
              <span
                className={`font-bold ${
                  apex.htf1hBias === 'BULLISH'
                    ? 'text-[#059669]'
                    : apex.htf1hBias === 'BEARISH'
                      ? 'text-[#E11D48]'
                      : 'text-slate-700'
                }`}
              >
                {apex.htf1hBias === 'BULLISH'
                  ? 'BULL'
                  : apex.htf1hBias === 'BEARISH'
                    ? 'BEAR'
                    : 'WAIT'}
              </span>
            </div>
          </div>

          {/* Exact Levels Grid */}
          <div className="grid grid-cols-4 gap-1.5 font-mono-tabular text-center">
            <div className="rounded-xl border border-slate-200 bg-white px-2 py-2">
              <span className="block text-[9.5px] font-semibold uppercase text-slate-500">
                Entry
              </span>
              <span className="block mt-0.5 text-[11.5px] sm:text-xs font-bold text-slate-900">
                {apex.hasData ? apex.entry.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-2 py-2">
              <span className="block text-[9.5px] font-semibold uppercase text-[#E11D48]">SL</span>
              <span className="block mt-0.5 text-[11.5px] sm:text-xs font-bold text-[#B91C1C]">
                {apex.hasData ? apex.sl.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-2 py-2">
              <span className="block text-[9.5px] font-semibold uppercase text-[#059669]">TP1</span>
              <span className="block mt-0.5 text-[11.5px] sm:text-xs font-bold text-[#047857]">
                {apex.hasData ? apex.tp1.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-2 py-2">
              <span className="block text-[9.5px] font-semibold uppercase text-[#059669]">TP2</span>
              <span className="block mt-0.5 text-[11.5px] sm:text-xs font-bold text-[#065F46]">
                {apex.hasData ? apex.tp2.toFixed(prec) : '--'}
              </span>
            </div>
          </div>

          {/* 1-line Plain Hindi Reason */}
          <p className="text-[12.5px] font-medium text-slate-700 leading-snug">
            {apex.hindiReason}
          </p>

          {/* 1-Tap Execute Button */}
          <button
            type="button"
            disabled={!canExecute}
            onClick={handleOneTapExecute}
            className={`w-full min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed ${
              executeSide === 'SELL'
                ? 'bg-[#E11D48] hover:bg-[#BE123C]'
                : 'bg-[#059669] hover:bg-[#047857]'
            }`}
          >
            {executedFlash ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>{executedFlash} Order Executed · SL &amp; TP Placed</span>
              </>
            ) : (
              <>
                <Zap className="h-4 w-4" />
                <span>
                  1-Tap Execute {executeSide ?? ''} · {demoDefaultLot} Lot ({apex.rrLabel})
                </span>
              </>
            )}
          </button>
        </section>

        {/* CARD 2: Liquidation Heatmap & Stop-Hunt Zones */}
        <section
          aria-label="Liquidation Heatmap and Stop-Hunt Zones"
          className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Target className="h-4 w-4 text-[#E11D48]" />
              <h2 className="text-sm font-bold text-slate-900">
                Liquidation Heatmap &amp; Stop-Hunt Zones
              </h2>
            </div>
            <span className="font-mono-tabular text-[10.5px] font-semibold text-slate-500">
              ATR {apex.hasData ? apex.atr.toFixed(prec) : '--'}
            </span>
          </div>

          <div className="space-y-1.5 font-mono-tabular text-xs">
            <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5">
              <span className="font-semibold text-[#E11D48]">BSL Deep Liq Pool</span>
              <span className="font-bold text-slate-900">
                {apex.hasData ? apex.bslDeep.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
              <span className="font-semibold text-amber-800">Near Stop-Hunt</span>
              <span className="font-bold text-slate-900">
                {apex.hasData ? apex.nearStopHunt.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-900 bg-slate-900 px-3 py-2.5 text-white">
              <span className="font-semibold">Live Spot Price</span>
              <span className="font-bold">
                {liveSpot !== null ? liveSpot.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
              <span className="font-semibold text-[#059669]">SSL Deep Liq Pool</span>
              <span className="font-bold text-slate-900">
                {apex.hasData ? apex.sslDeep.toFixed(prec) : '--'}
              </span>
            </div>
          </div>
        </section>

        {/* CARD 3: Institutional Orderflow & Squeeze Meter */}
        <section
          aria-label="Institutional Orderflow and Squeeze Meter"
          className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-slate-900" />
              <h2 className="text-sm font-bold text-slate-900">
                Institutional Orderflow &amp; Squeeze Meter
              </h2>
            </div>
            <span className="font-mono-tabular text-[10px] font-semibold text-slate-500">
              {apex.bullishAlgos}B · {apex.bearishAlgos}S
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono-tabular text-xs font-bold">
              <span className="text-[#059669]">Smart Money Buy {apex.smartMoneyBuyPct}%</span>
              <span className="text-[#E11D48]">Sell {apex.smartMoneySellPct}%</span>
            </div>
            <div className="h-3 w-full rounded-full overflow-hidden bg-slate-100 flex">
              <div
                className="h-full bg-[#059669] transition-all duration-300"
                style={{ width: `${apex.smartMoneyBuyPct}%` }}
              />
              <div
                className="h-full bg-[#E11D48] transition-all duration-300"
                style={{ width: `${apex.smartMoneySellPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 font-mono-tabular text-[11px] font-bold ${
                apex.squeezeStatus === 'SQUEEZE ACTIVE'
                  ? 'bg-amber-100 text-amber-800'
                  : apex.squeezeStatus === 'EXPANSION LIVE'
                    ? 'bg-emerald-100 text-[#059669]'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              Volatility Squeeze: {apex.squeezeStatus}
            </span>

            <span
              className={`inline-flex items-center rounded-full px-3 py-1 font-mono-tabular text-[11px] font-bold ${
                apex.trapAlert === 'LONGS TRAPPED'
                  ? 'bg-rose-100 text-[#E11D48]'
                  : apex.trapAlert === 'SHORTS TRAPPED'
                    ? 'bg-emerald-100 text-[#059669]'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              Trap Alert: {apex.trapAlert}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
