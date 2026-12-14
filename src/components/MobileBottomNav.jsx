import React from 'react';
import { Calendar, List, Search, Compass } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';

const MobileBottomNav = ({ viewMode, onViewModeChange, onOpenSearch, onJumpToday, navRef, searchRef }) => {
  const { t } = useTranslation();

  return (
    <nav
      ref={navRef}
      className="fixed bottom-0 inset-x-0 z-30 p-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:hidden pointer-events-none"
      aria-label={t('mobileNav.calendar')}
    >
      <div className="surface-card-strong pointer-events-auto mx-auto max-w-sm rounded-full px-1.5 py-1.5 shadow-2xl border border-slate-200/90 dark:border-slate-800 flex items-center gap-1">
        {/* Calendar View Button */}
        <button
          type="button"
          onClick={() => onViewModeChange('calendar')}
          className={`focus-ring flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-bold transition-all ${
            viewMode === 'calendar'
              ? 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-label={t('mobileNav.calendar')}
          aria-pressed={viewMode === 'calendar'}
        >
          <Calendar size={18} aria-hidden="true" />
          <span className="max-w-full break-words text-center leading-tight">{t('mobileNav.calendar')}</span>
        </button>

        {/* List View Button */}
        <button
          type="button"
          onClick={() => onViewModeChange('list')}
          className={`focus-ring flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-bold transition-all ${
            viewMode === 'list'
              ? 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-label={t('mobileNav.list')}
          aria-pressed={viewMode === 'list'}
        >
          <List size={18} aria-hidden="true" />
          <span className="max-w-full break-words text-center leading-tight">{t('mobileNav.list')}</span>
        </button>

        {/* Search Button */}
        <button
          ref={searchRef}
          type="button"
          onClick={onOpenSearch}
          className="focus-ring flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
          aria-label={t('mobileNav.search')}
        >
          <Search size={18} aria-hidden="true" />
          <span className="max-w-full break-words text-center leading-tight">{t('mobileNav.search')}</span>
        </button>

        {/* Today Button */}
        <button
          type="button"
          onClick={onJumpToday}
          className="focus-ring flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all"
          aria-label={t('mobileNav.today')}
        >
          <Compass size={18} aria-hidden="true" />
          <span className="max-w-full break-words text-center leading-tight">{t('mobileNav.today')}</span>
        </button>
      </div>
    </nav>
  );
};

export default React.memo(MobileBottomNav);
