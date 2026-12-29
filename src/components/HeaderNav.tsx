import React, { useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import type { AppTab, TypographySettings } from '../types/news';
import { formatUsd } from '../utils/demoAccount';
import { subscribeAccountTick } from '../utils/liveTickBus';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  typography?: TypographySettings;
  demoEquity: number;
  demoFloatingPnl: number;
  openPositionsCount?: number;
  onOpenDemoDrawer: () => void;
  onRefreshCharts?: () => void;
  isRefreshingCharts?: boolean;
}

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'terminal', label: 'चार्ट' },
  { id: 'aiPro', label: 'AI प्रो' },
  { id: 'xray', label: 'कैंडल X-Ray' },
  { id: 'news', label: 'न्यूज़' },
];

export const TredauraMark: React.FC<{ className?: string }> = ({ className = 'h-7 w-7' }) => (
  <img
    src="/logo.png"
    alt="TREDAURA Logo"
    className={`${className} rounded-full object-cover border border-slate-200 dark:border-white/15`}
    style={{ width: '28px', height: '28px', borderRadius: '50%' }}
  />
);

export const HeaderNav: React.FC<HeaderNavProps> = ({
  activeTab,
  onSelectTab,
  demoEquity,
  demoFloatingPnl,
  openPositionsCount = 0,
  onOpenDemoDrawer,
  onRefreshCharts,
  isRefreshingCharts = false,
}) => {
  const pnlBtnRef = useRef<HTMLButtonElement | null>(null);
  const pnlDotRef = useRef<HTMLSpanElement | null>(null);
  const pnlValueRef = useRef<HTMLSpanElement | null>(null);
  const equityBtnRef = useRef<HTMLButtonElement | null>(null);
  const equityValueRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId: number | null = null;
    let pending: { eq: number; pnl: number; count: number; isBull?: boolean } | null = null;

    const flushVisuals = () => {
      rafId = null;
      if (!pending) return;
      const { eq, pnl, count, isBull } = pending;
      pending = null;
      const color =
        pnl > 0.005
          ? '#059669'
          : pnl < -0.005
            ? '#E11D48'
            : isBull === true
              ? '#059669'
              : isBull === false
                ? '#E11D48'
                : 'var(--vp-text)';
      const borderColor =
        pnl > 0.005
          ? 'rgba(16,185,129,0.35)'
          : pnl < -0.005
            ? 'rgba(244,63,94,0.35)'
            : 'var(--vp-border)';
      const backgroundColor =
        pnl > 0.005
          ? 'rgba(16,185,129,0.08)'
          : pnl < -0.005
            ? 'rgba(244,63,94,0.08)'
            : 'var(--vp-elevated)';

      const btn = pnlBtnRef.current;
      if (btn) {
        if (btn.style.borderColor !== borderColor) btn.style.borderColor = borderColor;
        if (btn.style.backgroundColor !== backgroundColor) btn.style.backgroundColor = backgroundColor;
        if (btn.style.color !== color) btn.style.color = color;
      }
      const dot = pnlDotRef.current;
      if (dot) {
        const dotColor = count > 0 ? color : 'var(--vp-muted)';
        if (dot.style.backgroundColor !== dotColor) dot.style.backgroundColor = dotColor;
      }
      const pnlVal = pnlValueRef.current;
      if (pnlVal) {
        const nextPnl = formatUsd(pnl, true);
        if (pnlVal.textContent !== nextPnl) pnlVal.textContent = nextPnl;
      }
      const eqVal = equityValueRef.current;
      if (eqVal) {
        const nextEq = formatUsd(eq);
        if (eqVal.textContent !== nextEq) eqVal.textContent = nextEq;
        if (eqVal.style.color !== color) eqVal.style.color = color;
      }
    };

    const schedule = (eq: number, pnl: number, count: number, isBull?: boolean) => {
      pending = { eq, pnl, count, isBull };
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushVisuals);
      }
    };

    schedule(demoEquity, demoFloatingPnl, openPositionsCount);
    const unsub = subscribeAccountTick((payload) => {
      schedule(payload.equity, payload.floatingPnl, payload.openPositionsCount, payload.isBull);
    });
    return () => {
      unsub();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [demoEquity, demoFloatingPnl, openPositionsCount]);

  const pnlColor =
    demoFloatingPnl > 0.005 ? '#059669' : demoFloatingPnl < -0.005 ? '#E11D48' : 'var(--vp-text)';

  return (
    <header className="sticky top-0 z-30 w-full max-w-full overflow-x-clip border-b border-[var(--vp-border)] bg-[var(--vp-surface)] transition-colors duration-200">
      <div className="mx-auto flex h-[48px] md:h-[56px] w-full max-w-7xl items-center justify-between gap-1 sm:gap-3 lg:gap-6 px-1.5 sm:px-5 min-w-0">
        {/* Zone 1: TREDAURA Brand Logo */}
        <button
          type="button"
          onClick={() => onSelectTab('terminal')}
          className="inline-flex items-center gap-1 sm:gap-2 text-[13px] sm:text-base md:text-[17px] font-medium tracking-tight text-[var(--vp-text)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB] focus-visible:outline-offset-4 rounded-lg transition-colors"
        >
          <TredauraMark className="h-5 w-5 sm:h-7 sm:w-7 shrink-0" />
          <span className="font-display font-medium tracking-tight text-[var(--vp-text)]">TREDAURA</span>
        </button>

        {/* Zone 2: Clean Single-Line Desktop Navigation Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-2 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? 'font-medium text-[var(--vp-text)]'
                    : 'font-normal text-[var(--vp-muted)] hover:text-[var(--vp-text)]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[11px] h-[2.5px] rounded-full bg-[var(--vp-accent)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Clean Header Utility Bar — Live PnL, Demo Balance, Refresh */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 min-w-0">
          <button
            ref={pnlBtnRef}
            type="button"
            onClick={onOpenDemoDrawer}
            title={`Open Trades: ${openPositionsCount} · Floating PnL`}
            className="inline-flex h-7 sm:h-8 items-center gap-0.5 sm:gap-1 rounded-full border px-1.5 sm:px-2.5 text-[10px] sm:text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            style={{
              borderColor:
                demoFloatingPnl > 0.005
                  ? 'rgba(16,185,129,0.35)'
                  : demoFloatingPnl < -0.005
                    ? 'rgba(244,63,94,0.35)'
                    : 'var(--vp-border)',
              backgroundColor:
                demoFloatingPnl > 0.005
                  ? 'rgba(16,185,129,0.08)'
                  : demoFloatingPnl < -0.005
                    ? 'rgba(244,63,94,0.08)'
                    : 'var(--vp-elevated)',
              color: pnlColor,
            }}
          >
            <span
              ref={pnlDotRef}
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: openPositionsCount > 0 ? pnlColor : 'var(--vp-muted)' }}
            />
            <span className="font-normal">PnL</span>
            <span ref={pnlValueRef} className="font-mono-tabular font-medium">{formatUsd(demoFloatingPnl, true)}</span>
          </button>

          <button
            ref={equityBtnRef}
            type="button"
            onClick={onOpenDemoDrawer}
            aria-label={`Open Demo Account Panel (${formatUsd(demoEquity)})`}
            className="inline-flex h-7 sm:h-8 items-center gap-0.5 sm:gap-1.5 rounded-full border border-[var(--vp-border)] bg-[var(--vp-elevated)] hover:bg-[var(--vp-control)] px-1.5 sm:px-2.5 text-[10px] sm:text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <span className="hidden sm:inline text-[10px] font-normal uppercase tracking-wide text-[var(--vp-muted)]">
              Demo
            </span>
            <span ref={equityValueRef} className="font-mono-tabular font-medium" style={{ color: pnlColor }}>
              {formatUsd(demoEquity)}
            </span>
            <ChevronDown className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-[var(--vp-muted)] shrink-0" />
          </button>

          <PWAInstallButton compact />
        </div>
      </div>
    </header>
  );
};
