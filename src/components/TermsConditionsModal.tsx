import React, { useEffect } from 'react';
import { ExternalLink, ShieldCheck, X } from 'lucide-react';

interface TermsConditionsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TERMS_CONTACT_EMAIL = 'rvanzare@gmail.com';

export const TermsConditionsModal: React.FC<TermsConditionsModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Terms & Conditions for TREDAURA"
      className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[86dvh] flex flex-col rounded-2xl border border-[var(--vp-border)] bg-[var(--vp-surface)] text-[var(--vp-text)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="shrink-0 flex items-center justify-between gap-3 border-b border-[var(--vp-border)] bg-[var(--vp-header)] px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#10B981]/35 bg-[#10B981]/12 text-[#10B981] shrink-0">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--vp-text)] truncate">
                Terms &amp; Conditions for TREDAURA
              </h2>
              <p className="text-[11px] font-medium text-[var(--vp-muted)]">
                Effective Date: November 30, 2026
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Terms & Conditions"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] text-[var(--vp-text)] hover:border-[#F59E0B] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 sm:px-5 py-4 space-y-4 text-xs sm:text-[13px] leading-relaxed">
          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              1. Acceptance of Terms
            </h3>
            <p className="text-[var(--vp-muted)]">
              By accessing or using TREDAURA (&quot;App&quot;), you agree to be bound by these Terms &amp; Conditions. If you do not agree with any part of these terms, you must discontinue use of the App immediately.
            </p>
          </section>

          <section className="space-y-1 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/8 p-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              2. Educational &amp; Paper Trading Simulation Only
            </h3>
            <p className="text-[var(--vp-text)]/90">
              TREDAURA is strictly designed for educational charting, technical analysis practice, and virtual paper-trading simulation. No real-money transactions, deposits, or withdrawals are supported. All balances and trades are simulated and carry no monetary value. Nothing in this app constitutes financial, investment, or legal advice.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              3. User Accounts &amp; Pro Subscriptions
            </h3>
            <ul className="space-y-1.5 pl-4 list-disc text-[var(--vp-muted)]">
              <li>
                <strong className="text-[var(--vp-text)]">Free Tier:</strong> Free users receive a daily quota of AI chart scans and access to core charting features.
              </li>
              <li>
                <strong className="text-[var(--vp-text)]">Pro Plan:</strong> Optional Pro subscriptions (such as 7-day free trials and monthly plans) unlock unlimited AI scans, advanced timeframes, and alerts. Subscriptions are billed through Google Play Billing in accordance with store policies.
              </li>
            </ul>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              4. Intellectual Property
            </h3>
            <p className="text-[var(--vp-muted)]">
              All app design, interface layouts, charting engines, SMC algorithms, and codebase branding are the exclusive property of TREDAURA. Unauthorized copying, distribution, or reverse-engineering is strictly prohibited.
            </p>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              5. Limitation of Liability
            </h3>
            <p className="text-[var(--vp-muted)]">
              TREDAURA and its developers shall not be held liable for any direct, indirect, or consequential losses arising from reliance on simulated market data, AI signals, or educational exercises.
            </p>
          </section>

          <section className="space-y-1 rounded-xl border border-[var(--vp-border)] bg-[var(--vp-elevated)] p-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              6. Contact Information
            </h3>
            <p className="text-[var(--vp-muted)]">
              For support or inquiries regarding these Terms &amp; Conditions, please reach out at {TERMS_CONTACT_EMAIL}.
            </p>
          </section>
        </div>

        <footer className="shrink-0 flex items-center justify-between gap-2 border-t border-[var(--vp-border)] bg-[var(--vp-surface)] px-4 py-2.5">
          <a
            href="/privacy-policy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
          >
            <span>Privacy Policy</span>
            <ExternalLink className="h-3 w-3" />
          </a>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0F172A] hover:bg-slate-800 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};
