import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { SmcSymbol } from './ProSmcTerminal';

export type MarketCategoryRaw =
  | 'Metals & Oil'
  | 'Forex'
  | 'Indices'
  | 'US Stocks'
  | 'Indian Stocks'
  | 'Crypto';

export interface MarketSelectorAsset {
  value: SmcSymbol;
  shortLabel: string;
  label: string;
  category: MarketCategoryRaw;
}

type FilterTab = 'All' | 'Metals' | 'Forex' | 'Indices' | 'Stocks' | 'Crypto';

const FILTER_TABS: FilterTab[] = ['All', 'Metals', 'Forex', 'Indices', 'Stocks', 'Crypto'];

function matchesTab(category: MarketCategoryRaw, tab: FilterTab): boolean {
  if (tab === 'All') return true;
  if (tab === 'Metals') return category === 'Metals & Oil';
  if (tab === 'Forex') return category === 'Forex';
  if (tab === 'Indices') return category === 'Indices';
  if (tab === 'Stocks') return category === 'US Stocks' || category === 'Indian Stocks';
  if (tab === 'Crypto') return category === 'Crypto';
  return true;
}

function getAssetBadgeStyle(asset: MarketSelectorAsset): {
  code: string;
  bg: string;
  text: string;
  border: string;
} {
  const sym = asset.value;
  if (sym === 'XAUUSD') {
    return { code: 'Au', bg: 'bg-amber-50', text: 'text-amber-600', border: 'border-amber-200' };
  }
  if (sym === 'XAGUSD') {
    return { code: 'Ag', bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-300' };
  }
  if (sym === 'USOIL') {
    return { code: 'OIL', bg: 'bg-stone-100', text: 'text-stone-700', border: 'border-stone-300' };
  }
  if (asset.category === 'Forex') {
    return {
      code: sym.slice(0, 3),
      bg: 'bg-emerald-50',
      text: 'text-[#059669]',
      border: 'border-emerald-200',
    };
  }
  if (asset.category === 'Indices') {
    const code = sym === 'NIFTY50' ? 'N50' : sym === 'BANKNIFTY' ? 'BNK' : sym.replace('US', '');
    return { code, bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' };
  }
  if (asset.category === 'US Stocks') {
    return {
      code: sym.slice(0, 4),
      bg: 'bg-sky-50',
      text: 'text-sky-700',
      border: 'border-sky-200',
    };
  }
  if (asset.category === 'Indian Stocks') {
    const code = sym === 'HDFCBANK' ? 'HDFC' : sym === 'TATAMOTORS' ? 'TATA' : sym.slice(0, 4);
    return { code, bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' };
  }
  // Crypto
  if (sym === 'BTCUSDT') {
    return { code: '₿', bg: 'bg-orange-50', text: 'text-orange-600', border: 'border-orange-200' };
  }
  if (sym === 'ETHUSDT') {
    return { code: 'Ξ', bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200' };
  }
  return {
    code: sym.replace('USDT', ''),
    bg: 'bg-emerald-50',
    text: 'text-[#059669]',
    border: 'border-emerald-200',
  };
}

function getDisplaySubtitle(asset: MarketSelectorAsset): string {
  const parts = asset.label.split('·');
  if (parts.length > 1) {
    return parts.slice(1).join('·').trim();
  }
  return asset.category;
}

interface MarketSelectorModalProps {
  open: boolean;
  selectedSymbol: SmcSymbol;
  assets: MarketSelectorAsset[];
  onSelect: (symbol: SmcSymbol) => void;
  onClose: () => void;
}

export const MarketSelectorModal: React.FC<MarketSelectorModalProps> = ({
  open,
  selectedSymbol,
  assets,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('All');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setQuery('');
      setActiveTab('All');
      const tid = window.setTimeout(() => {
        if (window.innerWidth >= 768) {
          searchInputRef.current?.focus();
        }
      }, 30);
      return () => window.clearTimeout(tid);
    }
    prevOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter((asset) => {
      if (!matchesTab(asset.category, activeTab)) return false;
      if (!q) return true;
      return (
        asset.shortLabel.toLowerCase().includes(q) ||
        asset.label.toLowerCase().includes(q) ||
        asset.value.toLowerCase().includes(q) ||
        asset.category.toLowerCase().includes(q)
      );
    });
  }, [assets, activeTab, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Asset and Market Selector"
      onClick={onClose}
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/35 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vp-modal-in w-full max-w-md rounded-2xl border border-slate-200 dark:border-white/15 bg-[#FFFFFF] dark:bg-[#0F1626] shadow-[0_24px_60px_-14px_rgba(15,23,42,0.22)] text-slate-900 dark:text-white overflow-hidden flex flex-col max-h-[82vh]"
      >
        {/* Top Header + Search Bar */}
        <div className="px-3.5 pt-3.5 pb-2.5 border-b border-slate-100 dark:border-white/10 space-y-2.5 bg-[#FFFFFF] dark:bg-[#0F1626]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-2 w-2 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.65)]" />
              <h3 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
                Select Market
              </h3>
              <span className="rounded-md bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-slate-500 dark:text-slate-300">
                {filteredAssets.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close market selector"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search XAU, EUR/USD, Nifty, BTC..."
              aria-label="Search markets"
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 pl-8 pr-8 text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-[#10B981] focus:bg-[#FFFFFF] dark:focus:bg-[#141D33] focus:ring-2 focus:ring-[#10B981]/20 transition-all"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-200/80 dark:bg-white/15 text-slate-600 dark:text-slate-200 hover:bg-slate-300 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Category Filter Tabs */}
          <div
            role="tablist"
            aria-label="Market categories"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5"
          >
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-lg px-2.5 py-1 text-[10.5px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    active
                      ? 'bg-[#10B981] text-[#FFFFFF] shadow-[0_3px_10px_rgba(16,185,129,0.28)]'
                      : 'bg-slate-100 dark:bg-white/8 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/12'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Market List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1 bg-[#FFFFFF] dark:bg-[#0F1626] max-h-[52vh]">
          {filteredAssets.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No markets found</p>
              <p className="text-[11px] text-slate-400">Try searching another symbol or switching category.</p>
            </div>
          ) : (
            filteredAssets.map((asset) => {
              const isSelected = asset.value === selectedSymbol;
              const badge = getAssetBadgeStyle(asset);
              const subtitle = getDisplaySubtitle(asset);
              return (
                <button
                  key={asset.value}
                  type="button"
                  onClick={() => {
                    onSelect(asset.value);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#10B981]/70 bg-emerald-500/8 dark:bg-emerald-500/12 shadow-[0_2px_10px_rgba(16,185,129,0.1)]'
                      : 'border-transparent hover:border-slate-200 dark:hover:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border font-mono-tabular text-[10px] font-extrabold ${badge.bg} ${badge.text} ${badge.border}`}
                    >
                      {badge.code}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                          {asset.shortLabel}
                        </span>
                        <span className="rounded-md bg-slate-100 dark:bg-white/10 px-1.5 py-0.2 text-[9px] font-semibold text-slate-500 dark:text-slate-300 whitespace-nowrap">
                          {asset.category}
                        </span>
                      </div>
                      <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {subtitle}
                      </p>
                    </div>
                  </div>

                  {isSelected && (
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-[#FFFFFF] shadow-[0_2px_8px_rgba(16,185,129,0.35)]">
                      <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
