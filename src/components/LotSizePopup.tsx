import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';

const QUICK_LOT_PRESETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0, 5.0] as const;
const MIN_LOT = 0.01;

interface LotSizePopupProps {
  open: boolean;
  value: number;
  onSelectLot: (lot: number) => void;
  onClose: () => void;
}

function clampLot(n: number): number {
  if (!Number.isFinite(n)) return MIN_LOT;
  return Math.max(MIN_LOT, Number(n.toFixed(2)));
}

function formatLotLabel(lot: number): string {
  return lot >= 1000
    ? lot.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : lot.toFixed(2);
}

export const LotSizePopup: React.FC<LotSizePopupProps> = ({
  open,
  value,
  onSelectLot,
  onClose,
}) => {
  const [draft, setDraft] = useState<string>(() => value.toFixed(2));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(value.toFixed(2));
    }
    wasOpenRef.current = open;
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const parsedDraft = Number.parseFloat(draft);
  const effectiveDraft = Number.isFinite(parsedDraft) && parsedDraft >= MIN_LOT ? clampLot(parsedDraft) : clampLot(value);

  const handleStep = (delta: number) => {
    const next = clampLot(effectiveDraft + delta);
    setDraft(next.toFixed(2));
    onSelectLot(next);
  };

  const handleApply = () => {
    onSelectLot(effectiveDraft);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom Lot Size Selector"
      onClick={onClose}
      className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center bg-slate-950/35 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vp-modal-in w-full max-w-[340px] rounded-2xl border border-slate-200 dark:border-white/15 bg-[#FFFFFF] dark:bg-[#0F1626] p-3.5 shadow-[0_24px_55px_-14px_rgba(15,23,42,0.22)] text-slate-900 dark:text-white space-y-3"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.65)]" />
            <h3 className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              Select Lot Size
            </h3>
            <span className="rounded-md bg-emerald-500/12 border border-emerald-500/25 px-1.5 py-0.5 font-mono-tabular text-[10px] font-extrabold text-[#10B981] truncate max-w-[110px]">
              {formatLotLabel(effectiveDraft)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lot selector"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Quick-Pick Pills */}
        <div className="space-y-1.5">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400">
            Quick Pick
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {QUICK_LOT_PRESETS.map((preset) => {
              const isSelected = Math.abs(effectiveDraft - preset) < 0.001;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setDraft(preset.toFixed(2));
                    onSelectLot(preset);
                    onClose();
                  }}
                  className={`h-8 rounded-xl border font-mono-tabular text-[11px] font-extrabold transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#10B981] bg-[#10B981] text-[#FFFFFF] shadow-[0_4px_12px_rgba(16,185,129,0.3)]'
                      : 'border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-slate-200 hover:border-[#10B981]/60 hover:bg-emerald-500/5'
                  }`}
                >
                  {preset.toFixed(2)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Lot Input + Stepper */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400">
              Custom Lot
            </span>
            <span className="text-[9.5px] font-medium text-slate-400">
              Min 0.01 (Unlimited)
            </span>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 p-1 focus-within:border-[#10B981] focus-within:ring-2 focus-within:ring-[#10B981]/20 transition-all">
            <button
              type="button"
              aria-label="Decrease custom lot by 0.01"
              onClick={() => handleStep(-0.01)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/15 bg-[#FFFFFF] dark:bg-[#141D33] text-slate-700 dark:text-white hover:border-[#10B981] hover:text-[#10B981] cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>

            <input
              ref={inputRef}
              type="text"
              inputMode="decimal"
              aria-label="Custom lot size input"
              value={draft}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, '');
                const parts = raw.split('.');
                const sanitized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
                setDraft(sanitized);
                const val = Number.parseFloat(sanitized);
                if (Number.isFinite(val) && val >= MIN_LOT) {
                  onSelectLot(clampLot(val));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApply();
                }
              }}
              placeholder="0.03"
              className="w-full min-w-0 bg-transparent text-center font-mono-tabular text-sm font-extrabold text-slate-900 dark:text-white outline-none"
            />

            <button
              type="button"
              aria-label="Increase custom lot by 0.01"
              onClick={() => handleStep(0.01)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-white/15 bg-[#FFFFFF] dark:bg-[#141D33] text-slate-700 dark:text-white hover:border-[#10B981] hover:text-[#10B981] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Apply Action */}
        <button
          type="button"
          onClick={handleApply}
          className="w-full h-9 rounded-xl bg-[#10B981] hover:brightness-105 text-[#FFFFFF] text-xs font-extrabold tracking-wide shadow-[0_6px_16px_rgba(16,185,129,0.28)] cursor-pointer transition-all truncate px-3"
        >
          Apply {formatLotLabel(effectiveDraft)} Lots
        </button>
      </div>
    </div>
  );
};
