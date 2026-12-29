import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Flame,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { SmcSymbol } from './ProSmcTerminal';
import { DEMO_SYMBOL_SPECS, type DemoClosedTrade } from '../utils/demoAccount';
import type { OrderbookWallsSnapshot, WhaleFlowSnapshot } from '../utils/globalLivePriceStore';
import { ANALYSIS_SYMBOLS } from '../utils/fullAnalysisEngine';
import { useMarketData, type LiveTickEntry } from '../context/MarketDataContext';
import { useInstitutionalEngine } from '../hooks/useInstitutionalEngine';
import type { QuantCandle } from '../utils/apexQuantEngine';

interface CandleXrayPanelProps {
  activeSymbol: SmcSymbol;
  liveSymbolPrices?: Partial<Record<SmcSymbol, number>>;
  whaleFlow?: Partial<Record<SmcSymbol, WhaleFlowSnapshot>>;
  orderbookWalls?: Partial<Record<SmcSymbol, OrderbookWallsSnapshot>>;
  walletBalance?: number;
  demoHistory?: DemoClosedTrade[];
  onSelectSymbol: (sym: SmcSymbol) => void;
}

interface FootprintRow {
  idx: number;
  low: number;
  high: number;
  mid: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
  isPoc: boolean;
  isTrapped: boolean;
  trappedLabelHi: string | null;
}

const RECOVERY_KEY = 'tredaura_xray_recovery_loss_v1';

function fmtRealVal(v: number, hasRealVolume: boolean): string {
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (!hasRealVolume) return `${Math.round(v)}`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(2)}K`;
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(3);
}

/**
 * 100% REAL tick-by-tick Footprint Ladder:
 * Groups ONLY real incoming WebSocket ticks across the current candle's real High→Low into 5 price rows.
 * Zero synthetic distribution, zero duplicate/fake numbers.
 */
function buildRealTickFootprint5Rows(
  candle: QuantCandle | undefined,
  liveTicks: LiveTickEntry[],
  prec: number
): { rows: FootprintRow[]; hasRealVolume: boolean } {
  if (liveTicks.length === 0) {
    return { rows: [], hasRealVolume: false };
  }

  const hasRealVolume = liveTicks.some((t) => t.hasRealVolume);
  const tickPrices = liveTicks.map((t) => t.price);
  const minTick = Math.min(...tickPrices);
  const maxTick = Math.max(...tickPrices);
  const hi = candle ? Math.max(candle.high, maxTick) : maxTick;
  const lo = candle ? Math.min(candle.low, minTick) : minTick;

  const pip = Math.pow(10, -prec);
  const effectiveLo = hi <= lo ? lo - pip * 2 : lo;
  const effectiveHi = hi <= lo ? hi + pip * 2 : hi;
  const span = effectiveHi - effectiveLo;
  const step = span / 5;

  const rawRows: Array<{
    idx: number;
    low: number;
    high: number;
    mid: number;
    buyVol: number;
    sellVol: number;
  }> = [];

  for (let i = 0; i < 5; i += 1) {
    const rHigh = effectiveHi - i * step;
    const rLow = rHigh - step;
    const rMid = (rHigh + rLow) / 2;
    rawRows.push({
      idx: i,
      low: Number(rLow.toFixed(prec)),
      high: Number(rHigh.toFixed(prec)),
      mid: Number(rMid.toFixed(prec)),
      buyVol: 0,
      sellVol: 0,
    });
  }

  for (const tk of liveTicks) {
    let rowIdx = Math.floor((effectiveHi - tk.price) / step);
    if (!Number.isFinite(rowIdx)) rowIdx = 2;
    rowIdx = Math.max(0, Math.min(4, rowIdx));
    const unit = hasRealVolume ? tk.realVolume : 1;
    if (unit <= 0) continue;
    if (tk.price >= tk.prevPrice) {
      rawRows[rowIdx].buyVol += unit;
    } else {
      rawRows[rowIdx].sellVol += unit;
    }
  }

  let pocIdx = -1;
  let maxTot = 0;
  rawRows.forEach((r, idx) => {
    const t = r.buyVol + r.sellVol;
    if (t > maxTot) {
      maxTot = t;
      pocIdx = idx;
    }
  });

  const lastPx = candle?.close ?? liveTicks[liveTicks.length - 1].price;
  const topRow = rawRows[0];
  const botRow = rawRows[4];
  const topTrappedBuyers = topRow.buyVol > 0 && lastPx < topRow.low && topRow.buyVol >= topRow.sellVol;
  const botTrappedSellers = botRow.sellVol > 0 && lastPx > botRow.high && botRow.sellVol >= botRow.buyVol;

  const rows: FootprintRow[] = rawRows.map((r, idx) => {
    const totalVol = r.buyVol + r.sellVol;
    const isTrapped = (idx === 0 && topTrappedBuyers) || (idx === 4 && botTrappedSellers);
    return {
      idx,
      low: r.low,
      high: r.high,
      mid: r.mid,
      buyVol: r.buyVol,
      sellVol: r.sellVol,
      totalVol,
      isPoc: idx === pocIdx && maxTot > 0,
      isTrapped,
      trappedLabelHi:
        idx === 0 && topTrappedBuyers
          ? 'ऊपर खरीदार फँसे'
          : idx === 4 && botTrappedSellers
            ? 'नीचे बिकवाल फँसे'
            : null,
    };
  });

  return { rows, hasRealVolume };
}

export const CandleXrayPanel: React.FC<CandleXrayPanelProps> = ({
  activeSymbol,
  walletBalance = 10_000,
  onSelectSymbol,
}) => {
  const { activeCandles, liveTicks, lastTickFlash } = useMarketData();
  const engine = useInstitutionalEngine(activeSymbol, walletBalance);
  const { momentum, precision, livePrice, symbolLabel, isWeekend } = engine;

  const [recoveryInput, setRecoveryInput] = useState<string>(() => {
    try {
      return localStorage.getItem(RECOVERY_KEY) ?? '150';
    } catch {
      return '150';
    }
  });

  const activeCandle = activeCandles.c5m[activeCandles.c5m.length - 1];
  const { rows: footprintRows, hasRealVolume } = useMemo(
    () => buildRealTickFootprint5Rows(activeCandle, liveTicks, precision),
    [activeCandle, liveTicks, precision]
  );

  // 100% Real Upward vs Downward Tick Pressure (from live WebSocket buffer ONLY)
  const tickBias = useMemo(() => {
    if (liveTicks.length === 0) return { buyersPct: 0, sellersPct: 0, hasData: false };
    let b = 0;
    let s = 0;
    for (const tk of liveTicks) {
      const unit = tk.hasRealVolume ? tk.realVolume : 1;
      if (tk.price >= tk.prevPrice) b += unit;
      else s += unit;
    }
    const tot = b + s;
    if (tot <= 0) return { buyersPct: 0, sellersPct: 0, hasData: false };
    const bp = Math.round((b / tot) * 100);
    return { buyersPct: bp, sellersPct: 100 - bp, hasData: true };
  }, [liveTicks]);

  const verdictInfo = useMemo(() => {
    if (!tickBias.hasData) {
      return {
        titleHi: 'असली लाइव एक्सचेंज टिक का इंतज़ार...',
        subHi: 'जैसे ही अगला असली ट्रेड/टिक आएगा, एक्स-रे तुरंत अपडेट होगा।',
        bannerCls: 'bg-[#F8FAFC] border-[#CBD5E1] text-[#374151]',
        icon: 'WAIT' as const,
      };
    }
    const c = activeCandle;
    const range = c ? Math.max(1e-9, c.high - c.low) : 1;
    const upperWick = c ? (c.high - Math.max(c.open, c.close)) / range : 0;
    const lowerWick = c ? (Math.min(c.open, c.close) - c.low) / range : 0;
    const isTrap = upperWick >= 0.34 && lowerWick >= 0.34;

    if (isTrap) {
      return {
        titleHi: 'रिटेल ट्रैप — दोनों तरफ़ से स्टॉप-लॉस कट रहे हैं',
        subHi: 'ऊपर-नीचे लंबी विक बन रही है — शांत रहकर कैंडल क्लोज़ होने दें।',
        bannerCls: 'bg-amber-50 border-amber-300 text-[#92400E]',
        icon: 'TRAP' as const,
      };
    }
    if (tickBias.buyersPct >= 55) {
      return {
        titleHi: 'असली खरीदारी हो रही है — खरीदार भारी',
        subHi: `पिछले ${liveTicks.length} असली टिक में ${tickBias.buyersPct}% ऊपर की तरफ़ दबाव है।`,
        bannerCls: 'bg-emerald-50 border-emerald-300 text-[#065F46]',
        icon: 'BUY' as const,
      };
    }
    if (tickBias.sellersPct >= 55) {
      return {
        titleHi: 'बड़े खिलाड़ी माल बेच रहे हैं — बिकवाल भारी',
        subHi: `पिछले ${liveTicks.length} असली टिक में ${tickBias.sellersPct}% नीचे की तरफ़ दबाव है।`,
        bannerCls: 'bg-rose-50 border-rose-300 text-[#9F1239]',
        icon: 'SELL' as const,
      };
    }
    return {
      titleHi: 'संतुलित लड़ाई — पक्के ब्रेकआउट का इंतज़ार',
      subHi: `पिछले ${liveTicks.length} असली टिक में खरीदार (${tickBias.buyersPct}%) और बिकवाल (${tickBias.sellersPct}%) बराबरी पर हैं।`,
      bannerCls: 'bg-[#F8FAFC] border-[#CBD5E1] text-[#111827]',
      icon: 'WAIT' as const,
    };
  }, [activeCandle, tickBias, liveTicks.length]);

  const trappedSummary = useMemo(() => {
    const topTrap = footprintRows.some((r) => r.isTrapped && r.idx === 0);
    const botTrap = footprintRows.some((r) => r.isTrapped && r.idx === 4);
    if (topTrap && botTrap) {
      return {
        labelHi: 'दोनों तरफ़ के SL कटे',
        noteHi: 'ऊपर खरीदार और नीचे बिकवाल — दोनों फँस चुके हैं।',
        cls: 'text-[#B45309] bg-amber-50 border-amber-200',
      };
    }
    if (topTrap) {
      return {
        labelHi: 'ऊपर खरीदारों के SL कट रहे हैं',
        noteHi: 'ऊपर की कीमत पर आए खरीदार फँस चुके हैं।',
        cls: 'text-[#BE123C] bg-rose-50 border-rose-200',
      };
    }
    if (botTrap) {
      return {
        labelHi: 'नीचे बिकवालों के SL कट रहे हैं',
        noteHi: 'नीचे बेचने वाले फँस चुके हैं।',
        cls: 'text-[#047857] bg-emerald-50 border-emerald-200',
      };
    }
    return {
      labelHi: 'कोई बड़ा स्टॉप-हंट नहीं',
      noteHi: 'असली टिक में अभी किसी किनारे पर ट्रैप नहीं दिखा।',
      cls: 'text-[#374151] bg-[#F8FAFC] border-[#E2E8F0]',
    };
  }, [footprintRows]);

  const recovery = useMemo(() => {
    const spec = DEMO_SYMBOL_SPECS[activeSymbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    const balance = Math.max(100, walletBalance);
    const riskUsd = Number((balance * 0.0075).toFixed(2));
    const win2RUsd = Number((riskUsd * 2).toFixed(2));
    const slDist = Math.max(spec.pipSize * 2, momentum.atr5m * 1.25 + (activeSymbol === 'XAUUSD' ? 0.5 : livePrice * 0.0004));
    const lotRaw = riskUsd / Math.max(1e-6, slDist * (spec.contractSize || 1));
    const lotSize = Math.max(0.01, Math.min(20, Number(lotRaw.toFixed(2))));
    const lossNum = Math.max(0, Number(recoveryInput) || 0);
    const winsNeeded = lossNum > 0 ? Math.max(1, Math.ceil(lossNum / Math.max(0.01, win2RUsd))) : 0;
    const beSide = tickBias.sellersPct > tickBias.buyersPct ? 'SELL' : 'BUY';
    const bePrice = livePrice > 0 ? (beSide === 'BUY' ? livePrice + slDist : livePrice - slDist) : 0;
    return { riskUsd, lotSize, winsNeeded, beSide, bePrice };
  }, [activeSymbol, walletBalance, momentum.atr5m, livePrice, recoveryInput, tickBias.buyersPct, tickBias.sellersPct]);

  const maxRowVol = useMemo(
    () => Math.max(1e-9, ...footprintRows.map((r) => Math.max(r.buyVol, r.sellVol))),
    [footprintRows]
  );

  const priceColorCls =
    lastTickFlash === 'UP'
      ? 'text-[#059669]'
      : lastTickFlash === 'DOWN'
        ? 'text-[#E11D48]'
        : 'text-[#111827]';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#FFFFFF] text-[#111827] overflow-hidden">
      {/* Unified Live Price Header + Scrollable 8-Asset Pills */}
      <div className="shrink-0 border-b border-[#E5E7EB] bg-[#FFFFFF] px-2.5 pt-2 pb-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-extrabold tracking-tight text-[#111827]">
                {symbolLabel} • कैंडल X-Ray
              </span>
              {isWeekend && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800">
                  बाज़ार बंद
                </span>
              )}
            </div>
            <div className={`text-lg font-extrabold tabular-nums leading-tight transition-colors duration-100 ${priceColorCls}`}>
              {livePrice > 0 ? `$${livePrice.toFixed(precision)}` : '—'}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] font-semibold text-[#6B7280]">असली लाइव टिक</div>
            <div className="text-xs font-black tabular-nums text-[#111827]">
              {liveTicks.length}/100
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {ANALYSIS_SYMBOLS.map((item) => {
            const active = item.symbol === activeSymbol;
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => onSelectSymbol(item.symbol)}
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

      {/* 100% Real Tick-by-Tick Inside-Candle X-Ray */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pt-2.5 pb-28 space-y-3">
        {/* 1. सीधा X-Ray फैसला */}
        <section className={`rounded-2xl border-2 p-3 shadow-sm ${verdictInfo.bannerCls}`}>
          <div className="flex items-start gap-2">
            {verdictInfo.icon === 'BUY' ? (
              <TrendingUp className="h-5 w-5 shrink-0 mt-0.5" />
            ) : verdictInfo.icon === 'SELL' ? (
              <TrendingDown className="h-5 w-5 shrink-0 mt-0.5" />
            ) : verdictInfo.icon === 'TRAP' ? (
              <Flame className="h-5 w-5 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="text-[10px] font-bold opacity-80">1. सीधा X-Ray फैसला (असली एक्सचेंज टिक)</div>
              <div className="text-sm font-black leading-snug">{verdictInfo.titleHi}</div>
              <div className="text-[11px] font-medium opacity-90 mt-0.5">{verdictInfo.subHi}</div>
            </div>
          </div>
        </section>

        {/* 2. कैंडल के अंदर प्राइस-लेवल एक्स-रे (5 Rows — ONLY Real Ticks) */}
        <section className="rounded-2xl border border-[#CBD5E1] bg-[#FFFFFF] shadow-sm overflow-hidden">
          <div className="bg-[#0F172A] px-3 py-2 flex items-center justify-between text-white">
            <h2 className="text-xs font-extrabold">
              2. कैंडल के अंदर प्राइस-लेवल एक्स-रे (5 स्तर)
            </h2>
            <span className="text-[10px] font-semibold text-slate-300">
              {hasRealVolume ? 'असली वॉल्यूम' : 'असली टिक गिनती'}
            </span>
          </div>

          <div className="p-2.5 space-y-2">
            <div className="grid grid-cols-[1fr_76px_1fr] gap-2 px-1 text-[10px] font-bold text-[#6B7280]">
              <span className="text-right text-[#047857]">खरीद मात्रा</span>
              <span className="text-center">भाव</span>
              <span className="text-left text-[#BE123C]">बिक्री मात्रा</span>
            </div>

            {footprintRows.length === 0 ? (
              <div className="py-6 text-center text-xs font-semibold text-[#6B7280]">
                असली लाइव एक्सचेंज टिक का इंतज़ार है...
              </div>
            ) : (
              footprintRows.map((row) => {
                const buyW = row.buyVol > 0 ? Math.max(8, Math.round((row.buyVol / maxRowVol) * 100)) : 0;
                const sellW = row.sellVol > 0 ? Math.max(8, Math.round((row.sellVol / maxRowVol) * 100)) : 0;
                const rowTone = row.isPoc
                  ? 'border-blue-400 bg-blue-50/70'
                  : row.isTrapped
                    ? 'border-amber-300 bg-amber-50/60'
                    : 'border-[#E5E7EB] bg-[#F9FAFB]';

                return (
                  <div
                    key={row.idx}
                    className={`rounded-xl border px-2 py-2 space-y-1 ${rowTone}`}
                  >
                    <div className="grid grid-cols-[1fr_76px_1fr] items-center gap-2">
                      <div className="flex items-center justify-end gap-1.5 min-w-0">
                        <span className="text-[10px] font-bold tabular-nums text-[#047857] shrink-0">
                          {fmtRealVal(row.buyVol, hasRealVolume)}
                        </span>
                        <div className="h-3 flex-1 rounded-l-md bg-emerald-100 overflow-hidden flex justify-end">
                          {buyW > 0 && (
                            <div
                              className="h-full bg-emerald-600 rounded-l-md transition-all duration-100"
                              style={{ width: `${buyW}%` }}
                            />
                          )}
                        </div>
                      </div>

                      <div className="text-center text-[11px] font-black tabular-nums text-[#111827]">
                        {row.mid.toFixed(precision)}
                      </div>

                      <div className="flex items-center justify-start gap-1.5 min-w-0">
                        <div className="h-3 flex-1 rounded-r-md bg-rose-100 overflow-hidden">
                          {sellW > 0 && (
                            <div
                              className="h-full bg-rose-600 rounded-r-md transition-all duration-100"
                              style={{ width: `${sellW}%` }}
                            />
                          )}
                        </div>
                        <span className="text-[10px] font-bold tabular-nums text-[#BE123C] shrink-0">
                          {fmtRealVal(row.sellVol, hasRealVolume)}
                        </span>
                      </div>
                    </div>

                    {(row.isPoc || row.isTrapped) && (
                      <div className="flex items-center justify-center gap-1.5">
                        {row.isPoc && (
                          <span className="rounded bg-[#2563EB] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            सबसे ज़्यादा वॉल्यूम ज़ोन
                          </span>
                        )}
                        {row.isTrapped && row.trappedLabelHi && (
                          <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            फँसा हुआ ज़ोन: {row.trappedLabelHi}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* 3. नए खिलाड़ी बनाम भागते हुए ट्रेडर्स */}
        <section className="space-y-2">
          <h2 className="text-xs font-extrabold text-[#111827] px-0.5">
            3. नए खिलाड़ी बनाम भागते हुए ट्रेडर्स
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-3 shadow-sm space-y-2">
              <div className="text-[10px] font-bold text-[#6B7280]">नए ऑर्डर (असली टिक %)</div>
              <div className="flex items-center justify-between text-xs font-black tabular-nums">
                <span className="text-[#047857]">{tickBias.hasData ? `${tickBias.buyersPct}%` : '—'}</span>
                <span className="text-[#BE123C]">{tickBias.hasData ? `${tickBias.sellersPct}%` : '—'}</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-gray-100 overflow-hidden flex">
                {tickBias.hasData && (
                  <>
                    <div className="h-full bg-emerald-600 transition-all duration-100" style={{ width: `${tickBias.buyersPct}%` }} />
                    <div className="h-full bg-rose-600 transition-all duration-100" style={{ width: `${tickBias.sellersPct}%` }} />
                  </>
                )}
              </div>
              <div className="text-[10px] font-semibold text-[#374151]">
                {!tickBias.hasData
                  ? 'असली टिक का इंतज़ार'
                  : tickBias.buyersPct >= tickBias.sellersPct
                    ? 'ऊपर की तरफ़ दबाव ज़्यादा'
                    : 'नीचे की तरफ़ दबाव ज़्यादा'}
              </div>
            </div>

            <div className={`rounded-2xl border p-3 shadow-sm space-y-1.5 ${trappedSummary.cls}`}>
              <div className="text-[10px] font-bold opacity-80">फँसे हुए ट्रेडर्स</div>
              <div className="text-xs font-black leading-snug">{trappedSummary.labelHi}</div>
              <div className="text-[10px] font-medium opacity-90 leading-snug">{trappedSummary.noteHi}</div>
            </div>
          </div>
        </section>

        {/* 4. सुरक्षित रिकवरी व रिस्क कैलकुलेटर */}
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[#111827] inline-flex items-center gap-1.5">
              <Calculator className="h-3.5 w-3.5 text-emerald-700" />
              4. लॉस रिकवरी कैलकुलेटर ($)
            </h2>
            <span className="text-[10px] font-bold text-[#047857] bg-emerald-100 px-1.5 py-0.5 rounded">
              0.75% सेफ़ रिस्क
            </span>
          </div>

          <input
            type="text"
            inputMode="decimal"
            value={recoveryInput}
            onChange={(e) => {
              const clean = e.target.value.replace(/[^0-9.]/g, '');
              setRecoveryInput(clean);
              try {
                localStorage.setItem(RECOVERY_KEY, clean);
              } catch {
                // ignore
              }
            }}
            placeholder="रिकवर करने वाला लॉस ($)"
            className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-2 text-sm font-extrabold tabular-nums text-[#111827] focus:border-emerald-600 focus:outline-none"
          />

          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] p-2">
              <div className="text-[10px] font-semibold text-[#6B7280]">सेफ़ Lot Size</div>
              <div className="text-xs font-black tabular-nums text-[#1D4ED8]">
                {recovery.lotSize.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] p-2">
              <div className="text-[10px] font-semibold text-[#6B7280]">रिस्क ($)</div>
              <div className="text-xs font-black tabular-nums text-[#111827]">
                ${recovery.riskUsd.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] p-2">
              <div className="text-[10px] font-semibold text-[#6B7280]">रिकवरी (1:2 RR)</div>
              <div className="text-xs font-black tabular-nums text-[#047857]">
                {recovery.winsNeeded > 0 ? `${recovery.winsNeeded} जीत` : '—'}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#FFFFFF] border border-blue-200 px-3 py-1.5 text-[11px] font-bold text-[#1D4ED8] flex items-center justify-between gap-2">
            <span>1:1 ब्रेक-इवन अलर्ट ({recovery.beSide === 'BUY' ? 'खरीद' : 'बिक्री'})</span>
            <span className="tabular-nums font-black text-[#111827]">
              {recovery.bePrice > 0 ? `$${recovery.bePrice.toFixed(precision)}` : '—'}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
