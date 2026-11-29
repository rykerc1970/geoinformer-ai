import { BookOpen, Camera, Cpu, History, Moon, Sun, Upload } from 'lucide-react';
import type { NavTab } from '../types';
import { GeoInformerIcon } from './PosterMarks';

interface HeaderBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenTestModal: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; mobileLabel: string }> = [
  { id: 'live', label: 'Live Scan', mobileLabel: 'Live Scan' },
  { id: 'history', label: 'History', mobileLabel: 'History' },
  { id: 'atlas', label: 'Specimen Atlas', mobileLabel: 'Atlas' },
  { id: 'setup', label: 'Hardware Setup', mobileLabel: 'Hardware' },
];

function MobileTabIcon({ id, active }: { id: NavTab; active: boolean }) {
  const cls = `w-5 h-5 ${active ? 'text-[#E2A43B]' : 'text-[#CBD3DF]'}`;
  switch (id) {
    case 'live':
      return <Camera className={cls} aria-hidden="true" />;
    case 'history':
      return <History className={cls} aria-hidden="true" />;
    case 'atlas':
      return <BookOpen className={cls} aria-hidden="true" />;
    case 'setup':
      return <Cpu className={cls} aria-hidden="true" />;
  }
}

export function HeaderBar({
  activeTab,
  onSelectTab,
  onOpenTestModal,
  isDark,
  onToggleTheme,
}: HeaderBarProps) {
  return (
    <>
      <header className="md:sticky md:top-0 z-30 bg-[var(--bg-header)] border-b-2 border-[#D4942A]/75 text-[#F4F6F9]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3 md:gap-6 lg:gap-8">
          <button
            type="button"
            onClick={() => onSelectTab('live')}
            className="flex items-center gap-2 sm:gap-2.5 text-left text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2A43B]"
          >
            <GeoInformerIcon className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" />
            <span>GeoInformer AI</span>
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center md:gap-4 lg:gap-6">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`h-14 inline-flex items-center md:text-[13px] lg:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2A43B] ${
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

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to Light theme' : 'Switch to Dark theme'}
              title={isDark ? 'Switch to Light theme' : 'Switch to Dark theme'}
              className="btn btn-md btn-compact !h-10 sm:!h-9 !px-2.5 sm:!px-3.5 btn-header"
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

            <button
              type="button"
              onClick={onOpenTestModal}
              className="btn btn-md btn-compact !h-10 sm:!h-9 !px-3 sm:!px-3.5 btn-header-cta"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span className="sm:hidden">Test</span>
              <span className="hidden sm:inline">Test Specimen</span>
            </button>
          </div>
        </div>
      </header>

      {/* Fixed bottom thumb-zone tab bar on phones (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-[var(--bg-header)]/95 backdrop-blur-md border-t border-white/15 pb-safe shadow-[0_-4px_16px_rgba(0,0,0,0.18)]"
      >
        <div className="grid grid-cols-4 items-stretch">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative min-h-[60px] flex flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#E2A43B] ${
                  active ? 'text-white font-semibold' : 'text-[#CBD3DF] hover:text-white'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-4 h-0.5 rounded-b bg-[#E2A43B]"
                  />
                )}
                <MobileTabIcon id={item.id} active={active} />
                <span className="leading-none whitespace-nowrap">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
