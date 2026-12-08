import React from 'react';
import { CandlestickChart, GraduationCap, Newspaper, Sparkles } from 'lucide-react';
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
  { id: 'terminal', label: 'Chart', Icon: CandlestickChart },
  { id: 'ai', label: 'AI Analysis', Icon: Sparkles },
  { id: 'news', label: 'News', Icon: Newspaper },
  { id: 'academy', label: 'Academy', Icon: GraduationCap },
];

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  activeTab,
  onSelectTab,
  alwaysVisible = false,
}) => {
  return (
    <nav
      aria-label="Primary bottom navigation"
      className={`${alwaysVisible ? '' : 'md:hidden '}fixed bottom-0 left-0 right-0 z-50 border-t pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(15,23,42,0.04)] transition-colors duration-200`}
      style={{
        backgroundColor: 'var(--vp-surface)',
        borderColor: 'var(--vp-border)',
      }}
    >
      <div className="grid grid-cols-4 h-16 items-center">
        {TABS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[48px] h-full flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors duration-100 active:scale-95 ${
                isActive ? 'text-[var(--vp-accent)]' : 'text-[var(--vp-muted)]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-[2.5px] w-8 rounded-b-full bg-[var(--vp-accent)]"
                />
              )}
              <Icon className={`h-[20px] w-[20px] ${isActive ? 'stroke-[2.2]' : 'stroke-[1.8]'}`} />
              <span className={`text-[11px] tracking-tight whitespace-nowrap leading-none ${isActive ? 'font-medium' : 'font-normal'}`}>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
