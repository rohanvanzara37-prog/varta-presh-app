import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  Minus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AiModuleId,
  CandleXrayModuleResult,
  DetectedPatternItem,
  IndicatorsResult,
  LiquidityResult,
  MasterAiSynthesis,
  ModuleSignal,
  MultiTimeframeResult,
  NewsFundamentalResult,
  PatternsResult,
  PriceActionResult,
  RiskManagementResult,
  SmcIctResult,
  SupportResistanceResult,
  VolatilityResult,
  VolumeProfileResult,
} from '../../utils/aiModulesEngine';

function signalTextClass(sig: ModuleSignal): string {
  if (sig === 'BUY') return 'text-[#059669]';
  if (sig === 'SELL') return 'text-[#E11D48]';
  return 'text-[#64748B]';
}

function signalBorderBg(sig: ModuleSignal): string {
  if (sig === 'BUY') return 'border-emerald-200 bg-emerald-50/70 text-[#047857]';
  if (sig === 'SELL') return 'border-rose-200 bg-rose-50/70 text-[#BE123C]';
  return 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]';
}

function biasTextClass(bias: 'Bullish' | 'Bearish' | 'Neutral'): string {
  if (bias === 'Bullish') return 'text-[#059669]';
  if (bias === 'Bearish') return 'text-[#E11D48]';
  return 'text-[#64748B]';
}

function fmtPrice(v: number | null | undefined, prec: number): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return '--';
  return v.toFixed(prec);
}

const ModuleHeader: React.FC<{
  title: string;
  category: string;
  signal: ModuleSignal;
  checksPassed: number;
  checksTotal: number;
  summary: string;
  onBack?: () => void;
}> = ({ title, category, signal, checksPassed, checksTotal, summary, onBack }) => (
  <div className="border-b border-[#E2E8F0] pb-4 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[11px] font-medium text-[#64748B]">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="text-[#2563EB] hover:underline font-semibold cursor-pointer whitespace-nowrap"
            >
              Master AI
            </button>
          )}
          {onBack && <span aria-hidden="true">/</span>}
          <span className="uppercase tracking-wider">{category}</span>
        </div>
        <h2 className="font-display text-xl font-bold tracking-tight text-[#0F172A] mt-0.5">
          {title}
        </h2>
      </div>
      <div className="flex items-center gap-3 shrink-0 font-mono-tabular">
        <div className="text-right">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
            Checks
          </span>
          <span className="text-sm font-bold text-[#0F172A]">
            {checksPassed}/{checksTotal}
          </span>
        </div>
        <div className={`border px-3 py-1.5 rounded-lg text-xs font-extrabold tracking-wide ${signalBorderBg(signal)}`}>
          {signal}
        </div>
      </div>
    </div>
    <p className="text-[13px] text-[#334155] leading-relaxed">{summary}</p>
  </div>
);

const EvidenceList: React.FC<{ items: string[]; heading?: string }> = ({
  items,
  heading = 'Verified Observations',
}) => {
  if (items.length === 0) return null;
  return (
    <div className="border-t border-[#E2E8F0] pt-4">
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
        {heading}
      </h3>
      <ul className="space-y-1.5">
        {items.map((line, i) => (
          <li key={i} className="flex items-start gap-2 text-[12.5px] text-[#1E293B] leading-relaxed">
            <span className="mt-2 h-1 w-1 rounded-full bg-[#64748B] shrink-0" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// MASTER AI EXECUTIVE DASHBOARD
// ───────────────────────────────────────────────────────────────
export const MasterAiDashboard: React.FC<{
  master: MasterAiSynthesis;
  onOpenModule: (id: AiModuleId) => void;
  onPlotOnChart: () => void;
  geminiBrief?: { marketMoveHi: string; entryTimingHi: string; exitRuleHi: string; poweredByGemini?: boolean } | null;
  geminiLoading?: boolean;
}> = ({ master, onOpenModule, onPlotOnChart, geminiBrief = null, geminiLoading = false }) => {
  const { prec } = master;
  const isBuy = master.verdict === 'BUY';
  const isSell = master.verdict === 'SELL';

  const buyBarPct = (master.buyVotes / master.totalModules) * 100;
  const sellBarPct = (master.sellVotes / master.totalModules) * 100;
  const waitBarPct = (master.waitVotes / master.totalModules) * 100;

  return (
    <div className="space-y-5">
      {/* Verdict Header */}
      <section className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E2E8F0]">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[#64748B]">
              <span className="uppercase tracking-wider font-semibold text-[#0F172A]">
                Master AI Consensus
              </span>
              <span aria-hidden="true">·</span>
              <span>{master.isWeekendClosed ? 'Weekend Closed' : 'Live PrimeXBT Feed'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{master.totalModules} Independent Engines</span>
            </div>
            <div className="flex items-baseline gap-3">
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
                {master.displaySymbol}
              </h2>
              <span className="font-mono-tabular text-xl font-semibold text-[#0F172A]">
                {fmtPrice(master.liveSpot, prec)}
              </span>
            </div>
            <p className="text-[13px] text-[#334155] leading-relaxed max-w-2xl">
              {master.summary}
            </p>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
            <div
              className={`border rounded-lg px-4 py-2 font-mono-tabular text-base font-extrabold tracking-wide ${
                isBuy
                  ? 'border-emerald-300 bg-emerald-50 text-[#047857]'
                  : isSell
                    ? 'border-rose-300 bg-rose-50 text-[#BE123C]'
                    : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]'
              }`}
            >
              {master.verdict === 'BUY'
                ? 'BUY SETUP'
                : master.verdict === 'SELL'
                  ? 'SELL SETUP'
                  : 'WAIT'}
            </div>
            <div className="font-mono-tabular text-xs font-semibold text-[#475569]">
              {master.alignedVotes} / {master.totalModules} engines favor {master.plannedSide}
            </div>
          </div>
        </div>

        {/* Exact Vote Distribution Bar (no invented confidence %) */}
        <div className="px-4 sm:px-5 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-mono-tabular">
            <div className="flex items-center gap-4">
              <span className="font-bold text-[#059669]">BUY {master.buyVotes}</span>
              <span className="font-bold text-[#E11D48]">SELL {master.sellVotes}</span>
              <span className="font-semibold text-[#64748B]">WAIT {master.waitVotes}</span>
            </div>
            <span className="text-[#475569] font-medium">
              Strict vote tally — zero synthetic percentages
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
            <div
              style={{ width: `${buyBarPct}%` }}
              className="h-full bg-[#059669] transition-all duration-300"
            />
            <div
              style={{ width: `${waitBarPct}%` }}
              className="h-full bg-[#CBD5E1] transition-all duration-300"
            />
            <div
              style={{ width: `${sellBarPct}%` }}
              className="h-full bg-[#E11D48] transition-all duration-300"
            />
          </div>
        </div>

        {/* Evidence-Based Execution Plan Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] font-mono-tabular">
          <div className="px-4 py-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Planned Entry ({master.plannedSide})
            </span>
            <span className="block mt-1 text-[15px] font-bold text-[#0F172A]">
              {fmtPrice(master.entry, prec)}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#E11D48]">
              Stop Loss
            </span>
            <span className="block mt-1 text-[15px] font-bold text-[#BE123C]">
              {fmtPrice(master.sl, prec)}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#059669]">
              Target 1 (50%)
            </span>
            <span className="block mt-1 text-[15px] font-bold text-[#047857]">
              {fmtPrice(master.tp1, prec)}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#059669]">
              Target 2 (Trail)
            </span>
            <span className="block mt-1 text-[15px] font-bold text-[#047857]">
              {fmtPrice(master.tp2, prec)}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Risk / Reward
            </span>
            <span className="block mt-1 text-[15px] font-bold text-[#0F172A]">
              1:{master.rrTp1.toFixed(1)} / 1:{master.rrTp2.toFixed(1)}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Lot · Risk $
            </span>
            <span className="block mt-1 text-[15px] font-bold text-[#0F172A]">
              {master.recommendedLot.toFixed(2)} · ${master.riskUsd.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Action Row */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12px] text-[#475569]">
            {master.verdict === 'WAIT'
              ? 'Levels preview the leading side plan until all 6 institutional gates pass.'
              : 'All 6 institutional gates passed. Levels ready to project onto live chart.'}
          </div>
          <button
            type="button"
            disabled={!master.hasData}
            onClick={onPlotOnChart}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#CBD5E1] px-4 py-2 text-[12.5px] font-semibold text-white cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <span>Plot on Chart</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* 6 Institutional Gate Checks */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
            Execution Gate Checklist
          </h3>
          <span className="font-mono-tabular text-[11.5px] font-semibold text-[#64748B]">
            {master.gateChecks.filter((g) => g.passed).length} / {master.gateChecks.length} passed
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border border-[#E2E8F0] rounded-xl overflow-hidden divide-y sm:divide-y divide-[#E2E8F0] bg-[#FFFFFF]">
          {master.gateChecks.map((gate) => (
            <div
              key={gate.label}
              className="px-3.5 py-2.5 flex items-start justify-between gap-2 sm:odd:border-r sm:border-[#E2E8F0] lg:border-r lg:[&:nth-child(3n)]:border-r-0"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-[#0F172A]">{gate.label}</div>
                <div className="text-[11px] text-[#64748B] truncate mt-0.5">{gate.detail}</div>
              </div>
              <span
                className={`mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold shrink-0 whitespace-nowrap ${
                  gate.passed ? 'text-[#059669]' : 'text-[#D97706]'
                }`}
              >
                {gate.passed ? <Check className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
                <span>{gate.passed ? 'Pass' : 'Hold'}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 12-Module Consensus Matrix (Interactive) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
            12-Engine Consensus Matrix
          </h3>
          <span className="text-[11px] text-[#64748B]">Select any engine to open its terminal</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {master.orderedModules.map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => onOpenModule(mod.id)}
              className="text-left border border-[#E2E8F0] hover:border-[#2563EB]/60 hover:bg-[#F8FAFC] rounded-xl p-3 bg-[#FFFFFF] transition-colors cursor-pointer flex flex-col justify-between gap-2 min-w-0"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#0F172A] leading-tight">
                  {mod.name}
                </span>
                <ArrowRight className="h-3 w-3 text-[#94A3B8] shrink-0 mt-0.5" />
              </div>
              <div className="flex items-center justify-between font-mono-tabular">
                <span className={`text-[11px] font-extrabold ${signalTextClass(mod.signal)}`}>
                  {mod.signal}
                </span>
                <span className="text-[10.5px] font-medium text-[#64748B]">
                  {mod.checksPassed}/{mod.checksTotal}
                </span>
              </div>
              <p className="text-[10.5px] text-[#64748B] line-clamp-2 leading-snug">
                {mod.summary}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Supporting vs Opposing Evidence */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-[#E2E8F0] pt-4">
        <div>
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#059669] mb-2">
            Supporting {master.plannedSide} Evidence ({master.evidenceFor.length})
          </h3>
          {master.evidenceFor.length === 0 ? (
            <p className="text-[12px] text-[#64748B]">No engines currently confirm {master.plannedSide}.</p>
          ) : (
            <ul className="space-y-1.5">
              {master.evidenceFor.map((line, i) => (
                <li key={i} className="flex items-start gap-2 text-[12px] text-[#1E293B] leading-relaxed">
                  <Check className="h-3.5 w-3.5 text-[#059669] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#E11D48] mb-2">
            Opposing Evidence ({master.evidenceAgainst.length})
          </h3>
          {master.evidenceAgainst.length === 0 ? (
            <p className="text-[12px] text-[#64748B]">Zero opposing directional engines right now.</p>
          ) : (
            <ul className="space-y-1.5">
              {master.evidenceAgainst.map((line, i) => (
                <li key={i} className="flex items-start gap-2 text-[12px] text-[#1E293B] leading-relaxed">
                  <X className="h-3.5 w-3.5 text-[#E11D48] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Spoken Hindi Synthesis (Live Gemini AI / Real Engine Fallback) */}
      {geminiBrief && (
        <section className="border-t border-[#E2E8F0] pt-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>सभी इंडिकेटर्स का पूरा हिंदी AI निचोड़</span>
            </h3>
            <span className="text-[10.5px] font-medium text-[#64748B]">
              {geminiLoading
                ? 'Updating...'
                : geminiBrief.poweredByGemini
                  ? 'Live AI Synthesis'
                  : 'Rule-Engine Synthesis'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12.5px]">
            <div className="border border-[#E2E8F0] rounded-lg p-3 bg-[#F8FAFC]">
              <div className="text-[11px] font-bold text-[#0F172A] mb-1">
                ① अभी बाज़ार में क्या हो रहा है
              </div>
              <p className="text-[#334155] leading-relaxed">{geminiBrief.marketMoveHi}</p>
            </div>
            <div className="border border-[#E2E8F0] rounded-lg p-3 bg-[#F8FAFC]">
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#0F172A] mb-1">
                <Clock className="h-3 w-3 text-[#D97706]" />
                <span>② सटीक एंट्री का समय</span>
              </div>
              <p className="text-[#0F172A] font-medium leading-relaxed">{geminiBrief.entryTimingHi}</p>
            </div>
            <div className="border border-[#E2E8F0] rounded-lg p-3 bg-[#F8FAFC]">
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#0F172A] mb-1">
                <ShieldCheck className="h-3 w-3 text-[#059669]" />
                <span>③ स्टॉप-लॉस व टारगेट नियम</span>
              </div>
              <p className="text-[#334155] leading-relaxed">{geminiBrief.exitRuleHi}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// 1. PRICE ACTION VIEW
// ───────────────────────────────────────────────────────────────
export const PriceActionModuleView: React.FC<{
  data: PriceActionResult;
  prec: number;
  onBack: () => void;
}> = ({ data, prec, onBack }) => {
  const c = data.liveCandle;
  const color = c?.isBull ? '#059669' : '#E11D48';
  const wickTopY = 14;
  const wickBotY = 146;
  const totalH = wickBotY - wickTopY;
  const bodyTopY = c ? wickTopY + (c.upperWickPct / 100) * totalH : 50;
  const bodyH = c ? Math.max(4, (c.bodyPct / 100) * totalH) : 40;
  const closeLineY = c ? wickBotY - (c.closeLocPct / 100) * totalH : 70;

  return (
    <div className="space-y-5">
      <ModuleHeader
        title={data.name}
        category="Market Structure"
        signal={data.signal}
        checksPassed={data.checksPassed}
        checksTotal={data.checksTotal}
        summary={data.summary}
        onBack={onBack}
      />

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Custom Live Candle Anatomy SVG */}
        <div className="md:col-span-5 border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
            Active Bar Anatomy
          </div>
          {c ? (
            <div className="flex items-center gap-4">
              <svg viewBox="0 0 96 160" className="w-24 h-40 shrink-0" role="img" aria-label="Active candle anatomy diagram">
                <line x1="48" y1={wickTopY} x2="48" y2={wickBotY} stroke={color} strokeWidth="2.5" strokeLinecap="round" />
                <rect x="28" y={bodyTopY} width="40" height={bodyH} rx="3" fill={color} />
                <line x1="12" y1={closeLineY} x2="84" y2={closeLineY} stroke="#0F172A" strokeWidth="1" strokeDasharray="3 3" />
                <text x="6" y={wickTopY + 4} fontSize="8" fill="#64748B" fontFamily="JetBrains Mono, monospace">H</text>
                <text x="6" y={wickBotY + 3} fontSize="8" fill="#64748B" fontFamily="JetBrains Mono, monospace">L</text>
              </svg>
              <dl className="flex-1 space-y-1.5 font-mono-tabular text-[12px]">
                <div className="flex justify-between">
                  <dt className="text-[#64748B]">Upper Wick</dt>
                  <dd className="font-semibold text-[#0F172A]">{c.upperWickPct}%</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#64748B]">Body Ratio</dt>
                  <dd className="font-semibold text-[#0F172A]">{c.bodyPct}%</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#64748B]">Lower Wick</dt>
                  <dd className="font-semibold text-[#0F172A]">{c.lowerWickPct}%</dd>
                </div>
                <div className="flex justify-between border-t border-[#E2E8F0] pt-1.5">
                  <dt className="text-[#64748B]">Close Location</dt>
                  <dd className="font-bold text-[#0F172A]">{c.closeLocPct}%</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#64748B]">High / Low</dt>
                  <dd className="font-medium text-[#0F172A]">{c.high.toFixed(prec)} / {c.low.toFixed(prec)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="text-[12px] text-[#64748B]">Waiting for live candle data.</p>
          )}
        </div>

        {/* Swing Sequence & Range Break Status */}
        <div className="md:col-span-7 space-y-4">
          <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Swing Sequence
              </span>
              <span className="text-[12px] font-bold text-[#0F172A]">{data.structureState}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-tabular">
              {data.recentSwings.length > 0 ? (
                data.recentSwings.map((sw, i) => (
                  <div key={i} className="border border-[#E2E8F0] rounded-lg px-3 py-2 bg-[#F8FAFC]">
                    <span className={`block text-[10px] font-bold ${sw.kind === 'H' ? 'text-[#E11D48]' : 'text-[#059669]'}`}>
                      {sw.tag} ({sw.kind === 'H' ? 'Swing High' : 'Swing Low'})
                    </span>
                    <span className="block text-[13px] font-bold text-[#0F172A] mt-0.5">
                      {sw.price.toFixed(prec)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="col-span-full text-[12px] text-[#64748B]">Insufficient swings yet.</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <div className="border border-[#E2E8F0] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-[#475569]">Prior Bar High Break</span>
              <span className={`font-bold ${data.brokePrevHigh ? 'text-[#059669]' : 'text-[#94A3B8]'}`}>
                {data.brokePrevHigh ? 'Broken' : 'Inside'}
              </span>
            </div>
            <div className="border border-[#E2E8F0] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-[#475569]">Prior Bar Low Break</span>
              <span className={`font-bold ${data.brokePrevLow ? 'text-[#E11D48]' : 'text-[#94A3B8]'}`}>
                {data.brokePrevLow ? 'Broken' : 'Inside'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <EvidenceList items={data.evidence} />
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// 2. SMC / ICT VIEW
// ───────────────────────────────────────────────────────────────
export const SmcIctModuleView: React.FC<{
  data: SmcIctResult;
  spot: number | null;
  prec: number;
  onBack: () => void;
}> = ({ data, spot, prec, onBack }) => (
  <div className="space-y-5">
    <ModuleHeader
      title={data.name}
      category="Institutional Orderflow"
      signal={data.signal}
      checksPassed={data.checksPassed}
      checksTotal={data.checksTotal}
      summary={data.summary}
      onBack={onBack}
    />

    {/* Horizontal Dealing Range Gauge */}
    <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
          48-Bar Dealing Range (Discount / Equilibrium / Premium)
        </span>
        <span className="font-mono-tabular text-[12px] font-bold text-[#0F172A]">
          Zone: {data.zoneTag} ({data.pricePositionPct}%)
        </span>
      </div>

      <div className="relative h-8 rounded-md overflow-hidden border border-[#CBD5E1] flex">
        <div className="w-[42%] bg-emerald-100/80 flex items-center pl-2 text-[10px] font-bold text-[#047857]">
          DISCOUNT
        </div>
        <div className="w-[16%] bg-slate-100 flex items-center justify-center text-[10px] font-bold text-[#475569] border-x border-[#CBD5E1]">
          EQ 50%
        </div>
        <div className="w-[42%] bg-rose-100/80 flex items-center justify-end pr-2 text-[10px] font-bold text-[#BE123C]">
          PREMIUM
        </div>
        <div
          style={{ left: `${data.pricePositionPct}%` }}
          className="absolute top-0 bottom-0 w-0.5 bg-[#0F172A] -translate-x-1/2"
        >
          <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 h-2 w-2 rounded-full bg-[#2563EB]" />
        </div>
      </div>

      <div className="flex items-center justify-between font-mono-tabular text-[11.5px] text-[#334155]">
        <span>Low {fmtPrice(data.dealingLow, prec)}</span>
        <span>EQ {fmtPrice(data.equilibrium, prec)}</span>
        <span>Spot {fmtPrice(spot, prec)}</span>
        <span>High {fmtPrice(data.dealingHigh, prec)}</span>
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Unmitigated OB / FVG Zone Register */}
      <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
          Active Unmitigated OB &amp; FVG Zones
        </div>
        {data.zones.length === 0 ? (
          <p className="p-4 text-[12px] text-[#64748B]">No unmitigated OB/FVG zones active.</p>
        ) : (
          <table className="w-full text-[12px] font-mono-tabular">
            <thead className="bg-[#FFFFFF] border-b border-[#E2E8F0] text-[#64748B] text-[10px] uppercase">
              <tr>
                <th className="text-left px-3 py-2 font-semibold">Type</th>
                <th className="text-left px-3 py-2 font-semibold">Bias</th>
                <th className="text-right px-3 py-2 font-semibold">Zone Range</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {data.zones.map((z) => (
                <tr key={z.id}>
                  <td className="px-3 py-2 font-bold text-[#0F172A]">{z.category}</td>
                  <td className={`px-3 py-2 font-semibold ${biasTextClass(z.direction)}`}>{z.direction}</td>
                  <td className="px-3 py-2 text-right text-[#334155]">
                    {z.low.toFixed(prec)} – {z.high.toFixed(prec)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Structure Break + Golden Pocket */}
      <div className="space-y-3">
        <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
            Latest Structure Break
          </div>
          {data.latestBreak ? (
            <div className="flex items-baseline justify-between font-mono-tabular">
              <span className={`text-sm font-extrabold ${data.latestBreak.direction === 'bull' ? 'text-[#059669]' : 'text-[#E11D48]'}`}>
                {data.latestBreak.direction === 'bull' ? 'Bullish' : 'Bearish'} {data.latestBreak.kind}
              </span>
              <span className="text-sm font-bold text-[#0F172A]">{data.latestBreak.price.toFixed(prec)}</span>
            </div>
          ) : (
            <p className="text-[12px] text-[#64748B]">No recent BOS/CHoCH break confirmed.</p>
          )}
        </div>

        <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              OTE Golden Pocket
            </span>
            {data.goldenPocket && (
              <span className={`text-[11px] font-bold ${biasTextClass(data.goldenPocket.direction)}`}>
                {data.goldenPocket.direction}
              </span>
            )}
          </div>
          {data.goldenPocket ? (
            <div className="grid grid-cols-3 gap-2 font-mono-tabular text-[12px]">
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-2">
                <span className="block text-[10px] text-[#64748B]">0.618</span>
                <span className="font-bold text-[#0F172A]">{data.goldenPocket.fib618.toFixed(prec)}</span>
              </div>
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-2">
                <span className="block text-[10px] text-[#64748B]">0.705</span>
                <span className="font-bold text-[#0F172A]">{data.goldenPocket.fib705.toFixed(prec)}</span>
              </div>
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-2">
                <span className="block text-[10px] text-[#64748B]">0.786</span>
                <span className="font-bold text-[#0F172A]">{data.goldenPocket.fib786.toFixed(prec)}</span>
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-[#64748B]">No active retracement pocket on current leg.</p>
          )}
        </div>
      </div>
    </div>

    <EvidenceList items={data.evidence} />
  </div>
);

// ───────────────────────────────────────────────────────────────
// 3. QUANTITATIVE INDICATORS VIEW
// ───────────────────────────────────────────────────────────────
export const IndicatorsModuleView: React.FC<{
  data: IndicatorsResult;
  prec: number;
  onBack: () => void;
}> = ({ data, prec, onBack }) => (
  <div className="space-y-5">
    <ModuleHeader
      title={data.name}
      category="Quantitative Oscillators"
      signal={data.signal}
      checksPassed={data.checksPassed}
      checksTotal={data.checksTotal}
      summary={data.summary}
      onBack={onBack}
    />

    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular">
      {[
        { label: 'EMA 9', val: data.ema9 },
        { label: 'EMA 20', val: data.ema20 },
        { label: 'EMA 50', val: data.ema50 },
        { label: 'EMA 200', val: data.ema200 },
      ].map((m) => (
        <div key={m.label} className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#F8FAFC]">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
            {m.label}
          </span>
          <span className="block mt-0.5 text-[14px] font-bold text-[#0F172A]">
            {fmtPrice(m.val, prec)}
          </span>
        </div>
      ))}
    </div>

    <div className="border border-[#E2E8F0] rounded-xl overflow-hidden overflow-x-auto">
      <table className="w-full text-[12.5px]">
        <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] uppercase tracking-wider text-[#64748B]">
          <tr>
            <th className="text-left px-3.5 py-2.5 font-semibold">Indicator</th>
            <th className="text-right px-3.5 py-2.5 font-semibold">Reading</th>
            <th className="px-3.5 py-2.5 font-semibold w-40">Position</th>
            <th className="text-right px-3.5 py-2.5 font-semibold">Bias</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1F5F9]">
          {data.rows.map((row) => (
            <tr key={row.name}>
              <td className="px-3.5 py-2.5 font-medium text-[#0F172A] whitespace-nowrap">{row.name}</td>
              <td className="px-3.5 py-2.5 text-right font-mono-tabular font-semibold text-[#0F172A] whitespace-nowrap">
                {row.value}
              </td>
              <td className="px-3.5 py-2.5">
                <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] relative overflow-hidden">
                  <div
                    style={{ width: `${Math.max(4, Math.min(100, row.gaugePct))}%` }}
                    className={`h-full rounded-full ${
                      row.bias === 'Bullish'
                        ? 'bg-[#059669]'
                        : row.bias === 'Bearish'
                          ? 'bg-[#E11D48]'
                          : 'bg-[#64748B]'
                    }`}
                  />
                </div>
              </td>
              <td className={`px-3.5 py-2.5 text-right text-[11.5px] font-bold whitespace-nowrap ${biasTextClass(row.bias)}`}>
                {row.bias}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    <EvidenceList items={data.evidence} />
  </div>
);

// ───────────────────────────────────────────────────────────────
// 4. LIQUIDITY MAP VIEW
// ───────────────────────────────────────────────────────────────
export const LiquidityModuleView: React.FC<{
  data: LiquidityResult;
  spot: number | null;
  prec: number;
  onBack: () => void;
}> = ({ data, spot, prec, onBack }) => {
  const bsl = data.pools.filter((p) => p.side === 'BSL').sort((a, b) => b.price - a.price);
  const ssl = data.pools.filter((p) => p.side === 'SSL').sort((a, b) => b.price - a.price);

  return (
    <div className="space-y-5">
      <ModuleHeader
        title={data.name}
        category="Stop-Hunt & Draw on Liquidity"
        signal={data.signal}
        checksPassed={data.checksPassed}
        checksTotal={data.checksTotal}
        summary={data.summary}
        onBack={onBack}
      />

      {/* Price Ladder */}
      <div className="border border-[#E2E8F0] rounded-xl overflow-hidden bg-[#FFFFFF]">
        <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
          <span>BSL / SSL Liquidity Ladder</span>
          <span className="font-mono-tabular">
            Session {fmtPrice(data.sessionLow, prec)} – {fmtPrice(data.sessionHigh, prec)}
          </span>
        </div>

        <div className="divide-y divide-[#F1F5F9] font-mono-tabular text-[12px]">
          {bsl.map((pool, i) => (
            <div key={`bsl-${i}`} className="px-4 py-2 flex items-center justify-between bg-rose-50/35">
              <div className="flex items-center gap-2.5">
                <span className="text-[10.5px] font-extrabold text-[#E11D48]">BSL</span>
                <span className="font-bold text-[#0F172A]">{pool.price.toFixed(prec)}</span>
                <span className="text-[10.5px] text-[#64748B]">{pool.touches}x touch</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[#475569]">
                  {pool.distancePct >= 0 ? '+' : ''}{pool.distancePct.toFixed(2)}%
                </span>
                <span className={`text-[10.5px] font-bold ${pool.status === 'Swept' ? 'text-[#94A3B8]' : 'text-[#BE123C]'}`}>
                  {pool.status}
                </span>
              </div>
            </div>
          ))}

          {/* Current Spot Row */}
          <div className="px-4 py-2.5 flex items-center justify-between bg-[#0F172A] text-white">
            <span className="text-[10.5px] font-bold uppercase tracking-wider">Live Spot</span>
            <span className="text-sm font-extrabold">{fmtPrice(spot, prec)}</span>
          </div>

          {ssl.map((pool, i) => (
            <div key={`ssl-${i}`} className="px-4 py-2 flex items-center justify-between bg-emerald-50/35">
              <div className="flex items-center gap-2.5">
                <span className="text-[10.5px] font-extrabold text-[#059669]">SSL</span>
                <span className="font-bold text-[#0F172A]">{pool.price.toFixed(prec)}</span>
                <span className="text-[10.5px] text-[#64748B]">{pool.touches}x touch</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[#475569]">{pool.distancePct.toFixed(2)}%</span>
                <span className={`text-[10.5px] font-bold ${pool.status === 'Swept' ? 'text-[#94A3B8]' : 'text-[#047857]'}`}>
                  {pool.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Sweeps Log */}
      <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF]">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
          Recent Stop-Hunt Sweeps
        </h3>
        {data.recentSweeps.length === 0 ? (
          <p className="text-[12px] text-[#64748B]">No recent liquidity sweeps detected.</p>
        ) : (
          <div className="divide-y divide-[#F1F5F9] font-mono-tabular text-[12px]">
            {data.recentSweeps.map((sw, i) => (
              <div key={i} className="py-2 flex items-center justify-between gap-2">
                <span className={`font-bold ${sw.direction === 'bull' ? 'text-[#059669]' : 'text-[#E11D48]'}`}>
                  {sw.label}
                </span>
                <span className="text-[#475569]">
                  Swept {sw.sweptPrice.toFixed(prec)} · Wick {sw.wickPrice.toFixed(prec)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <EvidenceList items={data.evidence} />
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// 5. VOLUME PROFILE VIEW (24-bin Horizontal Histogram)
// ───────────────────────────────────────────────────────────────
export const VolumeProfileModuleView: React.FC<{
  data: VolumeProfileResult;
  spot: number | null;
  prec: number;
  onBack: () => void;
}> = ({ data, spot, prec, onBack }) => {
  const orderedBins = [...data.bins].reverse();
  return (
    <div className="space-y-5">
      <ModuleHeader
        title={data.name}
        category="Auction Market Theory"
        signal={data.signal}
        checksPassed={data.checksPassed}
        checksTotal={data.checksTotal}
        summary={data.summary}
        onBack={onBack}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular">
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2 bg-[#F8FAFC]">
          <span className="block text-[10px] font-semibold uppercase text-[#64748B]">VAH (High)</span>
          <span className="text-[14px] font-bold text-[#0F172A]">{fmtPrice(data.vah, prec)}</span>
        </div>
        <div className="border border-blue-200 rounded-lg px-3 py-2 bg-blue-50/60">
          <span className="block text-[10px] font-semibold uppercase text-[#2563EB]">POC (Control)</span>
          <span className="text-[14px] font-bold text-[#0F172A]">{fmtPrice(data.poc, prec)}</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2 bg-[#F8FAFC]">
          <span className="block text-[10px] font-semibold uppercase text-[#64748B]">VAL (Low)</span>
          <span className="text-[14px] font-bold text-[#0F172A]">{fmtPrice(data.val, prec)}</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2 bg-[#F8FAFC]">
          <span className="block text-[10px] font-semibold uppercase text-[#64748B]">Auction State</span>
          <span className="text-[12.5px] font-bold text-[#0F172A]">{data.positionLabel}</span>
        </div>
      </div>

      {/* Horizontal 24-bin Volume Profile Histogram */}
      <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF]">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-3">
          <span>24-Bin Volume Distribution</span>
          <span className="font-mono-tabular">Total Vol: {data.totalVolume.toLocaleString()}</span>
        </div>
        <div className="space-y-1 font-mono-tabular text-[10px]">
          {orderedBins.map((bin, i) => {
            const isNearSpot = spot !== null && spot > 0 && Math.abs(bin.price - spot) / spot < 0.0012;
            return (
              <div key={i} className="flex items-center gap-2">
                <span className={`w-16 text-right shrink-0 ${bin.isPoc ? 'font-bold text-[#2563EB]' : isNearSpot ? 'font-bold text-[#0F172A]' : 'text-[#64748B]'}`}>
                  {bin.price.toFixed(prec)}
                </span>
                <div className="flex-1 h-2.5 bg-[#F1F5F9] rounded-sm overflow-hidden relative">
                  <div
                    style={{ width: `${Math.max(2, bin.pct)}%` }}
                    className={`h-full rounded-sm ${
                      bin.isPoc
                        ? 'bg-[#2563EB]'
                        : bin.inValueArea
                          ? 'bg-[#64748B]'
                          : 'bg-[#CBD5E1]'
                    }`}
                  />
                </div>
                <span className="w-12 text-[9.5px] font-semibold text-[#64748B] shrink-0">
                  {bin.isPoc ? 'POC' : isNearSpot ? 'SPOT' : `${bin.pct}%`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <EvidenceList items={data.evidence} />
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// 6. MULTI-TIMEFRAME ALIGNMENT VIEW
// ───────────────────────────────────────────────────────────────
export const MultiTimeframeModuleView: React.FC<{
  data: MultiTimeframeResult;
  onBack: () => void;
}> = ({ data, onBack }) => (
  <div className="space-y-5">
    <ModuleHeader
      title={data.name}
      category="Higher-Timeframe Trend Alignment"
      signal={data.signal}
      checksPassed={data.checksPassed}
      checksTotal={data.checksTotal}
      summary={data.summary}
      onBack={onBack}
    />

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {data.rows.map((r) => (
        <div
          key={r.tf}
          className={`border rounded-xl p-4 space-y-2 ${
            r.trend === 'Bullish'
              ? 'border-emerald-200 bg-emerald-50/40'
              : r.trend === 'Bearish'
                ? 'border-rose-200 bg-rose-50/40'
                : 'border-[#E2E8F0] bg-[#F8FAFC]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono-tabular text-base font-extrabold text-[#0F172A]">{r.tf}</span>
            <span className={`text-[11px] font-extrabold uppercase ${biasTextClass(r.trend)}`}>
              {r.trend}
            </span>
          </div>
          <dl className="space-y-1 text-[11.5px] font-mono-tabular border-t border-[#E2E8F0]/70 pt-2">
            <div className="flex justify-between">
              <dt className="text-[#64748B]">EMA</dt>
              <dd className="font-semibold text-[#0F172A]">{r.emaState}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#64748B]">RSI 14</dt>
              <dd className="font-semibold text-[#0F172A]">{r.rsi14}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#64748B]">vs EMA20</dt>
              <dd className={`font-semibold ${r.closeVsEma20Pct >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'}`}>
                {r.closeVsEma20Pct >= 0 ? '+' : ''}{r.closeVsEma20Pct.toFixed(2)}%
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#64748B]">Bars</dt>
              <dd className="text-[#475569]">{r.barCount}</dd>
            </div>
          </dl>
        </div>
      ))}
    </div>

    <EvidenceList items={data.evidence} />
  </div>
);

// ───────────────────────────────────────────────────────────────
// 7. CANDLE X-RAY VIEW (Synced Buyer / Seller Delta)
// ───────────────────────────────────────────────────────────────
export const CandleXrayModuleView: React.FC<{
  data: CandleXrayModuleResult;
  onBack: () => void;
}> = ({ data, onBack }) => {
  const x = data.xRay;
  return (
    <div className="space-y-5">
      <ModuleHeader
        title={data.name}
        category="Footprint & Whale Orderflow"
        signal={data.signal}
        checksPassed={data.checksPassed}
        checksTotal={data.checksTotal}
        summary={data.summary}
        onBack={onBack}
      />

      {/* Synchronized Buyer vs Seller Footprint Bar */}
      <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC] space-y-2.5">
        <div className="flex items-center justify-between text-[12px] font-mono-tabular font-bold">
          <span className="text-[#059669]">Buyers {x.buyersPct}% ({x.largeBuyersPct}%)</span>
          <span className="text-[#64748B] font-medium">
            {x.isRealOrderflow ? 'Live @aggTrade Tape' : 'Live Candle Delta'}
          </span>
          <span className="text-[#E11D48]">({x.largeSellersPct}%) {x.sellersPct}% Sellers</span>
        </div>
        <div className="h-4 w-full rounded-md overflow-hidden flex border border-[#CBD5E1]">
          <div style={{ width: `${x.buyersPct}%` }} className="h-full bg-[#059669] transition-all duration-300" />
          <div style={{ width: `${x.sellersPct}%` }} className="h-full bg-[#E11D48] transition-all duration-300" />
        </div>
        <div className="text-[12.5px] font-semibold text-[#0F172A] pt-1">{x.flowLabelHi}</div>
      </div>

      {/* Large Trade Breakdown */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular">
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5">
          <span className="block text-[10px] uppercase text-[#64748B]">Large Buys</span>
          <span className="text-[15px] font-bold text-[#059669]">{x.largeBuyerCount}</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5">
          <span className="block text-[10px] uppercase text-[#64748B]">Large Sells</span>
          <span className="text-[15px] font-bold text-[#E11D48]">{x.largeSellerCount}</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5">
          <span className="block text-[10px] uppercase text-[#64748B]">Volume Ratio</span>
          <span className="text-[15px] font-bold text-[#0F172A]">{x.volRatio.toFixed(2)}x</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5">
          <span className="block text-[10px] uppercase text-[#64748B]">StochRSI K</span>
          <span className="text-[15px] font-bold text-[#0F172A]">{Math.round(x.stochRsiK)}</span>
        </div>
      </div>

      {/* Zero-Lag Indicator Stack */}
      {x.zeroLagIndicators.length > 0 && (
        <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            X-Ray Micro-Indicators
          </div>
          <div className="divide-y divide-[#F1F5F9] text-[12px]">
            {x.zeroLagIndicators.map((ind) => (
              <div key={ind.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                <span className="font-medium text-[#0F172A]">{ind.name}</span>
                <div className="flex items-center gap-3 font-mono-tabular">
                  <span className="text-[#475569]">{ind.valueText}</span>
                  <span className={`font-bold ${ind.signal === 'BULL' ? 'text-[#059669]' : ind.signal === 'BEAR' ? 'text-[#E11D48]' : 'text-[#64748B]'}`}>
                    {ind.signal}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <EvidenceList items={data.evidence} />
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// 8. PATTERN RECOGNITION VIEW (Custom SVG Schematic Glyphs)
// ───────────────────────────────────────────────────────────────
const PatternGlyph: React.FC<{ glyph: DetectedPatternItem['glyph']; bias: DetectedPatternItem['bias'] }> = ({
  glyph,
  bias,
}) => {
  const stroke = bias === 'Bullish' ? '#059669' : bias === 'Bearish' ? '#E11D48' : '#475569';
  return (
    <svg viewBox="0 0 48 36" className="w-12 h-9 shrink-0 rounded bg-[#F8FAFC] border border-[#E2E8F0]" aria-hidden="true">
      {glyph === 'engulf' && (
        <>
          <line x1="16" y1="8" x2="16" y2="28" stroke="#94A3B8" strokeWidth="1.5" />
          <rect x="12" y="13" width="8" height="10" fill="#94A3B8" rx="1" />
          <line x1="30" y1="5" x2="30" y2="31" stroke={stroke} strokeWidth="1.5" />
          <rect x="25" y="9" width="10" height="18" fill={stroke} rx="1" />
        </>
      )}
      {glyph === 'pin' && (
        <>
          <line x1="24" y1="6" x2="24" y2="30" stroke={stroke} strokeWidth="2" />
          <rect x="18" y={bias === 'Bullish' ? 8 : 20} width="12" height="7" fill={stroke} rx="1" />
        </>
      )}
      {glyph === 'doji' && (
        <>
          <line x1="24" y1="6" x2="24" y2="30" stroke={stroke} strokeWidth="1.5" />
          <line x1="16" y1="18" x2="32" y2="18" stroke={stroke} strokeWidth="2.5" />
        </>
      )}
      {glyph === 'inside' && (
        <>
          <rect x="12" y="7" width="10" height="22" fill="#CBD5E1" rx="1" />
          <rect x="26" y="12" width="10" height="12" fill={stroke} rx="1" />
        </>
      )}
      {glyph === 'star' && (
        <>
          <rect x="8" y="9" width="7" height="15" fill="#94A3B8" rx="1" />
          <rect x="20" y="22" width="7" height="5" fill="#D97706" rx="1" />
          <rect x="32" y="8" width="7" height="16" fill={stroke} rx="1" />
        </>
      )}
      {glyph === 'double' && (
        <polyline points="6,26 14,10 24,22 34,10 42,26" fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
      )}
      {glyph === 'hs' && (
        <polyline points="6,26 14,16 20,24 24,8 28,24 34,16 42,26" fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
      )}
      {glyph === 'flag' && (
        <>
          <line x1="10" y1="29" x2="20" y2="9" stroke={stroke} strokeWidth="2" />
          <polygon points="20,9 38,14 36,22 18,17" fill="none" stroke={stroke} strokeWidth="1.5" />
        </>
      )}
      {glyph === 'wedge' && (
        <>
          <line x1="8" y1="26" x2="40" y2="17" stroke={stroke} strokeWidth="1.8" />
          <line x1="8" y1="10" x2="40" y2="15" stroke={stroke} strokeWidth="1.8" />
        </>
      )}
    </svg>
  );
};

export const PatternRecognitionModuleView: React.FC<{
  data: PatternsResult;
  prec: number;
  onBack: () => void;
}> = ({ data, prec, onBack }) => (
  <div className="space-y-5">
    <ModuleHeader
      title={data.name}
      category="Candlestick & Geometric Formations"
      signal={data.signal}
      checksPassed={data.checksPassed}
      checksTotal={data.checksTotal}
      summary={data.summary}
      onBack={onBack}
    />

    {data.detected.length === 0 ? (
      <div className="border border-[#E2E8F0] rounded-xl p-6 text-center bg-[#F8FAFC]">
        <p className="text-[13px] font-medium text-[#475569]">
          No qualifying candlestick or chart structure pattern on the active bars.
        </p>
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.detected.map((p, i) => (
          <div key={i} className="border border-[#E2E8F0] rounded-xl p-3.5 bg-[#FFFFFF] flex items-start gap-3">
            <PatternGlyph glyph={p.glyph} bias={p.bias} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[#0F172A] truncate">{p.name}</span>
                <span className={`text-[11px] font-extrabold shrink-0 ${biasTextClass(p.bias)}`}>
                  {p.bias}
                </span>
              </div>
              <p className="text-[12px] text-[#475569] leading-snug">{p.detail}</p>
              <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#64748B] pt-0.5">
                <span>{p.category}</span>
                {p.invalidation !== null && <span>Ref {p.invalidation.toFixed(prec)}</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    )}

    <EvidenceList items={data.evidence} />
  </div>
);

// ───────────────────────────────────────────────────────────────
// 9. SUPPORT / RESISTANCE VIEW
// ───────────────────────────────────────────────────────────────
export const SupportResistanceModuleView: React.FC<{
  data: SupportResistanceResult;
  spot: number | null;
  prec: number;
  onBack: () => void;
}> = ({ data, spot, prec, onBack }) => (
  <div className="space-y-5">
    <ModuleHeader
      title={data.name}
      category="Pivots & Swing Clusters"
      signal={data.signal}
      checksPassed={data.checksPassed}
      checksTotal={data.checksTotal}
      summary={data.summary}
      onBack={onBack}
    />

    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono-tabular">
      {[
        { label: 'Pivot R2', val: data.r2, cls: 'text-[#E11D48]' },
        { label: 'Pivot R1', val: data.r1, cls: 'text-[#E11D48]' },
        { label: 'Daily Pivot', val: data.pivot, cls: 'text-[#0F172A]' },
        { label: 'Pivot S1', val: data.s1, cls: 'text-[#059669]' },
        { label: 'Pivot S2', val: data.s2, cls: 'text-[#059669]' },
      ].map((p) => (
        <div key={p.label} className="border border-[#E2E8F0] rounded-lg px-3 py-2 bg-[#F8FAFC]">
          <span className="block text-[10px] font-semibold uppercase text-[#64748B]">{p.label}</span>
          <span className={`text-[13.5px] font-bold ${p.cls}`}>{fmtPrice(p.val, prec)}</span>
        </div>
      ))}
    </div>

    <div className="border border-[#E2E8F0] rounded-xl overflow-hidden overflow-x-auto">
      <table className="w-full text-[12px] font-mono-tabular">
        <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] uppercase tracking-wider text-[#64748B]">
          <tr>
            <th className="text-left px-3.5 py-2.5 font-semibold">Level Type</th>
            <th className="text-left px-3.5 py-2.5 font-semibold">Source</th>
            <th className="text-right px-3.5 py-2.5 font-semibold">Price</th>
            <th className="text-right px-3.5 py-2.5 font-semibold">Touches</th>
            <th className="text-right px-3.5 py-2.5 font-semibold">Distance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1F5F9]">
          {data.levels.map((lvl, i) => (
            <tr key={i} className={spot && Math.abs(lvl.distancePct) < 0.2 ? 'bg-blue-50/40' : ''}>
              <td
                className={`px-3.5 py-2 font-bold ${
                  lvl.kind === 'Resistance'
                    ? 'text-[#E11D48]'
                    : lvl.kind === 'Support'
                      ? 'text-[#059669]'
                      : 'text-[#0F172A]'
                }`}
              >
                {lvl.kind}
              </td>
              <td className="px-3.5 py-2 font-sans text-[#334155]">{lvl.source}</td>
              <td className="px-3.5 py-2 text-right font-bold text-[#0F172A]">{lvl.price.toFixed(prec)}</td>
              <td className="px-3.5 py-2 text-right text-[#64748B]">{lvl.touches}x</td>
              <td className="px-3.5 py-2 text-right text-[#475569]">
                {lvl.distancePct >= 0 ? '+' : ''}{lvl.distancePct.toFixed(2)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    <EvidenceList items={data.evidence} />
  </div>
);

// ───────────────────────────────────────────────────────────────
// 10. VOLATILITY REGIME VIEW (Custom Inline SVG Sparkline)
// ───────────────────────────────────────────────────────────────
export const VolatilityModuleView: React.FC<{
  data: VolatilityResult;
  prec: number;
  onBack: () => void;
}> = ({ data, prec, onBack }) => {
  const spark = data.rangeSparkline;
  const maxVal = Math.max(0.0001, ...spark);
  const w = 360;
  const h = 88;
  const pts = spark
    .map((v, i) => {
      const x = spark.length > 1 ? (i / (spark.length - 1)) * w : w / 2;
      const y = h - 8 - (v / maxVal) * (h - 18);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const regimeColor =
    data.regime === 'Extreme'
      ? 'text-[#E11D48]'
      : data.regime === 'Elevated'
        ? 'text-[#D97706]'
        : data.regime === 'Squeeze'
          ? 'text-[#2563EB]'
          : 'text-[#059669]';

  return (
    <div className="space-y-5">
      <ModuleHeader
        title={data.name}
        category="Regime & Expansion Risk"
        signal={data.signal}
        checksPassed={data.checksPassed}
        checksTotal={data.checksTotal}
        summary={data.summary}
        onBack={onBack}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular">
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#F8FAFC]">
          <span className="block text-[10px] uppercase text-[#64748B]">Regime</span>
          <span className={`text-[15px] font-extrabold ${regimeColor}`}>{data.regime}</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#F8FAFC]">
          <span className="block text-[10px] uppercase text-[#64748B]">ATR (14)</span>
          <span className="text-[14px] font-bold text-[#0F172A]">
            {fmtPrice(data.atr14, prec)} ({data.atrPct.toFixed(2)}%)
          </span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#F8FAFC]">
          <span className="block text-[10px] uppercase text-[#64748B]">BB Width %ile</span>
          <span className="text-[14px] font-bold text-[#0F172A]">{data.bbWidthPercentile}th</span>
        </div>
        <div className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#F8FAFC]">
          <span className="block text-[10px] uppercase text-[#64748B]">Realized Vol</span>
          <span className="text-[14px] font-bold text-[#0F172A]">{data.realizedVolAnnualPct.toFixed(1)}%</span>
        </div>
      </div>

      {/* Inline Bar Range Sparkline */}
      <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF] space-y-2">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
          <span>24-Bar Range % Sparkline</span>
          <span className="font-mono-tabular">
            Now {data.currentBarRangePct.toFixed(2)}% vs Avg {data.avgBarRangePct.toFixed(2)}%
          </span>
        </div>
        {spark.length > 1 ? (
          <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-24" role="img" aria-label="24-bar range volatility sparkline">
            <line x1="0" y1={h - 8} x2={w} y2={h - 8} stroke="#E2E8F0" strokeWidth="1" />
            <polyline fill="none" stroke="#2563EB" strokeWidth="2" strokeLinejoin="round" points={pts} />
          </svg>
        ) : (
          <p className="text-[12px] text-[#64748B]">Collecting bars for sparkline.</p>
        )}
      </div>

      <EvidenceList items={data.evidence} />
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// 11. NEWS & FUNDAMENTAL VIEW (Real /api/calendar-impact + DXY)
// ───────────────────────────────────────────────────────────────
export const NewsFundamentalModuleView: React.FC<{
  data: NewsFundamentalResult;
  onBack: () => void;
}> = ({ data, onBack }) => (
  <div className="space-y-5">
    <ModuleHeader
      title={data.name}
      category="Macro Catalysts & DXY"
      signal={data.signal}
      checksPassed={data.checksPassed}
      checksTotal={data.checksTotal}
      summary={data.summary}
      onBack={onBack}
    />

    {data.blackoutActive && (
      <div className="border border-amber-300 bg-amber-50 rounded-xl px-4 py-3 text-[12.5px] font-semibold text-amber-900">
        High-Impact Release Window Active: {data.blackoutEventTitle}. Master AI holds new execution until volatility settles.
      </div>
    )}

    <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
      <div>
        <span className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
          US Dollar Index (DXY)
        </span>
        <span className="font-mono-tabular text-lg font-extrabold text-[#0F172A]">
          {data.dxyPrice !== null ? data.dxyPrice.toFixed(2) : '--'}{' '}
          <span className={`text-sm font-semibold ${data.dxyChangePct >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'}`}>
            ({data.dxyChangePct >= 0 ? '+' : ''}{data.dxyChangePct.toFixed(2)}%)
          </span>
        </span>
      </div>
      <p className="text-[12.5px] text-[#334155] max-w-md">{data.dxyImpactNote}</p>
    </div>

    <div className="border border-[#E2E8F0] rounded-xl overflow-hidden overflow-x-auto">
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
        <span>Relevant Live Calendar Events</span>
        <span className="font-mono-tabular">{data.relevantCurrencies.join(' · ')}</span>
      </div>
      {data.events.length === 0 ? (
        <p className="p-4 text-[12px] text-[#64748B]">Loading live economic calendar feed.</p>
      ) : (
        <table className="w-full text-[12px]">
          <thead className="bg-[#FFFFFF] border-b border-[#E2E8F0] text-[10px] uppercase text-[#64748B]">
            <tr>
              <th className="text-left px-3 py-2 font-semibold">CCY</th>
              <th className="text-left px-3 py-2 font-semibold">Event</th>
              <th className="text-center px-3 py-2 font-semibold">Impact</th>
              <th className="text-right px-3 py-2 font-semibold">Act / Fcst / Prev</th>
              <th className="text-right px-3 py-2 font-semibold">Bias</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {data.events.map((ev) => (
              <tr key={ev.id}>
                <td className="px-3 py-2 font-mono-tabular font-bold text-[#0F172A]">{ev.currency}</td>
                <td className="px-3 py-2 text-[#1E293B] font-medium min-w-[160px]">{ev.title}</td>
                <td className="px-3 py-2 text-center font-semibold">
                  <span className={ev.impact === 'High' ? 'text-[#E11D48]' : ev.impact === 'Medium' ? 'text-[#D97706]' : 'text-[#64748B]'}>
                    {ev.impact}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-mono-tabular text-[#475569] whitespace-nowrap">
                  {ev.actual || '—'} / {ev.forecast || '—'} / {ev.previous || '—'}
                </td>
                <td className={`px-3 py-2 text-right font-bold whitespace-nowrap ${biasTextClass(ev.outcomeBias)}`}>
                  {ev.status === 'upcoming' ? 'Upcoming' : ev.outcomeBias}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>

    <EvidenceList items={data.evidence} />
  </div>
);

// ───────────────────────────────────────────────────────────────
// 12. RISK MANAGEMENT VIEW (Interactive Risk % Sizing)
// ───────────────────────────────────────────────────────────────
export const RiskManagementModuleView: React.FC<{
  data: RiskManagementResult;
  prec: number;
  onChangeRiskPct: (pct: number) => void;
  onBack: () => void;
}> = ({ data, prec, onChangeRiskPct, onBack }) => {
  const maxBar = Math.max(1, data.potentialProfitTp2Usd, data.potentialLossUsd);
  return (
    <div className="space-y-5">
      <ModuleHeader
        title={data.name}
        category="Position Sizing & Capital Protection"
        signal={data.signal}
        checksPassed={data.checksPassed}
        checksTotal={data.checksTotal}
        summary={data.summary}
        onBack={onBack}
      />

      {/* Interactive Risk % Selector */}
      <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Risk Per Trade
          </span>
          <span className="font-mono-tabular text-sm font-bold text-[#0F172A]">
            {data.riskPct.toFixed(1)}% = ${data.riskUsd.toFixed(2)} max planned risk
          </span>
        </div>
        <div className="flex items-center gap-1.5" role="group" aria-label="Select risk percentage">
          {[0.5, 1.0, 1.5, 2.0].map((pct) => {
            const active = Math.abs(data.riskPct - pct) < 0.05;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => onChangeRiskPct(pct)}
                className={`rounded-lg border px-3 py-1.5 font-mono-tabular text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#0F172A] border-[#0F172A] text-white'
                    : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#334155] hover:bg-slate-100'
                }`}
              >
                {pct.toFixed(1)}%
              </button>
            );
          })}
        </div>
      </div>

      {/* Sizing Ledger */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular">
        {[
          { label: 'Wallet Balance', val: `$${data.walletBalance.toFixed(2)}` },
          { label: 'Live Equity', val: `$${data.equity.toFixed(2)}` },
          { label: 'Recommended Lot', val: `${data.recommendedLot.toFixed(2)} Lot` },
          { label: 'Required Margin', val: `$${data.requiredMargin.toFixed(2)}` },
          { label: 'Free Margin', val: `$${data.freeMargin.toFixed(2)}` },
          { label: 'SL Distance', val: data.slDistance > 0 ? data.slDistance.toFixed(prec) : '--' },
          { label: 'Open Exposure', val: `${data.openPositionsCount} (${data.openExposureLots.toFixed(2)}L)` },
          { label: 'Floating PnL', val: `${data.floatingPnl >= 0 ? '+' : ''}$${data.floatingPnl.toFixed(2)}` },
        ].map((item) => (
          <div key={item.label} className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#FFFFFF]">
            <span className="block text-[10px] font-semibold uppercase text-[#64748B]">{item.label}</span>
            <span className="block mt-0.5 text-[14px] font-bold text-[#0F172A]">{item.val}</span>
          </div>
        ))}
      </div>

      {/* Payoff Comparison Bars */}
      <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF] space-y-2.5 font-mono-tabular text-[12px]">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
          Risk / Reward Payoff Projection
        </div>
        {[
          { label: 'Stop Loss Risk', val: `-$${data.potentialLossUsd.toFixed(2)}`, pct: (data.potentialLossUsd / maxBar) * 100, cls: 'bg-[#E11D48]' },
          { label: `Target 1 (1:${data.rrTp1.toFixed(1)})`, val: `+$${data.potentialProfitTp1Usd.toFixed(2)}`, pct: (data.potentialProfitTp1Usd / maxBar) * 100, cls: 'bg-[#10B981]' },
          { label: `Target 2 (1:${data.rrTp2.toFixed(1)})`, val: `+$${data.potentialProfitTp2Usd.toFixed(2)}`, pct: (data.potentialProfitTp2Usd / maxBar) * 100, cls: 'bg-[#059669]' },
        ].map((row) => (
          <div key={row.label} className="space-y-1">
            <div className="flex justify-between">
              <span className="font-medium text-[#334155]">{row.label}</span>
              <span className="font-bold text-[#0F172A]">{row.val}</span>
            </div>
            <div className="h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
              <div style={{ width: `${Math.max(4, Math.min(100, row.pct))}%` }} className={`h-full rounded-full ${row.cls}`} />
            </div>
          </div>
        ))}
      </div>

      <EvidenceList items={data.evidence} />
    </div>
  );
};

// ───────────────────────────────────────────────────────────────
// ROUTER FOR SELECTED MODULE
// ───────────────────────────────────────────────────────────────
export const ModuleDetailRouter: React.FC<{
  moduleId: AiModuleId;
  master: MasterAiSynthesis;
  riskPct: number;
  onChangeRiskPct: (pct: number) => void;
  onBack: () => void;
  onOpenModule: (id: AiModuleId) => void;
  onPlotOnChart: () => void;
  geminiBrief?: { marketMoveHi: string; entryTimingHi: string; exitRuleHi: string; poweredByGemini?: boolean } | null;
  geminiLoading?: boolean;
}> = ({
  moduleId,
  master,
  onChangeRiskPct,
  onBack,
  onOpenModule,
  onPlotOnChart,
  geminiBrief,
  geminiLoading,
}) => {
  switch (moduleId) {
    case 'priceAction':
      return <PriceActionModuleView data={master.modules.priceAction} prec={master.prec} onBack={onBack} />;
    case 'smcIct':
      return <SmcIctModuleView data={master.modules.smcIct} spot={master.liveSpot} prec={master.prec} onBack={onBack} />;
    case 'indicators':
      return <IndicatorsModuleView data={master.modules.indicators} prec={master.prec} onBack={onBack} />;
    case 'liquidity':
      return <LiquidityModuleView data={master.modules.liquidity} spot={master.liveSpot} prec={master.prec} onBack={onBack} />;
    case 'volumeProfile':
      return <VolumeProfileModuleView data={master.modules.volumeProfile} spot={master.liveSpot} prec={master.prec} onBack={onBack} />;
    case 'mtf':
      return <MultiTimeframeModuleView data={master.modules.mtf} onBack={onBack} />;
    case 'candleXray':
      return <CandleXrayModuleView data={master.modules.candleXray} onBack={onBack} />;
    case 'patterns':
      return <PatternRecognitionModuleView data={master.modules.patterns} prec={master.prec} onBack={onBack} />;
    case 'supportResistance':
      return <SupportResistanceModuleView data={master.modules.supportResistance} spot={master.liveSpot} prec={master.prec} onBack={onBack} />;
    case 'volatility':
      return <VolatilityModuleView data={master.modules.volatility} prec={master.prec} onBack={onBack} />;
    case 'newsFundamental':
      return <NewsFundamentalModuleView data={master.modules.newsFundamental} onBack={onBack} />;
    case 'riskManagement':
      return (
        <RiskManagementModuleView
          data={master.modules.riskManagement}
          prec={master.prec}
          onChangeRiskPct={onChangeRiskPct}
          onBack={onBack}
        />
      );
    case 'master':
    default:
      return (
        <MasterAiDashboard
          master={master}
          onOpenModule={onOpenModule}
          onPlotOnChart={onPlotOnChart}
          geminiBrief={geminiBrief}
          geminiLoading={geminiLoading}
        />
      );
  }
};
