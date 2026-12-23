import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  CandlestickChart,
  Compass,
  Droplets,
  Gauge,
  Layers,
  LayoutGrid,
  Newspaper,
  ScanLine,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { AppTab } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import type { QuantCandle } from '../utils/apexQuantEngine';
import { apiUrl } from '../utils/apiConfig';
import { isWeekendForSymbol } from '../utils/marketHours';
import { AI_PRO_SYMBOLS, runAiProEngine } from '../utils/aiProEngine';
import { publishAiProSnapshot } from '../utils/aiProBus';
import type { WhaleFlowSnapshot } from '../utils/globalLivePriceStore';
import { DEMO_SYMBOL_SPECS, type DemoAccountMetrics, type DemoPosition } from '../utils/demoAccount';
import type { CalendarImpactResponse, EnrichedCalendarEvent } from '../utils/newsCalendarFallback';
import {
  MODULE_META_LIST,
  runMasterAiTerminal,
  type AiModuleId,
  type ModuleSignal,
} from '../utils/aiModulesEngine';
import { ModuleDetailRouter } from './aiModules/MasterAndModulesViews';

interface AiProViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  dxyPrice?: number | null;
  dxyChangePct?: number;
  whaleFlow?: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  walletBalance: number;
  demoPositions?: DemoPosition[];
  demoMetrics?: DemoAccountMetrics | null;
  onSelectSymbol: (symbol: SmcSymbol) => void;
  onNavigateTab: (tab: AppTab) => void;
}

interface GeminiReasoningState {
  marketMoveHi: string;
  entryTimingHi: string;
  exitRuleHi: string;
  poweredByGemini: boolean;
}

interface CandleBundle {
  c5m: QuantCandle[];
  c15m: QuantCandle[];
  c1h: QuantCandle[];
  c4h: QuantCandle[];
  fetchedAt: number;
}

const MODULE_ICONS: Record<AiModuleId, React.ComponentType<{ className?: string }>> = {
  master: LayoutGrid,
  priceAction: CandlestickChart,
  smcIct: Layers,
  indicators: Activity,
  liquidity: Droplets,
  volumeProfile: BarChart3,
  mtf: TrendingUp,
  candleXray: ScanLine,
  patterns: Compass,
  supportResistance: BookOpen,
  volatility: Gauge,
  newsFundamental: Newspaper,
  riskManagement: ShieldCheck,
};

function formatPairText(txt: string): string {
  return txt
    .replace(/\bXAUUSD\b/g, 'XAU/USD')
    .replace(/\bXAGUSD\b/g, 'XAG/USD')
    .replace(/\bEURUSD\b/g, 'EUR/USD')
    .replace(/\bGBPUSD\b/g, 'GBP/USD')
    .replace(/\bBTCUSDT\b/g, 'BTC/USDT')
    .replace(/\bETHUSDT\b/g, 'ETH/USDT')
    .replace(/\bSOLUSDT\b/g, 'SOL/USDT');
}

function signalTone(sig: ModuleSignal): string {
  if (sig === 'BUY') return 'text-[#059669]';
  if (sig === 'SELL') return 'text-[#E11D48]';
  return 'text-[#94A3B8]';
}

async function fetchServerKlines(
  symbol: string,
  interval: '5m' | '15m' | '1h' | '4h',
  limit = 120
): Promise<QuantCandle[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      apiUrl(`/api/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`),
      { cache: 'no-store', signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as { candles?: QuantCandle[] };
    if (!Array.isArray(json?.candles)) return [];
    return json.candles.filter((b) => Number.isFinite(b.close) && b.close > 0);
  } catch {
    return [];
  }
}

export const AiProView: React.FC<AiProViewProps> = ({
  activeSymbol,
  liveSymbolPrices,
  dxyPrice = null,
  dxyChangePct = 0,
  whaleFlow,
  walletBalance,
  demoPositions = [],
  demoMetrics = null,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const safeInitialSym: SmcSymbol = AI_PRO_SYMBOLS.some((s) => s.symbol === activeSymbol)
    ? activeSymbol
    : 'XAUUSD';
  const [selectedSym, setSelectedSym] = useState<SmcSymbol>(safeInitialSym);
  const [activeModule, setActiveModule] = useState<AiModuleId>('master');
  const [riskPct, setRiskPct] = useState<number>(1.5);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [calendarEvents, setCalendarEvents] = useState<EnrichedCalendarEvent[]>([]);
  const bundleCacheRef = useRef<Partial<Record<SmcSymbol, CandleBundle>>>({});
  const geminiCacheRef = useRef<
    Partial<Record<SmcSymbol, { data: GeminiReasoningState; key: string; fetchedAt: number }>>
  >({});
  const [geminiState, setGeminiState] = useState<GeminiReasoningState | null>(null);
  const [geminiLoading, setGeminiLoading] = useState(false);

  // Keep symbol synced with Chart tab
  useEffect(() => {
    if (AI_PRO_SYMBOLS.some((s) => s.symbol === activeSymbol) && activeSymbol !== selectedSym) {
      setSelectedSym(activeSymbol);
    }
  }, [activeSymbol, selectedSym]);

  // Fetch genuine PrimeXBT OHLCV klines across 4 timeframes
  const loadCandlesForSymbol = useCallback(async (sym: SmcSymbol) => {
    const meta = AI_PRO_SYMBOLS.find((s) => s.symbol === sym);
    if (!meta) return;
    const [c5m, c15m, c1h, c4h] = await Promise.all([
      fetchServerKlines(sym, '5m', 100),
      fetchServerKlines(sym, '15m', 120),
      fetchServerKlines(sym, '1h', 100),
      fetchServerKlines(sym, '4h', 80),
    ]);

    const prev = bundleCacheRef.current[sym];
    const next5m = c5m.length >= 10 ? c5m : prev?.c5m ?? [];
    const next15m = c15m.length >= 10 ? c15m : prev?.c15m ?? [];
    const next1h = c1h.length >= 10 ? c1h : prev?.c1h ?? [];
    const next4h = c4h.length >= 10 ? c4h : prev?.c4h ?? [];
    if (next5m.length > 0 || next15m.length > 0 || next1h.length > 0 || next4h.length > 0) {
      bundleCacheRef.current[sym] = {
        c5m: next5m,
        c15m: next15m,
        c1h: next1h,
        c4h: next4h,
        fetchedAt: Date.now(),
      };
      setCacheVersion((v) => v + 1);
    }
  }, []);

  useEffect(() => {
    void loadCandlesForSymbol(selectedSym);
    const id = window.setInterval(() => {
      void loadCandlesForSymbol(selectedSym);
    }, 15_000);
    return () => window.clearInterval(id);
  }, [selectedSym, loadCandlesForSymbol]);

  // Fetch real live macro calendar events silently (refresh every 60s)
  useEffect(() => {
    let active = true;
    const loadCalendar = async () => {
      try {
        const res = await fetch(apiUrl('/api/calendar-impact'), { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as CalendarImpactResponse;
        if (active && Array.isArray(json?.events)) {
          setCalendarEvents(json.events);
        }
      } catch {
        // Keep last verified events gracefully
      }
    };
    void loadCalendar();
    const id = window.setInterval(() => void loadCalendar(), 60_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const bundle = bundleCacheRef.current[selectedSym];
  const liveSpot = liveSymbolPrices[selectedSym] ?? null;
  const activeWhaleFlow = whaleFlow?.[selectedSym] ?? null;

  // Keep existing AI Pro output running and published to the 0ms bus so Candle X-Ray stays synced
  const output = useMemo(() => {
    void cacheVersion;
    const b = bundleCacheRef.current[selectedSym];
    return runAiProEngine({
      symbol: selectedSym,
      candles5m: b?.c5m ?? [],
      candles15m: b?.c15m ?? [],
      candles1h: b?.c1h ?? [],
      candles4h: b?.c4h ?? [],
      liveSpot,
      dxyPrice,
      whaleFlow: activeWhaleFlow,
      walletBalance,
    });
  }, [selectedSym, cacheVersion, liveSpot, dxyPrice, activeWhaleFlow, walletBalance]);

  useEffect(() => {
    publishAiProSnapshot(output);
  }, [output]);

  // Run all 12 independent engines + Master AI evidence-based synthesis
  const master = useMemo(() => {
    void cacheVersion;
    const b = bundleCacheRef.current[selectedSym];
    return runMasterAiTerminal({
      symbol: selectedSym,
      candles5m: b?.c5m ?? [],
      candles15m: b?.c15m ?? [],
      candles1h: b?.c1h ?? [],
      candles4h: b?.c4h ?? [],
      liveSpot,
      dxyPrice,
      dxyChangePct,
      whaleFlow: activeWhaleFlow,
      calendarEvents,
      walletBalance,
      metrics: demoMetrics,
      openPositions: demoPositions,
      riskPct,
    });
  }, [
    selectedSym,
    cacheVersion,
    liveSpot,
    dxyPrice,
    dxyChangePct,
    activeWhaleFlow,
    calendarEvents,
    walletBalance,
    demoMetrics,
    demoPositions,
    riskPct,
  ]);

  // Optional live Gemini spoken Hindi summary (cached 45s per symbol/state)
  useEffect(() => {
    if (!output.hasData || output.isWeekendClosed) {
      setGeminiState(null);
      return;
    }
    const cacheKey = `${output.symbol}_${master.verdict}_${output.tf5m}_${output.tf15m}_${output.tf1h}_${output.tf4h}_${master.recommendedLot.toFixed(2)}_${Math.round(walletBalance)}`;
    const cached = geminiCacheRef.current[output.symbol];
    if (cached && cached.key === cacheKey && Date.now() - cached.fetchedAt < 45_000) {
      setGeminiState(cached.data);
      return;
    }

    let cancelled = false;
    setGeminiLoading(true);
    const zlemaInd = output.xRay.zeroLagIndicators.find((z) => z.id === 'zlema-hma');
    const fvgInd = output.xRay.zeroLagIndicators.find((z) => z.id === 'fvg-ob');
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(apiUrl('/api/ai-pro-reasoning'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: master.displaySymbol,
            spot: master.liveSpot ?? 0,
            dxyPrice: output.dxyPrice,
            verdict: master.verdict,
            tradeSide: master.plannedSide,
            confidencePct: Math.round((master.alignedVotes / master.totalModules) * 100),
            htf5m: output.tf5m,
            htf15m: output.tf15m,
            htf1h: output.tf1h,
            htf4h: output.tf4h,
            ema20: output.ema20,
            ema50: output.ema50,
            avwap: output.avwap,
            volRatio: output.volRatio,
            rsi14: output.rsi14,
            stochRsiK: output.xRay.stochRsiK,
            poc: output.xRay.volumeProfile.poc,
            vah: output.xRay.volumeProfile.vah,
            val: output.xRay.volumeProfile.val,
            largeBuyerCount: output.xRay.largeBuyerCount,
            largeSellerCount: output.xRay.largeSellerCount,
            buyersPct: output.xRay.buyersPct,
            sellersPct: output.xRay.sellersPct,
            flowLabelHi: output.xRay.flowLabelHi,
            zlemaHmaSig: zlemaInd?.signal ?? 'FLAT',
            fvgObMid: fvgInd?.valueText ?? '',
            entry: master.entry,
            sl: master.sl,
            tp1: master.tp1,
            tp2: master.tp2,
            walletBalance,
            riskUsd: master.riskUsd,
            lotSize: master.recommendedLot,
            isWeekendClosed: master.isWeekendClosed,
          }),
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as Partial<GeminiReasoningState>;
        if (!cancelled && json.marketMoveHi && json.entryTimingHi && json.exitRuleHi) {
          const next: GeminiReasoningState = {
            marketMoveHi: formatPairText(json.marketMoveHi),
            entryTimingHi: formatPairText(json.entryTimingHi),
            exitRuleHi: formatPairText(json.exitRuleHi),
            poweredByGemini: Boolean(json.poweredByGemini),
          };
          geminiCacheRef.current[output.symbol] = {
            data: next,
            key: cacheKey,
            fetchedAt: Date.now(),
          };
          setGeminiState(next);
        }
      } catch {
        // Fallback to instant engine-generated spoken Hindi text
      } finally {
        if (!cancelled) setGeminiLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    output.symbol,
    output.hasData,
    output.isWeekendClosed,
    output.tf5m,
    output.tf15m,
    output.tf1h,
    output.tf4h,
    output.dxyPrice,
    output.ema20,
    output.ema50,
    output.avwap,
    output.volRatio,
    output.rsi14,
    output.xRay,
    master.displaySymbol,
    master.verdict,
    master.plannedSide,
    master.alignedVotes,
    master.totalModules,
    master.liveSpot,
    master.entry,
    master.sl,
    master.tp1,
    master.tp2,
    master.riskUsd,
    master.recommendedLot,
    master.isWeekendClosed,
    walletBalance,
  ]);

  const handlePickSymbol = (sym: SmcSymbol) => {
    setSelectedSym(sym);
    const cached = geminiCacheRef.current[sym];
    setGeminiState(cached ? cached.data : null);
    onSelectSymbol(sym);
  };

  const handlePlotOnChart = () => {
    window.dispatchEvent(
      new CustomEvent('tredaura-apply-ai-plan', {
        detail: {
          symbol: master.symbol,
          side: master.plannedSide,
          entry: master.entry,
          sl: master.sl,
          tp1: master.tp1,
          tp2: master.tp2,
        },
      })
    );
    onSelectSymbol(master.symbol);
    onNavigateTab('terminal');
  };

  const geminiBrief = useMemo(
    () =>
      geminiState ??
      (output.hasData
        ? {
            marketMoveHi: formatPairText(output.marketMoveHi),
            entryTimingHi: formatPairText(output.entryTimingHi),
            exitRuleHi: formatPairText(output.exitRuleHi),
            poweredByGemini: false,
          }
        : null),
    [geminiState, output.hasData, output.marketMoveHi, output.entryTimingHi, output.exitRuleHi]
  );

  const moduleLookup = useMemo(() => {
    const map = new Map<AiModuleId, { signal: ModuleSignal; ratio: string }>();
    map.set('master', {
      signal: master.verdict,
      ratio: `${master.alignedVotes}/${master.totalModules}`,
    });
    for (const m of master.orderedModules) {
      map.set(m.id, { signal: m.signal, ratio: `${m.checksPassed}/${m.checksTotal}` });
    }
    return map;
  }, [master]);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#FFFFFF] text-[#0F172A] overflow-hidden">
      {/* Top 8-Pair Global Asset Strip */}
      <div className="border-b border-[#E2E8F0] px-2 sm:px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-[#FFFFFF]">
        {AI_PRO_SYMBOLS.map((item) => {
          const active = item.symbol === selectedSym;
          const closed = isWeekendForSymbol(item.symbol);
          const px = liveSymbolPrices[item.symbol];
          return (
            <button
              key={item.symbol}
              type="button"
              onClick={() => handlePickSymbol(item.symbol)}
              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#0F172A] border-[#0F172A] text-white'
                  : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC]'
              }`}
            >
              <span>{item.label}</span>
              {typeof px === 'number' && px > 0 && (
                <span className={`font-mono-tabular text-[11px] ${active ? 'text-slate-300' : 'text-[#64748B]'}`}>
                  {px.toFixed(DEMO_SYMBOL_SPECS[item.symbol]?.precision ?? 2)}
                </span>
              )}
              {closed && (
                <span className={`text-[9.5px] font-bold uppercase ${active ? 'text-amber-300' : 'text-amber-700'}`}>
                  Closed
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Mobile Scrollable Module Switcher */}
      <div className="lg:hidden border-b border-[#E2E8F0] px-2 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 bg-[#F8FAFC]">
        {MODULE_META_LIST.map((meta) => {
          const active = activeModule === meta.id;
          const info = moduleLookup.get(meta.id);
          return (
            <button
              key={meta.id}
              type="button"
              onClick={() => setActiveModule(meta.id)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#FFFFFF] border-[#2563EB] text-[#2563EB]'
                  : 'bg-transparent border-transparent text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span>{meta.shortLabel}</span>
              {info && (
                <span className={`font-mono-tabular text-[10px] font-bold ${signalTone(info.signal)}`}>
                  {info.signal === 'WAIT' ? info.ratio : info.signal}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Institutional 2-Pane Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Desktop Left Rail: Master AI + 12 Engines */}
        <aside
          aria-label="AI Analysis Modules"
          className="hidden lg:flex flex-col w-[240px] shrink-0 border-r border-[#E2E8F0] bg-[#F8FAFC] overflow-y-auto py-2"
        >
          {MODULE_META_LIST.map((meta, idx) => {
            const active = activeModule === meta.id;
            const info = moduleLookup.get(meta.id);
            const Icon = MODULE_ICONS[meta.id];
            return (
              <React.Fragment key={meta.id}>
                {idx === 1 && (
                  <div className="px-3.5 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    12 Analysis Engines
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setActiveModule(meta.id)}
                  className={`mx-2 my-0.5 flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#FFFFFF] text-[#0F172A] font-semibold border border-[#CBD5E1]'
                      : 'text-[#475569] hover:bg-[#FFFFFF]/70 hover:text-[#0F172A] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#2563EB]' : 'text-[#64748B]'}`} />
                    <span className="truncate">{meta.label}</span>
                  </span>
                  {info && (
                    <span className={`font-mono-tabular text-[10px] font-extrabold shrink-0 ${signalTone(info.signal)}`}>
                      {info.signal === 'WAIT' ? info.ratio : info.signal}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </aside>

        {/* Main Analysis Canvas */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 pb-24 lg:pb-8">
          <div className="mx-auto max-w-5xl">
            <ModuleDetailRouter
              moduleId={activeModule}
              master={master}
              riskPct={riskPct}
              onChangeRiskPct={setRiskPct}
              onBack={() => setActiveModule('master')}
              onOpenModule={(id) => setActiveModule(id)}
              onPlotOnChart={handlePlotOnChart}
              geminiBrief={geminiBrief}
              geminiLoading={geminiLoading}
            />

            {!bundle && (
              <p className="text-center text-[11.5px] font-medium text-[#64748B] pt-4">
                Connecting to live PrimeXBT OHLCV feed for {master.displaySymbol}...
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
