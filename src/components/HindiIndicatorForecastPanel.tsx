import React from 'react';
import { Sparkles } from 'lucide-react';
import type { HindiIndicatorForecast } from '../utils/hindiIndicatorForecast';
import type { ApexTone } from '../utils/algoApexEngine';

interface HindiIndicatorForecastPanelProps {
  forecast: HindiIndicatorForecast;
  symbolLabel: string;
}

function pillToneClasses(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50 text-[#047857]';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50 text-[#B91C1C]';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-[#E5E7EB] bg-slate-50 text-slate-600';
}

function dotToneClasses(tone: ApexTone): string {
  if (tone === 'emerald') return 'bg-[#059669]';
  if (tone === 'rose') return 'bg-[#E11D48]';
  if (tone === 'amber') return 'bg-amber-500';
  return 'bg-slate-400';
}

export const HindiIndicatorForecastPanel: React.FC<HindiIndicatorForecastPanelProps> = ({
  forecast,
  symbolLabel,
}) => {
  return (
    <section
      aria-label="सभी इंडिकेटर्स का पूरा हिंदी AI निचोड़"
      className="shrink-0 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2.5 space-y-2 text-[#111827]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex items-start gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[#2563EB] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-[11.5px] font-extrabold text-[#111827] leading-tight">
              सभी इंडिकेटर्स का पूरा हिंदी AI निचोड़
            </h2>
            <p className="text-[9.5px] font-semibold text-slate-500 leading-tight mt-0.5">
              {symbolLabel} · लाइव इंडिकेटर्स से तैयार
            </p>
          </div>
        </div>
        <span
          className={`rounded-md border px-1.5 py-0.5 text-[9px] font-extrabold whitespace-nowrap shrink-0 ${pillToneClasses(
            forecast.headlineTone
          )}`}
        >
          {forecast.verdictPillHi}
        </span>
      </div>

      {/* 3-Part Spoken Hindi Synthesis */}
      <div className="space-y-1.5">
        <div className="rounded-xl border border-[#E5E7EB] bg-slate-50/70 px-2.5 pt-2 pb-3 space-y-0.5">
          <p className="text-[10px] font-extrabold text-[#111827] leading-[1.4]">
            ① अभी बाज़ार में क्या हो रहा है
          </p>
          <p className="text-[11px] font-medium text-slate-800 leading-[1.5]">
            {forecast.currentRealityHi}
          </p>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-slate-50/70 px-2.5 pt-2 pb-3 space-y-0.5">
          <p className="text-[10px] font-extrabold text-[#111827] leading-[1.4]">
            ② आगे क्या होने वाला है
          </p>
          <p className="text-[11px] font-medium text-slate-800 leading-[1.5]">
            {forecast.nextMoveHi}
          </p>
        </div>

        <div
          className={`rounded-xl border px-2.5 pt-2 pb-3 space-y-0.5 ${pillToneClasses(
            forecast.headlineTone
          )}`}
        >
          <p className="text-[10px] font-extrabold leading-[1.4]">③ अब क्या करना चाहिए</p>
          <p className="text-[11px] font-bold leading-[1.5]">
            {forecast.actionRuleHi}
          </p>
        </div>
      </div>

      {/* Individual Indicator Status Pills in Plain Hindi */}
      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
        {forecast.statusPills.map((pill) => (
          <div
            key={pill.id}
            className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-2 pt-2 pb-3 space-y-0.5 min-w-0 min-h-[58px]"
          >
            <div className="flex items-center gap-1 min-w-0">
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotToneClasses(pill.tone)}`}
              />
              <span className="text-[9px] font-bold text-slate-500 truncate leading-[1.35]">
                {pill.label}
              </span>
            </div>
            <p
              className={`text-[10px] font-extrabold leading-[1.45] ${
                pill.tone === 'emerald'
                  ? 'text-[#047857]'
                  : pill.tone === 'rose'
                    ? 'text-[#B91C1C]'
                    : pill.tone === 'amber'
                      ? 'text-amber-800'
                      : 'text-slate-700'
              }`}
            >
              {pill.statusHi}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};
