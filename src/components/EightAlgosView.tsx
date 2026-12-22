import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Compass,
  Lock,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Waves,
} from 'lucide-react';
import type { AppTab } from '../types/news';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import {
  getLatestAlgoApexSnapshot,
  subscribeAlgoApexSnapshot,
  type SharedAlgoApexSnapshot,
} from '../utils/algoApexBus';
import type { ApexTone } from '../utils/algoApexEngine';
import type { TfBias } from '../utils/sniperGuardEngine';
import { buildHindiIndicatorForecast } from '../utils/hindiIndicatorForecast';
import { HindiIndicatorForecastPanel } from './HindiIndicatorForecastPanel';
import type { SmcSymbol } from './ProSmcTerminal';

interface EightAlgosViewProps {
  onSelectSymbol: (symbol: SmcSymbol) => void;
  onNavigateTab: (tab: AppTab) => void;
}

type SubView = 'algos' | 'xray';

function toneBadge(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50 text-[#059669]';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50 text-[#E11D48]';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-[#E5E7EB] bg-slate-50 text-slate-600';
}

function toneBorder(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50/20';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50/20';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50/20';
  return 'border-[#E5E7EB] bg-[#FFFFFF]';
}

function tfPillClass(bias: TfBias): string {
  if (bias === 'BULLISH') return 'border-emerald-200 bg-emerald-50 text-[#059669]';
  if (bias === 'BEARISH') return 'border-rose-200 bg-rose-50 text-[#E11D48]';
  return 'border-[#E5E7EB] bg-slate-50 text-slate-500';
}

function tfShort(bias: TfBias): string {
  return bias === 'BULLISH' ? 'BULL' : bias === 'BEARISH' ? 'BEAR' : 'FLAT';
}

export const EightAlgosView: React.FC<EightAlgosViewProps> = ({
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [subView, setSubView] = useState<SubView>('algos');
  const [snap, setSnap] = useState<SharedAlgoApexSnapshot | null>(() =>
    getLatestAlgoApexSnapshot()
  );

  useEffect(() => {
    return subscribeAlgoApexSnapshot((next) => {
      setSnap(next);
    });
  }, []);

  if (!snap) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
        <div className="mx-auto max-w-md px-3 py-6">
          <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 text-center space-y-2">
            <Sparkles className="h-5 w-5 text-[#111827] mx-auto animate-pulse" />
            <p className="text-xs font-extrabold text-[#111827]">
              8 AI Algos और Candle X-Ray AI जुड़ रहे हैं...
            </p>
            <p className="text-[11px] text-slate-500">
              बस एक सेकंड रुकें, लाइव डेटा अभी तैयार हो रहा है।
            </p>
          </div>
        </div>
      </div>
    );
  }

  const { algoApex, xRay, symbol, prec, liveSpot, dxySpot, hasData, isWeekendClosed, isWeekendCryptoMode } = snap;
  const symLabel = DEMO_SYMBOL_SPECS[symbol]?.shortLabel ?? symbol;
  const m1 = algoApex.modules[0];
  const m2 = algoApex.modules[1];
  const m3 = algoApex.modules[2];
  const m4 = algoApex.modules[3];
  const m5 = algoApex.modules[4];
  const m6 = algoApex.modules[5];
  const m7 = algoApex.modules[6];
  const m8 = algoApex.modules[7];

  const isBuyPlan = algoApex.tradeSide === 'BUY';
  const readinessColor =
    algoApex.masterVerdict === 'BUY'
      ? 'bg-[#059669]'
      : algoApex.masterVerdict === 'SELL'
        ? 'bg-[#E11D48]'
        : algoApex.readinessPct >= 65
          ? 'bg-amber-500'
          : 'bg-slate-400';

  const hindiForecast = buildHindiIndicatorForecast({
    xRay,
    precision: prec,
    liveSpot,
    tradeSide: algoApex.tradeSide,
    masterAction: algoApex.masterVerdict,
    sniperEntry: algoApex.sniperEntry,
    sl: algoApex.sl,
    tp1: algoApex.tp1,
    tf1h: algoApex.tf1h === 'BULLISH' ? 'BULLISH' : algoApex.tf1h === 'BEARISH' ? 'BEARISH' : 'NEUTRAL',
    tf4h: algoApex.tf4h === 'BULLISH' ? 'BULLISH' : algoApex.tf4h === 'BEARISH' ? 'BEARISH' : 'NEUTRAL',
    support: algoApex.pdl,
    resistance: algoApex.pdh,
    isWeekendClosed,
  });

  const handleApplyPlanToChart = () => {
    window.dispatchEvent(
      new CustomEvent('tredaura-apply-ai-plan', {
        detail: {
          symbol,
          side: algoApex.tradeSide,
          entry: algoApex.sniperEntry,
          sl: algoApex.sl,
          tp1: algoApex.tp1,
          tp2: algoApex.tp2,
        },
      })
    );
    onSelectSymbol(symbol);
    onNavigateTab('terminal');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
      <div className="mx-auto max-w-md px-2.5 py-2 space-y-2">
        {/* Sleek 2-Pill Toggle: [ 8 AI Algos ] | [ Candle X-Ray AI ] (0ms Switch) */}
        <div
          role="tablist"
          aria-label="8 AI Algos and Candle X-Ray AI Switch"
          className="grid grid-cols-2 gap-1 rounded-xl border border-[#E5E7EB] bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'algos'}
            onClick={() => setSubView('algos')}
            className={`min-h-[34px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              subView === 'algos'
                ? 'bg-[#FFFFFF] text-[#111827] shadow-sm border border-[#E5E7EB]'
                : 'text-slate-600'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>8 AI Algos</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'xray'}
            onClick={() => setSubView('xray')}
            className={`min-h-[34px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              subView === 'xray'
                ? 'bg-[#FFFFFF] text-[#111827] shadow-sm border border-[#E5E7EB]'
                : 'text-slate-600'
            }`}
          >
            <ScanLine className="h-3.5 w-3.5 shrink-0" />
            <span>Candle X-Ray AI</span>
          </button>
        </div>

        {/* Synced Header Summary + Weekend Smart Switch + Live AI Accuracy Proof Bar */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-500">
                  {subView === 'algos' ? '8 AI ALGOS · LIVE SYNC' : 'CANDLE X-RAY AI · LIVE'}
                </p>
                {isWeekendClosed && (
                  <span className="rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-[7.5px] font-extrabold text-amber-800 uppercase">
                    WEEKEND CLOSED
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-mono-tabular">
                <span className="text-sm font-extrabold text-[#111827] whitespace-nowrap">
                  {symLabel}
                </span>
                <span className="text-xs font-bold text-[#111827] whitespace-nowrap">
                  {liveSpot !== null ? liveSpot.toFixed(prec) : '--'}
                </span>
                {dxySpot !== null && (
                  <span className="text-[9.5px] font-bold text-slate-500 whitespace-nowrap">
                    DXY {dxySpot.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular">
              <span
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9px] font-extrabold whitespace-nowrap ${toneBadge(
                  algoApex.verdictTone
                )}`}
              >
                {algoApex.masterVerdict}
              </span>
              <button
                type="button"
                aria-label="Open Chart"
                onClick={() => {
                  onSelectSymbol(symbol);
                  onNavigateTab('terminal');
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#E5E7EB] bg-slate-50 text-[#111827] hover:bg-slate-100 cursor-pointer"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Weekend Smart Switch quick Crypto jump */}
          {isWeekendCryptoMode && isWeekendClosed && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1 text-[10px] font-semibold text-amber-900">
              <span>शनिवार/रविवार बंद — लाइव Crypto देखें</span>
              <div className="flex items-center gap-1 shrink-0">
                {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] as const).map((cs) => (
                  <button
                    key={cs}
                    type="button"
                    onClick={() => onSelectSymbol(cs)}
                    className="rounded bg-[#111827] px-1.5 py-0.5 text-[8.5px] font-bold text-white cursor-pointer"
                  >
                    {cs.replace('USDT', '')}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Live AI Accuracy Proof Bar */}
          <div className="flex items-center justify-between gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1 font-mono-tabular text-[9.5px] font-extrabold text-[#047857]">
            <span className="inline-flex items-center gap-1 min-w-0">
              <TrendingUp className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {algoApex.winRatePct}% Win-Rate • {algoApex.proofHits}/{algoApex.proofTotal} Hits
              </span>
            </span>
            <span className="shrink-0">Avg RR {algoApex.proofAvgRr}</span>
          </div>

          <div className="space-y-1 font-mono-tabular">
            <div className="flex items-center justify-between text-[9.5px] font-bold">
              <span className="text-slate-600">
                READINESS {algoApex.readinessPct}% · {algoApex.locksPassed}/5 LOCKS
              </span>
              <span className="text-[#111827]">
                {algoApex.safeLotSize.toFixed(2)} Lot · Risk ${algoApex.riskUsd.toFixed(2)}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${readinessColor}`}
                style={{ width: `${algoApex.readinessPct}%` }}
              />
            </div>
          </div>
        </section>

        {/* VIEW A: 8 AI Algos (Exact Entry Timing, 3-Step Checklist, 4 Zero-Lag Indicators, Bodyguard, 8 Cards) */}
        <div className={subView === 'algos' ? 'space-y-2' : 'hidden'}>
          {/* Prominent ⏰ एंट्री कब लें (Exact Entry Timing) + Live 3-Step Entry Checklist */}
          <section
            className={`rounded-2xl border p-2.5 space-y-2 ${
              xRay.entryConfirmed
                ? isBuyPlan
                  ? 'border-emerald-300 bg-emerald-50/50'
                  : 'border-rose-300 bg-rose-50/50'
                : 'border-amber-200 bg-amber-50/35'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold text-[#111827]">
                ⏰ एंट्री कब लें (Exact Entry Timing)
              </h2>
              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[8.5px] font-extrabold whitespace-nowrap ${
                  xRay.entryConfirmed
                    ? 'border-emerald-300 bg-emerald-100 text-[#047857]'
                    : 'border-amber-300 bg-amber-100 text-amber-900'
                }`}
              >
                {xRay.entryConfirmed
                  ? '100% CONFIRMED ENTRY'
                  : `${xRay.entryChecklistPassed}/3 READY`}
              </span>
            </div>

            <p className="text-[11.5px] font-semibold text-[#111827] leading-snug">
              {xRay.exactTimingHi}
            </p>

            {/* Live 3-Step Entry Checklist */}
            <div className="space-y-1">
              {xRay.checklist.map((step) => (
                <div
                  key={step.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[10.5px] font-semibold ${
                    step.passed
                      ? 'border-emerald-200 bg-white text-[#047857]'
                      : 'border-[#E5E7EB] bg-white/80 text-slate-700'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span className="shrink-0">{step.passed ? '✅' : '⏳'}</span>
                    <span className="truncate">{step.labelHi}</span>
                  </span>
                  <span className="font-mono-tabular text-[9px] font-extrabold shrink-0">
                    {step.detail}
                  </span>
                </div>
              ))}
            </div>

            {/* Post-Entry AI Bodyguard Strip */}
            <div
              className={`rounded-lg border px-2 py-1 text-[10px] font-semibold flex items-start gap-1.5 ${toneBadge(
                xRay.bodyguardTone
              )}`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                <strong>AI बॉडीगार्ड:</strong> {xRay.bodyguardHi}
              </span>
            </div>
          </section>

          {/* 4 Zero-Lag Sniper Entry Indicators */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-extrabold text-[#111827]">
                4 Zero-Lag Sniper Indicators
              </h2>
              <span className="font-mono-tabular text-[9px] font-extrabold text-slate-600">
                {xRay.zeroLagAlignedCount}/4 ALIGNED
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {xRay.zeroLagIndicators.map((ind) => (
                <div
                  key={ind.id}
                  className={`min-h-[70px] flex flex-col justify-between rounded-xl border px-2 py-2 pb-2.5 overflow-visible space-y-1 ${toneBorder(ind.tone)}`}
                >
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <span className="text-[9.5px] font-extrabold text-[#111827] leading-snug min-w-0 flex-1">
                      {ind.name}
                    </span>
                    <span
                      className={`rounded border px-1 py-0.5 font-mono-tabular text-[7.5px] font-extrabold leading-none shrink-0 ${toneBadge(
                        ind.tone
                      )}`}
                    >
                      {ind.signal}
                    </span>
                  </div>
                  <p className="font-mono-tabular text-[10px] font-extrabold text-[#111827] leading-snug">
                    {ind.valueText}
                  </p>
                  <p className="text-[9.5px] font-medium text-slate-600 leading-[1.45] break-words pb-0.5">
                    {ind.detailHi}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Module 1: Trade Coach (Strictly Oriented TP/SL) */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m1.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {algoApex.masterVerdict === 'WAIT' ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                ) : isBuyPlan ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#E11D48] shrink-0" />
                )}
                <h2 className="text-xs font-extrabold text-[#111827]">1. Trade Coach</h2>
              </div>
              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${
                  isBuyPlan
                    ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                    : 'border-rose-200 bg-rose-50 text-[#E11D48]'
                }`}
              >
                {algoApex.tradeSide} · {isBuyPlan ? 'BULL' : 'BEAR'}
              </span>
            </div>
            <p className="text-[11px] font-medium text-[#111827] leading-snug">
              {algoApex.coachSummaryHi}
            </p>
            <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-[9.5px] font-bold pt-0.5">
              <div className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-center">
                <span className="block text-[7.5px] text-slate-500 uppercase">Entry</span>
                <span className="text-[#111827]">{hasData ? algoApex.sniperEntry.toFixed(prec) : '--'}</span>
              </div>
              <div className="rounded-md border border-rose-200 bg-rose-50/70 px-2 py-1 text-center">
                <span className="block text-[7.5px] text-[#E11D48] uppercase">
                  SL ({isBuyPlan ? 'नीचे' : 'ऊपर'})
                </span>
                <span className="text-[#B91C1C]">{hasData ? algoApex.sl.toFixed(prec) : '--'}</span>
              </div>
              <div className="rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 text-center">
                <span className="block text-[7.5px] text-[#059669] uppercase">
                  TP1 ({isBuyPlan ? 'ऊपर' : 'नीचे'})
                </span>
                <span className="text-[#047857]">{hasData ? algoApex.tp1.toFixed(prec) : '--'}</span>
              </div>
            </div>
          </article>

          {/* Module 2: Lot & FOMO Guard */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m2.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">2. Lot &amp; FOMO Guard</h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m2.tone)}`}>
                {m2.badge}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-[10px]">
              <div className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1">
                <span className="block text-[8px] font-bold text-slate-500 uppercase">Wallet</span>
                <span className="font-extrabold text-[#111827]">${algoApex.walletBalance.toFixed(2)}</span>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1">
                <span className="block text-[8px] font-bold text-slate-500 uppercase">Risk 1.5%</span>
                <span className="font-extrabold text-[#E11D48]">${algoApex.riskUsd.toFixed(2)}</span>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1">
                <span className="block text-[8px] font-bold text-slate-500 uppercase">Safe Lot</span>
                <span className="font-extrabold text-[#059669]">{algoApex.safeLotSize.toFixed(2)} Lot</span>
              </div>
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m2.hindiInsight} (RSI {Math.round(algoApex.rsi14)})
            </p>
          </article>

          {/* Module 3: 30M Path & Flow */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m3.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">3. 30M Path &amp; Flow</h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m3.tone)}`}>
                {m3.badge}
              </span>
            </div>
            <div className="flex items-center justify-between font-mono-tabular text-[11px] font-extrabold text-[#111827]">
              <span>{m3.metricPrimary}</span>
              <span className="text-[10px] font-bold text-slate-600">
                {dxySpot !== null ? `DXY ${dxySpot.toFixed(2)}` : 'DXY --'}
              </span>
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m3.hindiInsight}
            </p>
          </article>

          {/* Module 4: Killzone & News Shield */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m4.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">4. Killzone &amp; News Shield</h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m4.tone)}`}>
                {m4.badge}
              </span>
            </div>
            <div className="flex items-center justify-between font-mono-tabular text-[10px] font-bold text-slate-600">
              <span>{m4.metricPrimary}</span>
              <span className={algoApex.fakeBreakoutRisk ? 'text-amber-700' : 'text-[#059669]'}>
                {algoApex.fakeBreakoutRisk ? 'झांसा खतरा ज़्यादा' : 'चाल साफ़ है'}
              </span>
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m4.hindiInsight}
            </p>
          </article>

          {/* Module 5: Best Pair Picker */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m5.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">
                  5. Best Pair Picker{isWeekendCryptoMode ? ' (Crypto)' : ''}
                </h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m5.tone)}`}>
                {m5.badge}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono-tabular">
                <span className="text-xs font-extrabold text-[#111827]">{m5.metricPrimary}</span>
                {m5.metricSecondary && (
                  <span className="ml-1.5 text-[10px] font-bold text-slate-500">
                    {m5.metricSecondary}
                  </span>
                )}
              </div>
              {m5.actionSymbol && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectSymbol(m5.actionSymbol!);
                    onNavigateTab('terminal');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#111827] hover:bg-slate-800 px-2.5 py-1 text-[10px] font-bold text-white whitespace-nowrap cursor-pointer"
                >
                  <span>Load Chart</span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m5.hindiInsight}
            </p>
          </article>

          {/* Module 6: MTF & PDH/PDL (Boss Rule 4H + 1D) */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m6.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">6. MTF &amp; PDH/PDL</h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m6.tone)}`}>
                {m6.badge}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 font-mono-tabular text-[9px] font-extrabold text-center">
              {([
                ['15M', algoApex.tf15m],
                ['1H', algoApex.tf1h],
                ['4H', algoApex.tf4h],
                ['1D', algoApex.tf1d],
              ] as const).map(([label, bias]) => (
                <div key={label} className={`rounded-md border py-1 ${tfPillClass(bias)}`}>
                  {label} · {tfShort(bias)}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between font-mono-tabular text-[10px] font-bold text-slate-700">
              <span>PDH {algoApex.pdh !== null ? algoApex.pdh.toFixed(prec) : '--'}</span>
              <span>PDL {algoApex.pdl !== null ? algoApex.pdl.toFixed(prec) : '--'}</span>
              <span>WR {algoApex.winRatePct}% · {algoApex.rrLabel}</span>
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m6.hindiInsight}
            </p>
          </article>

          {/* Module 7: Whale Absorption */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m7.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Waves className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">7. Whale Absorption</h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m7.tone)}`}>
                {m7.badge}
              </span>
            </div>
            <div className="flex items-center justify-between font-mono-tabular text-[10.5px] font-extrabold text-[#111827]">
              <span>Vol {algoApex.volRatio.toFixed(2)}x</span>
              <span className="text-[#059669]">TP2 +{algoApex.tp2Pts.toFixed(prec)}</span>
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m7.hindiInsight}
            </p>
          </article>

          {/* Module 8: 5-Lock Sniper Gate */}
          <article className={`rounded-2xl border p-2.5 space-y-1.5 ${toneBorder(m8.tone)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">8. 5-Lock Sniper Gate</h2>
              </div>
              <span className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${toneBadge(m8.tone)}`}>
                {m8.badge}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1 font-mono-tabular text-[9px] font-extrabold text-center">
              {algoApex.gates.map((g) => (
                <div
                  key={g.id}
                  className={`rounded-md border py-1 ${
                    g.passed
                      ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                      : 'border-[#E5E7EB] bg-slate-50 text-slate-400'
                  }`}
                >
                  {g.passed ? '✓ ' : ''}{g.label}
                </div>
              ))}
            </div>
            <p className="text-[11px] font-medium text-slate-700 leading-snug">
              {m8.hindiInsight}
            </p>
            <p className="text-[10px] font-semibold text-slate-500">
              {algoApex.partialBeRuleHi}
            </p>
          </article>
        </div>

        {/* VIEW B: Candle X-Ray AI (Complete Hindi AI Forecast + Volume Profile POC/VAH/VAL + Inside-Candle Footprint Delta + Whale Order Alerts) */}
        <div className={subView === 'xray' ? 'space-y-2' : 'hidden'}>
          <HindiIndicatorForecastPanel forecast={hindiForecast} symbolLabel={symLabel} />

          {/* Inside-Candle Footprint Delta */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ScanLine className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">
                  Inside-Candle Footprint Delta
                </h2>
              </div>
              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${
                  xRay.netDeltaPct >= 0
                    ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                    : 'border-rose-200 bg-rose-50 text-[#E11D48]'
                }`}
              >
                DELTA {xRay.netDeltaPct >= 0 ? '+' : ''}{xRay.netDeltaPct}%
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono-tabular text-[11px] font-extrabold">
                <span className="text-[#059669]">Buyers {xRay.buyersPct}%</span>
                <span className="text-[#E11D48]">Sellers {xRay.sellersPct}%</span>
              </div>
              <div className="h-3 w-full rounded-full overflow-hidden bg-slate-100 flex">
                <div
                  className="h-full bg-[#059669] transition-all duration-300"
                  style={{ width: `${xRay.buyersPct}%` }}
                />
                <div
                  className="h-full bg-[#E11D48] transition-all duration-300"
                  style={{ width: `${xRay.sellersPct}%` }}
                />
              </div>
            </div>

            {/* Live Flow Tracking (New Entrants vs Short Covering / Long Liquidation) */}
            <div className={`rounded-xl border p-2 space-y-0.5 ${toneBorder(xRay.flowTone)}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[#111827]">
                  {xRay.flowLabelHi}
                </span>
                <span className={`rounded border px-1.5 py-0.5 text-[8px] font-extrabold ${toneBadge(xRay.flowTone)}`}>
                  {xRay.flowType.replace('_', ' ')}
                </span>
              </div>
              <p className="text-[10.5px] font-medium text-slate-700 leading-snug">
                {xRay.flowDetailHi}
              </p>
            </div>
          </section>

          {/* Whale / Big Order Alert */}
          <section
            className={`rounded-2xl border p-2.5 space-y-1.5 ${
              xRay.whaleAlertActive
                ? xRay.whaleSide === 'BUY'
                  ? 'border-emerald-300 bg-emerald-50/60'
                  : 'border-rose-300 bg-rose-50/60'
                : 'border-[#E5E7EB] bg-[#FFFFFF]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Waves className="h-3.5 w-3.5 text-[#111827] shrink-0" />
                <h2 className="text-xs font-extrabold text-[#111827]">
                  Whale / Big Order Alert
                </h2>
              </div>
              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono-tabular text-[9px] font-extrabold ${
                  xRay.whaleAlertActive
                    ? xRay.whaleSide === 'BUY'
                      ? 'border-emerald-300 bg-emerald-100 text-[#047857]'
                      : 'border-rose-300 bg-rose-100 text-[#B91C1C]'
                    : 'border-[#E5E7EB] bg-slate-50 text-slate-600'
                }`}
              >
                {xRay.whaleAlertActive ? `WHALE ${xRay.whaleSide}` : `${xRay.volRatio.toFixed(2)}x VOL`}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-[#111827] leading-snug">
              {xRay.whaleAlertHi}
            </p>
          </section>

          {/* Volume Profile (POC, VAH, VAL) */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold text-[#111827]">
                Volume Profile (POC / VAH / VAL)
              </h2>
              <span className="font-mono-tabular text-[9px] font-bold text-slate-500">
                70% VALUE AREA
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-[10px]">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1 text-center">
                <span className="block text-[8px] font-bold text-[#059669]">VAH</span>
                <span className="font-extrabold text-[#111827]">
                  {xRay.volumeProfile.vah > 0 ? xRay.volumeProfile.vah.toFixed(prec) : '--'}
                </span>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-center">
                <span className="block text-[8px] font-bold text-[#2563EB]">POC</span>
                <span className="font-extrabold text-[#111827]">
                  {xRay.volumeProfile.poc > 0 ? xRay.volumeProfile.poc.toFixed(prec) : '--'}
                </span>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-center">
                <span className="block text-[8px] font-bold text-[#E11D48]">VAL</span>
                <span className="font-extrabold text-[#111827]">
                  {xRay.volumeProfile.val > 0 ? xRay.volumeProfile.val.toFixed(prec) : '--'}
                </span>
              </div>
            </div>

            {/* Compact horizontal histogram */}
            {xRay.volumeProfile.bins.length > 0 && (
              <div className="space-y-0.5 pt-0.5">
                {[...xRay.volumeProfile.bins].reverse().slice(0, 10).map((b, i) => (
                  <div key={`${b.price}-${i}`} className="flex items-center gap-1.5 font-mono-tabular text-[8.5px]">
                    <span className="w-16 shrink-0 text-right font-semibold text-slate-600">
                      {b.price.toFixed(prec)}
                    </span>
                    <div className="flex-1 h-2 rounded bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded ${
                          b.isPoc
                            ? 'bg-[#2563EB]'
                            : b.inValueArea
                              ? 'bg-slate-600'
                              : 'bg-slate-300'
                        }`}
                        style={{ width: `${Math.max(4, b.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4 Zero-Lag Sniper Indicators Summary inside X-Ray */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold text-[#111827]">
                Zero-Lag Confluence Check
              </h2>
              <span className="font-mono-tabular text-[9px] font-extrabold text-slate-600">
                {xRay.zeroLagAlignedCount}/4 · {xRay.entryChecklistPassed}/3 STEPS
              </span>
            </div>
            <div className="space-y-1">
              {xRay.zeroLagIndicators.map((ind) => (
                <div
                  key={ind.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-slate-50/70 px-2 py-1 text-[10px]"
                >
                  <span className="inline-flex items-center gap-1 font-bold text-[#111827] min-w-0">
                    <CheckCircle2
                      className={`h-3 w-3 shrink-0 ${
                        ind.signal === 'BULL'
                          ? 'text-[#059669]'
                          : ind.signal === 'BEAR'
                            ? 'text-[#E11D48]'
                            : 'text-slate-300'
                      }`}
                    />
                    <span className="truncate">{ind.name}</span>
                  </span>
                  <span className={`rounded border px-1.5 py-0.5 font-mono-tabular text-[8.5px] font-extrabold ${toneBadge(ind.tone)}`}>
                    {ind.valueText}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Shared Pro-Level Footer: 1-Tap Apply Plan to Chart */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2">
          <div className="flex items-center justify-between font-mono-tabular text-[10px] font-bold text-slate-600">
            <span>{symLabel} · {algoApex.tradeSide} PLAN</span>
            <span>
              E {hasData ? algoApex.sniperEntry.toFixed(prec) : '--'} · SL {hasData ? algoApex.sl.toFixed(prec) : '--'} · TP {hasData ? algoApex.tp1.toFixed(prec) : '--'}
            </span>
          </div>
          <button
            type="button"
            disabled={!hasData}
            onClick={handleApplyPlanToChart}
            className="w-full min-h-[38px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 px-3 py-2 text-xs font-extrabold text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Apply Plan to Chart</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        </section>
      </div>
    </div>
  );
};
