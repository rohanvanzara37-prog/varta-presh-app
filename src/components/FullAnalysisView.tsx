import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  Layers,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Waves,
  Zap,
} from 'lucide-react';
import type { SmcSymbol } from './ProSmcTerminal';
import type { AppTab } from '../types/news';
import { apiUrl } from '../utils/apiConfig';
import type { QuantCandle } from '../utils/apexQuantEngine';
import {
  fetchBybitCandles,
  type WhaleFlowSnapshot,
} from '../utils/globalLivePriceStore';
import { getCorrelatedSymbol } from '../utils/smcConfluenceEngine';
import {
  ANALYSIS_SYMBOLS,
  runFullAnalysisEngine,
  type TrendDir,
} from '../utils/fullAnalysisEngine';

interface FullAnalysisViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices: Partial<Record<SmcSymbol, number>>;
  whaleFlow?: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  walletBalance: number;
  onSelectSymbol: (sym: SmcSymbol) => void;
  onNavigateTab: (tab: AppTab) => void;
}

type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h';

interface CandlePack {
  c1m: QuantCandle[];
  c5m: QuantCandle[];
  c15m: QuantCandle[];
  c1h: QuantCandle[];
  c4h: QuantCandle[];
  corr15m: QuantCandle[];
}

function isCrypto(sym: SmcSymbol): boolean {
  return sym === 'BTCUSDT' || sym === 'ETHUSDT' || sym === 'SOLUSDT';
}

async function fetchCandlesUnified(
  symbol: SmcSymbol,
  interval: CandleInterval,
  limit = 100
): Promise<QuantCandle[]> {
  if (isCrypto(symbol)) {
    const bybit = await fetchBybitCandles(symbol, interval, limit);
    if (bybit.length >= 12) return bybit;
  }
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
    return Array.isArray(json?.candles)
      ? json.candles.filter((b) => Number.isFinite(b.close) && b.close > 0)
      : [];
  } catch {
    return [];
  }
}

function dirTextColor(dir: TrendDir): string {
  if (dir === 'BULLISH') return 'text-[#059669]';
  if (dir === 'BEARISH') return 'text-[#DC2626]';
  return 'text-[#64748B]';
}

function dirBadgeClasses(dir: TrendDir): string {
  if (dir === 'BULLISH') return 'bg-emerald-50 text-[#047857] border-emerald-200';
  if (dir === 'BEARISH') return 'bg-red-50 text-[#B91C1C] border-red-200';
  return 'bg-slate-50 text-[#475569] border-slate-200';
}

function dirShortHi(dir: TrendDir): string {
  if (dir === 'BULLISH') return 'खरीदें ↑';
  if (dir === 'BEARISH') return 'बेचें ↓';
  return 'रुकें ↔';
}

export const FullAnalysisView: React.FC<FullAnalysisViewProps> = ({
  activeSymbol,
  liveSymbolPrices,
  whaleFlow,
  walletBalance,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [selectedSymbol, setSelectedSymbol] = useState<SmcSymbol>(
    ANALYSIS_SYMBOLS.some((a) => a.symbol === activeSymbol) ? activeSymbol : 'XAUUSD'
  );
  const [candlesBySym, setCandlesBySym] = useState<Partial<Record<SmcSymbol, CandlePack>>>({});
  const [loadingSym, setLoadingSym] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const activeFetchIdRef = useRef<number>(0);

  // Sync when user changes asset on the Chart tab
  useEffect(() => {
    if (ANALYSIS_SYMBOLS.some((a) => a.symbol === activeSymbol)) {
      setSelectedSymbol(activeSymbol);
    }
  }, [activeSymbol]);

  const loadSymbolCandles = useCallback(async (sym: SmcSymbol, silent = false) => {
    const reqId = ++activeFetchIdRef.current;
    if (!silent) setLoadingSym(true);
    const corr = getCorrelatedSymbol(sym);

    const [c1m, c5m, c15m, c1h, c4h, corr15m] = await Promise.all([
      fetchCandlesUnified(sym, '1m', 100),
      fetchCandlesUnified(sym, '5m', 100),
      fetchCandlesUnified(sym, '15m', 100),
      fetchCandlesUnified(sym, '1h', 100),
      fetchCandlesUnified(sym, '4h', 80),
      corr ? fetchCandlesUnified(corr.symbol, '15m', 60) : Promise.resolve([]),
    ]);

    if (reqId !== activeFetchIdRef.current) return;
    setCandlesBySym((prev) => ({
      ...prev,
      [sym]: { c1m, c5m, c15m, c1h, c4h, corr15m },
    }));
    setLoadingSym(false);
  }, []);

  useEffect(() => {
    const hasCached = Boolean(candlesBySym[selectedSymbol]?.c15m?.length);
    void loadSymbolCandles(selectedSymbol, hasCached);
    const timer = window.setInterval(() => {
      void loadSymbolCandles(selectedSymbol, true);
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSymbol, loadSymbolCandles]);

  const pack = candlesBySym[selectedSymbol];
  const livePrice = liveSymbolPrices[selectedSymbol] ?? null;
  const activeWhaleFlow = whaleFlow?.[selectedSymbol] ?? null;

  const analysis = useMemo(
    () =>
      runFullAnalysisEngine({
        symbol: selectedSymbol,
        livePrice,
        candles1m: pack?.c1m ?? [],
        candles5m: pack?.c5m ?? [],
        candles15m: pack?.c15m ?? [],
        candles1h: pack?.c1h ?? [],
        candles4h: pack?.c4h ?? [],
        correlated15m: pack?.corr15m ?? [],
        whaleFlow: activeWhaleFlow,
        walletBalance,
      }),
    [selectedSymbol, livePrice, pack, activeWhaleFlow, walletBalance]
  );

  const fmt = useCallback(
    (v: number | null | undefined) => {
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return '--';
      return v.toFixed(analysis.precision);
    },
    [analysis.precision]
  );

  const handleCopyValue = useCallback(async (key: string, value: number) => {
    const text = value.toFixed(analysis.precision);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1400);
  }, [analysis.precision]);

  const handlePlotOnChart = useCallback(() => {
    if (!analysis.plan) return;
    onSelectSymbol(analysis.symbol);
    window.dispatchEvent(
      new CustomEvent('tredaura-apply-ai-plan', {
        detail: {
          symbol: analysis.symbol,
          side: analysis.plan.side,
          entry: analysis.plan.entry,
          sl: analysis.plan.stopLoss,
          tp1: analysis.plan.tp1,
          tp2: analysis.plan.tp2,
          zoneLow: analysis.plan.zoneLow,
          zoneHigh: analysis.plan.zoneHigh,
        },
      })
    );
    onNavigateTab('terminal');
  }, [analysis.plan, analysis.symbol, onSelectSymbol, onNavigateTab]);

  const handleAssetTap = (sym: SmcSymbol) => {
    setSelectedSymbol(sym);
    onSelectSymbol(sym);
  };

  const verdictStyle =
    analysis.verdict === 'STRONG_BUY'
      ? 'bg-emerald-600 text-white border-emerald-700'
      : analysis.verdict === 'STRONG_SELL'
        ? 'bg-red-600 text-white border-red-700'
        : analysis.verdict === 'WEEKEND'
          ? 'bg-amber-50 text-amber-900 border-amber-300'
          : 'bg-slate-900 text-white border-slate-900';

  const scoreBarColor =
    analysis.verdict === 'STRONG_BUY'
      ? 'bg-emerald-300'
      : analysis.verdict === 'STRONG_SELL'
        ? 'bg-red-300'
        : 'bg-amber-400';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-4">
      <div className="mx-auto w-full max-w-md px-2.5 pt-2 space-y-2.5">
        {/* Horizontal 8-Asset Selector */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {ANALYSIS_SYMBOLS.map((item) => {
            const active = item.symbol === selectedSymbol;
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => handleAssetTap(item.symbol)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#111827] text-white border-[#111827]'
                    : 'bg-[#FFFFFF] text-[#374151] border-[#E5E7EB] hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Live Price Header Row */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-[13px] font-bold text-[#111827] whitespace-nowrap">
              {analysis.symbolLabel}
            </span>
            <span className="font-mono-tabular text-[22px] font-extrabold tracking-tight text-[#111827]">
              {fmt(analysis.livePrice)}
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap shrink-0 ${
              analysis.isWeekendClosed
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                analysis.isWeekendClosed ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'
              }`}
            />
            {analysis.isWeekendClosed ? 'बाज़ार बंद है (Weekend)' : 'LIVE'}
          </span>
        </div>

        {/* 1. Final Sniper Verdict Banner */}
        <section className={`rounded-2xl border p-3.5 shadow-sm ${verdictStyle}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                सटीक एंट्री फैसला · पूरा एनालिसिस
              </div>
              <h1 className="text-[17px] font-extrabold leading-snug mt-0.5">
                {analysis.verdictTitleHi}
              </h1>
              <p className="text-[11.5px] opacity-90 mt-0.5 leading-snug">
                {loadingSym && !analysis.hasRealCandles ? 'असली लाइव कैंडल्स लोड हो रही हैं...' : analysis.verdictSubHi}
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono-tabular text-[22px] font-black leading-none">
                {analysis.score}/{analysis.maxScore}
              </div>
              <div className="text-[9.5px] opacity-80 mt-0.5 font-semibold">पुष्टि स्कोर</div>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${scoreBarColor}`}
              style={{ width: `${Math.max(4, analysis.score * 10)}%` }}
            />
          </div>
        </section>

        {/* 2. 2×2 Execution Plan + 1-Tap Copy + Plot on Chart */}
        {analysis.plan && (
          <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {analysis.plan.side === 'BUY' ? (
                  <TrendingUp className="h-4 w-4 text-[#059669]" />
                ) : (
                  <TrendingDown className="h-4 w-4 text-[#DC2626]" />
                )}
                <span className="text-[12.5px] font-bold text-[#111827]">
                  एंट्री प्लान ({analysis.plan.side === 'BUY' ? 'खरीद' : 'बिक्री'} रेफरेंस)
                </span>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#475569]">
                लॉट {analysis.plan.lotSize.toFixed(2)} · रिस्क ${analysis.plan.riskUsd.toFixed(0)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                {
                  key: 'entry',
                  label: 'ENTRY (एंट्री)',
                  val: analysis.plan.entry,
                  box: 'border-slate-200 bg-slate-50',
                  txt: 'text-[#111827]',
                },
                {
                  key: 'sl',
                  label: 'STOP LOSS (SL)',
                  val: analysis.plan.stopLoss,
                  box: 'border-red-200 bg-red-50/60',
                  txt: 'text-[#B91C1C]',
                },
                {
                  key: 'tp1',
                  label: `TP1 (50% बुक · ${analysis.plan.rr1})`,
                  val: analysis.plan.tp1,
                  box: 'border-emerald-200 bg-emerald-50/60',
                  txt: 'text-[#047857]',
                },
                {
                  key: 'tp2',
                  label: `TP2 (ट्रेल · ${analysis.plan.rr2})`,
                  val: analysis.plan.tp2,
                  box: 'border-emerald-200 bg-emerald-50/60',
                  txt: 'text-[#047857]',
                },
              ].map((cell) => {
                const isCopied = copiedKey === cell.key;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => void handleCopyValue(cell.key, cell.val)}
                    className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left cursor-pointer active:scale-[0.98] transition-transform ${cell.box}`}
                  >
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-bold text-[#475569] leading-tight">
                        {cell.label}
                      </div>
                      <div className={`font-mono-tabular text-[14px] font-extrabold mt-0.5 ${cell.txt}`}>
                        {fmt(cell.val)}
                      </div>
                    </div>
                    <span className="ml-1 shrink-0 text-[#64748B]">
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-[#059669]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handlePlotOnChart}
              className="w-full h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <BarChart3 className="h-4 w-4" />
              <span>चार्ट पर दिखाएं (Plot on Chart)</span>
            </button>
          </section>
        )}

        {/* 3. A-to-Z All-in-One Scanner */}
        {/* 3A: Multi-Timeframe Trend */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-[12px] font-bold text-[#111827]">
              <Layers className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>मल्टी-टाइमफ्रेम ट्रेंड (MTF)</span>
            </h2>
            <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border ${dirBadgeClasses(analysis.mtfDir)}`}>
              {analysis.mtfAlignedCount}/5 {dirShortHi(analysis.mtfDir)}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {analysis.mtf.map((item) => (
              <div
                key={item.tf}
                className={`rounded-lg border px-1 py-1.5 text-center ${dirBadgeClasses(item.dir)}`}
              >
                <div className="font-mono-tabular text-[10px] font-extrabold">{item.tf}</div>
                <div className="text-[9px] font-bold leading-tight mt-0.5">{item.labelHi}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 3B: Moving Averages & Momentum */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-1.5">
          <h2 className="flex items-center gap-1.5 text-[12px] font-bold text-[#111827] pb-1">
            <Activity className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>मूविंग एवरेज व मोमेंटम</span>
          </h2>
          {[
            {
              name: 'EMA 20 / 50',
              val: `${fmt(analysis.ema20)} / ${fmt(analysis.ema50)}`,
              note: analysis.emaLabelHi,
              dir: analysis.emaSignal,
            },
            {
              name: 'Anchored VWAP',
              val: fmt(analysis.vwap),
              note: analysis.vwapLabelHi,
              dir: analysis.vwapSignal,
            },
            {
              name: 'RSI (14)',
              val: analysis.hasRealCandles ? analysis.rsi14.toFixed(1) : '--',
              note: analysis.rsiLabelHi,
              dir: analysis.rsiSignal,
            },
            {
              name: 'MACD (12,26,9)',
              val: analysis.hasRealCandles
                ? `${analysis.macdHistogram >= 0 ? '+' : ''}${analysis.macdHistogram}`
                : '--',
              note: analysis.macdLabelHi,
              dir: analysis.macdSignal,
            },
            {
              name: 'Bollinger Bands',
              val: `${fmt(analysis.bbLower)} – ${fmt(analysis.bbUpper)}`,
              note: analysis.bbLabelHi,
              dir: analysis.bbSignal,
            },
          ].map((row) => (
            <div
              key={row.name}
              className="flex items-center justify-between gap-2 py-1.5 border-t border-slate-100 first:border-t-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11.5px] font-bold text-[#111827]">{row.name}</span>
                  <span className="font-mono-tabular text-[10px] font-semibold text-[#64748B]">
                    {row.val}
                  </span>
                </div>
                <div className="text-[10.5px] text-[#475569] leading-tight mt-0.5">{row.note}</div>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${dirBadgeClasses(row.dir)}`}>
                {dirShortHi(row.dir)}
              </span>
            </div>
          ))}
        </section>

        {/* 3C: Smart Money & Trap Detector */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-1.5">
          <h2 className="flex items-center gap-1.5 text-[12px] font-bold text-[#111827] pb-1">
            <ShieldAlert className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>स्मार्ट मनी व ट्रैप डिटेक्टर</span>
          </h2>
          {[
            {
              tag: 'Liquidity Sweep',
              title: analysis.liquiditySweep.titleHi,
              detail: analysis.liquiditySweep.detailHi,
              dir: analysis.liquiditySweep.dir,
            },
            {
              tag: 'BOS / CHoCH',
              title: analysis.structureShift.titleHi,
              detail: analysis.structureShift.detailHi,
              dir: analysis.structureShift.dir,
            },
            {
              tag: 'OB & FVG ज़ोन',
              title: analysis.orderBlockFvg.titleHi,
              detail: analysis.orderBlockFvg.detailHi,
              dir: analysis.orderBlockFvg.dir,
            },
            {
              tag: 'SMT Divergence',
              title: analysis.smt.titleHi,
              detail: analysis.smt.detailHi,
              dir: analysis.smt.dir,
            },
          ].map((item) => (
            <div
              key={item.tag}
              className="flex items-start justify-between gap-2 py-1.5 border-t border-slate-100 first:border-t-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold uppercase text-[#64748B]">{item.tag}:</span>
                  <span className={`text-[11.5px] font-bold ${dirTextColor(item.dir)}`}>
                    {item.title}
                  </span>
                </div>
                <p className="text-[10.5px] text-[#475569] leading-snug mt-0.5">{item.detail}</p>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${dirBadgeClasses(item.dir)}`}>
                {dirShortHi(item.dir)}
              </span>
            </div>
          ))}
        </section>

        {/* 3D: Volume & Orderflow (X-Ray Data) */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[12px] font-bold text-[#111827]">
              <Waves className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>वॉल्यूम व ऑर्डरफ्लो (X-Ray)</span>
            </h2>
            <span className="text-[9.5px] font-bold text-[#64748B]">
              {analysis.orderflow.isRealOrderflow ? 'Bybit लाइव ट्रेड' : 'कैंडल वॉल्यूम'}
            </span>
          </div>

          {/* Buyers % vs Sellers % Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-[#059669]">खरीदार {analysis.orderflow.buyersPct}%</span>
              <span className="text-[#DC2626]">बिकवाल {analysis.orderflow.sellersPct}%</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="bg-[#10B981] transition-all duration-300"
                style={{ width: `${analysis.orderflow.buyersPct}%` }}
              />
              <div
                className="bg-[#EF4444] transition-all duration-300"
                style={{ width: `${analysis.orderflow.sellersPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
              <div className="text-[9.5px] font-bold text-[#64748B]">CVD दिशा</div>
              <div className={`text-[11.5px] font-extrabold mt-0.5 ${dirTextColor(analysis.orderflow.cvdDir)}`}>
                {analysis.orderflow.cvdLabelHi}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
              <div className="text-[9.5px] font-bold text-[#64748B]">वॉल्यूम स्पाइक (1.5x+)</div>
              <div
                className={`text-[11.5px] font-extrabold mt-0.5 ${
                  analysis.orderflow.volSpikeActive ? 'text-[#2563EB]' : 'text-[#374151]'
                }`}
              >
                {analysis.orderflow.volLabelHi}
              </div>
            </div>
          </div>

          <div
            className={`rounded-xl border px-2.5 py-2 flex items-center gap-2 ${
              analysis.orderflow.whaleActive
                ? analysis.orderflow.whaleSide === 'BUY'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
                : 'border-slate-200 bg-slate-50 text-[#475569]'
            }`}
          >
            <Zap className="h-3.5 w-3.5 shrink-0" />
            <span className="text-[11px] font-bold leading-snug">
              व्हेल अलर्ट: {analysis.orderflow.whaleLabelHi}
            </span>
          </div>
        </section>

        {/* 3E: Key Levels (S/R, VAH/POC/VAL, PDH/PDL) */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-2">
          <h2 className="text-[12px] font-bold text-[#111827]">
            मुख्य लेवल्स (S/R · Volume Profile · PDH/PDL)
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-red-200 bg-red-50/50 px-2.5 py-2">
              <div className="text-[9.5px] font-bold text-[#B91C1C]">मज़बूत रेजिस्टेंस</div>
              <div className="font-mono-tabular text-[13.5px] font-extrabold text-[#B91C1C]">
                {fmt(analysis.levels.resistance)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-2.5 py-2">
              <div className="text-[9.5px] font-bold text-[#047857]">मज़बूत सपोर्ट</div>
              <div className="font-mono-tabular text-[13.5px] font-extrabold text-[#047857]">
                {fmt(analysis.levels.support)}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 px-1">
              <div className="text-[9px] font-bold text-[#64748B]">VAH</div>
              <div className="font-mono-tabular text-[11px] font-extrabold text-[#111827]">
                {fmt(analysis.levels.vah)}
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50 py-1.5 px-1">
              <div className="text-[9px] font-bold text-[#1D4ED8]">POC</div>
              <div className="font-mono-tabular text-[11px] font-extrabold text-[#1D4ED8]">
                {fmt(analysis.levels.poc)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 px-1">
              <div className="text-[9px] font-bold text-[#64748B]">VAL</div>
              <div className="font-mono-tabular text-[11px] font-extrabold text-[#111827]">
                {fmt(analysis.levels.val)}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-lg border border-slate-200 bg-[#FFFFFF] py-1.5 px-2 flex items-center justify-between">
              <span className="text-[10px] font-bold text-[#64748B]">PDH (कल हाई)</span>
              <span className="font-mono-tabular text-[11.5px] font-extrabold text-[#111827]">
                {fmt(analysis.levels.pdh)}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#FFFFFF] py-1.5 px-2 flex items-center justify-between">
              <span className="text-[10px] font-bold text-[#64748B]">PDL (कल लो)</span>
              <span className="font-mono-tabular text-[11.5px] font-extrabold text-[#111827]">
                {fmt(analysis.levels.pdl)}
              </span>
            </div>
          </div>
        </section>

        {/* 4. 3-Line Pure Hindi Summary */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-slate-50 p-3 space-y-1.5">
          <h2 className="text-[12px] font-extrabold text-[#111827]">3-लाइन साफ़ हिंदी निचोड़</h2>
          {analysis.summary3Lines.map((line, i) => (
            <p key={i} className="text-[11.5px] text-[#1F2937] leading-relaxed font-medium">
              {line}
            </p>
          ))}
        </section>
      </div>
    </div>
  );
};
