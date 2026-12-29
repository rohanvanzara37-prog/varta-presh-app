import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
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
import { useMarketData } from '../context/MarketDataContext';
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
  buyPct: number;
  sellPct: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
  isPoc: boolean;
  isTrapped: boolean;
  trappedLabelHi: string | null;
}

const SOUND_KEY = 'tredaura_xray_sound_v1';
const RECOVERY_KEY = 'tredaura_xray_recovery_loss_v1';

function playAlertBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.38);
    window.setTimeout(() => void ctx.close(), 550);
  } catch {
    // ignore autoplay restriction
  }
}

function fmtVol(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  if (v >= 10) return v.toFixed(0);
  return v.toFixed(2);
}

function buildFootprint5Rows(
  candle: QuantCandle | undefined,
  micro1m: QuantCandle[],
  buyersPct: number,
  prec: number
): FootprintRow[] {
  if (!candle || candle.high <= candle.low) return [];
  const hi = candle.high;
  const lo = candle.low;
  const span = Math.max(1e-9, hi - lo);
  const step = span / 5;
  const baseTotal = Math.max(25, candle.volume && candle.volume > 0 ? candle.volume : 100);
  const buyBias = Math.max(0.15, Math.min(0.85, buyersPct / 100));
  const bodyLow = Math.min(candle.open, candle.close);
  const bodyHigh = Math.max(candle.open, candle.close);

  // Use 1m micro-candles overlapping the active 5m bar for realistic inside-candle distribution when available
  const overlapping1m = micro1m.filter((m) => m.time >= candle.time - 60 && m.time <= candle.time + 300);

  const rawRows: Array<{
    idx: number;
    low: number;
    high: number;
    mid: number;
    buyVol: number;
    sellVol: number;
  }> = [];

  // Top-to-bottom (row 0 = High, row 4 = Low)
  for (let i = 0; i < 5; i += 1) {
    const rHigh = hi - i * step;
    const rLow = rHigh - step;
    const rMid = (rHigh + rLow) / 2;

    let bVol = 0;
    let sVol = 0;

    if (overlapping1m.length >= 2) {
      for (const m of overlapping1m) {
        const mMid = (m.high + m.low + m.close) / 3;
        const mVol = Math.max(1, m.volume && m.volume > 0 ? m.volume : baseTotal / overlapping1m.length);
        const dist = Math.abs(mMid - rMid) / Math.max(step, 1e-9);
        const w = Math.max(0.15, Math.exp(-dist * 0.9));
        const mIsBull = m.close >= m.open;
        bVol += mVol * w * (mIsBull ? 0.68 : 0.32);
        sVol += mVol * w * (mIsBull ? 0.32 : 0.68);
      }
    } else {
      const inBody = rMid >= bodyLow && rMid <= bodyHigh;
      const inUpperWick = rMid > bodyHigh;
      const inLowerWick = rMid < bodyLow;
      const levelWeight = inBody ? 1.55 : 0.72;
      const volAtRow = (baseTotal / 5) * levelWeight;

      let localBuyShare = buyBias;
      if (inUpperWick) localBuyShare = Math.max(0.18, buyBias - 0.18); // selling rejection near high
      else if (inLowerWick) localBuyShare = Math.min(0.82, buyBias + 0.18); // buying absorption near low
      bVol = volAtRow * localBuyShare;
      sVol = volAtRow * (1 - localBuyShare);
    }

    rawRows.push({
      idx: i,
      low: Number(rLow.toFixed(prec)),
      high: Number(rHigh.toFixed(prec)),
      mid: Number(rMid.toFixed(prec)),
      buyVol: bVol,
      sellVol: sVol,
    });
  }

  let pocIdx = 0;
  let maxTot = -1;
  rawRows.forEach((r, idx) => {
    const t = r.buyVol + r.sellVol;
    if (t > maxTot) {
      maxTot = t;
      pocIdx = idx;
    }
  });

  // Identify trapped buyers near top wick OR trapped sellers near bottom wick
  const topRow = rawRows[0];
  const botRow = rawRows[4];
  const topTrappedBuyers = candle.close < topRow.low && topRow.buyVol >= topRow.sellVol * 0.85;
  const botTrappedSellers = candle.close > botRow.high && botRow.sellVol >= botRow.buyVol * 0.85;

  const maxRowTotal = Math.max(1e-9, maxTot);
  return rawRows.map((r, idx) => {
    const totalVol = r.buyVol + r.sellVol;
    const buyPct = Math.round((r.buyVol / Math.max(1e-9, totalVol)) * 100);
    const sellPct = 100 - buyPct;
    const isTrapped = (idx === 0 && topTrappedBuyers) || (idx === 4 && botTrappedSellers);
    const trappedLabelHi =
      idx === 0 && topTrappedBuyers
        ? 'ऊपर खरीदार फँसे'
        : idx === 4 && botTrappedSellers
          ? 'नीचे बिकवाल फँसे'
          : null;

    return {
      idx,
      low: r.low,
      high: r.high,
      mid: r.mid,
      buyPct,
      sellPct,
      buyVol: r.buyVol,
      sellVol: r.sellVol,
      totalVol,
      isPoc: idx === pocIdx && maxRowTotal > 0,
      isTrapped,
      trappedLabelHi,
    };
  });
}

export const CandleXrayPanel: React.FC<CandleXrayPanelProps> = ({
  activeSymbol,
  walletBalance = 10_000,
  onSelectSymbol,
}) => {
  const { activeCandles } = useMarketData();
  const engine = useInstitutionalEngine(activeSymbol, walletBalance);
  const { volume, momentum, precision, livePrice, symbolLabel, isWeekend } = engine;

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [recoveryInput, setRecoveryInput] = useState<string>(() => {
    try {
      return localStorage.getItem(RECOVERY_KEY) ?? '150';
    } catch {
      return '150';
    }
  });

  const activeCandle = activeCandles.c5m[activeCandles.c5m.length - 1];
  const footprintRows = useMemo(
    () => buildFootprint5Rows(activeCandle, activeCandles.c1m, volume.buyersPct, precision),
    [activeCandle, activeCandles.c1m, volume.buyersPct, precision]
  );

  // 1-Line Verdict inside current candle
  const verdictInfo = useMemo(() => {
    const c = activeCandle;
    const range = c ? Math.max(1e-9, c.high - c.low) : 1;
    const upperWick = c ? (c.high - Math.max(c.open, c.close)) / range : 0;
    const lowerWick = c ? (Math.min(c.open, c.close) - c.low) / range : 0;
    const isTrap = (upperWick >= 0.32 && lowerWick >= 0.32) || (volume.hiddenAbsorptionActive && Math.abs(volume.buyersPct - volume.sellersPct) <= 10);

    if (isTrap) {
      return {
        key: 'TRAP' as const,
        titleHi: 'रिटेल ट्रैप — दोनों तरफ़ से स्टॉप-लॉस कट रहे हैं (TRAP)',
        subHi: 'ऊपर-नीचे लंबी विक बन रही है — शांत रहकर कैंडल क्लोज़ होने दें।',
        bannerCls: 'bg-amber-50 border-amber-300 text-[#92400E]',
        icon: 'TRAP' as const,
      };
    }
    if (volume.buyersPct >= 55) {
      return {
        key: 'BUY' as const,
        titleHi: 'असली खरीदारी हो रही है (BUYERS CONTROL)',
        subHi: `कैंडल के अंदर ${volume.buyersPct}% दबाव खरीदारों के पक्ष में है।`,
        bannerCls: 'bg-emerald-50 border-emerald-300 text-[#065F46]',
        icon: 'BUY' as const,
      };
    }
    if (volume.sellersPct >= 55) {
      return {
        key: 'SELL' as const,
        titleHi: 'बड़े खिलाड़ी माल बेच रहे हैं (SELLERS DUMPING)',
        subHi: `कैंडल के अंदर ${volume.sellersPct}% दबाव बिकवालों के पक्ष में है।`,
        bannerCls: 'bg-rose-50 border-rose-300 text-[#9F1239]',
        icon: 'SELL' as const,
      };
    }
    return {
      key: 'WAIT' as const,
      titleHi: 'संतुलित लड़ाई — पक्के ब्रेकआउट का इंतज़ार (WAIT)',
      subHi: 'अभी खरीदार और बिकवाल लगभग बराबर हैं — जल्दबाज़ी न करें।',
      bannerCls: 'bg-[#F8FAFC] border-[#CBD5E1] text-[#111827]',
      icon: 'WAIT' as const,
    };
  }, [activeCandle, volume.buyersPct, volume.sellersPct, volume.hiddenAbsorptionActive]);

  const prevVerdictRef = useRef<string>(verdictInfo.key);
  useEffect(() => {
    if (!soundEnabled) {
      prevVerdictRef.current = verdictInfo.key;
      return;
    }
    if (verdictInfo.key !== prevVerdictRef.current && verdictInfo.key !== 'WAIT') {
      playAlertBeep();
    }
    prevVerdictRef.current = verdictInfo.key;
  }, [soundEnabled, verdictInfo.key]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_KEY, next ? '1' : '0');
      } catch {
        // ignore quota errors
      }
      if (next) playAlertBeep();
      return next;
    });
  }, []);

  // Trapped Exits summary
  const trappedSummary = useMemo(() => {
    const topTrap = footprintRows.some((r) => r.isTrapped && r.idx === 0);
    const botTrap = footprintRows.some((r) => r.isTrapped && r.idx === 4);
    if (topTrap && botTrap) {
      return {
        labelHi: 'दोनों तरफ़ के SL कटे',
        noteHi: 'ऊपर खरीदार और नीचे बिकवाल — दोनों को फँसाकर मार्केट पलट सकता है।',
        cls: 'text-[#B45309] bg-amber-50 border-amber-200',
      };
    }
    if (topTrap) {
      return {
        labelHi: 'ऊपर खरीदारों के SL कट रहे हैं',
        noteHi: 'ऊपर की कीमत पर फँसे खरीदार घबराकर निकल रहे हैं (नीचे दबाव)।',
        cls: 'text-[#BE123C] bg-rose-50 border-rose-200',
      };
    }
    if (botTrap) {
      return {
        labelHi: 'नीचे बिकवालों के SL कट रहे हैं',
        noteHi: 'नीचे बेचने वाले फँस चुके हैं (ऊपर तेज़ी से शॉर्ट-कवरिंग संभव)।',
        cls: 'text-[#047857] bg-emerald-50 border-emerald-200',
      };
    }
    return {
      labelHi: 'कोई बड़ा स्टॉप-हंट नहीं',
      noteHi: 'कैंडल में ऑर्डर सामान्य गति से चल रहे हैं।',
      cls: 'text-[#374151] bg-[#F8FAFC] border-[#E2E8F0]',
    };
  }, [footprintRows]);

  // Compact Safe Recovery Calculator (0.75% risk + 1:1 BE alert)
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
    const beSide = volume.sellersPct > volume.buyersPct ? 'SELL' : 'BUY';
    const bePrice = livePrice > 0 ? (beSide === 'BUY' ? livePrice + slDist : livePrice - slDist) : 0;
    return { riskUsd, win2RUsd, lotSize, winsNeeded, beSide, bePrice, slDist };
  }, [activeSymbol, walletBalance, momentum.atr5m, livePrice, recoveryInput, volume.buyersPct, volume.sellersPct]);

  const maxRowVol = useMemo(
    () => Math.max(1e-9, ...footprintRows.map((r) => Math.max(r.buyVol, r.sellVol))),
    [footprintRows]
  );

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
              {volume.isRealWs && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-[#047857]">
                  लाइव
                </span>
              )}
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
            onClick={toggleSound}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer shrink-0 transition-colors ${
              soundEnabled
                ? 'border-emerald-300 bg-emerald-50 text-[#047857]'
                : 'border-[#D1D5DB] bg-[#F9FAFB] text-[#374151]'
            }`}
          >
            {soundEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            {soundEnabled ? 'घंटी ON' : 'घंटी OFF'}
          </button>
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

      {/* Unified Clean Inside-Candle X-Ray Screen */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pt-2.5 pb-28 space-y-3">
        {/* 1. सीधा X-Ray फैसला (1-Line Verdict Banner) */}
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
              <div className="text-[10px] font-bold opacity-80">1. सीधा X-Ray फैसला (चालू 5M कैंडल)</div>
              <div className="text-sm font-black leading-snug">{verdictInfo.titleHi}</div>
              <div className="text-[11px] font-medium opacity-90 mt-0.5">{verdictInfo.subHi}</div>
            </div>
          </div>
        </section>

        {/* 2. कैंडल के अंदर प्राइस-लेवल एक्स-रे (Live Footprint Ladder — 5 Price Rows) */}
        <section className="rounded-2xl border border-[#CBD5E1] bg-[#FFFFFF] shadow-sm overflow-hidden">
          <div className="bg-[#0F172A] px-3 py-2 flex items-center justify-between text-white">
            <h2 className="text-xs font-extrabold">
              2. कैंडल के अंदर प्राइस-लेवल एक्स-रे (5 Rows)
            </h2>
            <span className="text-[10px] font-semibold text-slate-300">
              High → Low
            </span>
          </div>

          <div className="p-2.5 space-y-2">
            <div className="grid grid-cols-[1fr_76px_1fr] gap-2 px-1 text-[10px] font-bold text-[#6B7280]">
              <span className="text-right text-[#047857]">खरीदार (Buy Vol)</span>
              <span className="text-center">भाव</span>
              <span className="text-left text-[#BE123C]">बिकवाल (Sell Vol)</span>
            </div>

            {footprintRows.length === 0 ? (
              <div className="py-6 text-center text-xs font-semibold text-[#6B7280]">
                लाइव कैंडल डेटा लोड हो रहा है...
              </div>
            ) : (
              footprintRows.map((row) => {
                const buyW = Math.max(8, Math.round((row.buyVol / maxRowVol) * 100));
                const sellW = Math.max(8, Math.round((row.sellVol / maxRowVol) * 100));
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
                      {/* Buy Vol Bar (grows right-to-left) */}
                      <div className="flex items-center justify-end gap-1.5 min-w-0">
                        <span className="text-[10px] font-bold tabular-nums text-[#047857] shrink-0">
                          {fmtVol(row.buyVol)}
                        </span>
                        <div className="h-3 flex-1 rounded-l-md bg-emerald-100 overflow-hidden flex justify-end">
                          <div
                            className="h-full bg-emerald-600 rounded-l-md transition-all duration-300"
                            style={{ width: `${buyW}%` }}
                          />
                        </div>
                      </div>

                      {/* Price */}
                      <div className="text-center text-[11px] font-black tabular-nums text-[#111827]">
                        {row.mid.toFixed(precision)}
                      </div>

                      {/* Sell Vol Bar (grows left-to-right) */}
                      <div className="flex items-center justify-start gap-1.5 min-w-0">
                        <div className="h-3 flex-1 rounded-r-md bg-rose-100 overflow-hidden">
                          <div
                            className="h-full bg-rose-600 rounded-r-md transition-all duration-300"
                            style={{ width: `${sellW}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-bold tabular-nums text-[#BE123C] shrink-0">
                          {fmtVol(row.sellVol)}
                        </span>
                      </div>
                    </div>

                    {(row.isPoc || row.isTrapped) && (
                      <div className="flex items-center justify-center gap-1.5">
                        {row.isPoc && (
                          <span className="rounded bg-[#2563EB] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            POC (सबसे ज़्यादा वॉल्यूम ज़ोन)
                          </span>
                        )}
                        {row.isTrapped && row.trappedLabelHi && (
                          <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            Trapped Zone: {row.trappedLabelHi}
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

        {/* 3. नए खिलाड़ी बनाम भागते हुए ट्रेडर्स (New Money vs Liquidations) */}
        <section className="space-y-2">
          <h2 className="text-xs font-extrabold text-[#111827] px-0.5">
            3. नए खिलाड़ी बनाम भागते हुए ट्रेडर्स
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {/* Box A: New Positions */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-3 shadow-sm space-y-2">
              <div className="text-[10px] font-bold text-[#6B7280]">नए ऑर्डर (New Positions)</div>
              <div className="flex items-center justify-between text-xs font-black tabular-nums">
                <span className="text-[#047857]">{volume.buyersPct}%</span>
                <span className="text-[#BE123C]">{volume.sellersPct}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-rose-100 overflow-hidden flex">
                <div className="h-full bg-emerald-600 transition-all" style={{ width: `${volume.buyersPct}%` }} />
                <div className="h-full bg-rose-600 transition-all" style={{ width: `${volume.sellersPct}%` }} />
              </div>
              <div className="text-[10px] font-semibold text-[#374151]">
                {volume.buyersPct >= volume.sellersPct ? 'खरीदारों का नया पैसा ज़्यादा' : 'बिकवालों का नया पैसा ज़्यादा'}
              </div>
            </div>

            {/* Box B: Trapped Exits */}
            <div className={`rounded-2xl border p-3 shadow-sm space-y-1.5 ${trappedSummary.cls}`}>
              <div className="text-[10px] font-bold opacity-80">फँसे हुए ट्रेडर्स (Trapped Exits)</div>
              <div className="text-xs font-black leading-snug">{trappedSummary.labelHi}</div>
              <div className="text-[10px] font-medium opacity-90 leading-snug">{trappedSummary.noteHi}</div>
            </div>
          </div>
        </section>

        {/* 4. सुरक्षित रिकवरी व रिस्क कैलकुलेटर (Compact Recovery Box) */}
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
            <span>1:1 ब्रेक-इवन अलर्ट ({recovery.beSide})</span>
            <span className="tabular-nums font-black text-[#111827]">
              {recovery.bePrice > 0 ? `$${recovery.bePrice.toFixed(precision)}` : '—'}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
