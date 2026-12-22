import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock, Sparkles, ShieldCheck } from 'lucide-react';
import type { AppTab } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import type { QuantCandle } from '../utils/apexQuantEngine';
import { apiUrl } from '../utils/apiConfig';
import { isWeekendForSymbol } from '../utils/marketHours';
import { AI_PRO_SYMBOLS, runAiProEngine } from '../utils/aiProEngine';
import { publishAiProSnapshot } from '../utils/aiProBus';
import type { WhaleFlowSnapshot } from '../utils/globalLivePriceStore';

interface AiProViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  dxyPrice?: number | null;
  whaleFlow?: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  walletBalance: number;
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

const BINANCE_REST_BASES = [
  'https://api.binance.com',
  'https://data-api.binance.vision',
] as const;

async function fetchBinanceKlines(symbol: string, interval: '5m' | '15m' | '1h' | '4h', limit = 120): Promise<QuantCandle[]> {
  for (const base of BINANCE_REST_BASES) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(
        `${base}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
        { cache: 'no-store', signal: controller.signal }
      );
      window.clearTimeout(timer);
      if (!res.ok) continue;
      const rows = (await res.json()) as Array<Array<string | number>>;
      if (!Array.isArray(rows) || rows.length === 0) continue;
      return rows
        .map((r) => ({
          time: Math.floor(Number(r[0]) / 1000),
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: Number(r[5]),
        }))
        .filter((b) => Number.isFinite(b.close) && b.close > 0);
    } catch {
      // try next Binance mirror
    }
  }
  return [];
}

async function fetchServerKlines(symbol: string, interval: '5m' | '15m' | '1h' | '4h', limit = 120): Promise<QuantCandle[]> {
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

const ConfidenceRing: React.FC<{ pct: number; verdict: 'BUY' | 'SELL' | 'WAIT' }> = ({
  pct,
  verdict,
}) => {
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = (safePct / 100) * circ;
  const stroke =
    verdict === 'BUY' ? '#059669' : verdict === 'SELL' ? '#E11D48' : safePct >= 45 ? '#D97706' : '#64748B';
  const textClass =
    verdict === 'BUY' ? 'text-[#059669]' : verdict === 'SELL' ? 'text-[#E11D48]' : 'text-[#111827]';

  return (
    <div className="relative h-[70px] w-[70px] shrink-0 flex items-center justify-center">
      <svg className="h-full w-full -rotate-90" viewBox="0 0 68 68" aria-hidden="true">
        <circle cx="34" cy="34" r={r} fill="none" stroke="#F1F5F9" strokeWidth="6" />
        <circle
          cx="34"
          cy="34"
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center font-mono-tabular">
        <span className={`text-[15px] font-extrabold leading-none ${textClass}`}>
          {safePct}%
        </span>
        <span className="text-[7.5px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">
          AI
        </span>
      </div>
    </div>
  );
};

export const AiProView: React.FC<AiProViewProps> = ({
  activeSymbol,
  liveSymbolPrices,
  dxyPrice = null,
  whaleFlow,
  walletBalance,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const safeInitialSym: SmcSymbol = AI_PRO_SYMBOLS.some((s) => s.symbol === activeSymbol)
    ? activeSymbol
    : 'XAUUSD';
  const [selectedSym, setSelectedSym] = useState<SmcSymbol>(safeInitialSym);
  const [cacheVersion, setCacheVersion] = useState(0);
  const bundleCacheRef = useRef<Partial<Record<SmcSymbol, CandleBundle>>>({});
  const geminiCacheRef = useRef<
    Partial<Record<SmcSymbol, { data: GeminiReasoningState; key: string; fetchedAt: number }>>
  >({});
  const [geminiState, setGeminiState] = useState<GeminiReasoningState | null>(null);
  const [geminiLoading, setGeminiLoading] = useState(false);

  // Sync external symbol changes from Chart tab
  useEffect(() => {
    if (AI_PRO_SYMBOLS.some((s) => s.symbol === activeSymbol) && activeSymbol !== selectedSym) {
      setSelectedSym(activeSymbol);
    }
  }, [activeSymbol, selectedSym]);

  const loadCandlesForSymbol = useCallback(async (sym: SmcSymbol) => {
    const meta = AI_PRO_SYMBOLS.find((s) => s.symbol === sym);
    if (!meta) return;
    const isCrypto = meta.isCrypto;
    const [c5m, c15m, c1h, c4h] = isCrypto
      ? await Promise.all([
          fetchBinanceKlines(sym, '5m', 100),
          fetchBinanceKlines(sym, '15m', 120),
          fetchBinanceKlines(sym, '1h', 100),
          fetchBinanceKlines(sym, '4h', 80),
        ])
      : await Promise.all([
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

  const bundle = bundleCacheRef.current[selectedSym];
  const liveSpot = liveSymbolPrices[selectedSym] ?? null;
  const activeWhaleFlow = whaleFlow?.[selectedSym] ?? null;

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

  // Publish live output to 0ms shared bus so Candle X-Ray stays instantaneously synced
  useEffect(() => {
    publishAiProSnapshot(output);
  }, [output]);

  // Fetch genuine live Gemini AI reasoning silently when symbol/verdict changes (cached 45s per symbol)
  useEffect(() => {
    if (!output.hasData || output.isWeekendClosed) {
      setGeminiState(null);
      return;
    }
    const cacheKey = `${output.symbol}_${output.verdict}_${output.tf5m}_${output.tf15m}_${output.tf1h}_${output.tf4h}`;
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
            symbol: output.symbol,
            spot: output.liveSpot ?? 0,
            dxyPrice: output.dxyPrice,
            verdict: output.verdict,
            tradeSide: output.tradeSide,
            confidencePct: output.confidencePct,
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
            entry: output.sniperEntry,
            sl: output.sl,
            tp1: output.tp1,
            tp2: output.tp2,
            walletBalance: output.walletBalance,
            riskUsd: output.riskUsd,
            lotSize: output.safeLotSize,
            isWeekendClosed: output.isWeekendClosed,
          }),
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as Partial<GeminiReasoningState>;
        if (!cancelled && json.marketMoveHi && json.entryTimingHi && json.exitRuleHi) {
          const next: GeminiReasoningState = {
            marketMoveHi: json.marketMoveHi,
            entryTimingHi: json.entryTimingHi,
            exitRuleHi: json.exitRuleHi,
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
        // Keep instant live OHLCV spoken Hindi text gracefully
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
    output.verdict,
    output.tf5m,
    output.tf15m,
    output.tf1h,
    output.tf4h,
    output.hasData,
    output.isWeekendClosed,
    output.liveSpot,
    output.dxyPrice,
    output.tradeSide,
    output.confidencePct,
    output.ema20,
    output.ema50,
    output.avwap,
    output.volRatio,
    output.rsi14,
    output.xRay,
    output.sniperEntry,
    output.sl,
    output.tp1,
    output.tp2,
    output.walletBalance,
    output.riskUsd,
    output.safeLotSize,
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
          symbol: output.symbol,
          side: output.tradeSide,
          entry: output.sniperEntry,
          sl: output.sl,
          tp1: output.tp1,
          tp2: output.tp2,
        },
      })
    );
    onSelectSymbol(output.symbol);
    onNavigateTab('terminal');
  };

  const activeMeta = AI_PRO_SYMBOLS.find((s) => s.symbol === selectedSym) ?? AI_PRO_SYMBOLS[0];
  const isBuy = output.verdict === 'BUY';
  const isSell = output.verdict === 'SELL';
  const showMove = (!output.isWeekendClosed && geminiState?.marketMoveHi) || output.marketMoveHi;
  const showTiming = (!output.isWeekendClosed && geminiState?.entryTimingHi) || output.entryTimingHi;
  const showExit = (!output.isWeekendClosed && geminiState?.exitRuleHi) || output.exitRuleHi;

  const fmt = (n: number) => (output.hasData && n > 0 ? n.toFixed(output.prec) : '--');
  const checks = [
    { label: '5M', ok: output.alignChecks.htf5mOk },
    { label: '15M', ok: output.alignChecks.htf15mOk },
    { label: '1H', ok: output.alignChecks.htf1hOk },
    { label: '4H', ok: output.alignChecks.htf4hOk },
    { label: 'EMA', ok: output.alignChecks.emaOk },
    { label: 'VWAP', ok: output.alignChecks.vwapOk },
    { label: 'VOL', ok: output.alignChecks.volOk },
  ];

  const verdictBannerClass = isBuy
    ? 'bg-emerald-50 border-emerald-200 text-[#047857]'
    : isSell
      ? 'bg-rose-50 border-rose-200 text-[#B91C1C]'
      : 'bg-slate-50 border-[#E5E7EB] text-[#111827]';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
      <div className="mx-auto max-w-md px-3 py-2.5 space-y-2.5">
        {/* Scrollable 8-Pair Global Asset Selector Pills (Zero Indian Markets) */}
        <div
          aria-label="Global Asset Selector"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {AI_PRO_SYMBOLS.map((item) => {
            const active = item.symbol === selectedSym;
            const closed = isWeekendForSymbol(item.symbol);
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => handlePickSymbol(item.symbol)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#111827] border-[#111827] text-white shadow-sm'
                    : 'bg-[#FFFFFF] border-[#E5E7EB] text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    closed ? 'bg-amber-400' : active ? 'bg-emerald-400' : 'bg-[#059669]'
                  }`}
                />
                <span>{item.label}</span>
                {closed && (
                  <span
                    className={`text-[8.5px] font-extrabold uppercase ${
                      active ? 'text-amber-300' : 'text-amber-700'
                    }`}
                  >
                    CLOSED
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Single Sleek Glass-Bordered Executive AI Card */}
        <section
          aria-label="AI Pro Executive Card"
          className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-[0_14px_40px_-16px_rgba(15,23,42,0.12)] overflow-hidden"
        >
          {/* Hero Header: Symbol + Live Price + LIVE REAL AI + Circular Confidence Ring */}
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9.5px] font-extrabold tracking-wide text-[#047857]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#059669] animate-pulse" />
                  <span>{geminiState?.poweredByGemini ? 'LIVE REAL AI' : 'LIVE ENGINE'}</span>
                </span>
                {output.isWeekendClosed && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[9px] font-extrabold text-amber-800">
                    बंद
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="text-lg font-extrabold tracking-tight text-[#111827] whitespace-nowrap">
                  {activeMeta.label}
                </h1>
                <span className="font-mono-tabular text-base font-bold text-[#111827] whitespace-nowrap">
                  {output.liveSpot !== null ? output.liveSpot.toFixed(output.prec) : '--'}
                </span>
              </div>

              {/* Strict 5M + 15M + 1H + 4H Trend Alignment Dots */}
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                {checks.map((c) => (
                  <span
                    key={c.label}
                    className={`rounded-md px-1.5 py-0.5 font-mono-tabular text-[8.5px] font-extrabold ${
                      c.ok
                        ? 'bg-emerald-50 text-[#047857] border border-emerald-200'
                        : 'bg-slate-50 text-slate-400 border border-[#E5E7EB]'
                    }`}
                  >
                    {c.ok ? '✓' : '·'} {c.label}
                  </span>
                ))}
              </div>
            </div>

            <ConfidenceRing pct={output.confidencePct} verdict={output.verdict} />
          </div>

          {/* Strict Trend-Following Verdict Banner */}
          <div className="px-4 pb-3">
            <div
              className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 ${verdictBannerClass}`}
            >
              <span className="text-xs font-extrabold leading-snug">
                {output.isWeekendClosed
                  ? 'WEEKEND CLOSED — आज Crypto देखें'
                  : isBuy
                    ? 'STRONG BUY ▲ — सभी ट्रेंड ऊपर की ओर'
                    : isSell
                      ? 'STRONG SELL ▼ — सभी ट्रेंड नीचे की ओर'
                      : 'WAIT — बाज़ार अभी साफ़ नहीं है, इंतज़ार करें'}
              </span>
              <span className="font-mono-tabular text-[10px] font-extrabold shrink-0 opacity-80">
                {output.verdict === 'WAIT' ? `${output.tradeSide} PLAN` : output.verdict}
              </span>
            </div>
          </div>

          {/* Divider */}
          <div className="h-px bg-[#F1F5F9] mx-4" />

          {/* 3 Crisp Everyday Spoken Devanagari Hindi Insights (Live Gemini AI) */}
          <div className="px-4 py-3 space-y-2.5">
            <div className="flex items-start gap-2">
              <Sparkles className="h-3.5 w-3.5 text-[#2563EB] shrink-0 mt-1" />
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold text-[#111827] flex items-center gap-1.5">
                  <span>① पूरे बाज़ार व सभी इंडिकेटर्स का निचोड़</span>
                  {geminiLoading && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB] animate-ping" />
                  )}
                </p>
                <p className="text-[12px] font-medium text-slate-700 leading-[1.5] mt-0.5 pb-0.5">
                  {showMove}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-1" />
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold text-[#111827]">
                  ② सटीक एंट्री का समय (⏰ कब एंट्री लें)
                </p>
                <p className="text-[12px] font-semibold text-[#111827] leading-[1.5] mt-0.5 pb-0.5">
                  {showTiming}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-[#059669] shrink-0 mt-1" />
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold text-[#111827]">
                  ③ सुरक्षित स्टॉप-लॉस व टारगेट नियम
                </p>
                <p className="text-[12px] font-medium text-slate-700 leading-[1.5] mt-0.5 pb-0.5">
                  {showExit}
                </p>
              </div>
            </div>
          </div>

          {/* Divider */}
          <div className="h-px bg-[#F1F5F9] mx-4" />

          {/* Sleek 2x2 Execution Grid */}
          <div className="px-4 py-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-2 font-mono-tabular">
              <div className="rounded-2xl border border-[#E5E7EB] bg-slate-50/70 px-3 py-2">
                <span className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                  SNIPER ENTRY
                </span>
                <span className="block mt-0.5 text-[15px] font-extrabold text-[#111827]">
                  {fmt(output.sniperEntry)}
                </span>
              </div>

              <div className="rounded-2xl border border-rose-200 bg-rose-50/60 px-3 py-2">
                <span className="block text-[9px] font-extrabold uppercase tracking-wider text-[#E11D48]">
                  STOP LOSS ({output.tradeSide === 'BUY' ? 'नीचे' : 'ऊपर'})
                </span>
                <span className="block mt-0.5 text-[15px] font-extrabold text-[#B91C1C]">
                  {fmt(output.sl)}
                </span>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                <span className="block text-[9px] font-extrabold uppercase tracking-wider text-[#059669]">
                  TARGET 1 (50% बुक)
                </span>
                <span className="block mt-0.5 text-[15px] font-extrabold text-[#047857]">
                  {fmt(output.tp1)}
                </span>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                <span className="block text-[9px] font-extrabold uppercase tracking-wider text-[#059669]">
                  TARGET 2 (ट्रेल)
                </span>
                <span className="block mt-0.5 text-[15px] font-extrabold text-[#047857]">
                  {fmt(output.tp2)}
                </span>
              </div>
            </div>

            {/* Exact Wallet Risk Readout + Weekend Quick Crypto Switch */}
            <div className="flex items-center justify-between gap-2 px-1 font-mono-tabular text-[11px] font-bold text-slate-600">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                <span>Wallet ${output.walletBalance.toFixed(2)}</span>
              </span>
              <span className="text-[#111827]">
                {output.safeLotSize.toFixed(2)} Lot · Risk ${output.riskUsd.toFixed(2)}
              </span>
            </div>

            {output.isWeekendClosed && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[10.5px] font-semibold text-amber-900">
                <span>लाइव Crypto चुनें</span>
                <div className="flex items-center gap-1">
                  {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] as const).map((cs) => (
                    <button
                      key={cs}
                      type="button"
                      onClick={() => handlePickSymbol(cs)}
                      className="rounded-md bg-[#111827] px-2 py-0.5 text-[9.5px] font-bold text-white cursor-pointer"
                    >
                      {cs.replace('USDT', '')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 1-Tap Plot on Chart Button */}
            <button
              type="button"
              disabled={!output.hasData}
              onClick={handlePlotOnChart}
              className="w-full min-h-[44px] rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 px-4 py-2.5 text-[13px] font-extrabold text-white flex items-center justify-center gap-1.5 shadow-[0_6px_18px_-6px_rgba(37,99,235,0.6)] cursor-pointer transition-colors"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>Plot on Chart</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </section>

        {/* Quiet status line showing bundle loaded if user switched fast */}
        {!bundle && (
          <p className="text-center text-[10.5px] font-medium text-slate-400">
            लाइव कैंडल्स लोड हो रही हैं...
          </p>
        )}
      </div>
    </div>
  );
};
