import React, { useEffect, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import type { SmcSymbol } from './ProSmcTerminal';
import { DEMO_SYMBOL_SPECS } from '../utils/demoAccount';
import {
  applyPrimeXbtSync,
  clearPrimeXbtSync,
  getPrimeXbtSyncEntry,
  subscribePrimeXbtSync,
  type PrimeXbtSyncEntry,
} from '../utils/primeXbtSyncStore';

interface PrimeXbtSyncBarProps {
  symbol: SmcSymbol;
  rawLivePrice: number;
}

export const PrimeXbtSyncBar: React.FC<PrimeXbtSyncBarProps> = ({ symbol, rawLivePrice }) => {
  const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const prec = spec.precision;

  const [entry, setEntry] = useState<PrimeXbtSyncEntry | null>(() => getPrimeXbtSyncEntry(symbol));
  const [inputVal, setInputVal] = useState<string>('');
  const [feedback, setFeedback] = useState<'applied' | 'reset' | null>(null);

  useEffect(() => {
    setEntry(getPrimeXbtSyncEntry(symbol));
    setInputVal('');
    return subscribePrimeXbtSync((map) => {
      setEntry(map[symbol] ?? null);
    });
  }, [symbol]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 1600);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const handleApply = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = Number(inputVal.replace(/,/g, '').trim());
    if (!Number.isFinite(cleaned) || cleaned <= 0) return;
    if (!Number.isFinite(rawLivePrice) || rawLivePrice <= 0) return;
    const saved = applyPrimeXbtSync(symbol, cleaned, rawLivePrice);
    if (saved) {
      setInputVal('');
      setFeedback('applied');
    }
  };

  const handleReset = () => {
    clearPrimeXbtSync(symbol);
    setInputVal('');
    setFeedback('reset');
  };

  const hasOffset = Boolean(entry && Math.abs(entry.offset) > 0);
  const offsetText = hasOffset
    ? `${entry!.offset > 0 ? '+' : ''}${entry!.offset.toFixed(prec)}`
    : null;
  const syncedPrice =
    hasOffset && rawLivePrice > 0 ? (rawLivePrice + entry!.offset).toFixed(prec) : null;

  return (
    <form
      onSubmit={handleApply}
      className="flex items-center gap-1.5 px-2 py-1 border-b border-[#E5E7EB] bg-[#FFFFFF] text-[#111827] shrink-0 overflow-x-auto no-scrollbar"
    >
      <span className="text-[10.5px] font-semibold text-[#374151] whitespace-nowrap shrink-0">
        PrimeXBT भाव मिलाएं
      </span>

      <input
        type="number"
        step="any"
        inputMode="decimal"
        value={inputVal}
        onChange={(e) => setInputVal(e.target.value)}
        placeholder={syncedPrice ?? (rawLivePrice > 0 ? rawLivePrice.toFixed(prec) : 'भाव डालें')}
        aria-label="PrimeXBT Sync Price"
        className="w-[92px] sm:w-[108px] min-h-[28px] px-2 rounded-md border border-slate-300 bg-white text-[11px] font-bold tabular-nums text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-slate-900 focus:ring-1 focus:ring-slate-900/20 shrink-0"
      />

      <button
        type="submit"
        className="min-h-[28px] px-3 rounded-md bg-slate-900 hover:bg-slate-800 active:scale-[0.98] text-white text-[10.5px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-all"
      >
        {feedback === 'applied' ? (
          <span className="inline-flex items-center gap-0.5">
            <Check className="h-3 w-3" /> लागू
          </span>
        ) : (
          'मिलाएं'
        )}
      </button>

      {hasOffset && (
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          <span className="text-[10.5px] font-bold tabular-nums text-[#2563EB] whitespace-nowrap">
            ऑफ़सेट {offsetText}
          </span>
          <button
            type="button"
            onClick={handleReset}
            title="PrimeXBT ऑफ़सेट हटाएं"
            className="inline-flex items-center gap-0.5 min-h-[26px] px-2 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] hover:bg-[#F3F4F6] text-[10px] font-semibold text-[#4B5563] whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>रीसेट</span>
          </button>
        </div>
      )}
    </form>
  );
};
