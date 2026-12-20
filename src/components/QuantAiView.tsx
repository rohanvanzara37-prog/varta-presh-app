import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Flame,
  Globe2,
  Lock,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react';
import type { AppTab } from '../types/news';
import { DEMO_SYMBOL_SPECS, type DemoClosedTrade } from '../utils/demoAccount';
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
import { syncClosedTradesToGuard } from '../utils/sniperGuardEngine';
import { runAdversarialMmEngine } from '../utils/adversarialMmEngine';
import {
  OMNI_SCAN_SYMBOLS,
  runOmniMarketScanner,
  type OmniMarketDataset,
} from '../utils/omniMarketScanner';
import type { ExecuteOrderOptions, SmcSymbol } from './ProSmcTerminal';

interface QuantAiViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  demoDefaultLot: number;
  demoHistory?: DemoClosedTrade[];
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
  demoHistory = [],
  onExecuteDemoOrder,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [symbol, setSymbol] = useState<SmcSymbol>(() =>
    QUANT_SYMBOLS.includes(activeSymbol) ? activeSymbol : 'XAUUSD'
  );
  const [candles, setCandles] = useState<QuantCandle[]>([]);
  const [tf1hCandles, setTf1hCandles] = useState<QuantCandle[]>([]);
  const [tf4hCandles, setTf4hCandles] = useState<QuantCandle[]>([]);
  const [eurCandles, setEurCandles] = useState<QuantCandle[]>([]);
  const [dxySpot, setDxySpot] = useState<number | null>(null);
  const [realBids, setRealBids] = useState<QuantDepthLevel[]>([]);
  const [realAsks, setRealAsks] = useState<QuantDepthLevel[]>([]);
  const [depthSource, setDepthSource] = useState<'BINANCE_L2' | 'FLOW_EST'>('FLOW_EST');
  const [omniDatasets, setOmniDatasets] = useState<OmniMarketDataset[]>([]);
  const [executedFlash, setExecutedFlash] = useState<'BUY' | 'SELL' | null>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [guardTick, setGuardTick] = useState<number>(0);
  const [unifiedSig, setUnifiedSig] = useState<GoldBotSignalOutput | null>(() =>
    getUnifiedSignal(`${symbol}:15m`) ??
    getUnifiedSignal(`${symbol}:5m`) ??
    getUnifiedSignal(`${symbol}:1h`) ??
    getUnifiedSignal(`${symbol}:1m`) ??
    null
  );

  // Sync closed trades into localStorage Self-Learning Streak Guard
  useEffect(() => {
    if (demoHistory.length > 0) {
      syncClosedTradesToGuard(demoHistory);
      setGuardTick((t) => t + 1);
    }
  }, [demoHistory]);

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
    async (targetSym: SmcSymbol) => {
      try {
        const enc = encodeURIComponent(targetSym);
        const [sym15Res, sym1hRes, sym4hRes, eurRes, calRes] = await Promise.allSettled([
          fetch(apiUrl(`/api/klines?symbol=${enc}&interval=15m&limit=500`), { cache: 'no-store' }),
          fetch(apiUrl(`/api/klines?symbol=${enc}&interval=1h&limit=100`), { cache: 'no-store' }),
          fetch(apiUrl(`/api/klines?symbol=${enc}&interval=4h&limit=80`), { cache: 'no-store' }),
          fetch(apiUrl('/api/klines?symbol=EURUSD&interval=15m&limit=60'), { cache: 'no-store' }),
          fetch(apiUrl('/api/calendar-impact'), { cache: 'no-store' }),
        ]);

        let next15: QuantCandle[] = [];
        if (sym15Res.status === 'fulfilled' && sym15Res.value.ok) {
          const json = (await sym15Res.value.json()) as { candles?: QuantCandle[] };
          if (Array.isArray(json.candles)) next15 = json.candles;
        }
        let next1h: QuantCandle[] = [];
        if (sym1hRes.status === 'fulfilled' && sym1hRes.value.ok) {
          const json = (await sym1hRes.value.json()) as { candles?: QuantCandle[] };
          if (Array.isArray(json.candles)) next1h = json.candles;
        }
        let next4h: QuantCandle[] = [];
        if (sym4hRes.status === 'fulfilled' && sym4hRes.value.ok) {
          const json = (await sym4hRes.value.json()) as { candles?: QuantCandle[] };
          if (Array.isArray(json.candles)) next4h = json.candles;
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
                fetchedBids = bRaw.map((x) => ({ ...x, pct: Math.round((x.qty / maxQ) * 100) }));
                fetchedAsks = aRaw.map((x) => ({ ...x, pct: Math.round((x.qty / maxQ) * 100) }));
                src = 'BINANCE_L2';
              }
            }
          } catch {
            // Silent fallback to candle flow engine
          }
        }

        scheduleFlush(() => {
          if (next15.length > 0) setCandles(next15);
          if (next1h.length > 0) setTf1hCandles(next1h);
          if (next4h.length > 0) setTf4hCandles(next4h);
          if (nextEur.length > 0) setEurCandles(nextEur);
          if (nextDxySpot !== null) setDxySpot(nextDxySpot);
          setRealBids(fetchedBids);
          setRealAsks(fetchedAsks);
          setDepthSource(src);
        });
      } catch {
        // silent automatic background sync
      }
    },
    [scheduleFlush]
  );

  useEffect(() => {
    void fetchQuantFeeds(symbol);
    const id = window.setInterval(() => void fetchQuantFeeds(symbol), 15_000);
    return () => window.clearInterval(id);
  }, [symbol, fetchQuantFeeds]);

  // 24/7 silent background Omni-Market scanner across all 6 markets (15m + 1h)
  const fetchOmniScan = useCallback(async () => {
    try {
      const results = await Promise.allSettled(
        OMNI_SCAN_SYMBOLS.map(async (sym) => {
          const enc = encodeURIComponent(sym);
          const [r15, r1h] = await Promise.allSettled([
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=15m&limit=80`), { cache: 'no-store' }),
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=1h&limit=50`), { cache: 'no-store' }),
          ]);
          let c15: QuantCandle[] = [];
          if (r15.status === 'fulfilled' && r15.value.ok) {
            const j = (await r15.value.json()) as { candles?: QuantCandle[] };
            if (Array.isArray(j.candles)) c15 = j.candles;
          }
          let c1h: QuantCandle[] = [];
          if (r1h.status === 'fulfilled' && r1h.value.ok) {
            const j = (await r1h.value.json()) as { candles?: QuantCandle[] };
            if (Array.isArray(j.candles)) c1h = j.candles;
          }
          return {
            symbol: sym,
            candles15m: c15,
            candles1h: c1h,
          } as OmniMarketDataset;
        })
      );
      const loaded: OmniMarketDataset[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.candles15m.length >= 20) {
          loaded.push(r.value);
        }
      }
      if (loaded.length > 0) {
        window.requestAnimationFrame(() => setOmniDatasets(loaded));
      }
    } catch {
      // silent automatic background retry
    }
  }, []);

  useEffect(() => {
    void fetchOmniScan();
    const id = window.setInterval(() => void fetchOmniScan(), 15_000);
    return () => window.clearInterval(id);
  }, [fetchOmniScan]);

  const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const prec = spec.precision;
  const lastCandleClose = candles.length > 0 ? candles[candles.length - 1].close : null;
  const liveSpot =
    (typeof liveSymbolPrices[symbol] === 'number' &&
    Number.isFinite(liveSymbolPrices[symbol]) &&
    (liveSymbolPrices[symbol] as number) > 0
      ? (liveSymbolPrices[symbol] as number)
      : lastCandleClose) ?? null;

  // Run all 26 institutional algos + Triple-TF Lock + Golden Pocket + 1:2.5 RR + 500-candle Backtest + Streak Guard
  const apex = useMemo(
    () =>
      runApexQuantEngine({
        symbol,
        precision: prec,
        liveSpot,
        candles,
        tf1hCandles,
        tf4hCandles,
        eurCandles,
        dxySpot,
        realBids,
        realAsks,
        depthSource,
        unifiedSig,
      }),
    [
      symbol,
      prec,
      liveSpot,
      candles,
      tf1hCandles,
      tf4hCandles,
      eurCandles,
      dxySpot,
      realBids,
      realAsks,
      depthSource,
      unifiedSig,
      guardTick,
    ]
  );

  // Run Adversarial Market-Maker & Bayesian AI engine from live OHLCV, RSI/BB, wicks & ATR
  const adversarial = useMemo(
    () =>
      runAdversarialMmEngine({
        candles,
        liveSpot,
        precision: prec,
        htf1hBias: apex.htf1hBias,
        smartMoneyBuyPct: apex.smartMoneyBuyPct,
        tradeSide: apex.tradeSide,
      }),
    [candles, liveSpot, prec, apex.htf1hBias, apex.smartMoneyBuyPct, apex.tradeSide]
  );

  // Merge active live symbol prices & latest candles into the 24/7 Omni-Market scanner
  const omniScan = useMemo(() => {
    const merged: OmniMarketDataset[] = OMNI_SCAN_SYMBOLS.map((sym) => {
      const scanned = omniDatasets.find((d) => d.symbol === sym);
      const isCurrent = sym === symbol;
      return {
        symbol: sym,
        candles15m:
          isCurrent && candles.length >= 25 ? candles : scanned?.candles15m ?? [],
        candles1h:
          isCurrent && tf1hCandles.length >= 22 ? tf1hCandles : scanned?.candles1h ?? [],
        liveSpot: liveSymbolPrices[sym] ?? null,
      };
    });
    return runOmniMarketScanner({ datasets: merged, dxySpot });
  }, [omniDatasets, symbol, candles, tf1hCandles, liveSymbolPrices, dxySpot]);

  const omniFocus = omniScan.topPick ?? omniScan.bestCandidate;

  const handleOneTapExecute = () => {
    if (!apex.canExecute) return;
    setExecError(null);
    const err = onExecuteDemoOrder(symbol, apex.tradeSide, demoDefaultLot, {
      executionPrice: apex.entry,
      sl: apex.sl,
      tp: apex.tp1,
      tp2: apex.tp2,
      partialAtTp1: true,
      autoBreakeven: true,
      note: apex.godModeConfirmed
        ? `GOD-MODE A+ ${apex.tradeSide} (${apex.confluencePct}%)`
        : `Quant Sniper ${apex.tradeSide} (${apex.confluencePct}%)`,
    });
    if (err) {
      setExecError(err);
      return;
    }
    setExecutedFlash(apex.tradeSide);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setExecutedFlash(null), 2200);
  };

  const isLockedWarning =
    apex.statusLock === 'MOVE_MISSED' ||
    apex.statusLock === 'SKIP_LOW_RR' ||
    apex.statusLock === 'TRAP_BLOCKED' ||
    apex.statusLock === 'STREAK_GUARD_WAIT';

  const cardTheme = apex.godModeConfirmed
    ? apex.tradeSide === 'BUY'
      ? 'border-emerald-300 bg-emerald-50/50'
      : 'border-rose-300 bg-rose-50/50'
    : isLockedWarning
      ? 'border-amber-300 bg-amber-50/40'
      : 'border-slate-200 bg-white';

  const verdictColor = apex.godModeConfirmed
    ? apex.tradeSide === 'BUY'
      ? 'text-[#059669]'
      : 'text-[#E11D48]'
    : apex.statusLock === 'TRAP_BLOCKED'
      ? 'text-[#E11D48]'
      : isLockedWarning
        ? 'text-amber-700'
        : apex.tradeSide === 'SELL' && apex.statusLock === 'READY_SNIPER'
          ? 'text-[#E11D48]'
          : apex.tradeSide === 'BUY' && apex.statusLock === 'READY_SNIPER'
            ? 'text-[#059669]'
            : 'text-slate-900';

  const tfBadgeClass = (bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL') =>
    bias === 'BULLISH'
      ? 'text-[#059669]'
      : bias === 'BEARISH'
        ? 'text-[#E11D48]'
        : 'text-slate-600';

  const tfShort = (bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL') =>
    bias === 'BULLISH' ? 'BULL' : bias === 'BEARISH' ? 'BEAR' : 'FLAT';

  const htfLockBadgeClass =
    apex.htf1hBias === 'BULLISH'
      ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
      : apex.htf1hBias === 'BEARISH'
        ? 'border-rose-200 bg-rose-50 text-[#E11D48]'
        : 'border-slate-200 bg-slate-50 text-slate-600';

  const antiChaseLabel =
    apex.statusLock === 'MOVE_MISSED'
      ? 'WAIT PULLBACK'
      : apex.statusLock === 'TRAP_BLOCKED'
        ? 'TRAP BLOCKED'
        : apex.statusLock === 'SKIP_LOW_RR'
          ? 'LOW RR SKIP'
          : apex.goldenPocket.moveMissed
            ? 'CHASE LOCK'
            : 'IN ZONE';

  const antiChaseClass =
    apex.goldenPocket.moveMissed ||
    apex.statusLock === 'TRAP_BLOCKED' ||
    apex.statusLock === 'SKIP_LOW_RR'
      ? 'border-amber-200 bg-amber-50 text-amber-800'
      : 'border-emerald-200 bg-emerald-50 text-[#059669]';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
      <div className="mx-auto max-w-md px-2.5 py-2 space-y-2">
        {/* Compact Horizontal Market Pill Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pr-4 pb-0.5">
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
                className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[#111827] bg-[#111827] text-white'
                    : 'border-[#E5E7EB] bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {tvToSmcLabel(sym)}
              </button>
            );
          })}
        </div>

        {/* OUTER MASTER CONTAINER: QUANT AI COMMAND CENTER */}
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2 text-[#111827]">
          {/* Unified Master Header */}
          <header className="space-y-1.5 pb-2 border-b border-[#E5E7EB]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111827] text-white shrink-0">
                  <BrainCircuit className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-500 leading-none truncate">
                    QUANT AI COMMAND CENTER
                  </p>
                  <div className="mt-0.5 flex items-baseline gap-1.5 leading-none">
                    <span className="text-xs font-extrabold text-[#111827] whitespace-nowrap">
                      {tvToSmcLabel(symbol)}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-[#111827] whitespace-nowrap">
                      {liveSpot !== null ? liveSpot.toFixed(prec) : '--'}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label="Open Chart"
                onClick={() => {
                  onSelectSymbol(symbol);
                  onNavigateTab('terminal');
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#E5E7EB] bg-slate-50 text-[#111827] hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-1.5 font-mono-tabular">
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-bold whitespace-nowrap ${htfLockBadgeClass}`}
              >
                <Lock className="h-2.5 w-2.5 shrink-0" />
                <span>1H HTF LOCKED ({tfShort(apex.htf1hBias)})</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 whitespace-nowrap shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                24/7 LIVE ENGINE
              </span>
            </div>
          </header>

          {/* SUB-BOX 1: Dual-AI Master Verdict */}
          <section
            aria-label="Dual-AI Master Verdict"
            className={`rounded-xl border p-2 space-y-1.5 transition-colors ${cardTheme}`}
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                {isLockedWarning ? (
                  <ShieldAlert className="h-3 w-3 text-amber-600 shrink-0" />
                ) : (
                  <ShieldCheck
                    className={`h-3 w-3 shrink-0 ${
                      apex.godModeConfirmed
                        ? apex.tradeSide === 'BUY'
                          ? 'text-[#059669]'
                          : 'text-[#E11D48]'
                        : 'text-slate-500'
                    }`}
                  />
                )}
                <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-600 truncate">
                  Dual-AI Master Verdict
                </h2>
              </div>
              <div className="flex items-center gap-1 shrink-0 font-mono-tabular">
                <span
                  className={`inline-flex items-center rounded border px-1 py-0.5 text-[8.5px] font-bold leading-none whitespace-nowrap ${antiChaseClass}`}
                >
                  {antiChaseLabel}
                </span>
                <span className="text-xs font-extrabold leading-none text-[#111827]">
                  {apex.hasData ? `${apex.confluencePct}%` : '--'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <p className={`text-xs font-extrabold tracking-tight leading-tight ${verdictColor}`}>
                {apex.verdictTitle}
              </p>
              <div className="flex items-center gap-1 font-mono-tabular text-[9.5px] font-bold shrink-0">
                <span className={tfBadgeClass(apex.tripleTf.tf4h)}>4H:{tfShort(apex.tripleTf.tf4h)}</span>
                <span className="text-slate-300">·</span>
                <span className={tfBadgeClass(apex.tripleTf.tf1h)}>1H:{tfShort(apex.tripleTf.tf1h)}</span>
                <span className="text-slate-300">·</span>
                <span className={tfBadgeClass(apex.tripleTf.tf15m)}>15m:{tfShort(apex.tripleTf.tf15m)}</span>
              </div>
            </div>

            {/* Compact 2x2 Execution Levels (zero truncation for long BTC prices) */}
            <div className="grid grid-cols-2 gap-1 font-mono-tabular text-[11px]">
              <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-2 py-1">
                <span className="text-[9.5px] font-semibold uppercase text-slate-500">
                  Entry ({apex.tradeSide})
                </span>
                <span className="font-mono font-bold text-[#111827] whitespace-nowrap">
                  {apex.hasData ? apex.entry.toFixed(prec) : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1">
                <span className="text-[9.5px] font-semibold uppercase text-[#E11D48]">SL</span>
                <span className="font-mono font-bold text-[#B91C1C] whitespace-nowrap">
                  {apex.hasData ? apex.sl.toFixed(prec) : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1">
                <span className="text-[9.5px] font-semibold uppercase text-[#059669]">TP1</span>
                <span className="font-mono font-bold text-[#047857] whitespace-nowrap">
                  {apex.hasData ? apex.tp1.toFixed(prec) : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1">
                <span className="text-[9.5px] font-semibold uppercase text-[#059669]">TP2</span>
                <span className="font-mono font-bold text-[#065F46] whitespace-nowrap">
                  {apex.hasData ? apex.tp2.toFixed(prec) : '--'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-600">
              <span className="truncate font-semibold">{apex.goldenPocket.tag}</span>
              <span className="shrink-0 font-bold text-[#111827]">RR {apex.rrLabel}</span>
            </div>

            <p className="text-[10.5px] font-medium text-slate-700 leading-snug">
              {apex.hindiReason}
            </p>

            {execError && (
              <p className="text-[10px] font-semibold text-[#E11D48]">{execError}</p>
            )}

            <button
              type="button"
              disabled={!apex.canExecute}
              onClick={handleOneTapExecute}
              className={`w-full min-h-[34px] rounded-lg px-3 py-1.5 text-[11.5px] font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.99] disabled:cursor-not-allowed ${
                !apex.canExecute
                  ? 'bg-slate-400 opacity-90'
                  : apex.tradeSide === 'SELL'
                    ? 'bg-[#E11D48] hover:bg-[#BE123C]'
                    : 'bg-[#059669] hover:bg-[#047857]'
              }`}
            >
              {executedFlash ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{executedFlash} Executed · SL &amp; TP Placed</span>
                </>
              ) : !apex.canExecute ? (
                <>
                  <Lock className="h-3 w-3" />
                  <span>{apex.executeButtonLabel}</span>
                </>
              ) : (
                <>
                  <Zap className="h-3.5 w-3.5" />
                  <span>
                    {apex.executeButtonLabel} · {demoDefaultLot} Lot
                  </span>
                </>
              )}
            </button>
          </section>

          {/* SUB-BOXES 2 & 3: Side-by-Side 2-Column Grid */}
          <div className="grid grid-cols-2 gap-2">
            {/* SUB-BOX 2 (Left): Liquidation Heatmap */}
            <section
              aria-label="Liquidation Heatmap"
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1 min-w-0">
                  <Target className="h-3 w-3 text-[#E11D48] shrink-0" />
                  <h2 className="text-[10px] font-bold text-[#111827] truncate">
                    Liquidation Map
                  </h2>
                </div>
                <span className="font-mono-tabular text-[8.5px] font-semibold text-slate-500 shrink-0">
                  ATR {apex.hasData ? apex.atr.toFixed(prec) : '--'}
                </span>
              </div>

              <div className="space-y-1 font-mono-tabular text-[10px]">
                <div className="flex items-center justify-between gap-1 rounded-md border border-rose-200 bg-rose-50/70 px-1.5 py-1">
                  <span className="font-semibold text-[#E11D48] truncate">Short Liq</span>
                  <span className="font-bold text-[#111827] whitespace-nowrap">
                    {apex.hasData ? apex.bslDeep.toFixed(prec) : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 rounded-md border border-amber-200 bg-amber-50/60 px-1.5 py-1">
                  <span className="font-semibold text-amber-800 truncate">Hunt</span>
                  <span className="font-bold text-[#111827] whitespace-nowrap">
                    {apex.hasData ? apex.nearStopHunt.toFixed(prec) : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 rounded-md bg-[#111827] px-1.5 py-1 text-white">
                  <span className="font-semibold truncate">Spot</span>
                  <span className="font-bold whitespace-nowrap">
                    {liveSpot !== null ? liveSpot.toFixed(prec) : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-1.5 py-1">
                  <span className="font-semibold text-[#059669] truncate">Long Liq</span>
                  <span className="font-bold text-[#111827] whitespace-nowrap">
                    {apex.hasData ? apex.sslDeep.toFixed(prec) : '--'}
                  </span>
                </div>
              </div>
            </section>

            {/* SUB-BOX 3 (Right): Orderflow & 26 Algos */}
            <section
              aria-label="Orderflow and 26 Algos"
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1.5 flex flex-col justify-between min-w-0"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1 min-w-0">
                  <Flame className="h-3 w-3 text-[#111827] shrink-0" />
                  <h2 className="text-[10px] font-bold text-[#111827] truncate">
                    Orderflow · 26
                  </h2>
                </div>
                <span className="font-mono-tabular text-[9.5px] font-extrabold text-[#111827] whitespace-nowrap shrink-0">
                  {apex.bullishAlgos}B·{apex.bearishAlgos}S
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono-tabular text-[10px] font-bold">
                  <span className="text-[#059669]">B {apex.smartMoneyBuyPct}%</span>
                  <span className="text-[#E11D48]">S {apex.smartMoneySellPct}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 flex">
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

              <div className="space-y-1 font-mono-tabular text-[9.5px]">
                <div
                  className={`rounded-md px-1.5 py-1 font-bold flex items-center justify-between gap-1 ${
                    apex.squeezeStatus === 'SQUEEZE ACTIVE'
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : apex.squeezeStatus === 'EXPANSION LIVE'
                        ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                        : 'bg-slate-50 text-slate-700 border border-[#E5E7EB]'
                  }`}
                >
                  <span className="uppercase text-[8.5px] opacity-80">Sqz</span>
                  <span className="truncate">
                    {apex.squeezeStatus === 'SQUEEZE ACTIVE'
                      ? 'ACTIVE'
                      : apex.squeezeStatus === 'EXPANSION LIVE'
                        ? 'EXPAND'
                        : 'NORMAL'}
                  </span>
                </div>

                <div
                  className={`rounded-md px-1.5 py-1 font-bold flex items-center justify-between gap-1 ${
                    apex.trapAlert === 'LONGS TRAPPED'
                      ? 'bg-rose-50 text-[#E11D48] border border-rose-200'
                      : apex.trapAlert === 'SHORTS TRAPPED'
                        ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                        : 'bg-slate-50 text-slate-700 border border-[#E5E7EB]'
                  }`}
                >
                  <span className="uppercase text-[8.5px] opacity-80">Trap</span>
                  <span className="truncate">{apex.trapAlert}</span>
                </div>

                <div className="rounded-md border border-[#E5E7EB] bg-slate-50 px-1.5 py-1 font-bold text-[#111827] flex items-center justify-between gap-1">
                  <span className="uppercase text-[8.5px] text-slate-500">500-Bar WR</span>
                  <span>{apex.backtest.overallWinRate}%</span>
                </div>
              </div>
            </section>
          </div>

          {/* SUB-BOX 4: Adversarial Market-Maker & Bayesian AI */}
          <section
            aria-label="Adversarial Market-Maker and Bayesian AI"
            className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1.5 text-[#111827]"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <Radar className="h-3 w-3 text-[#111827] shrink-0" />
                <h2 className="text-[10.5px] font-bold tracking-tight text-[#111827] truncate">
                  Adversarial Market-Maker &amp; Bayesian AI
                </h2>
              </div>
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono-tabular text-[8.5px] font-bold text-emerald-700 whitespace-nowrap shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                LIVE
              </span>
            </div>

            {/* Row 1: Retail Crowd Trap % vs Smart Money */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 font-mono-tabular text-[10px] font-bold">
                <span
                  className={`truncate ${
                    adversarial.retailSide === 'LONG' ? 'text-[#E11D48]' : 'text-[#059669]'
                  }`}
                >
                  Retail: {adversarial.retailSide === 'LONG' ? adversarial.retailLongPct : adversarial.retailShortPct}%{' '}
                  {adversarial.retailSide}
                  {adversarial.retailTrapped ? ' [TRAPPED]' : ''}
                </span>
                <span
                  className={`whitespace-nowrap shrink-0 ${
                    adversarial.smartMoneySide === 'LONG' ? 'text-[#059669]' : 'text-[#E11D48]'
                  }`}
                >
                  Smart: {adversarial.smartMoneySide}
                </span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden bg-slate-100 flex">
                <div
                  className={`h-full transition-all duration-300 ${
                    adversarial.retailSide === 'LONG' ? 'bg-[#E11D48]' : 'bg-[#059669]'
                  }`}
                  style={{
                    width: `${
                      adversarial.retailSide === 'LONG'
                        ? adversarial.retailLongPct
                        : adversarial.retailShortPct
                    }%`,
                  }}
                />
                <div
                  className={`h-full transition-all duration-300 ${
                    adversarial.retailSide === 'LONG' ? 'bg-[#059669]/80' : 'bg-[#E11D48]/80'
                  }`}
                  style={{
                    width: `${
                      adversarial.retailSide === 'LONG'
                        ? adversarial.retailShortPct
                        : adversarial.retailLongPct
                    }%`,
                  }}
                />
              </div>
            </div>

            {/* Row 2: Stop-Hunt Magnet & Live Bayesian Weights */}
            <div className="grid grid-cols-[1fr_1.5fr] gap-1.5 font-mono-tabular">
              <div className="rounded-lg border border-[#E5E7EB] bg-slate-50/80 px-2 py-1 min-w-0">
                <div className="flex items-center justify-between gap-1 text-[8.5px] font-semibold uppercase text-slate-500">
                  <span className="truncate">Stop-Hunt</span>
                  <span
                    className={`shrink-0 font-bold ${
                      adversarial.stopHuntKind === 'SSL SWEEP' ? 'text-[#E11D48]' : 'text-[#059669]'
                    }`}
                  >
                    {adversarial.stopHuntKind === 'SSL SWEEP' ? 'SSL' : 'BSL'}
                  </span>
                </div>
                <span className="block font-mono text-[11px] font-bold text-[#111827] whitespace-nowrap">
                  {adversarial.hasData ? adversarial.stopHuntTarget.toFixed(prec) : '--'}
                </span>
              </div>

              <div className="rounded-lg border border-[#E5E7EB] bg-slate-50/80 px-2 py-1 min-w-0">
                <span className="block text-[8.5px] font-semibold uppercase text-slate-500 truncate">
                  Bayesian Weights
                </span>
                <div className="flex flex-wrap items-center gap-x-1 font-mono text-[9.5px] font-bold text-[#111827] leading-tight whitespace-nowrap">
                  <span>Liq:{adversarial.bayesianLiqPct}%</span>
                  <span className="text-slate-300">|</span>
                  <span>Flow:{adversarial.bayesianFlowPct}%</span>
                  <span className="text-slate-300">|</span>
                  <span>Mom:{adversarial.bayesianMomPct}%</span>
                </div>
              </div>
            </div>

            {/* Row 3: 1-Line Hindi Verdict + 5-Gate Consensus Veto Pill */}
            <div className="space-y-1">
              <p className="text-[10.5px] font-medium text-slate-700 leading-snug">
                {adversarial.hindiVerdict}
              </p>
              <div className="flex items-center justify-between gap-1.5 font-mono-tabular">
                <span className="inline-flex items-center rounded border border-[#E5E7EB] bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-bold text-[#111827] whitespace-nowrap">
                  {adversarial.passedGates}/{adversarial.totalGates} GATES
                </span>
                <span
                  className={`inline-flex items-center rounded px-2 py-0.5 text-[9.5px] font-bold whitespace-nowrap ${
                    adversarial.approved
                      ? adversarial.counterCrowdSide === 'BUY'
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#E11D48] text-white'
                      : 'border border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {adversarial.vetoLabel}
                </span>
              </div>
            </div>
          </section>

          {/* SUB-BOX 5: 24/7 Omni-Market & DXY Precision Entry/Exit AI */}
          <section
            aria-label="24/7 Omni-Market and DXY Precision Entry Exit AI"
            className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1.5 text-[#111827]"
          >
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <Globe2 className="h-3 w-3 text-[#111827] shrink-0" />
                <h2 className="text-[10px] font-bold tracking-tight text-[#111827] truncate">
                  24/7 Omni-Market &amp; DXY Precision AI
                </h2>
              </div>
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono-tabular text-[8.5px] font-bold whitespace-nowrap shrink-0 ${
                  omniScan.dxyDirection === 'UP'
                    ? 'border-rose-200 bg-rose-50 text-[#E11D48]'
                    : omniScan.dxyDirection === 'DOWN'
                      ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                      : 'border-[#E5E7EB] bg-slate-50 text-slate-600'
                }`}
              >
                DXY{' '}
                {omniScan.dxyDirection === 'UP'
                  ? '▲'
                  : omniScan.dxyDirection === 'DOWN'
                    ? '▼'
                    : '—'}
                {omniScan.dxySpot !== null ? ` ${omniScan.dxySpot.toFixed(2)}` : ''}
              </span>
            </div>

            {/* Top Pick / Scanning Banner */}
            <div className="flex items-center justify-between gap-1.5 rounded-lg border border-[#E5E7EB] bg-slate-50/80 px-2 py-1 font-mono-tabular">
              <span className="text-[10px] font-extrabold text-[#111827] truncate">
                {omniScan.topPick
                  ? `TOP PICK: ${omniScan.topPick.label} (${omniScan.topPick.side})`
                  : 'SCANNING MARKETS...'}
              </span>
              {omniScan.topPick ? (
                <span
                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-extrabold text-white whitespace-nowrap shrink-0 ${
                    omniScan.topPick.side === 'BUY' ? 'bg-[#059669]' : 'bg-[#E11D48]'
                  }`}
                >
                  {omniScan.topPick.displayConfluencePct}% CONFLUENCE
                </span>
              ) : (
                <span className="text-[9px] font-bold text-slate-500 whitespace-nowrap shrink-0">
                  {omniScan.scannedCount}/6 LIVE
                </span>
              )}
            </div>

            {/* Crisp 3-Column Mini-Grid: EXACT ENTRY | MAX TARGET (+pts) | EXIT / SL */}
            <div className="grid grid-cols-3 gap-1 font-mono-tabular text-center">
              <div className="rounded-lg border border-[#E5E7EB] bg-white px-1 py-1.5 min-w-0">
                <span className="block text-[8px] font-semibold uppercase text-slate-500 whitespace-nowrap">
                  Exact Entry
                </span>
                <span className="block mt-0.5 font-mono text-[10.5px] font-bold text-[#111827] whitespace-nowrap">
                  {omniFocus
                    ? omniFocus.exactEntry.toFixed(omniFocus.precision)
                    : '--'}
                </span>
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-1 py-1.5 min-w-0">
                <span className="block text-[8px] font-semibold uppercase text-[#059669] whitespace-nowrap">
                  Max Target
                </span>
                <span className="block mt-0.5 font-mono text-[10px] font-bold text-[#047857] whitespace-nowrap">
                  {omniFocus
                    ? `${omniFocus.maxTarget.toFixed(omniFocus.precision)}`
                    : '--'}
                </span>
                <span className="block text-[8px] font-bold text-[#059669] whitespace-nowrap">
                  {omniFocus ? `+${omniFocus.targetPts.toFixed(omniFocus.precision)} pts` : ''}
                </span>
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/60 px-1 py-1.5 min-w-0">
                <span className="block text-[8px] font-semibold uppercase text-[#E11D48] whitespace-nowrap">
                  Exit / SL
                </span>
                <span className="block mt-0.5 font-mono text-[10.5px] font-bold text-[#B91C1C] whitespace-nowrap">
                  {omniFocus
                    ? omniFocus.exitSl.toFixed(omniFocus.precision)
                    : '--'}
                </span>
              </div>
            </div>

            {/* 1-Line Hindi Entry/Exit Timing + 1-Tap Load Chart */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <p className="flex-1 min-w-0 text-[10.5px] font-medium text-slate-700 leading-snug">
                {omniFocus
                  ? omniFocus.hindiInstruction
                  : 'सभी 6 मार्केट्स और DXY का लाइव डेटा सिंक हो रहा है।'}
              </p>
              <button
                type="button"
                disabled={!omniFocus}
                onClick={() => {
                  if (!omniFocus) return;
                  setSymbol(omniFocus.symbol);
                  onSelectSymbol(omniFocus.symbol);
                  onNavigateTab('terminal');
                }}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#111827] hover:bg-slate-800 px-2.5 py-1.5 text-[10px] font-bold text-white whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>Load Chart</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
