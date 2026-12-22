import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Flame,
  Lock,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  X,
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
  type TripleBrainMacroInput,
} from '../utils/apexQuantEngine';
import { syncClosedTradesToGuard } from '../utils/sniperGuardEngine';
import { runAdversarialMmEngine } from '../utils/adversarialMmEngine';
import {
  OMNI_SCAN_SYMBOLS,
  runOmniMarketScanner,
  type OmniMarketDataset,
} from '../utils/omniMarketScanner';
import { runAlgoApexEngine, type ApexTone } from '../utils/algoApexEngine';
import { runCandleXrayEngine } from '../utils/candleXrayEngine';
import { isWeekendForSymbol } from '../utils/marketHours';
import { publishAlgoApexSnapshot } from '../utils/algoApexBus';
import type { ExecuteOrderOptions, SmcSymbol } from './ProSmcTerminal';

interface AskAiLiveAnswer {
  doNow: string;
  why: string;
  exitPlan: string;
  poweredByGemini?: boolean;
}

interface QuantAiViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  liveDxyPrice?: number | null;
  demoBalance?: number;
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
  'GBPUSD',
  'ETHUSDT',
  'SOLUSDT',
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

function toneBadgeClass(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50 text-[#059669]';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50 text-[#E11D48]';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-[#E5E7EB] bg-slate-50 text-slate-600';
}

function toneCardAccent(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50/25';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50/25';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50/25';
  return 'border-[#E5E7EB] bg-slate-50/40';
}

interface SymbolCandleBundle {
  sym: SmcSymbol;
  c15: QuantCandle[];
  c1h: QuantCandle[];
  c4h: QuantCandle[];
  c1d: QuantCandle[];
  bids: QuantDepthLevel[];
  asks: QuantDepthLevel[];
  depthSource: 'BINANCE_L2' | 'FLOW_EST';
}

const EMPTY_BUNDLE = (sym: SmcSymbol): SymbolCandleBundle => ({
  sym,
  c15: [],
  c1h: [],
  c4h: [],
  c1d: [],
  bids: [],
  asks: [],
  depthSource: 'FLOW_EST',
});

export const QuantAiView: React.FC<QuantAiViewProps> = ({
  activeSymbol,
  liveSymbolPrices,
  liveDxyPrice = null,
  demoBalance = 10000,
  demoDefaultLot,
  demoHistory = [],
  onExecuteDemoOrder,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [symbol, setSymbol] = useState<SmcSymbol>(() =>
    QUANT_SYMBOLS.includes(activeSymbol) ? activeSymbol : 'XAUUSD'
  );
  const symbolCacheRef = useRef<Partial<Record<SmcSymbol, SymbolCandleBundle>>>({});
  const activeSymbolRef = useRef<SmcSymbol>(symbol);
  activeSymbolRef.current = symbol;

  const [bundle, setBundle] = useState<SymbolCandleBundle>(() => EMPTY_BUNDLE(symbol));
  const [eurCandles, setEurCandles] = useState<QuantCandle[]>([]);
  const [dxySpot, setDxySpot] = useState<number | null>(null);
  const [omniDatasets, setOmniDatasets] = useState<OmniMarketDataset[]>([]);
  const [newsMacroBySym, setNewsMacroBySym] = useState<Partial<Record<SmcSymbol, TripleBrainMacroInput>>>({});
  const [executedFlash, setExecutedFlash] = useState<'BUY' | 'SELL' | null>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [guardTick, setGuardTick] = useState<number>(0);
  const [askAiLoading, setAskAiLoading] = useState(false);
  const [askAiAnswer, setAskAiAnswer] = useState<AskAiLiveAnswer | null>(null);
  const [unifiedSig, setUnifiedSig] = useState<GoldBotSignalOutput | null>(() =>
    getUnifiedSignal(`${symbol}:15m`) ??
    getUnifiedSignal(`${symbol}:5m`) ??
    getUnifiedSignal(`${symbol}:1h`) ??
    getUnifiedSignal(`${symbol}:1m`) ??
    null
  );

  // Instant 0ms synchronous symbol switch — guarantees ZERO cross-symbol price flashes
  const switchSymbolInstant = useCallback(
    (nextSym: SmcSymbol, notifyParent: boolean) => {
      activeSymbolRef.current = nextSym;
      setSymbol(nextSym);
      setAskAiAnswer(null);
      setExecError(null);
      const cached = symbolCacheRef.current[nextSym];
      if (cached) {
        setBundle(cached);
      } else {
        const scanned = omniDatasets.find((d) => d.symbol === nextSym);
        setBundle(
          scanned
            ? {
                sym: nextSym,
                c15: scanned.candles15m,
                c1h: scanned.candles1h,
                c4h: [],
                c1d: [],
                bids: [],
                asks: [],
                depthSource: 'FLOW_EST',
              }
            : EMPTY_BUNDLE(nextSym)
        );
      }
      if (notifyParent) onSelectSymbol(nextSym);
    },
    [omniDatasets, onSelectSymbol]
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
      switchSymbolInstant(activeSymbol, false);
    }
  }, [activeSymbol, symbol, switchSymbolInstant]);

  // Subscribe to AI Analysis unified signal store in real time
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

  // Fetch 15m, 1h, 4h, 1d (for PDH/PDL & 1D MTF), EUR/USD proxy, and calendar DXY spot
  const fetchQuantFeeds = useCallback(
    async (targetSym: SmcSymbol) => {
      try {
        const enc = encodeURIComponent(targetSym);
        const [sym15Res, sym1hRes, sym4hRes, sym1dRes, eurRes, calRes] =
          await Promise.allSettled([
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=15m&limit=500`), {
              cache: 'no-store',
            }),
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=1h&limit=100`), {
              cache: 'no-store',
            }),
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=4h&limit=80`), {
              cache: 'no-store',
            }),
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=1d&limit=30`), {
              cache: 'no-store',
            }),
            fetch(apiUrl('/api/klines?symbol=EURUSD&interval=15m&limit=60'), {
              cache: 'no-store',
            }),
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
        let next1d: QuantCandle[] = [];
        if (sym1dRes.status === 'fulfilled' && sym1dRes.value.ok) {
          const json = (await sym1dRes.value.json()) as { candles?: QuantCandle[] };
          if (Array.isArray(json.candles)) next1d = json.candles;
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
            // Silent fallback to candle flow engine
          }
        }

        const prevCached = symbolCacheRef.current[targetSym];
        const nextBundle: SymbolCandleBundle = {
          sym: targetSym,
          c15: next15.length > 0 ? next15 : prevCached?.c15 ?? [],
          c1h: next1h.length > 0 ? next1h : prevCached?.c1h ?? [],
          c4h: next4h.length > 0 ? next4h : prevCached?.c4h ?? [],
          c1d: next1d.length > 0 ? next1d : prevCached?.c1d ?? [],
          bids: fetchedBids,
          asks: fetchedAsks,
          depthSource: src,
        };
        symbolCacheRef.current[targetSym] = nextBundle;

        scheduleFlush(() => {
          if (nextEur.length > 0) setEurCandles(nextEur);
          if (nextDxySpot !== null) setDxySpot(nextDxySpot);
          if (activeSymbolRef.current === targetSym) {
            setBundle(nextBundle);
          }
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

  // Silent background Gemini + Search Grounding live news & DXY macro guard (60s)
  const fetchTripleBrainMacro = useCallback(async (targetSym: SmcSymbol) => {
    try {
      const res = await fetch(
        apiUrl(`/api/triple-brain-macro?symbol=${encodeURIComponent(targetSym)}`),
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as Partial<TripleBrainMacroInput>;
      if (data.status === 'SAFE' || data.status === 'ALERT') {
        const nextMacro: TripleBrainMacroInput = {
          status: data.status,
          dxyBias:
            data.dxyBias === 'UP' || data.dxyBias === 'DOWN' || data.dxyBias === 'FLAT'
              ? data.dxyBias
              : 'FLAT',
          eventTitle: typeof data.eventTitle === 'string' ? data.eventTitle : '',
          summaryHi: typeof data.summaryHi === 'string' ? data.summaryHi : '',
          groundedByGemini: Boolean(data.groundedByGemini),
        };
        window.requestAnimationFrame(() =>
          setNewsMacroBySym((prev) => ({ ...prev, [targetSym]: nextMacro }))
        );
      }
    } catch {
      // silent automatic background retry
    }
  }, []);

  useEffect(() => {
    void fetchTripleBrainMacro(symbol);
    const id = window.setInterval(() => void fetchTripleBrainMacro(symbol), 60_000);
    return () => window.clearInterval(id);
  }, [symbol, fetchTripleBrainMacro]);

  // 24/7 silent background Omni-Market scanner across all 6 markets
  const fetchOmniScan = useCallback(async () => {
    try {
      const results = await Promise.allSettled(
        OMNI_SCAN_SYMBOLS.map(async (sym) => {
          const enc = encodeURIComponent(sym);
          const [r15, r1h] = await Promise.allSettled([
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=15m&limit=80`), {
              cache: 'no-store',
            }),
            fetch(apiUrl(`/api/klines?symbol=${enc}&interval=1h&limit=50`), {
              cache: 'no-store',
            }),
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

  // Strictly isolated per-symbol arrays — mathematically impossible for BTC candles to leak into XAU/USD
  const candles = bundle.sym === symbol ? bundle.c15 : [];
  const tf1hCandles = bundle.sym === symbol ? bundle.c1h : [];
  const tf4hCandles = bundle.sym === symbol ? bundle.c4h : [];
  const tf1dCandles = bundle.sym === symbol ? bundle.c1d : [];
  const realBids = bundle.sym === symbol ? bundle.bids : [];
  const realAsks = bundle.sym === symbol ? bundle.asks : [];
  const depthSource = bundle.sym === symbol ? bundle.depthSource : 'FLOW_EST';
  const newsMacro = newsMacroBySym[symbol] ?? null;

  const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const prec = spec.precision;
  const lastCandleClose = candles.length > 0 ? candles[candles.length - 1].close : null;
  const liveSpot =
    (typeof liveSymbolPrices[symbol] === 'number' &&
    Number.isFinite(liveSymbolPrices[symbol]) &&
    (liveSymbolPrices[symbol] as number) > 0
      ? (liveSymbolPrices[symbol] as number)
      : lastCandleClose) ?? null;

  const effectiveDxySpot =
    typeof liveDxyPrice === 'number' && Number.isFinite(liveDxyPrice) && liveDxyPrice > 50
      ? liveDxyPrice
      : dxySpot;

  // Core 26 institutional algos + Triple-TF + Golden Pocket + 500-Bar Backtest + News Macro Guard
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
        dxySpot: effectiveDxySpot,
        realBids,
        realAsks,
        depthSource,
        unifiedSig,
        newsMacro,
      }),
    [
      symbol,
      prec,
      liveSpot,
      candles,
      tf1hCandles,
      tf4hCandles,
      eurCandles,
      effectiveDxySpot,
      realBids,
      realAsks,
      depthSource,
      unifiedSig,
      newsMacro,
      guardTick,
    ]
  );

  // 24/7 Omni-Market Scanner across all 6 symbols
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
    return runOmniMarketScanner({ datasets: merged, dxySpot: effectiveDxySpot });
  }, [omniDatasets, symbol, candles, tf1hCandles, liveSymbolPrices, effectiveDxySpot]);

  // Preliminary Adversarial check (for fake-breakout/trap input to Master Engine)
  const rawAdversarial = useMemo(
    () =>
      runAdversarialMmEngine({
        candles,
        liveSpot,
        precision: prec,
        htf1hBias: apex.htf1hBias,
        smartMoneyBuyPct: apex.smartMoneyBuyPct,
        tradeSide: apex.tradeSide,
        masterCanExecute: apex.canExecute,
        newsAlert: newsMacro?.status === 'ALERT',
        masterSkipReason: apex.statusLock,
      }),
    [
      candles,
      liveSpot,
      prec,
      apex.htf1hBias,
      apex.smartMoneyBuyPct,
      apex.tradeSide,
      apex.canExecute,
      apex.statusLock,
      newsMacro?.status,
    ]
  );

  // Unified AI ALGO APEX ENGINE (all 8 institutional modules / 29 features fused)
  const algoApex = useMemo(
    () =>
      runAlgoApexEngine({
        symbol,
        precision: prec,
        liveSpot,
        demoBalance,
        candles15m: candles,
        candles1h: tf1hCandles,
        candles4h: tf4hCandles,
        candles1d: tf1dCandles,
        dxySpot: effectiveDxySpot,
        apex,
        adversarial: rawAdversarial,
        omniScan,
        newsMacro,
      }),
    [
      symbol,
      prec,
      liveSpot,
      demoBalance,
      candles,
      tf1hCandles,
      tf4hCandles,
      tf1dCandles,
      effectiveDxySpot,
      apex,
      rawAdversarial,
      omniScan,
      newsMacro,
    ]
  );

  // Final strictly-synced Adversarial state: forced to VETO — WAIT FOR SETUP whenever Master Verdict is WAIT
  const adversarial = useMemo(
    () =>
      runAdversarialMmEngine({
        candles,
        liveSpot,
        precision: prec,
        htf1hBias: apex.htf1hBias,
        smartMoneyBuyPct: apex.smartMoneyBuyPct,
        tradeSide: apex.tradeSide,
        masterCanExecute: algoApex.canExecute,
        newsAlert: newsMacro?.status === 'ALERT',
        masterSkipReason: algoApex.masterVerdict,
      }),
    [
      candles,
      liveSpot,
      prec,
      apex.htf1hBias,
      apex.smartMoneyBuyPct,
      apex.tradeSide,
      algoApex.canExecute,
      algoApex.masterVerdict,
      newsMacro?.status,
    ]
  );

  // Candle X-Ray AI: 4 Zero-Lag Sniper Indicators, 3-Step Checklist, Volume Profile, Footprint Delta & Whale Alerts
  const xRay = useMemo(
    () =>
      runCandleXrayEngine({
        symbol,
        precision: prec,
        candles15m: candles,
        liveSpot,
        tradeSide: algoApex.tradeSide,
        sniperEntry: algoApex.sniperEntry,
        sl: algoApex.sl,
        tp1: algoApex.tp1,
        atr: apex.atr,
        newsAlert: algoApex.newsAlert,
        isChoppy: algoApex.isChoppy,
        masterCanExecute: algoApex.canExecute,
      }),
    [
      symbol,
      prec,
      candles,
      liveSpot,
      algoApex.tradeSide,
      algoApex.sniperEntry,
      algoApex.sl,
      algoApex.tp1,
      apex.atr,
      algoApex.newsAlert,
      algoApex.isChoppy,
      algoApex.canExecute,
    ]
  );

  const isWeekendClosed = isWeekendForSymbol(symbol);

  // Publish live authoritative snapshot to 8 AI Algos & Candle X-Ray AI tab (0ms switch, zero duplicate polling)
  useEffect(() => {
    publishAlgoApexSnapshot({
      symbol,
      prec,
      liveSpot,
      dxySpot: effectiveDxySpot,
      walletBalance: demoBalance,
      hasData: apex.hasData || algoApex.sniperEntry > 0,
      isWeekendClosed,
      isWeekendCryptoMode: omniScan.isWeekendCryptoMode,
      algoApex,
      xRay,
      updatedAt: Date.now(),
    });
  }, [
    symbol,
    prec,
    liveSpot,
    effectiveDxySpot,
    demoBalance,
    apex.hasData,
    isWeekendClosed,
    omniScan.isWeekendCryptoMode,
    algoApex,
    xRay,
  ]);

  // Clear previous Ask AI Live response when user switches market
  useEffect(() => {
    setAskAiAnswer(null);
  }, [symbol]);

  const handleAskAiLive = async () => {
    const reqSym = symbol;
    const side = apex.tradeSide;
    // Immediately display crisp 3-bullet spoken-Hindi answer (0ms interactivity!)
    const instantAnswer: AskAiLiveAnswer = {
      doNow:
        algoApex.masterVerdict === 'BUY' || algoApex.masterVerdict === 'SELL'
          ? `अभी ${tvToSmcLabel(reqSym)} में ${algoApex.sniperEntry.toFixed(prec)} के पास ${algoApex.masterVerdict} कर सकते हैं (${algoApex.safeLotSize.toFixed(2)} Lot, रिस्क $${algoApex.riskUsd.toFixed(2)})।`
          : `अभी तुरंत ट्रेड न लें—जब वापस ${algoApex.sniperEntry.toFixed(prec)} पर आए तभी ${side} करें (${algoApex.safeLotSize.toFixed(2)} Lot, रिस्क $${algoApex.riskUsd.toFixed(2)})।`,
      why: `1H ट्रेंड ${apex.htf1hBias === 'BULLISH' ? 'ऊपर' : apex.htf1hBias === 'BEARISH' ? 'नीचे' : 'साफ़ नहीं'} है, तैयारी ${algoApex.readinessPct}% है और अभी 5 में से ${algoApex.locksPassed} शर्तें पूरी हुई हैं।`,
      exitPlan: `Stop Loss ${algoApex.sl.toFixed(prec)} पर रखें। पहला टारगेट ${algoApex.tp1.toFixed(prec)} पर आते ही आधा मुनाफ़ा निकाल लें और SL एंट्री पर ले आएं; दूसरा टारगेट ${algoApex.tp2.toFixed(prec)} है।`,
      poweredByGemini: false,
    };
    setAskAiAnswer(instantAnswer);
    if (askAiLoading) return;
    setAskAiLoading(true);
    try {
      const res = await fetch(apiUrl('/api/ask-ai-live'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: reqSym,
          spot: liveSpot ?? algoApex.sniperEntry,
          verdict: algoApex.masterVerdict,
          htf1h: apex.htf1hBias,
          entry: algoApex.sniperEntry,
          sl: algoApex.sl,
          tp1: algoApex.tp1,
          tp2: algoApex.tp2,
          rr: algoApex.rrLabel,
          riskUsd: algoApex.riskUsd,
          lotSize: algoApex.safeLotSize,
          walletBalance: algoApex.walletBalance,
          readinessPct: algoApex.readinessPct,
          locksPassed: algoApex.locksPassed,
          newsStatus: algoApex.newsAlert ? 'ALERT' : 'SAFE',
          dxyPrice: effectiveDxySpot,
          isChoppy: algoApex.isChoppy,
          isFomoChase: algoApex.isFomoChase,
        }),
      });
      if (res.ok && activeSymbolRef.current === reqSym) {
        const data = (await res.json()) as Partial<AskAiLiveAnswer>;
        if (data.doNow && data.why && data.exitPlan) {
          setAskAiAnswer({
            doNow: data.doNow,
            why: data.why,
            exitPlan: data.exitPlan,
            poweredByGemini: Boolean(data.poweredByGemini),
          });
        }
      }
    } catch {
      // Keep crisp instant spoken-Hindi answer already displayed
    } finally {
      setAskAiLoading(false);
    }
  };

  const handleApexExecute = () => {
    if (!algoApex.canExecute) return;
    const execSide = algoApex.masterVerdict === 'SELL' ? 'SELL' : 'BUY';
    setExecError(null);
    const err = onExecuteDemoOrder(symbol, execSide, algoApex.safeLotSize || demoDefaultLot, {
      executionPrice: algoApex.sniperEntry,
      sl: algoApex.sl,
      tp: algoApex.tp1,
      tp2: algoApex.tp2,
      partialAtTp1: true,
      autoBreakeven: true,
      note: `AI ALGO APEX ${execSide} (${algoApex.readinessPct}% · 5/5)`,
    });
    if (err) {
      setExecError(err);
      return;
    }
    setExecutedFlash(execSide);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setExecutedFlash(null), 2200);
  };

  const tfShort = (bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL') =>
    bias === 'BULLISH' ? 'BULL' : bias === 'BEARISH' ? 'BEAR' : 'FLAT';

  const htfLockBadgeClass =
    apex.htf1hBias === 'BULLISH'
      ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
      : apex.htf1hBias === 'BEARISH'
        ? 'border-rose-200 bg-rose-50 text-[#E11D48]'
        : 'border-[#E5E7EB] bg-slate-50 text-slate-600';

  const decisionBoxClass =
    algoApex.masterVerdict === 'BUY'
      ? 'border-emerald-300 bg-emerald-50/60'
      : algoApex.masterVerdict === 'SELL'
        ? 'border-rose-300 bg-rose-50/60'
        : 'border-amber-200 bg-amber-50/45';

  const decisionTextClass =
    algoApex.masterVerdict === 'BUY'
      ? 'text-[#059669]'
      : algoApex.masterVerdict === 'SELL'
        ? 'text-[#E11D48]'
        : 'text-amber-800';

  const readinessBarColor =
    algoApex.masterVerdict === 'BUY'
      ? 'bg-[#059669]'
      : algoApex.masterVerdict === 'SELL'
        ? 'bg-[#E11D48]'
        : algoApex.readinessPct >= 65
          ? 'bg-amber-500'
          : 'bg-slate-400';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
      <div className="mx-auto max-w-md px-2.5 py-2 space-y-2">
        {/* Scrollable Market Pill Strip (Pure Global Forex, Metals, Oil & Crypto) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pr-4 pb-0.5">
          {QUANT_SYMBOLS.map((sym) => {
            const active = sym === symbol;
            const symClosed = isWeekendForSymbol(sym);
            return (
              <button
                key={sym}
                type="button"
                onClick={() => switchSymbolInstant(sym, true)}
                className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[#111827] bg-[#111827] text-white'
                    : symClosed
                      ? 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/60'
                      : 'border-[#E5E7EB] bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{tvToSmcLabel(sym)}</span>
                {symClosed && (
                  <span
                    aria-label="Weekend Closed"
                    className={`text-[7.5px] font-extrabold uppercase ${active ? 'text-amber-300' : 'text-amber-700'}`}
                  >
                    CLOSED
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {isWeekendClosed && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-amber-900">
            <span>WEEKEND CLOSED — लाइव स्कैन अभी Crypto पर है</span>
            <button
              type="button"
              onClick={() => switchSymbolInstant('BTCUSDT', true)}
              className="shrink-0 rounded-md bg-[#111827] px-2 py-0.5 text-[9px] font-bold text-white cursor-pointer"
            >
              BTC Live
            </button>
          </div>
        )}

        {/* UNIFIED MASTER CONTAINER: AI ALGO APEX ENGINE */}
        <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2 text-[#111827]">
          {/* Compact Master Header */}
          <header className="space-y-1.5 pb-2 border-b border-[#E5E7EB]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111827] text-white shrink-0">
                  <BrainCircuit className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-500 leading-none">
                    AI ALGO APEX ENGINE
                  </p>
                  <div className="mt-0.5 flex items-baseline gap-1.5 leading-none">
                    <span className="text-xs font-extrabold text-[#111827] whitespace-nowrap">
                      {tvToSmcLabel(symbol)}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-[#111827] whitespace-nowrap">
                      {liveSpot !== null ? liveSpot.toFixed(prec) : '--'}
                    </span>
                    {effectiveDxySpot !== null && (
                      <span className="font-mono-tabular text-[9px] font-bold text-slate-500 whitespace-nowrap">
                        DXY {effectiveDxySpot.toFixed(2)}
                      </span>
                    )}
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

            {/* Lock & Readiness Bar */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono-tabular">
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[8.5px] font-bold whitespace-nowrap ${htfLockBadgeClass}`}
              >
                <Lock className="h-2.5 w-2.5 shrink-0" />
                <span>1H HTF LOCKED ({tfShort(apex.htf1hBias)})</span>
              </span>

              <span
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[8.5px] font-extrabold whitespace-nowrap ${toneBadgeClass(
                  algoApex.locksPassed === 5 && algoApex.canExecute ? algoApex.verdictTone : 'amber'
                )}`}
              >
                {algoApex.locksPassed}/{algoApex.totalLocks} LOCKS
              </span>
            </div>

            <div className="space-y-0.5">
              <div className="flex items-center justify-between font-mono-tabular text-[9px] font-bold">
                <span className="text-slate-500 uppercase tracking-wide">
                  READINESS: {algoApex.readinessPct}%
                </span>
                <span className="text-[#111827]">
                  29 Features · WR {apex.backtest.overallWinRate}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-100">
                <div
                  className={`h-full transition-all duration-300 ${readinessBarColor}`}
                  style={{ width: `${algoApex.readinessPct}%` }}
                />
              </div>
            </div>
          </header>

          {/* CENTER DECISION BOX */}
          <section
            aria-label="Master Verdict"
            className={`rounded-xl border p-2.5 space-y-1.5 transition-colors ${decisionBoxClass}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {algoApex.masterVerdict === 'WAIT' ? (
                  <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                ) : (
                  <ShieldCheck
                    className={`h-4 w-4 shrink-0 ${
                      algoApex.masterVerdict === 'BUY' ? 'text-[#059669]' : 'text-[#E11D48]'
                    }`}
                  />
                )}
                <h2 className={`text-sm font-extrabold tracking-tight leading-none ${decisionTextClass}`}>
                  {algoApex.verdictBadgeText}
                </h2>
              </div>

              {/* 5-Lock Mini Dots */}
              <div className="flex items-center gap-1 font-mono-tabular">
                {algoApex.gates.map((g) => (
                  <span
                    key={g.id}
                    className={`rounded border px-1 py-0.5 text-[7.5px] font-bold leading-none whitespace-nowrap ${
                      g.passed
                        ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                        : 'border-[#E5E7EB] bg-white text-slate-400'
                    }`}
                  >
                    {g.label}
                  </span>
                ))}
              </div>
            </div>

            {/* 2-Line Pure Devanagari Hindi AI Coach Summary */}
            <p className="text-[11px] font-medium text-[#111827] leading-snug">
              {algoApex.coachSummaryHi}
            </p>
          </section>

          {/* CRISP 2x2 EXECUTION GRID: SNIPER ENTRY | STOP LOSS | TARGET 1 | TARGET 2 (+pts) */}
          <section aria-label="Execution Grid" className="grid grid-cols-2 gap-1.5 font-mono-tabular">
            <div className="rounded-lg border border-[#E5E7EB] bg-slate-50/70 px-2.5 py-1.5 min-w-0">
              <span className="block text-[8.5px] font-bold uppercase tracking-wider text-slate-500">
                SNIPER ENTRY
              </span>
              <span className="block mt-0.5 font-mono text-xs font-extrabold text-[#111827] whitespace-nowrap">
                {algoApex.sniperEntry > 0 ? algoApex.sniperEntry.toFixed(prec) : '--'}
              </span>
            </div>

            <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 min-w-0">
              <span className="block text-[8.5px] font-bold uppercase tracking-wider text-[#E11D48]">
                STOP LOSS
              </span>
              <span className="block mt-0.5 font-mono text-xs font-extrabold text-[#B91C1C] whitespace-nowrap">
                {algoApex.sl > 0 ? algoApex.sl.toFixed(prec) : '--'}
              </span>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 min-w-0">
              <span className="block text-[8.5px] font-bold uppercase tracking-wider text-[#059669]">
                TARGET 1
              </span>
              <span className="block mt-0.5 font-mono text-xs font-extrabold text-[#047857] whitespace-nowrap">
                {algoApex.tp1 > 0 ? algoApex.tp1.toFixed(prec) : '--'}
              </span>
            </div>

            <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[8.5px] font-bold uppercase tracking-wider text-[#059669]">
                  TARGET 2
                </span>
                <span className="text-[8px] font-bold text-[#047857] whitespace-nowrap">
                  {algoApex.tp2Pts > 0 ? `+${algoApex.tp2Pts.toFixed(prec)}` : ''}
                </span>
              </div>
              <span className="block mt-0.5 font-mono text-xs font-extrabold text-[#065F46] whitespace-nowrap">
                {algoApex.tp2 > 0 ? algoApex.tp2.toFixed(prec) : '--'}
              </span>
            </div>
          </section>

          {/* Compact Footer: Safe Lot Size + Partial/BE Rule + Action Button */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9.5px] font-medium text-slate-600 px-0.5">
              <span className="font-mono-tabular font-bold text-[#111827] whitespace-nowrap">
                Safe Lot: {algoApex.safeLotSize.toFixed(2)} ({algoApex.riskPct}% · ${algoApex.riskUsd.toFixed(2)})
              </span>
              <span className="whitespace-nowrap font-semibold text-slate-700">
                RR {algoApex.rrLabel}
              </span>
            </div>
            <p className="text-[9.5px] font-semibold text-slate-600 px-0.5 leading-tight">
              {algoApex.partialBeRuleHi}
            </p>

            {execError && (
              <p className="text-[10px] font-semibold text-[#E11D48] px-0.5">{execError}</p>
            )}

            <button
              type="button"
              disabled={!algoApex.canExecute}
              onClick={handleApexExecute}
              className={`w-full min-h-[36px] rounded-xl px-3 py-2 text-[11px] font-extrabold text-white flex items-center justify-center gap-1.5 transition-all active:scale-[0.99] disabled:cursor-not-allowed ${
                !algoApex.canExecute
                  ? 'bg-slate-400 cursor-not-allowed'
                  : algoApex.masterVerdict === 'SELL'
                    ? 'bg-[#E11D48] hover:bg-[#BE123C] cursor-pointer'
                    : 'bg-[#059669] hover:bg-[#047857] cursor-pointer'
              }`}
            >
              {executedFlash ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{executedFlash} Executed · SL &amp; TP Placed</span>
                </>
              ) : !algoApex.canExecute ? (
                <>
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>{algoApex.executeLabel}</span>
                </>
              ) : (
                <>
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  <span>{algoApex.executeLabel}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleAskAiLive()}
              className="w-full min-h-[34px] rounded-xl border border-[#111827] bg-[#FFFFFF] hover:bg-slate-50 px-3 py-1.5 text-[11px] font-extrabold text-[#111827] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sparkles className={`h-3.5 w-3.5 shrink-0 ${askAiLoading ? 'animate-spin' : ''}`} />
              <span>
                {askAiLoading ? 'AI चार्ट देख रहा है...' : 'Ask AI Live (चार्ट से पूछें)'}
              </span>
            </button>

            {askAiAnswer && (
              <div className="rounded-xl border border-[#E5E7EB] bg-slate-50/80 p-2.5 space-y-1.5 text-[#111827]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-600">
                    सीधी हिंदी में AI सलाह
                  </span>
                  <button
                    type="button"
                    aria-label="Close AI Answer"
                    onClick={() => setAskAiAnswer(null)}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <ul className="space-y-1 text-[10.5px] leading-snug">
                  <li>
                    <strong className="font-extrabold text-[#111827]">① अभी क्या करें:</strong>{' '}
                    <span className="text-slate-800">{askAiAnswer.doNow}</span>
                  </li>
                  <li>
                    <strong className="font-extrabold text-[#111827]">② क्यों (असली कारण):</strong>{' '}
                    <span className="text-slate-800">{askAiAnswer.why}</span>
                  </li>
                  <li>
                    <strong className="font-extrabold text-[#111827]">③ कहाँ बाहर निकलें:</strong>{' '}
                    <span className="text-slate-800">{askAiAnswer.exitPlan}</span>
                  </li>
                </ul>
              </div>
            )}
          </div>

          {/* SMOOTH SIDE-SCROLLING 8-MODULE BAR (Uniform 152px Mini-Cards) */}
          <div className="pt-1 border-t border-[#E5E7EB]">
            <div className="flex items-center justify-between mb-1.5 px-0.5">
              <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                8 Institutional Modules · Swipe →
              </span>
              <span className="font-mono-tabular text-[8.5px] font-bold text-slate-400">
                1–8
              </span>
            </div>

            <div className="flex gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1 pr-2">
              {algoApex.modules.map((mod) => (
                <article
                  key={mod.id}
                  className={`min-w-[152px] w-[152px] shrink-0 snap-start rounded-xl border p-2 flex flex-col justify-between gap-1.5 ${toneCardAccent(
                    mod.tone
                  )}`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <h3 className="text-[9.5px] font-extrabold text-[#111827] leading-tight whitespace-nowrap">
                        {mod.title}
                      </h3>
                    </div>
                    <div className="flex items-center justify-between gap-1 font-mono-tabular">
                      <span
                        className={`inline-flex items-center rounded border px-1 py-0.5 text-[7.5px] font-extrabold leading-none whitespace-nowrap ${toneBadgeClass(
                          mod.tone
                        )}`}
                      >
                        {mod.badge}
                      </span>
                      {mod.metricSecondary && (
                        <span className="text-[8px] font-bold text-slate-500 whitespace-nowrap">
                          {mod.metricSecondary}
                        </span>
                      )}
                    </div>
                    <p className="font-mono-tabular text-[11px] font-extrabold text-[#111827] leading-tight whitespace-nowrap">
                      {mod.metricPrimary}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="text-[9.5px] font-medium text-slate-700 leading-snug">
                      {mod.hindiInsight}
                    </p>
                    {mod.actionSymbol && mod.actionLabel && (
                      <button
                        type="button"
                        onClick={() => {
                          switchSymbolInstant(mod.actionSymbol!, true);
                          onNavigateTab('terminal');
                        }}
                        className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-[#111827] hover:bg-slate-800 px-1.5 py-1 text-[9px] font-bold text-white whitespace-nowrap cursor-pointer"
                      >
                        <span>{mod.actionLabel}</span>
                        <ArrowUpRight className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* COMPACT LIVE CONTEXT: Liquidation | Orderflow • 26 */}
          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#E5E7EB]">
            <section
              aria-label="Liquidation"
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1 min-w-0"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  <Target className="h-3 w-3 text-[#E11D48] shrink-0" />
                  <h2 className="text-[10px] font-extrabold text-[#111827] whitespace-nowrap">
                    Liquidation
                  </h2>
                </div>
                <span className="font-mono-tabular text-[8px] font-semibold text-slate-500 whitespace-nowrap">
                  ATR {apex.hasData ? apex.atr.toFixed(prec) : '--'}
                </span>
              </div>
              <div className="space-y-1 font-mono-tabular text-[9.5px]">
                <div className="flex items-center justify-between rounded bg-rose-50/70 px-1.5 py-0.5">
                  <span className="font-semibold text-[#E11D48]">Short Liq</span>
                  <span className="font-bold text-[#111827] whitespace-nowrap">
                    {apex.hasData ? apex.bslDeep.toFixed(prec) : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded bg-emerald-50/70 px-1.5 py-0.5">
                  <span className="font-semibold text-[#059669]">Long Liq</span>
                  <span className="font-bold text-[#111827] whitespace-nowrap">
                    {apex.hasData ? apex.sslDeep.toFixed(prec) : '--'}
                  </span>
                </div>
              </div>
            </section>

            <section
              aria-label="Orderflow 26 Algos"
              className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1.5 flex flex-col justify-between min-w-0"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  <Flame className="h-3 w-3 text-[#111827] shrink-0" />
                  <h2 className="text-[10px] font-extrabold text-[#111827] whitespace-nowrap">
                    Orderflow • 26
                  </h2>
                </div>
                <span className="font-mono-tabular text-[8.5px] font-extrabold text-[#111827] whitespace-nowrap">
                  {apex.bullishAlgos}B·{apex.bearishAlgos}S
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono-tabular text-[9.5px] font-bold">
                  <span className="text-[#059669]">B {apex.smartMoneyBuyPct}%</span>
                  <span className="text-[#E11D48]">S {apex.smartMoneySellPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full overflow-hidden bg-slate-100 flex">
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
            </section>
          </div>

          {/* COMPACT ADVERSARIAL MARKET-MAKER & BAYESIAN AI (100% Strictly Synced) */}
          <section
            aria-label="Adversarial Market-Maker and Bayesian AI"
            className="rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 space-y-1.5 text-[#111827]"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                <Radar className="h-3 w-3 text-[#111827] shrink-0" />
                <h2 className="text-[9.5px] font-extrabold text-[#111827] leading-tight">
                  Adversarial Market-Maker &amp; Bayesian AI
                </h2>
              </div>
              <span className="font-mono-tabular text-[8px] font-bold text-slate-500 whitespace-nowrap shrink-0">
                Liq:{adversarial.bayesianLiqPct}%|Flow:{adversarial.bayesianFlowPct}%|Mom:{adversarial.bayesianMomPct}%
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1 font-mono-tabular text-[9.5px] font-bold">
              <span
                className={
                  adversarial.retailSide === 'LONG' ? 'text-[#E11D48]' : 'text-[#059669]'
                }
              >
                Retail: {adversarial.retailSide === 'LONG' ? adversarial.retailLongPct : adversarial.retailShortPct}%{' '}
                {adversarial.retailSide}
              </span>
              <span
                className={
                  adversarial.counterCrowdSide === 'BUY' ? 'text-[#059669]' : 'text-[#E11D48]'
                }
              >
                Smart Money: {adversarial.counterCrowdSide}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono-tabular">
              <span className="text-[9px] font-bold text-slate-600 whitespace-nowrap">
                Hunt: {adversarial.hasData ? adversarial.stopHuntTarget.toFixed(prec) : '--'}
              </span>
              <button
                type="button"
                disabled={!adversarial.approved}
                onClick={handleApexExecute}
                className={`inline-flex items-center rounded px-2 py-0.5 text-[8.5px] font-bold leading-tight whitespace-nowrap transition-colors ${
                  adversarial.approved
                    ? adversarial.counterCrowdSide === 'BUY'
                      ? 'bg-[#059669] hover:bg-[#047857] text-white cursor-pointer'
                      : 'bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer'
                    : 'border border-amber-300 bg-amber-50 text-amber-800 cursor-not-allowed'
                }`}
              >
                {adversarial.vetoLabel}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
