import React from 'react';
import { CandlestickChart, Newspaper, ScanLine, Sparkles } from 'lucide-react';
import type { AppTab } from '../types/news';

interface BottomNavBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  alwaysVisible?: boolean;
}

const TABS: {
  id: AppTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'terminal', label: 'चार्ट', Icon: CandlestickChart },
  { id: 'aiPro', label: 'AI प्रो', Icon: Sparkles },
  { id: 'xray', label: 'कैंडल X-Ray', Icon: ScanLine },
  { id: 'news', label: 'न्यूज़', Icon: Newspaper },
];

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  activeTab,
  onSelectTab,
  alwaysVisible = false,
}) => {
  return (
    <nav
      aria-label="Primary bottom navigation"
      className={`${alwaysVisible ? '' : 'md:hidden '}fixed bottom-0 left-0 right-0 z-50 border-t border-[#E5E7EB] bg-[#FFFFFF]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.05)]`}
    >
      <div className="mx-auto max-w-md grid grid-cols-4 h-16 items-center px-1">
        {TABS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              data-active={isActive ? 'true' : 'false'}
              className="relative min-h-[48px] h-full flex flex-col items-center justify-center gap-1 px-1 cursor-pointer select-none focus:outline-none transition-colors"
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] w-8 rounded-b-full bg-[#2563EB]"
                />
              )}
              <Icon
                className={`h-[19px] w-[19px] shrink-0 transition-colors ${
                  isActive ? 'stroke-[2.3] text-[#2563EB]' : 'stroke-[1.75] text-[#64748B]'
                }`}
              />
              <span
                className={`text-[10.5px] tracking-tight whitespace-nowrap leading-none transition-colors ${
                  isActive ? 'font-bold text-[#2563EB]' : 'font-medium text-[#64748B]'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
