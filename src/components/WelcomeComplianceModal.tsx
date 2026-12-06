import React from 'react';
import { BookOpen, CheckCircle2, ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';

export const COMPLIANCE_STORAGE_KEY = 'tredaura_compliance_accepted_v1';

export function hasAcceptedCompliance(): boolean {
  try {
    return localStorage.getItem(COMPLIANCE_STORAGE_KEY) === 'accepted_v1';
  } catch {
    return false;
  }
}

export function saveComplianceAccepted(): void {
  try {
    localStorage.setItem(COMPLIANCE_STORAGE_KEY, 'accepted_v1');
    localStorage.setItem(`${COMPLIANCE_STORAGE_KEY}_at`, new Date().toISOString());
  } catch {
    // ignore storage errors
  }
}

interface WelcomeComplianceModalProps {
  isOpen: boolean;
  onAccept: () => void;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
}

export const WelcomeComplianceModal: React.FC<WelcomeComplianceModalProps> = ({
  isOpen,
  onAccept,
  onOpenPrivacy,
  onOpenTerms,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tredaura-compliance-title"
      className="fixed inset-0 z-[9980] flex items-center justify-center bg-slate-900/55 backdrop-blur-[3px] p-4"
    >
      <div className="vp-modal-in w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-2xl overflow-hidden">
        <div className="border-b border-[#E2E8F0] bg-[#FFFFFF] px-5 pt-5 pb-4 text-center space-y-2.5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] shadow-sm">
            <img
              src="/logo.png"
              alt="TREDAURA"
              className="h-10 w-10 rounded-full object-cover"
            />
          </div>
          <div className="space-y-1">
            <h2
              id="tredaura-compliance-title"
              className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#0F172A]"
            >
              Welcome to TRED<span className="text-[#F59E0B]">AURA</span>
            </h2>
            <p className="text-xs font-semibold text-[#475569]">
              Educational Market Analysis &amp; Paper-Trading Simulator
            </p>
          </div>
        </div>

        <div className="px-5 py-4 space-y-3.5 text-xs sm:text-[13px] leading-relaxed max-h-[60dvh] overflow-y-auto no-scrollbar">
          <div className="rounded-xl border border-[#F59E0B]/40 bg-[#FFFBEB] p-3.5 text-[#0F172A]">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="h-4.5 w-4.5 text-[#D97706] shrink-0 mt-0.5" />
              <p className="font-semibold text-[12px] sm:text-[12.5px] leading-relaxed text-[#0F172A]">
                TREDAURA is strictly an educational market analysis &amp; virtual paper-trading simulator. No real money is deposited or traded, and AI signals are for educational purposes only, not financial advice.
              </p>
            </div>
          </div>

          <div className="space-y-2.5 text-[11.5px] text-[#334155]">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-[#0F172A]">100% Virtual Demo Simulator:</span>{' '}
                All demo balances, lots, and orders use simulated funds with zero real-world monetary value.
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <BookOpen className="h-4 w-4 text-[#0284C7] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-[#0F172A]">Educational Research Only:</span>{' '}
                Chart indicators and AI confluence setups are technical study tools and carry no guarantee of profit.
              </div>
            </div>
          </div>

          {(onOpenPrivacy || onOpenTerms) && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-[11px] font-semibold text-[#475569]">
              {onOpenPrivacy && (
                <button
                  type="button"
                  onClick={onOpenPrivacy}
                  className="inline-flex items-center gap-1 text-[#0284C7] hover:underline cursor-pointer"
                >
                  <span>Privacy Policy</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
              {onOpenPrivacy && onOpenTerms && <span className="text-[#CBD5E1]">·</span>}
              {onOpenTerms && (
                <button
                  type="button"
                  onClick={onOpenTerms}
                  className="inline-flex items-center gap-1 text-[#0284C7] hover:underline cursor-pointer"
                >
                  <span>Terms &amp; Conditions</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
          <button
            type="button"
            onClick={onAccept}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 active:scale-[0.99] px-4 py-2.5 text-sm font-extrabold text-[#FFFFFF] shadow-sm cursor-pointer transition-all"
          >
            <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0" />
            <span>I Understand &amp; Agree</span>
          </button>
        </div>
      </div>
    </div>
  );
};
