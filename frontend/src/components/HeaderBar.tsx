import { Moon, Sun, Upload } from 'lucide-react';
import type { NavTab } from '../types';
import { GeoInformerIcon } from './PosterMarks';

interface HeaderBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenTestModal: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'live', label: 'Live Scan' },
  { id: 'history', label: 'History' },
  { id: 'atlas', label: 'Specimen Atlas' },
  { id: 'setup', label: 'Pi 3B Setup' },
];

export function HeaderBar({
  activeTab,
  onSelectTab,
  onOpenTestModal,
  isDark,
  onToggleTheme,
}: HeaderBarProps) {
  return (
    <header className="md:sticky md:top-0 z-30 bg-[var(--bg-header)] border-b-2 border-[#D4942A]/75 text-[#F4F6F9]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('live')}
          className="flex items-center gap-2.5 text-left text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2A43B]"
        >
          <GeoInformerIcon className="w-8 h-8 shrink-0" />
          <span>GeoInformer AI</span>
        </button>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`h-14 inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2A43B] ${
                  active
                    ? 'border-[#E2A43B] text-white font-semibold'
                    : 'border-transparent text-[#CBD3DF] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to Light theme' : 'Switch to Dark theme'}
            title={isDark ? 'Switch to Light theme' : 'Switch to Dark theme'}
            className="btn btn-md btn-header"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-[#E2A43B]" aria-hidden="true" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>

          <button type="button" onClick={onOpenTestModal} className="btn btn-md btn-header-cta">
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Test Specimen</span>
          </button>
        </div>
      </div>

      {/* Mobile navigation row */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden items-center gap-5 px-4 overflow-x-auto border-t border-white/10"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`py-2.5 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 ${
                active ? 'border-[#E2A43B] text-white font-semibold' : 'border-transparent text-[#CBD3DF]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
