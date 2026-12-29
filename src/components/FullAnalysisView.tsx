import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { SmcSymbol } from './ProSmcTerminal';
import type { AppTab } from '../types/news';
import { apiUrl } from '../utils/apiConfig';
import { ANALYSIS_SYMBOLS } from '../utils/fullAnalysisEngine';
import type { WhaleFlowSnapshot } from '../utils/globalLivePriceStore';
import { useInstitutionalEngine } from '../hooks/useInstitutionalEngine';

interface FullAnalysisViewProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices?: Partial<Record<SmcSymbol, number>>;
  whaleFlow?: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  dxyPrice?: number | null;
  dxyChangePct?: number;
  walletBalance: number;
  onSelectSymbol: (sym: SmcSymbol) => void;
  onNavigateTab: (tab: AppTab) => void;
}

interface GeminiDeepScanResult {
  verdictHi: string;
  summaryHi: string;
  keyRiskHi: string;
  actionPlanHi: string;
}

export const FullAnalysisView: React.FC<FullAnalysisViewProps> = ({
  activeSymbol,
  walletBalance,
  onSelectSymbol,
  onNavigateTab,
}) => {
  const [selectedSymbol, setSelectedSymbol] = useState<SmcSymbol>(activeSymbol);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<GeminiDeepScanResult | null>(null);

  useEffect(() => {
    setSelectedSymbol(activeSymbol);
  }, [activeSymbol]);

  useEffect(() => {
    setScanResult(null);
    setScanError(null);
  }, [selectedSymbol]);

  // Reads directly from single-source-of-truth MarketDataContext (<2ms memoized)
  const engine = useInstitutionalEngine(selectedSymbol, walletBalance);
  const { signal, smc, volume, momentum, matrixRows, precision, livePrice, symbolLabel, isWeekend, isLoading } = engine;

  const handleCopy = useCallback((key: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1400);
  }, []);

  const handlePlotOnChart = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('tredaura-apply-ai-plan', {
        detail: {
          symbol: selectedSymbol,
          side: signal.side,
          entry: signal.entry,
          sl: signal.sl,
          tp1: signal.tp1,
          tp2: signal.tp2,
          zoneLow: smc.activeOb?.low ?? smc.activeFvg?.low,
          zoneHigh: smc.activeOb?.high ?? smc.activeFvg?.high,
        },
      })
    );
    onNavigateTab('terminal');
  }, [selectedSymbol, signal, smc.activeOb, smc.activeFvg, onNavigateTab]);

  const handleLiveAiDeepScan = useCallback(async () => {
    if (scanLoading || livePrice <= 0) return;
    setScanLoading(true);
    setScanError(null);
    try {
      const res = await fetch(apiUrl('/api/ai-sniper-deep-scan'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSymbol,
          livePrice,
          grade: signal.grade,
          verdict: signal.verdict,
          scorePct: signal.confluencePct,
          buyersPct: volume.buyersPct,
          sellersPct: volume.sellersPct,
          mtfSummary: `5m:${momentum.trendBias5m}, 15m:${momentum.trendBias15m}, 1H:${momentum.trendBias1h}, 4H:${momentum.trendBias4h}`,
          sessionLabel: `Chart TF: ${engine.activeChartTimeframe}`,
          dxySummary: engine.dxyPrice ? `DXY ${engine.dxyPrice.toFixed(2)} (${engine.dxyChangePct >= 0 ? '+' : ''}${engine.dxyChangePct.toFixed(2)}%)` : 'DXY उपलब्ध नहीं',
          srSummary: `OB/FVG: ${smc.zoneLabelHi} | EQH:${smc.eqh?.toFixed(precision) ?? '—'} EQL:${smc.eql?.toFixed(precision) ?? '—'}`,
          orderflowSummary: `CVD:${volume.cvdTrend}, VWAP:${volume.vwap?.toFixed(precision) ?? '—'}, Absorption:${volume.hiddenAbsorptionActive ? 'हाँ' : 'नहीं'}`,
          gatesSummary: signal.scoreBreakdown.map((g) => `${g.labelHi}: ${g.pts}/${g.max}`).join(' | '),
          planSummary: `${signal.side} Entry:${signal.entry.toFixed(precision)} SL:${signal.sl.toFixed(precision)} TP1:${signal.tp1.toFixed(precision)} TP2:${signal.tp2.toFixed(precision)}`,
        }),
      });
      const data = (await res.json()) as Partial<GeminiDeepScanResult> & { error?: string };
      if (!res.ok) {
        setScanError(data.error || 'लाइव AI स्कैन पूरा नहीं हो सका।');
        return;
      }
      if (data.verdictHi && data.summaryHi && data.keyRiskHi && data.actionPlanHi) {
        setScanResult({
          verdictHi: data.verdictHi,
          summaryHi: data.summaryHi,
          keyRiskHi: data.keyRiskHi,
          actionPlanHi: data.actionPlanHi,
        });
      } else {
        setScanError('AI से पूरा उत्तर नहीं मिला, कृपया दोबारा प्रयास करें।');
      }
    } catch {
      setScanError('नेटवर्क समस्या — कृपया थोड़ी देर बाद प्रयास करें।');
    } finally {
      setScanLoading(false);
    }
  }, [scanLoading, livePrice, selectedSymbol, signal, volume, momentum, engine, smc, precision]);

  const verdictCardTone =
    signal.verdict === 'BUY'
      ? 'border-emerald-300 bg-emerald-50/70'
      : signal.verdict === 'SELL'
        ? 'border-rose-300 bg-rose-50/70'
        : 'border-amber-300 bg-amber-50/60';

  const verdictTextTone =
    signal.verdict === 'BUY'
      ? 'text-[#047857]'
      : signal.verdict === 'SELL'
        ? 'text-[#BE123C]'
        : 'text-[#B45309]';

  const sideBadgeTone =
    signal.side === 'BUY'
      ? 'bg-emerald-600 text-white'
      : 'bg-rose-600 text-white';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#FFFFFF] text-[#111827] overflow-hidden">
      {/* Unified Live Price Header + Scrollable 8-Asset Pills */}
      <div className="shrink-0 border-b border-[#E5E7EB] bg-[#FFFFFF] px-2.5 pt-2 pb-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-extrabold tracking-tight text-[#111827]">
                {symbolLabel}
              </span>
              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-[#F3F4F6] text-[#374151]">
                {engine.activeChartTimeframe.toUpperCase()}
              </span>
              {isWeekend && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800">
                  बाज़ार बंद
                </span>
              )}
            </div>
            <div className="text-lg font-extrabold tabular-nums text-[#111827] leading-tight">
              {livePrice > 0 ? `$${livePrice.toFixed(precision)}` : 'लोड हो रहा है...'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLiveAiDeepScan()}
            disabled={scanLoading || isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3 py-2 text-[11px] font-bold text-white shadow-sm hover:bg-[#1F2937] disabled:opacity-60 cursor-pointer shrink-0 transition-colors"
          >
            <Sparkles className={`h-3.5 w-3.5 text-amber-400 ${scanLoading ? 'animate-spin' : ''}`} />
            {scanLoading ? 'स्कैन जारी...' : '⚡ लाइव AI डीप स्कैन'}
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {ANALYSIS_SYMBOLS.map((item) => {
            const active = item.symbol === selectedSymbol;
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => {
                  setSelectedSymbol(item.symbol);
                  onSelectSymbol(item.symbol);
                }}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#111827] bg-[#111827] text-white'
                    : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#374151] hover:bg-[#F3F4F6]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable 3 Color-Coded Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pt-2.5 pb-28 space-y-3">
        {/* CARD 1: मास्टर AI स्नाइपर कार्ड (Deep Slate / Gold Border) */}
        <section className="rounded-2xl border-2 border-[#B45309]/50 bg-[#FFFFFF] shadow-sm overflow-hidden">
          <div className="bg-[#0F172A] px-3.5 py-2.5 flex items-center justify-between gap-2 text-white">
            <div>
              <div className="text-[10px] font-bold text-amber-300 tracking-wide">
                1. मास्टर AI स्नाइपर कार्ड
              </div>
              <div className="text-sm font-extrabold leading-snug">
                {signal.headlineHi}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[10px] text-slate-300 font-semibold">कन्फ़्लुएंस स्कोर</div>
              <div className="text-xl font-black tabular-nums text-amber-300 leading-none">
                {signal.confluencePct}%
              </div>
            </div>
          </div>

          <div className="p-3 space-y-3">
            {/* Score Progress Bar */}
            <div className="space-y-1">
              <div className="h-2 w-full rounded-full bg-[#F3F4F6] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    signal.confluencePct >= 70
                      ? signal.side === 'BUY'
                        ? 'bg-emerald-600'
                        : 'bg-rose-600'
                      : 'bg-amber-500'
                  }`}
                  style={{ width: `${signal.confluencePct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-semibold text-[#4B5563]">
                <span>ग्रेड: {signal.grade} • 70%+ पर A+ अनलॉक</span>
                <span>{smc.rejectionLabelHi}</span>
              </div>
            </div>

            {/* Verdict Strip */}
            <div className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${verdictCardTone}`}>
              <div className="flex items-center gap-1.5 min-w-0">
                {signal.side === 'BUY' ? (
                  <TrendingUp className={`h-4 w-4 shrink-0 ${verdictTextTone}`} />
                ) : (
                  <TrendingDown className={`h-4 w-4 shrink-0 ${verdictTextTone}`} />
                )}
                <span className={`text-xs font-extrabold truncate ${verdictTextTone}`}>
                  {signal.side === 'BUY' ? 'स्मार्ट मनी दिशा: खरीद (BUY)' : 'स्मार्ट मनी दिशा: बिक्री (SELL)'}
                </span>
              </div>
              <span className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold shrink-0 ${sideBadgeTone}`}>
                {signal.verdict === 'WAIT' ? `${signal.side} रेफरेंस` : `A+ ${signal.verdict}`}
              </span>
            </div>

            {/* 2x2 Execution Grid */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'entry', label: 'SNIPER ENTRY (लिमिट)', val: signal.entry.toFixed(precision), cls: 'border-blue-200 bg-blue-50/70 text-[#1D4ED8]' },
                { key: 'sl', label: `STOP LOSS (${signal.slDistText})`, val: signal.sl.toFixed(precision), cls: 'border-rose-200 bg-rose-50/70 text-[#BE123C]' },
                { key: 'tp1', label: 'TP1 (1:1.5 RR • 50% बुक)', val: signal.tp1.toFixed(precision), cls: 'border-emerald-200 bg-emerald-50/70 text-[#047857]' },
                { key: 'tp2', label: 'TP2 (1:3 RR • लिक्विडिटी)', val: signal.tp2.toFixed(precision), cls: 'border-emerald-300 bg-emerald-50 text-[#065F46]' },
              ].map((cell) => (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => handleCopy(cell.key, cell.val)}
                  className={`rounded-xl border p-2.5 text-left transition-transform active:scale-[0.98] cursor-pointer ${cell.cls}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold opacity-85 truncate">{cell.label}</span>
                    {copiedKey === cell.key ? (
                      <Check className="h-3 w-3 shrink-0" />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0 opacity-60" />
                    )}
                  </div>
                  <div className="mt-0.5 text-sm font-black tabular-nums text-[#111827]">
                    {cell.val}
                  </div>
                </button>
              ))}
            </div>

            {/* Lot Size + Plot on Chart */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div className="text-[11px] font-bold text-[#374151]">
                सुझाया गया Lot: <span className="text-[#111827] tabular-nums">{signal.lotSize.toFixed(2)}</span>{' '}
                <span className="text-[#6B7280] font-semibold">(रिस्क ~${signal.riskUsd})</span>
              </div>
              <button
                type="button"
                onClick={handlePlotOnChart}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-2 text-[11px] font-extrabold text-white shadow-sm hover:bg-[#1D4ED8] cursor-pointer shrink-0"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                चार्ट पर दिखाएं (Plot on Chart)
              </button>
            </div>

            {/* Score Breakdown */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#F3F4F6]">
              {signal.scoreBreakdown.map((row) => (
                <div key={row.labelHi} className="rounded-lg bg-[#F9FAFB] border border-[#E5E7EB] px-2 py-1.5">
                  <div className="text-[10px] font-semibold text-[#4B5563] truncate">{row.labelHi}</div>
                  <div className={`text-[11px] font-extrabold tabular-nums ${row.passed ? 'text-[#047857]' : 'text-[#374151]'}`}>
                    {row.pts}/{row.max}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CARD 2: प्रीमियम इंडिकेटर स्टेटस मैट्रिक्स (Live Readings) */}
        <section className="rounded-2xl border border-[#CBD5E1] bg-[#FFFFFF] shadow-sm overflow-hidden">
          <div className="bg-[#F8FAFC] border-b border-[#E2E8F0] px-3.5 py-2">
            <h2 className="text-xs font-extrabold text-[#111827]">
              2. प्रीमियम इंडिकेटर स्टेटस मैट्रिक्स (Live Readings)
            </h2>
          </div>
          <div className="divide-y divide-[#F1F5F9]">
            {matrixRows.map((row) => {
              const badgeCls =
                row.state === 'BULL'
                  ? 'bg-emerald-100 text-[#047857]'
                  : row.state === 'BEAR'
                    ? 'bg-rose-100 text-[#BE123C]'
                    : 'bg-gray-100 text-[#4B5563]';
              const badgeTxt =
                row.state === 'BULL' ? 'तेज़ी' : row.state === 'BEAR' ? 'मंदी' : 'प्रतीक्षा';
              return (
                <div key={row.id} className="px-3.5 py-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold text-[#111827]">{row.nameHi}</div>
                    <div className="text-[11px] text-[#4B5563] leading-snug">{row.readingHi}</div>
                  </div>
                  <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                    {badgeTxt}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* CARD 3: शुद्ध हिंदी मार्केट इंटेलिजेंस */}
        <section className="rounded-2xl border border-indigo-200 bg-indigo-50/35 shadow-sm overflow-hidden">
          <div className="bg-indigo-600 px-3.5 py-2 flex items-center justify-between text-white">
            <h2 className="text-xs font-extrabold">
              3. शुद्ध हिंदी मार्केट इंटेलिजेंस
            </h2>
            {scanResult && (
              <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                लाइव AI अपडेटेड
              </span>
            )}
          </div>
          <div className="p-3 space-y-2 text-xs text-[#111827] leading-relaxed">
            {signal.intel3LinesHi.map((line) => (
              <p key={line} className="rounded-xl bg-[#FFFFFF] border border-indigo-100 px-3 py-2 font-medium">
                {line}
              </p>
            ))}

            {scanError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-[#BE123C]">
                {scanError}
              </div>
            )}

            {scanResult && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#92400E]">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  <span>लाइव AI डीप स्कैन निष्कर्ष: {scanResult.verdictHi}</span>
                </div>
                <p className="text-[11px] text-[#111827]">{scanResult.summaryHi}</p>
                <p className="text-[11px] font-semibold text-[#BE123C]">जोखिम चेतावनी: {scanResult.keyRiskHi}</p>
                <p className="text-[11px] font-bold text-[#047857]">अगला कदम: {scanResult.actionPlanHi}</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
