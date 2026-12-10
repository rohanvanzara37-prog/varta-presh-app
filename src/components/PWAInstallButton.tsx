import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install TREDAURA App"
        title="Install TREDAURA App"
        className={
          compact
            ? 'inline-flex h-7 w-7 sm:w-auto items-center justify-center gap-1 rounded-full border border-[#10B981]/50 bg-[#10B981]/12 sm:px-2 text-[9.5px] sm:text-[10px] font-extrabold text-[#089981] hover:bg-[#10B981] hover:text-white cursor-pointer whitespace-nowrap shrink-0 transition-colors'
            : 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#10B981]/55 bg-[#10B981]/12 px-3 py-1.5 text-xs font-extrabold text-[#089981] hover:bg-[#10B981] hover:text-white cursor-pointer whitespace-nowrap transition-colors'
        }
      >
        <Download className="h-3 w-3 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : ''}>
          Install<span className="hidden md:inline"> App</span>
        </span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install TREDAURA on iOS"
          className={
            compact
              ? 'inline-flex h-7 w-7 sm:w-auto items-center justify-center gap-1 rounded-full border border-[var(--vp-border)] bg-[var(--vp-surface)] sm:px-2 text-[10px] font-bold text-[var(--vp-text)] hover:border-[#F59E0B] cursor-pointer whitespace-nowrap shrink-0'
              : 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] px-3 py-1.5 text-xs font-bold text-[var(--vp-text)] hover:border-[#F59E0B] cursor-pointer whitespace-nowrap'
          }
        >
          <Download className="h-3 w-3 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : ''}>Install</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install TREDAURA on iPhone or iPad"
            className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-[var(--vp-border)] bg-[var(--vp-surface)] p-5 text-[var(--vp-text)] shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold">Install TREDAURA on iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-[var(--vp-muted)]">
                1. Tap the <strong className="text-[var(--vp-text)]">Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong className="text-[var(--vp-text)]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-[#0F172A] py-2 text-xs font-bold text-white cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
