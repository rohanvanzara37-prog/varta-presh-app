import React, { useEffect, useState } from 'react';
import { ArrowUpRight, ScanLine, Sparkles, Waves } from 'lucide-react';
import type { AppTab } from '../types/news';
import type { SmcSymbol } from './ProSmcTerminal';
import { AI_PRO_SYMBOLS } from '../utils/aiProEngine';
import {
  getLatestAiProSnapshot,
  subscribeAiProSnapshot,
  type AiProBusSnapshot,
} from '../utils/aiProBus';
import { isWeekendForSymbol } from '../utils/marketHours';
import { HindiIndicatorForecastPanel } from './HindiIndicatorForecastPanel';
import type { ApexTone } from '../utils/algoApexEngine';

interface CandleXrayViewProps {
  onSelectSymbol: (symbol: SmcSymbol) => void;
  onNavigateTab: (tab: AppTab) => void;
}

function toneBadge(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50 text-[#059669]';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50 text-[#E11D48]';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-[#E5E7EB] bg-slate-50 text-slate-600';
}

function toneBorder(tone: ApexTone): string {
  if (tone === 'emerald') return 'border-emerald-200 bg-emerald-50/30';
  if (tone === 'rose') return 'border-rose-200 bg-rose-50/30';
  if (tone === 'amber') return 'border-amber-200 bg-amber-50/30';
  return 'border-[#E5E7EB] bg-[#FFFFFF]';
}

export const CandleXrayView: React.FC<CandleXrayViewProps> = ({
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [snap, setSnap] = useState<AiProBusSnapshot | null>(() => getLatestAiProSnapshot());

  useEffect(() => {
    return subscribeAiProSnapshot((next) => setSnap(next));
  }, []);

  if (!snap) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
        <div className="mx-auto max-w-md px-3 py-6">
          <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 text-center space-y-2">
            <ScanLine className="h-5 w-5 text-[#2563EB] mx-auto animate-pulse" />
            <p className="text-xs font-extrabold text-[#111827]">
              Candle X-Ray लाइव डेटा से जुड़ रहा है...
            </p>
            <p className="text-[11px] text-slate-500">
              बस एक पल रुकें, अभी कैंडल के अंदर की हलचल तैयार हो रही है।
            </p>
          </div>
        </div>
      </div>
    );
  }

  const out = snap.output;
  const { xRay, prec, symbol, liveSpot, hasData } = out;
  const symMeta = AI_PRO_SYMBOLS.find((s) => s.symbol === symbol);
  const symLabel = symMeta?.label ?? symbol;

  const handlePlot = () => {
    window.dispatchEvent(
      new CustomEvent('tredaura-apply-ai-plan', {
        detail: {
          symbol,
          side: out.tradeSide,
          entry: out.sniperEntry,
          sl: out.sl,
          tp1: out.tp1,
          tp2: out.tp2,
        },
      })
    );
    onSelectSymbol(symbol);
    onNavigateTab('terminal');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFFF] text-[#111827] pb-24">
      <div className="mx-auto max-w-md px-3 py-2.5 space-y-2.5">
        {/* Compact Asset Pills synced with AI Pro */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {AI_PRO_SYMBOLS.map((item) => {
            const active = item.symbol === symbol;
            const closed = isWeekendForSymbol(item.symbol);
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => onSelectSymbol(item.symbol)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#111827] border-[#111827] text-white'
                    : 'bg-[#FFFFFF] border-[#E5E7EB] text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    closed ? 'bg-amber-400' : active ? 'bg-emerald-400' : 'bg-[#059669]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Hero Inside-Candle Footprint Delta Card */}
        <section className="rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-3.5 shadow-[0_10px_30px_-16px_rgba(15,23,42,0.1)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <ScanLine className="h-4 w-4 text-[#2563EB] shrink-0" />
              <div className="min-w-0">
                <h1 className="text-xs font-extrabold text-[#111827] truncate">
                  कैंडल के अंदर की असली हलचल ({symLabel})
                </h1>
                <p className="font-mono-tabular text-[10px] font-bold text-slate-500">
                  लाइव भाव {liveSpot !== null ? liveSpot.toFixed(prec) : '--'}
                </p>
              </div>
            </div>
            <span
              className={`rounded-lg border px-2 py-0.5 font-mono-tabular text-[10px] font-extrabold whitespace-nowrap shrink-0 ${
                xRay.netDeltaPct >= 0
                  ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                  : 'border-rose-200 bg-rose-50 text-[#E11D48]'
              }`}
            >
              {xRay.netDeltaPct >= 0 ? '+' : ''}
              {xRay.netDeltaPct}%
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono-tabular text-xs font-extrabold">
              <span className="text-[#059669]">खरीदार {xRay.buyersPct}%</span>
              <span className="text-[#E11D48]">बिकवाल {xRay.sellersPct}%</span>
            </div>
            <div className="h-3.5 w-full rounded-full overflow-hidden bg-slate-100 flex">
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

          {/* Live Flow: New Entrants vs Exiting Old Positions */}
          <div className={`rounded-2xl border p-3 pb-3 space-y-1 ${toneBorder(xRay.flowTone)}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#111827] leading-[1.4]">{xRay.flowLabelHi}</span>
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[8.5px] font-extrabold shrink-0 ${toneBadge(
                  xRay.flowTone
                )}`}
              >
                {xRay.flowType === 'NEW_BUYERS'
                  ? 'नए खरीदार'
                  : xRay.flowType === 'NEW_SELLERS'
                    ? 'नए बिकवाल'
                    : xRay.flowType === 'SHORT_COVERING'
                      ? 'पुराने बाहर'
                      : xRay.flowType === 'LONG_LIQUIDATION'
                        ? 'मुनाफ़ा वसूली'
                        : 'बराबर'}
              </span>
            </div>
            <p className="text-[11.5px] font-medium text-slate-700 leading-[1.5]">
              {xRay.flowDetailHi}
            </p>
          </div>

          {/* कितने आ रहे हैं vs कितने भाग रहे हैं */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-2.5 pt-2 pb-3 space-y-0.5">
              <span className="block text-[9.5px] font-extrabold text-[#047857]">
                नए आ रहे हैं
              </span>
              <p className="text-[10.5px] font-semibold text-[#111827] leading-[1.45]">
                {xRay.newEntrantsHi}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-2.5 pt-2 pb-3 space-y-0.5">
              <span className="block text-[9.5px] font-extrabold text-amber-800">
                पुराने भाग रहे हैं
              </span>
              <p className="text-[10.5px] font-semibold text-[#111827] leading-[1.45]">
                {xRay.exitingHi}
              </p>
            </div>
          </div>
        </section>

        {/* कितने बड़े Buyers vs Sellers हैं (Live Whale Tracker) */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 pb-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[#111827] leading-[1.4]">
              कितने बड़े Buyers vs Sellers हैं
            </h2>
            <span className="rounded-md border border-[#E5E7EB] bg-slate-50 px-1.5 py-0.5 text-[8.5px] font-bold text-slate-600 shrink-0">
              {xRay.isRealOrderflow ? 'LIVE @aggTrade' : 'कैंडल वॉल्यूम अनुमान'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono-tabular">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-2.5 pt-2 pb-3 space-y-0.5">
              <span className="block text-[9.5px] font-extrabold text-[#047857]">
                बड़े खरीदार (Buyers)
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-lg font-extrabold text-[#047857] leading-none">
                  {xRay.largeBuyerCount}
                </span>
                <span className="text-[11px] font-bold text-[#059669]">
                  {xRay.largeBuyersPct}%
                </span>
              </div>
              {xRay.largeBuyUsd > 0 && (
                <span className="block text-[9px] font-semibold text-emerald-700/90 leading-[1.4]">
                  ${xRay.largeBuyUsd >= 1_000_000 ? `${(xRay.largeBuyUsd / 1_000_000).toFixed(2)}M` : `${Math.round(xRay.largeBuyUsd / 1_000)}K`}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-2.5 pt-2 pb-3 space-y-0.5">
              <span className="block text-[9.5px] font-extrabold text-[#B91C1C]">
                बड़े बिकवाल (Sellers)
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-lg font-extrabold text-[#B91C1C] leading-none">
                  {xRay.largeSellerCount}
                </span>
                <span className="text-[11px] font-bold text-[#E11D48]">
                  {xRay.largeSellersPct}%
                </span>
              </div>
              {xRay.largeSellUsd > 0 && (
                <span className="block text-[9px] font-semibold text-rose-700/90 leading-[1.4]">
                  ${xRay.largeSellUsd >= 1_000_000 ? `${(xRay.largeSellUsd / 1_000_000).toFixed(2)}M` : `${Math.round(xRay.largeSellUsd / 1_000)}K`}
                </span>
              )}
            </div>
          </div>

          <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 flex">
            <div
              className="h-full bg-[#059669] transition-all duration-300"
              style={{ width: `${xRay.largeBuyersPct}%` }}
            />
            <div
              className="h-full bg-[#E11D48] transition-all duration-300"
              style={{ width: `${xRay.largeSellersPct}%` }}
            />
          </div>
        </section>

        {/* Whale / Big Order Alert */}
        <section
          className={`rounded-2xl border p-3 pb-3 space-y-1 ${
            xRay.whaleAlertActive
              ? xRay.whaleSide === 'BUY'
                ? 'border-emerald-300 bg-emerald-50/60'
                : 'border-rose-300 bg-rose-50/60'
              : 'border-[#E5E7EB] bg-[#FFFFFF]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Waves className="h-4 w-4 text-[#111827] shrink-0" />
              <h2 className="text-xs font-extrabold text-[#111827] leading-[1.4]">
                बड़ा ऑर्डर / व्हेल अलर्ट
              </h2>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 font-mono-tabular text-[9.5px] font-extrabold ${
                xRay.whaleAlertActive
                  ? xRay.whaleSide === 'BUY'
                    ? 'border-emerald-300 bg-emerald-100 text-[#047857] animate-pulse'
                    : 'border-rose-300 bg-rose-100 text-[#B91C1C] animate-pulse'
                  : 'border-[#E5E7EB] bg-slate-50 text-slate-600'
              }`}
            >
              {xRay.whaleAlertActive
                ? xRay.whaleSide === 'BUY'
                  ? 'बड़ा BUY'
                  : 'बड़ा SELL'
                : `${xRay.volRatio.toFixed(2)}x वॉल्यूम`}
            </span>
          </div>
          <p className="text-[11.5px] font-semibold text-[#111827] leading-[1.5]">
            {xRay.whaleAlertHi}
          </p>
        </section>

        {/* Volume Profile (POC / VAH / VAL) */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 pb-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[#111827] leading-[1.4]">
              Volume Profile (POC / VAH / VAL)
            </h2>
            <span className="text-[9.5px] font-bold text-slate-500">
              70% मुख्य ज़ोन
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-center">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-2 pt-1.5 pb-3">
              <span className="block text-[8.5px] font-bold text-[#059669] leading-[1.4]">VAH (ऊपर)</span>
              <span className="text-xs font-extrabold text-[#111827]">
                {xRay.volumeProfile.vah > 0 ? xRay.volumeProfile.vah.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-2 pt-1.5 pb-3">
              <span className="block text-[8.5px] font-bold text-[#2563EB] leading-[1.4]">POC (मुख्य)</span>
              <span className="text-xs font-extrabold text-[#111827]">
                {xRay.volumeProfile.poc > 0 ? xRay.volumeProfile.poc.toFixed(prec) : '--'}
              </span>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-2 pt-1.5 pb-3">
              <span className="block text-[8.5px] font-bold text-[#E11D48] leading-[1.4]">VAL (नीचे)</span>
              <span className="text-xs font-extrabold text-[#111827]">
                {xRay.volumeProfile.val > 0 ? xRay.volumeProfile.val.toFixed(prec) : '--'}
              </span>
            </div>
          </div>

          {xRay.volumeProfile.bins.length > 0 && (
            <div className="space-y-1 pt-0.5">
              {[...xRay.volumeProfile.bins].reverse().slice(0, 10).map((b, i) => (
                <div
                  key={`${b.price}-${i}`}
                  className="flex items-center gap-2 font-mono-tabular text-[9px]"
                >
                  <span className="w-16 shrink-0 text-right font-semibold text-slate-600">
                    {b.price.toFixed(prec)}
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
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

        {/* Complete Spoken Hindi Indicator Forecast Panel */}
        <HindiIndicatorForecastPanel forecast={out.hindiForecast} symbolLabel={symLabel} />

        {/* 1-Tap Plot on Chart */}
        <button
          type="button"
          disabled={!hasData}
          onClick={handlePlot}
          className="w-full min-h-[42px] rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 px-4 py-2 text-xs font-extrabold text-white flex items-center justify-center gap-1.5 shadow-[0_6px_18px_-6px_rgba(37,99,235,0.55)] cursor-pointer transition-colors"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>Plot on Chart</span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
        </button>
      </div>
    </div>
  );
};
