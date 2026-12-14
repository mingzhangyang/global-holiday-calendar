import React, { useEffect, useLayoutEffect, useRef } from 'react';
import {
  Settings, ChevronDown, Calendar, List, Sun, Moon, Monitor, Check, Info, ChevronRight, LoaderCircle
} from 'lucide-react';
import { useI18n } from '../hooks/useI18n';

const VIEW_OPTIONS = [
  { value: 'calendar', icon: Calendar, label: 'listView.calendarView' },
  { value: 'list', icon: List, label: 'listView.listView' }
];

const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor };

function SettingsGroup({ label, children, desktopOnly = false }) {
  return (
    <div role="group" aria-label={label} className={'space-y-2 border-b border-slate-200/80 px-3 py-3 dark:border-slate-800 ' + (desktopOnly ? 'hidden lg:block' : '')}>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      {children}
    </div>
  );
}

function Choice({ selected, onClick, icon: Icon, children, controls, lang, pending = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-controls={controls}
      aria-busy={pending || undefined}
      lang={lang}
      className={
        'focus-ring flex min-h-11 min-w-0 items-center justify-center lg:min-h-9 gap-1.5 rounded-lg border px-2 py-2 text-center text-xs leading-tight transition-colors sm:text-sm ' +
        (selected
          ? 'border-teal-300 bg-teal-50 font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-200'
          : 'border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')
      }
    >
      {Icon && <Icon size={15} className="shrink-0" aria-hidden="true" />}
      <span className="min-w-0 break-words">{children}</span>
      {pending ? <LoaderCircle size={14} className="shrink-0 animate-spin" aria-hidden="true" /> :
        selected && !Icon && <Check size={14} className="shrink-0" aria-hidden="true" />}
    </button>
  );
}

// A disclosure, not an ARIA menu: the panel contains native buttons,
// grouped preferences and a checkbox, with ordinary Tab navigation.
export default function SettingsMenu({
  isOpen, onOpenChange, triggerRef, bottomNavRef, currentView, onViewChange,
  appearance, classicPostcard, onPostcardChange, onOpenAbout
}) {
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const { translate: t, language, pendingLanguage, supportedLanguages, changeLanguage } = useI18n();
  const { theme, setTheme, themes } = appearance;

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDown = event => {
      if (!rootRef.current?.contains(event.target)) onOpenChange(false);
    };
    const handleKeyDown = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      triggerRef.current?.focus();
      onOpenChange(false);
    };

    // The same opener survives a responsive transition, but the View
    // group does not. Match Tailwind's lg (64rem), including browser font preferences.
    const desktopMedia = window.matchMedia('(min-width: 64rem)');
    const handleBreakpointChange = () => {
      if (rootRef.current?.contains(document.activeElement) || document.activeElement === document.body) {
        triggerRef.current?.focus({ preventScroll: true });
      }
      onOpenChange(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    desktopMedia.addEventListener('change', handleBreakpointChange);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      desktopMedia.removeEventListener('change', handleBreakpointChange);
    };
  }, [isOpen, onOpenChange, triggerRef]);

  // Use the actual available space, including a language-load notice,
  // a short landscape viewport and the safe-area-aware bottom dock.
  useLayoutEffect(() => {
    if (!isOpen || !panelRef.current) return undefined;
    const panel = panelRef.current;
    const header = rootRef.current?.closest('header');
    const nav = bottomNavRef.current;
    const viewport = window.visualViewport;
    const fitPanel = () => {
      const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const navTop = nav?.getClientRects().length ? nav.getBoundingClientRect().top : viewportBottom;
      const available = Math.min(viewportBottom, navTop) - panel.getBoundingClientRect().top - 8;
      panel.style.maxHeight = `min(32rem, ${Math.max(0, available)}px)`;
    };
    fitPanel();
    const observer = new ResizeObserver(fitPanel);
    if (header) observer.observe(header);
    if (nav) observer.observe(nav);
    window.addEventListener('resize', fitPanel);
    viewport?.addEventListener('resize', fitPanel);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fitPanel);
      viewport?.removeEventListener('resize', fitPanel);
    };
  }, [isOpen, bottomNavRef]);

  return (
    <div
      ref={rootRef}
      className="shrink-0 lg:relative"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          onOpenChange(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={t('navigation.settings')}
        aria-expanded={isOpen}
        aria-controls="settings-panel"
        onClick={() => onOpenChange(open => !open)}
        className={
          'focus-ring flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border p-2 text-sm font-medium shadow-sm transition-colors lg:min-h-0 lg:min-w-0 lg:px-3 lg:py-2 ' +
          (isOpen
            ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800')
        }
      >
        <Settings size={20} className="lg:size-[17px]" aria-hidden="true" />
        <span className="hidden lg:inline">{t('navigation.settings')}</span>
        <ChevronDown size={14} aria-hidden="true" className={'hidden transition-transform lg:block ' + (isOpen ? 'rotate-180' : '')} />
      </button>

      {isOpen && (
        <div
          ref={panelRef}
          id="settings-panel"
          role="region"
          aria-label={t('navigation.settings')}
          className="absolute inset-x-0 top-full z-20 ml-auto mt-2 max-h-[min(32rem,calc(100dvh_-_9rem))] w-auto max-w-[22rem] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900 lg:left-auto lg:w-[22rem]"
        >
          <SettingsGroup label={t('listView.viewToggle')} desktopOnly>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-50 p-1 dark:bg-slate-800/60">
              {VIEW_OPTIONS.map(({ value, icon, label }) => (
                <Choice key={value} selected={currentView === value} onClick={() => onViewChange(value)} icon={icon} controls="main-view">
                  {t(label)}
                </Choice>
              ))}
            </div>
          </SettingsGroup>

          <SettingsGroup label={t('theme.title')}>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-50 p-1 dark:bg-slate-800/60">
              {themes.map(value => (
                <Choice key={value} selected={theme === value} onClick={() => setTheme(value)} icon={THEME_ICONS[value]}>
                  {t('theme.' + value)}
                </Choice>
              ))}
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-sm text-slate-700 dark:text-slate-300 lg:min-h-9">
              <input
                type="checkbox"
                className="focus-ring size-4 shrink-0 accent-teal-700"
                checked={classicPostcard}
                onChange={event => onPostcardChange(event.target.checked)}
              />
              {t('theme.classicPostcard')}
            </label>
          </SettingsGroup>

          <SettingsGroup label={t('language.selector')}>
            <div className="grid grid-cols-2 gap-1">
              {supportedLanguages.map(({ code, name }) => (
                <Choice
                  key={code}
                  selected={language === code}
                  pending={pendingLanguage === code}
                  onClick={() => { void changeLanguage(code); }}
                  lang={code}
                >
                  {name}
                </Choice>
              ))}
            </div>
          </SettingsGroup>

          <button
            type="button"
            onClick={() => {
              // About's lazy dialog must capture a mounted, visible opener.
              triggerRef.current?.focus({ preventScroll: true });
              onOpenChange(false);
              onOpenAbout();
            }}
            className="focus-ring flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Info size={17} className="shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span className="flex-1">{t('about.button')}</span>
            <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
