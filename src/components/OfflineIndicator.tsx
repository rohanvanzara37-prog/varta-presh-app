import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { triggerHaptic } from '../utils/demoAccount';

interface OfflineIndicatorProps {
  onRetrySuccess?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ onRetrySuccess }) => {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [checking, setChecking] = useState(false);
  const [retryStatus, setRetryStatus] = useState<string | null>(null);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setRetryStatus(null);
      window.dispatchEvent(new CustomEvent('tredaura-refresh-charts'));
      onRetrySuccess?.();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setRetryStatus(null);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [onRetrySuccess]);

  const handleRetry = useCallback(async () => {
    triggerHaptic(18, true);
    setChecking(true);
    setRetryStatus(null);

    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`/manifest.json?ping=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      if (res.ok || navigator.onLine) {
        setIsOnline(true);
        setRetryStatus(null);
        window.dispatchEvent(new CustomEvent('tredaura-refresh-charts'));
        onRetrySuccess?.();
        return;
      }
    } catch {
      // fall through to offline feedback
    } finally {
      setChecking(false);
    }

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      setIsOnline(true);
      setRetryStatus(null);
      window.dispatchEvent(new CustomEvent('tredaura-refresh-charts'));
      onRetrySuccess?.();
    } else {
      setRetryStatus('Still offline — check Wi-Fi or mobile data and try again.');
    }
  }, [onRetrySuccess]);

  if (isOnline) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="tredaura-offline-title"
      className="fixed inset-0 z-[9995] flex flex-col items-center justify-center bg-[#FFFFFF] text-[#0F172A] px-6 text-center select-none"
    >
      <div className="w-full max-w-sm space-y-5">
        <div className="mx-auto flex flex-col items-center gap-3">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] shadow-sm">
            <img
              src="/logo.png"
              alt="TREDAURA"
              className="h-11 w-11 rounded-full object-cover"
            />
          </div>
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-[#D97706]">
            <WifiOff className="h-6 w-6" />
          </div>
        </div>

        <div className="space-y-2">
          <h1
            id="tredaura-offline-title"
            className="font-display text-xl font-extrabold tracking-tight text-[#0F172A]"
          >
            No Internet Connection
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-[#475569]">
            Live market prices, candlestick feeds, and financial headlines require an active internet connection.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRetry()}
          disabled={checking}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 active:scale-[0.98] px-5 py-2.5 text-sm font-extrabold text-[#FFFFFF] shadow-sm cursor-pointer disabled:opacity-70 transition-all"
        >
          <RefreshCw className={`h-4 w-4 shrink-0 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Checking Connection...' : 'Tap to Retry'}</span>
        </button>

        {retryStatus && (
          <p className="text-xs font-semibold text-[#D97706]" role="status">
            {retryStatus}
          </p>
        )}
      </div>
    </div>
  );
};
