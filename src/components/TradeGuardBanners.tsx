import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import type { DemoPosition } from '../utils/demoAccount';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import type { SmcSymbol } from './ProSmcTerminal';
import { loadDailySlGuard, resetDailySlGuard, type DailySlGuardState } from '../utils/primeXbtSyncStore';

interface TradeGuardBannersProps {
  activeSymbol: SmcSymbol;
  demoPositions?: DemoPosition[];
  liveSymbolPrices?: Partial<Record<SmcSymbol, number>>;
  onUpdateDemoPositionTpSl?: (
    positionId: string,
    tp: number | undefined,
    sl: number | undefined
  ) => void;
}

export const TradeGuardBanners: React.FC<TradeGuardBannersProps> = ({
  activeSymbol,
  demoPositions = [],
  liveSymbolPrices = {},
  onUpdateDemoPositionTpSl,
}) => {
  const [slGuard, setSlGuard] = useState<DailySlGuardState>(() => loadDailySlGuard());
  const [guardDismissed, setGuardDismissed] = useState(false);

  useEffect(() => {
    const syncGuard = () => {
      setSlGuard(loadDailySlGuard());
      setGuardDismissed(false);
    };
    window.addEventListener('tredaura-sl-guard-updated', syncGuard);
    return () => window.removeEventListener('tredaura-sl-guard-updated', syncGuard);
  }, []);

  // Detect any open position that reached >= 1:1 RR while SL is not yet at Break-Even
  const beCandidate = useMemo(() => {
    for (const pos of demoPositions) {
      if (pos.sl === undefined || pos.breakevenTriggered) continue;
      const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
      const mark = liveSymbolPrices[pos.symbol];
      if (!mark || !Number.isFinite(mark) || mark <= 0) continue;

      const isBuy = pos.side === 'BUY';
      const alreadyAtBe = isBuy
        ? pos.sl >= pos.entryPrice - spec.pipSize * 0.25
        : pos.sl <= pos.entryPrice + spec.pipSize * 0.25;
      if (alreadyAtBe) continue;

      const riskDist = pos.initialSlDistance ?? Math.abs(pos.entryPrice - pos.sl);
      if (riskDist <= 0) continue;
      const favMove = isBuy ? mark - pos.entryPrice : pos.entryPrice - mark;
      if (favMove >= riskDist) {
        return {
          pos,
          precision: spec.precision,
          rMultiple: favMove / riskDist,
        };
      }
    }
    return null;
  }, [demoPositions, liveSymbolPrices]);

  const showRevengeBanner = slGuard.slCount >= 2 && !guardDismissed;
  if (!beCandidate && !showRevengeBanner) return null;

  return (
    <div className="shrink-0 flex flex-col gap-1 px-2 py-1 bg-[#FFFFFF] border-b border-[#E5E7EB]">
      {showRevengeBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span className="truncate font-medium">
              आज <strong>{slGuard.slCount} SL</strong> हिट हुए हैं — बदले वाला (Revenge) ट्रेड न लें, शांत रहकर सही सेटअप का इंतज़ार करें।
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSlGuard(resetDailySlGuard());
                setGuardDismissed(false);
              }}
              className="text-[10px] font-semibold text-amber-800 underline cursor-pointer whitespace-nowrap"
            >
              रीसेट
            </button>
            <button
              type="button"
              onClick={() => setGuardDismissed(true)}
              className="text-[10px] font-semibold text-amber-700 px-1.5 py-0.5 rounded border border-amber-300 bg-white cursor-pointer whitespace-nowrap"
            >
              बंद
            </button>
          </div>
        </div>
      )}

      {beCandidate && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-900"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span className="truncate font-medium tabular-nums">
              <strong>{beCandidate.pos.symbol === activeSymbol ? '' : `${beCandidate.pos.symbol} `}1:{beCandidate.rMultiple.toFixed(1)} RR</strong>{' '}
              पहुंच गया — SL को BE ({beCandidate.pos.entryPrice.toFixed(beCandidate.precision)}) पर लाएं।
            </span>
          </div>
          {onUpdateDemoPositionTpSl && (
            <button
              type="button"
              onClick={() =>
                onUpdateDemoPositionTpSl(
                  beCandidate.pos.id,
                  beCandidate.pos.tp,
                  Number(beCandidate.pos.entryPrice.toFixed(beCandidate.precision))
                )
              }
              className="min-h-[26px] px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              SL → BE करें
            </button>
          )}
        </div>
      )}
    </div>
  );
};
