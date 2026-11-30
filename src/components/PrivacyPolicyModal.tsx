import React, { useEffect } from 'react';
import { ExternalLink, Mail, ShieldCheck, X } from 'lucide-react';

interface PrivacyPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PRIVACY_CONTACT_EMAIL = 'rvanzare@gmail.com';

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({ isOpen, onClose }) => {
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
      aria-label="Privacy Policy for TREDAURA"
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
                Privacy Policy for TREDAURA
              </h2>
              <p className="text-[11px] font-medium text-[var(--vp-muted)]">
                Effective Date: November 30, 2026
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Privacy Policy"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] text-[var(--vp-text)] hover:border-[#F59E0B] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 sm:px-5 py-4 space-y-4 text-xs sm:text-[13px] leading-relaxed">
          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              1. Introduction
            </h3>
            <p className="text-[var(--vp-muted)]">
              Welcome to TREDAURA (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;). We respect your
              privacy and are committed to protecting it. This Privacy Policy explains how our mobile
              application (&quot;TREDAURA&quot;) handles user data.
            </p>
          </section>

          <section className="space-y-1 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/8 p-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              2. Educational &amp; Demo Simulation Disclaimer
            </h3>
            <p className="text-[var(--vp-text)]/90">
              TREDAURA is strictly an educational charting, market analysis, and virtual paper-trading
              simulation app. All account balances (such as the $1,000 demo account), trades, and
              AI-generated technical setups are simulated for learning and practice purposes only. The
              app does not accept real-money deposits, process financial transactions for trading, or
              provide SEBI-registered investment or financial advice.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              3. Information We Collect
            </h3>
            <ul className="space-y-1.5 pl-4 list-disc text-[var(--vp-muted)]">
              <li>
                <strong className="text-[var(--vp-text)]">Local App Data:</strong> Your demo balance,
                simulated trade history, and chart preferences are stored locally on your device (via
                browser/app local storage) so your practice progress is saved. We do not collect or
                store your personal bank details, government IDs, or passwords.
              </li>
              <li>
                <strong className="text-[var(--vp-text)]">Market &amp; News Data:</strong> The app
                fetches public market price feeds and financial news headlines to display charts and
                educational updates.
              </li>
              <li>
                <strong className="text-[var(--vp-text)]">Optional Diagnostics:</strong> Basic crash
                logs or performance data may be processed by Google Play Services to improve app
                stability.
              </li>
            </ul>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              4. Third-Party Services
            </h3>
            <p className="text-[var(--vp-muted)]">
              Our app may use standard third-party services (such as Google Play Billing for optional
              Pro UI features, if enabled). These services operate under their own respective privacy
              policies.
            </p>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              5. Children&apos;s Privacy
            </h3>
            <p className="text-[var(--vp-muted)]">
              TREDAURA is intended for users aged 18 and above for educational market learning. We do
              not knowingly collect personal information from children under 13.
            </p>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              6. Changes to This Policy
            </h3>
            <p className="text-[var(--vp-muted)]">
              We may update this Privacy Policy from time to time. Any changes will be posted on this
              page with an updated effective date.
            </p>
          </section>

          <section className="space-y-1.5 rounded-xl border border-[var(--vp-border)] bg-[var(--vp-elevated)] p-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-[var(--vp-text)]">
              7. Contact Us
            </h3>
            <p className="text-[var(--vp-muted)]">
              If you have any questions or wish to report an issue regarding this Privacy Policy or
              the app, please contact us at:
            </p>
            <a
              href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
              className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold text-[#0284C7] hover:underline"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span>{PRIVACY_CONTACT_EMAIL}</span>
            </a>
          </section>
        </div>

        <footer className="shrink-0 flex items-center justify-between gap-2 border-t border-[var(--vp-border)] bg-[var(--vp-surface)] px-4 py-2.5">
          <a
            href="/privacy-policy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
          >
            <span>Public Page (/privacy-policy)</span>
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
